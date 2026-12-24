import React, { createContext, useContext, useEffect, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { supabase } from '../supabaseClient';
import { isSimulationMode } from '../services/api';
import { checkAndSyncBCVRate } from '../utils/bcvSync';
import { rolesDelPerfil } from '../utils/rolePermissions';
import { loadUserRoles } from '../services/userRoles';
import { simulatedOrganizationFor } from '../services/simulatedTenants';

export type UserRole =
  | 'administrador'
  | 'auditor'
  | 'coordinador'
  | 'director'
  | 'auxiliar_campo'
  | 'donante'
  | 'super_admin'
  | 'admin_iglesia'
  | 'tesorero'
  | 'pastor'
  | 'lider_ministerio'
  | 'auditor_iglesia'
  | 'secretario';

export interface UserProfile {
  id: string;
  email: string;
  nombre_completo: string;
  /**
   * Every Rol de sistema of the Usuario in their Iglesia u ONG: at least one, or
   * none while the profile is not approved.
   */
  roles: UserRole[];
  aprobado: boolean;
  ong_id: string;
  created_at: string;
}

/** A usuarios_perfiles row as stored: its Roles de sistema are in usuario_roles. */
type StoredProfile = Omit<UserProfile, 'roles'>;

/** The simulation keeps the roles in the profile itself; old ones have a single `rol`. */
type SimulatedProfile = StoredProfile & { roles?: UserRole[]; rol?: UserRole };

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  activeOng: {
    id?: string;
    nombre: string;
    logo_url: string | null;
    tipo_organizacion?: 'ong' | 'ekklesia';
    direccion?: string | null;
    plan?: string;
    estado?: string;
    trial_ends_at?: string | null;
  } | null;
  loading: boolean;
  authError: string | null;
  isPasswordRecovery: boolean;
  setIsPasswordRecovery: (value: boolean) => void;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Earlier versions kept whole files of Personas in this tab. The directory no
 * longer does, so what they left is deleted when the app opens.
 */
function borrarFichasGuardadas() {
  try {
    Object.keys(sessionStorage)
      .filter((clave) => clave.startsWith('cache_members_'))
      .forEach((clave) => sessionStorage.removeItem(clave));
  } catch (error) {
    console.warn('No se pudieron borrar las fichas guardadas en el navegador:', error);
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeOng, setActiveOng] = useState<{
    id?: string;
    nombre: string;
    logo_url: string | null;
    tipo_organizacion?: 'ong' | 'ekklesia';
    direccion?: string | null;
    plan?: string;
    estado?: string;
    trial_ends_at?: string | null;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isPasswordRecovery, setIsPasswordRecovery] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      const hash = window.location.hash || '';
      const search = window.location.search || '';
      return hash.includes('type=recovery') || search.includes('type=recovery');
    }
    return false;
  });

  const fetchProfile = async (currentUser: User) => {
    if (!isSimulationMode) {
      try {
        const { data, error } = await supabase
          .from('usuarios_perfiles')
          .select('id, email, nombre_completo, aprobado, ong_id, created_at')
          .eq('id', currentUser.id)
          .single();

        if (error) {
          console.error('Error fetching user profile:', error);
          setAuthError(
            error.code === 'PGRST116'
              ? 'Tu cuenta todavía no tiene un perfil. Pide a tu Administrador que lo revise.'
              : `Error (Fetch): ${error.message || 'Error desconocido'}`,
          );
          setProfile(null);
          setActiveOng(null);
        } else {
          const profileData = data as StoredProfile;

          // Only the role table says what the Usuario may do: never the account's
          // metadata, and never a supposed role when the table does not answer.
          // Without approval no role counts, and only an Administrador approves.
          const roles = profileData.aprobado
            ? await loadUserRoles<UserRole>(supabase, currentUser.id)
            : [];
          if (profileData.aprobado && roles.length === 0) {
            setAuthError(
              'Tu cuenta no tiene ningún rol asignado. Pide a tu Administrador que lo revise.',
            );
            setProfile(null);
            setActiveOng(null);
            return;
          }

          setProfile({ ...profileData, roles });
          setAuthError(null);

          // Fetch active ONG
          if (profileData.ong_id) {
            const { data: ongData, error: ongError } = await supabase
              .from('ongs')
              .select(
                'id, nombre, logo_url, tipo_organizacion, direccion, plan, estado, trial_ends_at',
              )
              .eq('id', profileData.ong_id)
              .single();
            if (!ongError && ongData) {
              setActiveOng(ongData);
            } else {
              console.error('Error fetching active ONG:', ongError);
              setActiveOng(null);
            }
          }
        }
      } catch (e: any) {
        console.error('Error in fetchProfile:', e);
        setAuthError(`Excepción: ${e.message || 'Error desconocido'}`);
        setProfile(null);
        setActiveOng(null);
      }
    } else {
      const profiles = JSON.parse(localStorage.getItem('cnbv_profiles') || '{}');
      const mockProfile = profiles[currentUser.id];
      if (mockProfile) {
        const { rol, roles: storedRoles, ...profileData } = mockProfile as SimulatedProfile;
        const roles = rolesDelPerfil({ rol, roles: storedRoles });
        if (roles.length === 0) {
          setAuthError('Este Usuario de demostración no tiene ningún rol asignado.');
          setProfile(null);
          setActiveOng(null);
          return;
        }
        setProfile({ ...profileData, roles: profileData.aprobado === false ? [] : roles });
        setActiveOng(simulatedOrganizationFor(profileData.ong_id));
      } else {
        setProfile(null);
        setActiveOng(null);
      }
    }
  };

  const refreshProfile = async () => {
    if (user) {
      await fetchProfile(user);
    }
  };

  useEffect(() => {
    let mounted = true;
    let authSubscription: any = null;

    const initializeAuth = async () => {
      if (!isSimulationMode) {
        try {
          // Timeout de 10 segundos para evitar que la pantalla se quede colgada
          const getSessionPromise = supabase.auth.getSession();
          const timeoutPromise = new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Timeout de conexión a Supabase')), 10000),
          );

          const {
            data: { session },
          } = (await Promise.race([getSessionPromise, timeoutPromise])) as any;

          if (session && mounted) {
            const hasRecovery =
              window.location.hash.includes('type=recovery') ||
              window.location.search.includes('type=recovery');

            if (hasRecovery) {
              console.warn(
                '[Security] Recovery token in URL. Locking session to /update-password.',
              );
              setIsPasswordRecovery(true);
              setUser(session.user);
              setProfile(null);
              setActiveOng(null);
              setLoading(false);
              if (!window.location.pathname.startsWith('/update-password')) {
                window.location.replace(
                  '/update-password' + window.location.hash + window.location.search,
                );
              }
              return;
            }

            setUser(session.user);
            await fetchProfile(session.user);
          }
        } catch (e) {
          console.error('Error en inicialización de sesión:', e);
          if (mounted) setAuthError('Error de red o conexión al servidor. Intente recargar.');
        } finally {
          if (mounted) setLoading(false);
        }
      } else {
        try {
          const mockSessionStr = localStorage.getItem('cnbv_mock_session');
          if (mockSessionStr) {
            const mockSession = JSON.parse(mockSessionStr);
            setUser(mockSession.user as User);
            await fetchProfile(mockSession.user);
          }
        } catch (e) {
          console.error('Error getting mock session:', e);
        } finally {
          if (mounted) setLoading(false);
        }
      }
    };

    borrarFichasGuardadas();
    initializeAuth();

    // Intento de sincronización silenciosa (Lazy Sync) de tasa BCV
    checkAndSyncBCVRate().catch((e) => console.error('Error en Lazy Sync BCV', e));

    if (!isSimulationMode) {
      const { data } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (!mounted) return;

        if (event === 'PASSWORD_RECOVERY') {
          console.warn('[Security] PASSWORD_RECOVERY event received. Locking to /update-password.');
          setIsPasswordRecovery(true);
          if (session) {
            setUser(session.user);
          }
          setProfile(null);
          setActiveOng(null);
          setLoading(false);
          if (!window.location.pathname.startsWith('/update-password')) {
            window.location.replace(
              '/update-password' + window.location.hash + window.location.search,
            );
          }
          return;
        }

        if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
          if (session) {
            const hasRecovery =
              window.location.hash.includes('type=recovery') ||
              window.location.search.includes('type=recovery');

            if (hasRecovery) {
              console.warn('[Security] Suppressing standard profile load for recovery session.');
              setIsPasswordRecovery(true);
              setUser(session.user);
              setProfile(null);
              setActiveOng(null);
              setLoading(false);
              if (!window.location.pathname.startsWith('/update-password')) {
                window.location.replace(
                  '/update-password' + window.location.hash + window.location.search,
                );
              }
              return;
            }

            setUser(session.user);
            setLoading(true); // Mostrar loading mientras busca perfil
            await fetchProfile(session.user);
            setLoading(false);
          }
        } else if (event === 'SIGNED_OUT') {
          setUser(null);
          setProfile(null);
          setIsPasswordRecovery(false);
        }
      });
      authSubscription = data.subscription;
    }

    return () => {
      mounted = false;
      if (authSubscription) {
        authSubscription.unsubscribe();
      }
    };
  }, []);

  const logout = async () => {
    setLoading(true);
    if (!isSimulationMode) {
      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.error('Logout error:', e);
      }
    } else {
      localStorage.removeItem('cnbv_mock_session');
    }
    setUser(null);
    setProfile(null);
    setLoading(false);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        activeOng,
        loading,
        authError,
        isPasswordRecovery,
        setIsPasswordRecovery,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
