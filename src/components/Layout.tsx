import React, { useState, useCallback } from 'react';
import { LogOut, Menu, Lightbulb, LayoutGrid, Building, Compass, RefreshCw } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useRoleLabels } from '../context/roleLabels';
import { api, isSimulationMode } from '../services/api';
import { InternalControlModal } from './InternalControlModal';
import { ChurchImplementationGuideModalContent } from '../features/auth/ChurchImplementationGuideModal';
import { getCaracasDateParts } from '../utils/formatters';
import { checkAndSyncBCVRate, forceSyncBCVRate } from '../utils/bcvSync';
import { hasRole } from '../utils/rolePermissions';
import { useLocation, NavLink, useNavigate } from 'react-router-dom';
import { getMenuIcon, getVisibleNavigationModules, resolveActiveModule } from './menuConfig';
import { SidebarNav } from './SidebarNav';
import { ModuleSubNav } from './ModuleSubNav';
import { NativeNavLink } from './NativeNavLink';

interface LayoutProps {
  children: React.ReactNode;
}

export const Layout: React.FC<LayoutProps> = ({ children }) => {
  const location = useLocation();
  const navigate = useNavigate();
  return (
    <LayoutContent pathname={location.pathname} navigate={navigate}>
      {children}
    </LayoutContent>
  );
};

export const LayoutContent: React.FC<
  LayoutProps & { pathname: string; navigate: (path: string) => void; nativeLinks?: boolean }
> = ({ children, pathname, navigate, nativeLinks = false }) => {
  const NavigationLink = nativeLinks ? NativeNavLink : NavLink;
  const { profile, logout, activeOng } = useAuth();
  const { labelFor } = useRoleLabels();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isPinned, setIsPinned] = useState(window.innerWidth >= 1024);
  const [isCosoModalOpen, setIsCosoModalOpen] = useState(false);
  const [isGuideModalOpen, setIsGuideModalOpen] = useState(false);
  const getInitialBCVRate = () => {
    const { dateString } = getCaracasDateParts();
    if (dateString >= '2026-09-22') {
      return { tasa: 852.4168, fecha: '2026-09-22' };
    }
    return { tasa: 849.564, fecha: '2026-09-21' };
  };

  const [initialBCV] = useState(getInitialBCVRate);
  const [currentRate, setCurrentRate] = useState<number>(initialBCV.tasa);
  const [rateDate, setRateDate] = useState<string>(initialBCV.fecha);
  const [isSyncingRate, setIsSyncingRate] = useState(false);
  const currentPath = pathname.split('/')[2] || 'dashboard';

  const isHome = pathname === '/app' || pathname === '/app/';

  // Accesibilidad: Bloqueo de scroll de fondo y soporte para tecla Escape en el drawer móvil
  React.useEffect(() => {
    if (!isMobileMenuOpen) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMobileMenuOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = originalOverflow;
    };
  }, [isMobileMenuOpen]);

  // Revisar si el usuario ya vio el modal COSO
  React.useEffect(() => {
    if (profile && profile.id) {
      const hasSeen = localStorage.getItem(`has_seen_coso_${profile.id}`);
      if (!hasSeen) {
        setIsCosoModalOpen(true);
      }
    }

    // Obtener la tasa vigente. El widget ya es visible con el valor inicial.
    const fetchRate = async () => {
      try {
        // Sincronizar en segundo plano sin bloquear la UI
        checkAndSyncBCVRate().catch(() => {});

        const { dateString } = getCaracasDateParts();

        // 1. Tasa exacta del día o la más reciente <= hoy
        let tasaSeleccionada = await api.getTasaByDate(dateString);

        // 2. Si no hay exacta, tomar la más reciente disponible <= hoy
        if (
          !tasaSeleccionada ||
          typeof tasaSeleccionada.tasa !== 'number' ||
          tasaSeleccionada.tasa <= 1
        ) {
          const todas = await api.getTasasBCV();
          const validas = (todas || []).filter((t) => t.fecha <= dateString);
          if (validas.length > 0) tasaSeleccionada = validas[0];
          else if (todas && todas.length > 0) tasaSeleccionada = todas[0];
        }

        // 3. Actualizar solo si obtuvimos un valor real válido
        if (
          tasaSeleccionada &&
          typeof tasaSeleccionada.tasa === 'number' &&
          tasaSeleccionada.tasa > 1
        ) {
          setCurrentRate(tasaSeleccionada.tasa);
          setRateDate(tasaSeleccionada.fecha);
        }
      } catch (error) {
        console.error('Error al obtener la tasa vigente:', error);
      }
    };
    fetchRate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile?.id]);

  // Permite refrescar la tasa manualmente desde el header
  const handleRefreshRate = useCallback(async () => {
    setIsSyncingRate(true);
    try {
      const newRate = await forceSyncBCVRate();
      const { dateString } = getCaracasDateParts();
      const tasaHoy = await api.getTasaByDate(dateString);
      if (tasaHoy && tasaHoy.tasa > 1) {
        setCurrentRate(tasaHoy.tasa);
        setRateDate(tasaHoy.fecha);
      } else if (newRate && newRate > 1) {
        setCurrentRate(newRate);
        const allRates = await api.getTasasBCV();
        if (allRates && allRates.length > 0) setRateDate(allRates[0].fecha);
      }
    } catch (err) {
      console.error('Error refrescando tasa BCV desde el header:', err);
    } finally {
      setIsSyncingRate(false);
    }
  }, []);

  if (!profile) return null;

  if (isHome) {
    return <>{children}</>;
  }

  const roleNames = profile.roles.map((r) => labelFor(r)).join(' · ');

  const handleCloseCosoModal = () => {
    if (profile && profile.id) {
      localStorage.setItem(`has_seen_coso_${profile.id}`, 'true');
    }
    setIsCosoModalOpen(false);
  };

  const visibleModules = getVisibleNavigationModules(activeOng?.tipo_organizacion, profile.roles);
  const activeModule = resolveActiveModule(visibleModules, currentPath);

  const handleResetSimulation = () => {
    if (
      window.confirm(
        '¿Está seguro de reiniciar los datos simulados? Se borrarán todos los egresos y conciliaciones guardados en este navegador.',
      )
    ) {
      localStorage.clear();
      window.location.reload();
    }
  };

  return (
    <div className={`app-container ${isPinned ? 'sidebar-pinned' : ''}`}>
      {/* Banner de Simulación */}
      {isSimulationMode && (
        <div
          style={{
            backgroundColor: '#008fa6',
            color: '#ffffff',
            padding: '0.4rem 1rem',
            fontSize: '0.75rem',
            fontWeight: 600,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '1rem',
            boxShadow: 'inset 0 -2px 5px rgba(0,0,0,0.1)',
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            <span style={{ display: 'flex', alignItems: 'center' }}>
              <Lightbulb size={16} strokeWidth={2} style={{ marginRight: '6px' }} />{' '}
              <strong>Modo Demostración Activo:</strong> Los datos se almacenan de manera local y
              segura en este navegador.
            </span>
          </div>
          <div style={{ display: 'flex', gap: '1rem' }}>
            <button
              onClick={handleResetSimulation}
              style={{
                background: 'rgba(255,255,255,0.2)',
                border: 'none',
                color: '#ffffff',
                padding: '0.2rem 0.6rem',
                borderRadius: '4px',
                cursor: 'pointer',
                fontSize: '0.7rem',
                fontWeight: 700,
                transition: 'background 0.2s',
              }}
              onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.3)')}
              onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.2)')}
            >
              Reiniciar Simulación
            </button>
          </div>
        </div>
      )}

      {/* Header Corporativo */}
      <header className="header-bar">
        <div className="header-logo-container">
          <button
            className="hamburger-btn"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label="Abrir menú de navegación"
            aria-expanded={isMobileMenuOpen}
            aria-controls="mobile-sidebar-drawer"
          >
            <Menu size={24} />
          </button>
          <button
            onClick={() => navigate('/app')}
            style={{
              background: 'none',
              border: 'none',
              cursor: 'pointer',
              color: 'var(--primary, #714B67)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '6px',
              marginRight: '8px',
              borderRadius: '6px',
              transition: 'background 0.2s',
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(0,0,0,0.05)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'none')}
            title="Panel de Aplicaciones"
          >
            <LayoutGrid size={22} strokeWidth={1.5} />
          </button>
          <img
            src={activeOng?.logo_url || '/mateo_logo.png'}
            alt={activeOng?.nombre || 'MATEO'}
            className="header-logo"
            style={{ cursor: 'pointer' }}
            onClick={() => navigate('/app')}
            title="Volver al Panel"
          />
          <div
            className="header-title-wrap"
            style={{ cursor: 'pointer' }}
            onClick={() => navigate('/app')}
            title="Volver al Panel"
          >
            <span className="header-title">{activeOng?.nombre || 'MATEO'}</span>
            <span className="header-subtitle">
              {activeOng?.tipo_organizacion === 'ekklesia'
                ? 'Gestión Eclesiástica'
                : 'Gestión Humanitaria'}
            </span>
          </div>
        </div>

        {/* Badge móvil para identificar ONG activa de manera prominente */}
        {activeOng && (
          <div
            className="header-ong-badge-mobile"
            onClick={() => navigate('/app/organization')}
            style={{ cursor: 'pointer' }}
            title={`Ver perfil de la organización: ${activeOng.nombre}`}
          >
            <Building size={13} style={{ flexShrink: 0 }} />
            <span>{activeOng.nombre}</span>
          </div>
        )}

        {/* Navegación de Escritorio */}
        <nav
          className="nav-menu-desktop"
          style={{ display: 'flex', alignItems: 'center', gap: '2rem' }}
        >
          <ul className="nav-menu">
            {visibleModules.map((mod) => (
              <li key={mod.id}>
                {mod.isDisabled || !mod.defaultTo ? (
                  <span
                    className="nav-link"
                    aria-disabled="true"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                      opacity: 0.35,
                      cursor: 'default',
                      pointerEvents: 'none',
                    }}
                  >
                    <span>{getMenuIcon(mod.iconName)}</span>
                    <span>{mod.label}</span>
                  </span>
                ) : (
                  <NavigationLink
                    to={mod.defaultTo}
                    className={`nav-link ${mod.id === activeModule?.id ? 'active' : ''}`}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '0.5rem',
                    }}
                    onClick={() => setIsMobileMenuOpen(false)} // Close menu on mobile
                  >
                    <span>{getMenuIcon(mod.iconName)}</span>
                    <span>{mod.label}</span>
                  </NavigationLink>
                )}
              </li>
            ))}
          </ul>

          {/* Información de Usuario y Logout */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.75rem',
              borderLeft: '1px solid var(--border-color)',
              paddingLeft: '1.25rem',
            }}
          >
            {/* Launcher de Ruta Guiada */}
            <button
              onClick={() => setIsGuideModalOpen(true)}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                backgroundColor: 'rgba(47, 90, 174, 0.08)',
                color: 'var(--primary)',
                border: '1px solid rgba(47, 90, 174, 0.2)',
                padding: '0.35rem 0.75rem',
                borderRadius: '8px',
                fontSize: '0.78rem',
                fontWeight: 700,
                cursor: 'pointer',
                transition: 'all 0.2s ease',
              }}
              title="Abrir la Ruta Guiada de Implementación Paso a Paso"
            >
              <Compass size={15} />
              <span>🚀 Ruta Guiada</span>
            </button>

            {/* Widget Tasa BCV — siempre visible, se actualiza en background */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
                marginRight: '0.5rem',
                paddingRight: '0.75rem',
                borderRight: '1px solid var(--border-color)',
              }}
            >
              <div style={{ textAlign: 'right' }}>
                <div
                  style={{
                    fontSize: '0.6rem',
                    color: 'var(--neutral-dark)',
                    fontWeight: 600,
                    letterSpacing: '0.5px',
                  }}
                >
                  TASA BCV{rateDate && rateDate !== '...' ? ` · ${rateDate}` : ''}
                </div>
                <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#16a34a' }}>
                  {currentRate.toFixed(4)} Bs/$
                </div>
              </div>
              <button
                onClick={handleRefreshRate}
                disabled={isSyncingRate}
                title="Actualizar tasa BCV"
                style={{
                  background: 'none',
                  border: 'none',
                  cursor: isSyncingRate ? 'not-allowed' : 'pointer',
                  color: '#16a34a',
                  padding: '2px',
                  display: 'flex',
                  alignItems: 'center',
                  opacity: isSyncingRate ? 0.5 : 1,
                }}
              >
                <RefreshCw
                  size={12}
                  style={{ animation: isSyncingRate ? 'spin 1s linear infinite' : 'none' }}
                />
              </button>
            </div>
            <div style={{ textAlign: 'right' }}>
              <div style={{ fontWeight: 600, fontSize: '0.85rem' }}>{profile.nombre_completo}</div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'flex-end',
                  alignItems: 'center',
                  gap: '0.4rem',
                  marginTop: '0.2rem',
                }}
              >
                {activeOng && (
                  <span
                    onClick={() => navigate('/app/organization')}
                    style={{
                      fontSize: '0.68rem',
                      fontWeight: 700,
                      color: 'var(--primary)',
                      background: 'rgba(113, 75, 103, 0.08)',
                      padding: '0.12rem 0.5rem',
                      borderRadius: '4px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '0.25rem',
                      maxWidth: '180px',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      cursor: 'pointer',
                    }}
                    title={`Ver perfil de la organización: ${activeOng.nombre}`}
                  >
                    <Building size={11} style={{ flexShrink: 0 }} />
                    {activeOng.nombre}
                  </span>
                )}
                <span
                  className={`badge ${
                    hasRole(profile, 'administrador')
                      ? 'badge-danger'
                      : hasRole(profile, 'auditor')
                        ? 'badge-success'
                        : 'badge-info'
                  }`}
                  style={{ fontSize: '0.65rem', padding: '0.1rem 0.5rem' }}
                >
                  {roleNames.toUpperCase()}
                </span>
              </div>
            </div>

            <button
              onClick={logout}
              className="btn btn-outline"
              style={{
                padding: '0.4rem 0.8rem',
                fontSize: '0.8rem',
                borderColor: '#cbd5e1',
                color: 'var(--neutral-dark)',
                display: 'flex',
                alignItems: 'center',
                gap: '0.4rem',
              }}
            >
              <LogOut size={14} /> Salir
            </button>
          </div>
        </nav>
      </header>

      {/* Contenido Principal */}
      <main className="main-content">
        {/* User Info Bar (Desktop Only) */}
        <div
          className="desktop-user-bar"
          style={{
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: '1rem',
            marginBottom: '1.5rem',
            paddingBottom: '0.5rem',
            borderBottom: '1px solid var(--border-color)',
          }}
        >
          {/* Tasa BCV — visible en el bar de contenido principal (complementa al header) */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              marginRight: '0.5rem',
              paddingRight: '1rem',
              borderRight: '1px solid var(--border-color)',
            }}
          >
            <div style={{ textAlign: 'right' }}>
              <div
                style={{
                  fontSize: '0.6rem',
                  color: 'var(--neutral-dark)',
                  fontWeight: 600,
                  letterSpacing: '0.5px',
                }}
              >
                TASA BCV{rateDate && rateDate !== '...' ? ` · ${rateDate}` : ''}
              </div>
              <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#16a34a' }}>
                {currentRate.toFixed(4)} Bs/$
              </div>
            </div>
            <button
              onClick={handleRefreshRate}
              disabled={isSyncingRate}
              title="Actualizar tasa BCV"
              style={{
                background: 'none',
                border: 'none',
                cursor: isSyncingRate ? 'not-allowed' : 'pointer',
                color: '#16a34a',
                padding: '2px',
                display: 'flex',
                alignItems: 'center',
                opacity: isSyncingRate ? 0.5 : 1,
              }}
            >
              <RefreshCw
                size={12}
                style={{ animation: isSyncingRate ? 'spin 1s linear infinite' : 'none' }}
              />
            </button>
          </div>
          <div style={{ textAlign: 'right' }}>
            <div style={{ fontWeight: 600, fontSize: '0.9rem', color: 'var(--neutral-dark)' }}>
              {profile.nombre_completo}
            </div>
            <span
              className="badge badge-info"
              style={{
                fontSize: '0.65rem',
                padding: '0.1rem 0.5rem',
                marginTop: '2px',
                display: 'inline-block',
              }}
            >
              {roleNames.toUpperCase()}
            </span>
          </div>
        </div>

        {activeModule && (
          <ModuleSubNav module={activeModule} currentPath={currentPath} nativeLinks={nativeLinks} />
        )}

        {children}
      </main>

      {/* Sidebar Navigation (Figma Animated Light Sidebar) */}
      <div
        className={`sidebar-overlay ${isMobileMenuOpen ? 'open' : ''}`}
        onClick={() => setIsMobileMenuOpen(false)}
        aria-hidden="true"
      ></div>
      <SidebarNav
        nativeLinks={nativeLinks}
        visibleModules={visibleModules}
        activeModuleId={activeModule?.id}
        isPinned={isPinned}
        onTogglePin={() => setIsPinned((prev) => !prev)}
        isMobileMenuOpen={isMobileMenuOpen}
        onCloseMobileMenu={() => setIsMobileMenuOpen(false)}
        userName={profile.nombre_completo}
        userRole={roleNames}
        orgName={activeOng?.nombre}
        orgLogoUrl={activeOng?.logo_url}
        onNavigateHome={() => navigate('/app')}
        onOpenGuide={() => setIsGuideModalOpen(true)}
        onLogout={logout}
      />
      {/* Modal de Control Interno (COSO) */}
      <InternalControlModal isOpen={isCosoModalOpen} onClose={handleCloseCosoModal} />
      {/* Modal de Ruta Guiada de Implementación */}
      <ChurchImplementationGuideModalContent
        isOpen={isGuideModalOpen}
        onClose={() => setIsGuideModalOpen(false)}
        navigate={navigate}
      />
    </div>
  );
};
