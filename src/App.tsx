import React, { useState, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, Link, useLocation } from 'react-router-dom';
import { Hourglass, Megaphone, Radio, RefreshCw, ShieldAlert } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RoleLabelsProvider } from './context/RoleLabelsContext';
import { NotificationProvider } from './components/NotificationProvider';
import { Login } from './features/auth/Login';
import { ForgotPassword } from './features/auth/ForgotPassword';
import { UpdatePassword } from './features/auth/UpdatePassword';
import { Layout } from './components/Layout';
import { SaasLayout } from './components/SaasLayout';
import { AppsDashboard } from './components/AppsDashboard';
import { Suspense, lazy } from 'react';
import { LandingPage } from './features/landing/LandingPage';
import { supabase } from './supabaseClient';
import { isSimulationMode } from './services/api';
import { SkeletonPageLoader } from './components/SkeletonPageLoader';
import { ADMIN_ROLES, hasAnyRole, hasRole } from './utils/rolePermissions';

// Lazy loaded features
const Dashboard = lazy(() =>
  import('./features/dashboard/Dashboard').then((module) => ({ default: module.Dashboard })),
);
const Reconciliation = lazy(() =>
  import('./features/reconciliation/Reconciliation').then((module) => ({
    default: module.Reconciliation,
  })),
);
const Audit = lazy(() =>
  import('./features/audit/Audit').then((module) => ({ default: module.Audit })),
);
const AuditDetail = lazy(() =>
  import('./features/audit/AuditDetail').then((module) => ({ default: module.AuditDetail })),
);
const BudgetsAndReports = lazy(() =>
  import('./features/budgets/BudgetsAndReports').then((module) => ({
    default: module.BudgetsAndReports,
  })),
);
const BudgetWizard = lazy(() =>
  import('./features/budgets/BudgetWizard').then((module) => ({ default: module.BudgetWizard })),
);
const MobileEntry = lazy(() =>
  import('./features/mobile-entry/MobileEntry').then((module) => ({ default: module.MobileEntry })),
);
const UserManagement = lazy(() =>
  import('./features/users/UserManagement').then((module) => ({ default: module.UserManagement })),
);
const RequisitionsManager = lazy(() =>
  import('./features/requisitions/RequisitionsManager').then((module) => ({
    default: module.RequisitionsManager,
  })),
);
const IncomesManager = lazy(() =>
  import('./features/incomes/IncomesManager').then((module) => ({
    default: module.IncomesManager,
  })),
);
const IncomeRegistrationForm = lazy(() =>
  import('./features/incomes/IncomeRegistrationForm').then((module) => ({
    default: module.IncomeRegistrationForm,
  })),
);
const InternalBankIncomePage = lazy(() =>
  import('./features/finance/InternalIncomePage').then((module) => ({
    default: module.InternalBankIncomePage,
  })),
);
const InternalIncomePage = lazy(() =>
  import('./features/finance/InternalIncomePage').then((module) => ({
    default: module.InternalIncomePage,
  })),
);
const ImportBankStatement = lazy(() =>
  import('./features/incomes/ImportBankStatement').then((module) => ({
    default: module.ImportBankStatement,
  })),
);
const TasasManager = lazy(() =>
  import('./features/tasas/TasasManager').then((module) => ({ default: module.TasasManager })),
);
const CustomCatalogManager = lazy(() =>
  import('./features/budgets/CustomCatalogManager').then((module) => ({
    default: module.CustomCatalogManager,
  })),
);
const AccountingHub = lazy(() =>
  import('./features/accounting/AccountingHub').then((module) => ({
    default: module.AccountingHub,
  })),
);
const ProjectPartidasConfig = lazy(() =>
  import('./features/budgets/ProjectPartidasConfig').then((module) => ({
    default: module.ProjectPartidasConfig,
  })),
);
const CreateProjectPage = lazy(() =>
  import('./features/budgets/CreateProjectPage').then((module) => ({
    default: module.CreateProjectPage,
  })),
);
const BeneficiaryRegistry = lazy(() =>
  import('./features/beneficiaries/BeneficiaryRegistry').then((module) => ({
    default: module.BeneficiaryRegistry,
  })),
);
const JornadasManager = lazy(() =>
  import('./features/beneficiaries/JornadasManager').then((module) => ({
    default: module.JornadasManager,
  })),
);
const CreateOngWizard = lazy(() =>
  import('./features/auth/CreateOngWizard').then((module) => ({
    default: module.CreateOngWizard,
  })),
);
const EmailUnverified = lazy(() =>
  import('./features/auth/EmailUnverified').then((module) => ({
    default: module.EmailUnverified,
  })),
);
const AcceptInvitation = lazy(() =>
  import('./features/auth/AcceptInvitation').then((module) => ({
    default: module.AcceptInvitation,
  })),
);
const OrganizationProfile = lazy(() =>
  import('./features/organization/OrganizationProfile').then((module) => ({
    default: module.OrganizationProfile,
  })),
);
const FinanceHub = lazy(() =>
  import('./features/finance/FinanceHub').then((module) => ({
    default: module.FinanceHub,
  })),
);
const ExpensesHub = lazy(() =>
  import('./features/expenses/ExpensesHub').then((module) => ({
    default: module.ExpensesHub,
  })),
);
const EkklesiaRegisterExpensePage = lazy(() =>
  import('./features/expenses/EkklesiaRegisterExpensePage').then((module) => ({
    default: module.EkklesiaRegisterExpensePage,
  })),
);
const EkklesiaExpensesConfigPage = lazy(() =>
  import('./features/expenses/EkklesiaExpensesConfigPage').then((module) => ({
    default: module.EkklesiaExpensesConfigPage,
  })),
);
const IngresosGastosDashboardPage = lazy(() =>
  import('./features/expenses/IngresosGastosDashboardPage').then((module) => ({
    default: module.IngresosGastosDashboardPage,
  })),
);
const TesoreriaDashboardPage = lazy(() =>
  import('./features/treasury/TesoreriaDashboardPage').then((module) => ({
    default: module.TesoreriaDashboardPage,
  })),
);
const PagosPendientesPage = lazy(() =>
  import('./features/treasury/PagosPendientesPage').then((module) => ({
    default: module.PagosPendientesPage,
  })),
);
const AnticiposPage = lazy(() =>
  import('./features/treasury/AnticiposPage').then((module) => ({
    default: module.AnticiposPage,
  })),
);
const EkklesiaBudgetsPage = lazy(() =>
  import('./features/budgets/EkklesiaBudgetsPage').then((module) => ({
    default: module.EkklesiaBudgetsPage,
  })),
);
const CuentasPagoPage = lazy(() =>
  import('./features/treasury/CuentasPagoPage').then((module) => ({
    default: module.CuentasPagoPage,
  })),
);
const PublicContributionForm = lazy(() =>
  import('./features/finance/PublicContributionForm').then((module) => ({
    default: module.PublicContributionForm,
  })),
);

// SaaS lazy loaded features
const SaasLogin = lazy(() =>
  import('./features/saas/SaasLogin').then((module) => ({ default: module.SaasLogin })),
);
const SaasDashboard = lazy(() =>
  import('./features/saas/SaasDashboard').then((module) => ({ default: module.SaasDashboard })),
);
const SaasOngs = lazy(() =>
  import('./features/saas/SaasOngs').then((module) => ({ default: module.SaasOngs })),
);
const SaasUsers = lazy(() =>
  import('./features/saas/SaasUsers').then((module) => ({ default: module.SaasUsers })),
);

const MainAppContent: React.FC = () => {
  const { profile, activeOng, user, loading, logout, refreshProfile } = useAuth();

  if (loading) {
    return (
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          minHeight: '100vh',
          backgroundColor: '#f4f5f7',
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <img
            src="/mateo_logo.png"
            alt="Logo MATEO"
            style={{
              height: '60px',
              width: '60px',
              objectFit: 'contain',
              marginBottom: '1rem',
              borderRadius: '12px',
            }}
          />
          <div
            style={{
              fontSize: '1rem',
              fontWeight: 600,
              color: 'var(--primary)',
              marginTop: '1rem',
            }}
          >
            Verificando Credenciales...
          </div>
        </div>
      </div>
    );
  }

  // Si no hay sesión válida, se manejará con PrivateRoute en lugar de redirigir aquí.

  // Si el usuario está registrado en Supabase pero no ha verificado su correo electrónico
  const isEmailVerified =
    isSimulationMode || !user || !!user.email_confirmed_at || !!user.confirmed_at;
  if (user && !isEmailVerified) {
    return <EmailUnverified email={user.email} logout={logout} />;
  }

  if (!profile) return null; // Satisfy TypeScript since PrivateRoute already guards this

  // Redirect Super Admins accessing regular App workspace to the SaaS dashboard
  if (hasRole(profile, 'super_admin')) {
    return <Navigate to="/saas-admin/dashboard" replace />;
  }

  // Si está logueado pero no ha sido aprobado por un administrador
  if (profile.aprobado === false && !hasAnyRole(profile, ADMIN_ROLES)) {
    return <PendingApproval logout={logout} refreshProfile={refreshProfile} userId={user?.id} />;
  }

  // Función de ayuda para proteger rutas basadas en roles
  const ProtectedRoute = ({
    element,
    allowedRoles,
  }: {
    element: React.ReactNode;
    allowedRoles: string[];
  }) => {
    if (hasAnyRole(profile, allowedRoles)) {
      return <>{element}</>;
    }
    return <AccessDenied />;
  };

  const OngOnlyRoute = ({ element }: { element: React.ReactNode }) => {
    if (activeOng?.tipo_organizacion === 'ekklesia') {
      return (
        <div
          className="card text-center"
          style={{ textAlign: 'center', padding: '3rem', marginTop: '2rem' }}
        >
          <ShieldAlert size={48} color="#d97706" strokeWidth={1.5} />
          <h3 style={{ color: 'var(--primary)', marginTop: '1rem', fontWeight: 700 }}>
            Módulo no disponible para Mateo Ekklesia
          </h3>
          <p style={{ opacity: 0.85, fontSize: '0.92rem', marginTop: '0.5rem' }}>
            Esta sección pertenece al flujo legado de ONG y está deshabilitada para organizaciones
            tipo Ekklesia.
          </p>
          <div style={{ marginTop: '1.25rem' }}>
            <Link to="/app/ingresos-gastos" className="btn btn-primary">
              Ir a Ingresos y Gastos
            </Link>
          </div>
        </div>
      );
    }
    return <>{element}</>;
  };

  const renderContentWithSuspense = () => (
    <Suspense fallback={<SkeletonPageLoader />}>
      <Routes>
        {/* Default route based on role */}
        <Route path="/" element={<AppsDashboard />} />

        {/* Main features */}
        <Route
          path="dashboard"
          element={
            <OngOnlyRoute
              element={
                <ProtectedRoute
                  allowedRoles={[
                    'administrador',
                    'admin_iglesia',
                    'tesorero',
                    'pastor',
                    'auditor_iglesia',
                    'auditor',
                    'director',
                    'donante',
                  ]}
                  element={<Dashboard />}
                />
              }
            />
          }
        />
        <Route
          path="reconciliation"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia']}
              element={<Reconciliation />}
            />
          }
        />
        <Route
          path="audit"
          element={
            <OngOnlyRoute
              element={
                <ProtectedRoute
                  allowedRoles={[
                    'administrador',
                    'admin_iglesia',
                    'tesorero',
                    'auditor_iglesia',
                    'auditor',
                  ]}
                  element={<Audit />}
                />
              }
            />
          }
        />
        <Route
          path="budgets"
          element={
            <OngOnlyRoute
              element={
                <ProtectedRoute
                  allowedRoles={[
                    'administrador',
                    'admin_iglesia',
                    'tesorero',
                    'pastor',
                    'auditor_iglesia',
                    'auditor',
                    'director',
                  ]}
                  element={<BudgetsAndReports />}
                />
              }
            />
          }
        />
        <Route
          path="field-entry"
          element={
            <OngOnlyRoute
              element={
                <ProtectedRoute
                  allowedRoles={[
                    'administrador',
                    'admin_iglesia',
                    'tesorero',
                    'pastor',
                    'lider_ministerio',
                    'coordinador',
                    'director',
                  ]}
                  element={<MobileEntry />}
                />
              }
            />
          }
        />
        <Route
          path="miembros"
          element={
            <ProtectedRoute
              allowedRoles={[
                'administrador',
                'admin_iglesia',
                'tesorero',
                'pastor',
                'secretario',
                'director',
                'auxiliar_campo',
                'coordinador',
              ]}
              element={<BeneficiaryRegistry />}
            />
          }
        />
        <Route path="beneficiaries" element={<Navigate to="/app/miembros" replace />} />
        <Route
          path="jornadas"
          element={
            <OngOnlyRoute
              element={
                <ProtectedRoute
                  allowedRoles={[
                    'administrador',
                    'admin_iglesia',
                    'pastor',
                    'director',
                    'coordinador',
                  ]}
                  element={<JornadasManager />}
                />
              }
            />
          }
        />
        <Route
          path="requisitions"
          element={
            <OngOnlyRoute
              element={
                <ProtectedRoute
                  allowedRoles={[
                    'administrador',
                    'admin_iglesia',
                    'tesorero',
                    'pastor',
                    'lider_ministerio',
                    'coordinador',
                    'director',
                  ]}
                  element={<RequisitionsManager />}
                />
              }
            />
          }
        />
        <Route
          path="users"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia']}
              element={<UserManagement />}
            />
          }
        />
        <Route
          path="incomes"
          element={
            <OngOnlyRoute
              element={
                <ProtectedRoute
                  allowedRoles={[
                    'administrador',
                    'admin_iglesia',
                    'tesorero',
                    'pastor',
                    'auditor_iglesia',
                    'director',
                    'auditor',
                  ]}
                  element={<IncomesManager />}
                />
              }
            />
          }
        />
        <Route
          path="tasas"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'tesorero', 'director']}
              element={<TasasManager />}
            />
          }
        />
        <Route
          path="catalog"
          element={
            <OngOnlyRoute
              element={
                <ProtectedRoute
                  allowedRoles={['administrador', 'admin_iglesia', 'director']}
                  element={<CustomCatalogManager />}
                />
              }
            />
          }
        />
        <Route
          path="project-partidas/:projectId"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'director']}
              element={<ProjectPartidasConfig />}
            />
          }
        />
        <Route
          path="create-project"
          element={
            <OngOnlyRoute
              element={
                <ProtectedRoute
                  allowedRoles={['administrador', 'admin_iglesia', 'director']}
                  element={<CreateProjectPage />}
                />
              }
            />
          }
        />
        <Route
          path="organization"
          element={
            <ProtectedRoute
              allowedRoles={[
                'administrador',
                'admin_iglesia',
                'tesorero',
                'pastor',
                'lider_ministerio',
                'auditor_iglesia',
                'secretario',
                'director',
                'coordinador',
                'auditor',
                'donante',
                'auxiliar_campo',
              ]}
              element={<OrganizationProfile />}
            />
          }
        />

        {/* Módulos agrupadores y módulos planteados de Mateo Ekklesia */}
        <Route
          path="finance"
          element={
            <ProtectedRoute
              allowedRoles={[
                'administrador',
                'admin_iglesia',
                'tesorero',
                'pastor',
                'auditor_iglesia',
                'director',
                'auditor',
              ]}
              element={<FinanceHub />}
            />
          }
        />
        <Route
          path="expenses"
          element={
            <ProtectedRoute
              allowedRoles={[
                'administrador',
                'admin_iglesia',
                'tesorero',
                'pastor',
                'auditor_iglesia',
                'lider_ministerio',
                'coordinador',
                'director',
                'auditor',
              ]}
              element={<ExpensesHub />}
            />
          }
        />
        <Route
          path="ingresos-gastos"
          element={
            <ProtectedRoute
              allowedRoles={[
                'administrador',
                'admin_iglesia',
                'tesorero',
                'pastor',
                'auditor_iglesia',
                'lider_ministerio',
                'director',
                'auditor',
              ]}
              element={<IngresosGastosDashboardPage />}
            />
          }
        />
        <Route
          path="registrar-gasto"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'tesorero', 'lider_ministerio']}
              element={<EkklesiaRegisterExpensePage />}
            />
          }
        />
        <Route
          path="configuracion-gastos"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'tesorero']}
              element={<EkklesiaExpensesConfigPage />}
            />
          }
        />
        <Route
          path="presupuestos"
          element={
            <ProtectedRoute
              allowedRoles={[
                'administrador',
                'admin_iglesia',
                'tesorero',
                'pastor',
                'auditor_iglesia',
                'auditor',
                'lider_ministerio',
              ]}
              element={<EkklesiaBudgetsPage />}
            />
          }
        />
        <Route
          path="tesoreria"
          element={
            <ProtectedRoute
              allowedRoles={[
                'administrador',
                'admin_iglesia',
                'tesorero',
                'pastor',
                'auditor_iglesia',
                'auditor',
                'director',
              ]}
              element={<TesoreriaDashboardPage />}
            />
          }
        />
        <Route
          path="pagos-pendientes"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia']}
              element={<PagosPendientesPage />}
            />
          }
        />
        <Route
          path="anticipos"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia']}
              element={<AnticiposPage />}
            />
          }
        />
        <Route
          path="cuentas-pago"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'tesorero', 'auditor_iglesia']}
              element={<CuentasPagoPage />}
            />
          }
        />
        <Route
          path="accounting"
          element={
            <ProtectedRoute
              allowedRoles={[
                'administrador',
                'admin_iglesia',
                'tesorero',
                'pastor',
                'auditor_iglesia',
                'auditor',
              ]}
              element={<AccountingHub />}
            />
          }
        />
        {/* Sub-screens that hide the layout or show over it */}
        <Route path="nuevo-ingreso" element={<IncomeRegistrationForm />} />
        <Route
          path="registrar-aporte"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'tesorero', 'director']}
              element={<InternalBankIncomePage />}
            />
          }
        />
        <Route
          path="arqueo-efectivo"
          element={
            <ProtectedRoute
              allowedRoles={['administrador', 'admin_iglesia', 'tesorero', 'director']}
              element={<InternalIncomePage />}
            />
          }
        />
        <Route path="importar-extracto" element={<ImportBankStatement />} />
        <Route path="audit-detail" element={<OngOnlyRoute element={<AuditDetail />} />} />
        <Route
          path="budget-wizard"
          element={
            <OngOnlyRoute
              element={
                <BudgetWizard
                  isOpen={true}
                  onClose={() => window.history.back()}
                  onSuccess={() => {
                    alert('Presupuesto guardado exitosamente.');
                    window.history.back();
                  }}
                />
              }
            />
          }
        />

        <Route path="*" element={<div>Página no encontrada</div>} />
      </Routes>
    </Suspense>
  );

  return <Layout>{renderContentWithSuspense()}</Layout>;
};

// Componente para Pantalla Intermedia: Pendiente de Aprobación
interface PendingApprovalProps {
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  userId?: string;
}

export const PendingApproval: React.FC<PendingApprovalProps> = ({
  logout,
  refreshProfile,
  userId,
}) => {
  const [checking, setChecking] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);

  useEffect(() => {
    if (!userId || isSimulationMode) return;

    setIsListening(true);
    // Escuchar actualizaciones de la tabla 'usuarios_perfiles' en tiempo real
    const channel = supabase
      .channel(`user-approval-${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'usuarios_perfiles',
          filter: `id=eq.${userId}`,
        },
        async (payload) => {
          if (payload.new && payload.new.aprobado === true) {
            setFeedback('¡Tu cuenta ha sido aprobada por el Administrador! Ingresando...');
            await refreshProfile();
          }
        },
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [userId, refreshProfile]);

  const handleCheckStatus = async () => {
    setChecking(true);
    setFeedback(null);
    try {
      // Simular una pequeña espera para dar feedback visual al usuario
      await new Promise((resolve) => setTimeout(resolve, 800));
      await refreshProfile();
      setFeedback('Tu cuenta aún está pendiente de aprobación por el Administrador.');
    } catch {
      setFeedback('Error al verificar el estado del usuario.');
    } finally {
      setChecking(false);
    }
  };

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        background: 'linear-gradient(135deg, #f4f5f7 0%, #e2e8f0 100%)',
        padding: '1rem',
      }}
    >
      <div
        className="card animate-fade-in-up"
        style={{
          maxWidth: '500px',
          width: '100%',
          padding: '3rem',
          textAlign: 'center',
          borderRadius: 'var(--radius-lg)',
          boxShadow: '0 20px 25px -5px rgba(0,0,0,0.1), 0 10px 10px -5px rgba(0,0,0,0.04)',
        }}
      >
        <div
          style={{
            marginBottom: '1rem',
            color: 'var(--primary)',
            display: 'flex',
            justifyContent: 'center',
          }}
        >
          <Hourglass size={72} strokeWidth={1.2} />
        </div>
        <h2
          style={{
            color: 'var(--primary)',
            fontFamily: 'var(--font-headings)',
            fontSize: '1.6rem',
            fontWeight: 700,
          }}
        >
          Registro Pendiente
        </h2>
        <p
          style={{
            fontSize: '0.95rem',
            color: 'var(--neutral-dark)',
            opacity: 0.9,
            marginTop: '1rem',
            lineHeight: '1.6',
          }}
        >
          Tu cuenta ha sido creada exitosamente. Para poder ingresar, un **Administrador** de tu
          Organización debe validar tu identidad, aprobar tu registro y asignarte un rol dentro de
          la plataforma.
        </p>

        {isListening && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
              marginTop: '1rem',
              fontSize: '0.82rem',
              color: 'var(--primary)',
              fontWeight: 600,
              backgroundColor: 'rgba(0, 143, 166, 0.08)',
              padding: '0.5rem 1rem',
              borderRadius: 'var(--radius-md)',
            }}
          >
            <Radio size={16} style={{ animation: 'pulse 2s infinite', color: '#10b981' }} />
            <span>Conectado en tiempo real. Serás redirigido automáticamente al ser aprobado.</span>
          </div>
        )}

        <div
          style={{
            marginTop: '1.5rem',
            backgroundColor: 'rgba(0, 143, 166, 0.06)',
            border: '1px solid rgba(0, 143, 166, 0.2)',
            borderRadius: 'var(--radius-sm)',
            padding: '1.2rem',
            fontSize: '0.82rem',
            textAlign: 'left',
            color: 'var(--neutral-dark)',
          }}
        >
          <strong style={{ color: 'var(--accent)', display: 'block', marginBottom: '0.4rem' }}>
            ¿Qué debes hacer ahora?
          </strong>
          <ul
            style={{
              paddingLeft: '1.2rem',
              margin: 0,
              opacity: 0.9,
              display: 'flex',
              flexDirection: 'column',
              gap: '0.3rem',
            }}
          >
            <li>Contacta al Administrador de tu Organización.</li>
            <li>Solicita la aprobación de tu correo institucional.</li>
            <li>
              El sistema se actualizará **automáticamente** cuando seas aprobado, o puedes pulsar el
              botón a continuación.
            </li>
          </ul>
        </div>

        {feedback && (
          <div
            style={{
              padding: '0.75rem',
              backgroundColor: 'rgba(255, 204, 0, 0.2)',
              borderRadius: 'var(--radius-md)',
              color: '#b47b00',
              fontWeight: 600,
              fontSize: '0.9rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '0.5rem',
              marginTop: '1.5rem',
            }}
          >
            <Megaphone size={18} /> {feedback}
          </div>
        )}

        <button
          onClick={handleCheckStatus}
          className="btn btn-primary"
          disabled={checking}
          style={{
            width: '100%',
            marginTop: '2rem',
            padding: '0.75rem',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.5rem',
          }}
        >
          {checking ? (
            <>
              <span
                style={{
                  width: '16px',
                  height: '16px',
                  border: '2px solid rgba(255,255,255,0.3)',
                  borderTopColor: '#ffffff',
                  borderRadius: '50%',
                  display: 'inline-block',
                  animation: 'spin 0.8s linear infinite',
                }}
              ></span>
              <span>Verificando...</span>
            </>
          ) : (
            <span
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '0.5rem',
              }}
            >
              <RefreshCw size={18} /> Verificar Estado de Acceso
            </span>
          )}
        </button>

        <button
          onClick={logout}
          className="btn btn-outline"
          style={{ width: '100%', marginTop: '0.75rem', padding: '0.75rem', fontWeight: 600 }}
        >
          Cerrar Sesión / Volver
        </button>
      </div>
    </div>
  );
};

// Componente para Control de Acceso / Rutas Protegidas
export const AccessDenied: React.FC = () => {
  return (
    <div
      className="card text-center"
      style={{ textAlign: 'center', padding: '3rem', marginTop: '2rem' }}
    >
      <ShieldAlert size={48} color="var(--danger)" strokeWidth={1.5} />
      <h3 style={{ color: 'var(--danger)', marginTop: '1rem', fontWeight: 700 }}>
        Acceso Denegado
      </h3>
      <p style={{ opacity: 0.8, fontSize: '0.9rem', marginTop: '0.5rem' }}>
        Su rol actual no cuenta con los permisos necesarios para visualizar esta sección.
      </p>
    </div>
  );
};

// Interceptor Global de Seguridad para Recuperación de Contraseña
const GlobalRecoveryInterceptor: React.FC = () => {
  const location = useLocation();

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const hash = window.location.hash || '';
    const search = window.location.search || '';
    const hasRecoveryToken = hash.includes('type=recovery') || search.includes('type=recovery');

    if (hasRecoveryToken && location.pathname !== '/update-password') {
      console.warn(
        '[Security Guard] Intercepted recovery token on path:',
        location.pathname,
        '-> Forcing immediate redirect to /update-password',
      );
      window.location.replace('/update-password' + hash + search);
    }
  }, [location]);

  return null;
};

// Wrappers para control de acceso
const PrivateRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile, loading, user, authError, logout, isPasswordRecovery } = useAuth();

  if (loading) return <div>Verificando...</div>;
  if (isPasswordRecovery) {
    return <Navigate to="/update-password" replace />;
  }
  if (!profile) {
    if (user) {
      return (
        <div style={{ textAlign: 'center', padding: '3rem', fontFamily: 'sans-serif' }}>
          <ShieldAlert size={64} color="red" />
          <h2 style={{ marginTop: '1rem', color: '#333' }}>Error de Perfil de Usuario</h2>
          <p style={{ color: '#666', maxWidth: '400px', margin: '1rem auto' }}>
            Tu cuenta se ha autenticado, pero tu perfil en la base de datos no pudo ser cargado o
            creado.
          </p>
          {authError && (
            <div
              style={{
                background: '#ffeeee',
                padding: '1rem',
                borderRadius: '8px',
                color: '#cc0000',
                margin: '1rem auto',
                maxWidth: '500px',
                fontSize: '0.85rem',
                wordBreak: 'break-all',
              }}
            >
              <strong>Detalle Técnico:</strong> {authError}
            </div>
          )}
          <button
            onClick={() => {
              logout();
              window.location.reload();
            }}
            style={{
              padding: '0.75rem 1.5rem',
              background: 'var(--primary)',
              color: 'white',
              border: 'none',
              borderRadius: '4px',
              cursor: 'pointer',
            }}
          >
            Volver al Inicio y Cerrar Sesión
          </button>
        </div>
      );
    }
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
};

const PublicRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile, loading, isPasswordRecovery } = useAuth();
  if (loading) return <div>Cargando...</div>;
  if (isPasswordRecovery) {
    return <Navigate to="/update-password" replace />;
  }
  if (profile) {
    if (hasRole(profile, 'super_admin')) {
      return <Navigate to="/saas-admin/dashboard" replace />;
    }
    return <Navigate to="/app" replace />;
  }
  return <>{children}</>;
};

const SaasPrivateRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile, loading, isPasswordRecovery } = useAuth();

  if (loading) return <div>Verificando...</div>;
  if (isPasswordRecovery) {
    return <Navigate to="/update-password" replace />;
  }
  if (!profile || !hasRole(profile, 'super_admin')) {
    return <Navigate to="/saas-admin" replace />;
  }
  return <>{children}</>;
};

const SaasPublicRoute: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { profile, loading, isPasswordRecovery } = useAuth();
  if (loading) return <div>Cargando...</div>;
  if (isPasswordRecovery) {
    return <Navigate to="/update-password" replace />;
  }
  if (profile) {
    if (hasRole(profile, 'super_admin')) {
      return <Navigate to="/saas-admin/dashboard" replace />;
    }
    return <Navigate to="/app" replace />;
  }
  return <>{children}</>;
};

const SaasMainAppContent: React.FC = () => {
  return (
    <SaasLayout>
      <Suspense fallback={<SkeletonPageLoader />}>
        <Routes>
          <Route path="/" element={<Navigate to="dashboard" replace />} />
          <Route path="dashboard" element={<SaasDashboard />} />
          <Route path="ongs" element={<SaasOngs />} />
          <Route path="users" element={<SaasUsers />} />
          <Route path="*" element={<Navigate to="dashboard" replace />} />
        </Routes>
      </Suspense>
    </SaasLayout>
  );
};

// Envolver la App en el AuthProvider y NotificationProvider
function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <GlobalRecoveryInterceptor />
        <RoleLabelsProvider>
          <NotificationProvider>
            <Routes>
              <Route
                path="/"
                element={
                  <PublicRoute>
                    <LandingPage />
                  </PublicRoute>
                }
              />
              <Route
                path="/login"
                element={
                  <PublicRoute>
                    <Login />
                  </PublicRoute>
                }
              />
              <Route
                path="/forgot-password"
                element={
                  <PublicRoute>
                    <ForgotPassword />
                  </PublicRoute>
                }
              />
              <Route
                path="/registro-ong"
                element={
                  <PublicRoute>
                    <Suspense
                      fallback={
                        <div style={{ textAlign: 'center', padding: '3rem' }}>
                          Cargando Registro...
                        </div>
                      }
                    >
                      <CreateOngWizard />
                    </Suspense>
                  </PublicRoute>
                }
              />
              <Route path="/register" element={<Navigate to="/registro-ong" replace />} />
              <Route path="/wizard" element={<Navigate to="/registro-ong" replace />} />
              <Route
                path="/aceptar-invitacion"
                element={
                  <PublicRoute>
                    <Suspense
                      fallback={
                        <div style={{ textAlign: 'center', padding: '3rem' }}>
                          Cargando Invitación...
                        </div>
                      }
                    >
                      <AcceptInvitation />
                    </Suspense>
                  </PublicRoute>
                }
              />
              <Route path="/update-password" element={<UpdatePassword />} />
              <Route
                path="/aportar/:ongId"
                element={
                  <Suspense
                    fallback={
                      <div style={{ textAlign: 'center', padding: '3rem' }}>
                        Cargando Portal de Aportes...
                      </div>
                    }
                  >
                    <PublicContributionForm />
                  </Suspense>
                }
              />
              <Route
                path="/registro"
                element={
                  <div style={{ backgroundColor: '#f4f5f7', minHeight: '100vh', padding: '1rem' }}>
                    <div style={{ textAlign: 'center', marginBottom: '1rem' }}>
                      <img
                        src="/mateo_logo.png"
                        alt="Logo MATEO"
                        style={{
                          height: '50px',
                          width: '50px',
                          objectFit: 'contain',
                          borderRadius: '10px',
                        }}
                      />
                    </div>
                    <Suspense
                      fallback={
                        <div style={{ textAlign: 'center', padding: '2rem' }}>
                          Cargando Módulo...
                        </div>
                      }
                    >
                      <BeneficiaryRegistry />
                    </Suspense>
                  </div>
                }
              />
              {/* SaaS Admin Portal */}
              <Route
                path="/saas-admin"
                element={
                  <SaasPublicRoute>
                    <SaasLogin />
                  </SaasPublicRoute>
                }
              />
              <Route
                path="/saas-admin/*"
                element={
                  <SaasPrivateRoute>
                    <SaasMainAppContent />
                  </SaasPrivateRoute>
                }
              />
              {/* Rutas Privadas */}
              <Route
                path="/app/*"
                element={
                  <PrivateRoute>
                    <MainAppContent />
                  </PrivateRoute>
                }
              />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </NotificationProvider>
        </RoleLabelsProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}

export default App;
