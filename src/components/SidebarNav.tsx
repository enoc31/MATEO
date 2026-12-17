import React, { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { NativeNavLink } from './NativeNavLink';
import { ChevronLeft, ChevronRight, Compass, LayoutGrid, LogOut } from 'lucide-react';
import { getMenuIcon, type ResolvedNavigationModule } from './menuConfig';
import { useRoleLabels } from '../context/roleLabels';
import './SidebarNav.css';

export interface SidebarNavProps {
  nativeLinks?: boolean;
  visibleModules: ResolvedNavigationModule[];
  activeModuleId?: string;
  isPinned: boolean;
  onTogglePin: () => void;
  isMobileMenuOpen: boolean;
  onCloseMobileMenu: () => void;
  userName: string;
  userRole: string;
  orgName?: string;
  orgLogoUrl?: string | null;
  onNavigateHome: () => void;
  onOpenGuide: () => void;
  onLogout: () => void;
}

export const SidebarNav: React.FC<SidebarNavProps> = ({
  nativeLinks = false,
  visibleModules,
  activeModuleId,
  isPinned,
  onTogglePin,
  isMobileMenuOpen,
  onCloseMobileMenu,
  userName,
  userRole,
  orgName,
  orgLogoUrl,
  onNavigateHome,
  onOpenGuide,
  onLogout,
}) => {
  const { labelFor } = useRoleLabels();
  const NavigationLink = nativeLinks ? NativeNavLink : Link;

  const { principalModules, operationModules, managementModules } = useMemo(
    () => ({
      principalModules: visibleModules.filter((mod) => mod.section === 'principal'),
      operationModules: visibleModules.filter((mod) => mod.section === 'operacion'),
      managementModules: visibleModules.filter((mod) => mod.section === 'gestion'),
    }),
    [visibleModules],
  );

  const initials = (userName || 'M')
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('');

  const renderModuleItem = (mod: ResolvedNavigationModule) => {
    const isActive = mod.id === activeModuleId;
    return (
      <li key={mod.id} className="sn-item-wrap">
        {mod.isDisabled || !mod.defaultTo ? (
          <span
            className="sn-link sn-link--disabled"
            aria-disabled="true"
            title={`${mod.label} (Próximamente)`}
          >
            <span className="sn-item-icon">{getMenuIcon(mod.iconName)}</span>
            <span className="sn-item-label">{mod.label}</span>
          </span>
        ) : (
          <NavigationLink
            to={mod.defaultTo}
            className={`sn-link ${isActive ? 'active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            onClick={onCloseMobileMenu}
            title={mod.label}
          >
            <span className="sn-item-icon">{getMenuIcon(mod.iconName)}</span>
            <span className="sn-item-label">{mod.label}</span>
          </NavigationLink>
        )}
      </li>
    );
  };

  return (
    <aside
      id="mobile-sidebar-drawer"
      aria-label="Menú principal de navegación"
      aria-hidden={!isMobileMenuOpen && typeof window !== 'undefined' && window.innerWidth < 769}
      className={`sn-sidebar ${isPinned ? 'sn-sidebar--expanded' : ''} ${
        isMobileMenuOpen ? 'sn-sidebar--mobile-open' : ''
      }`}
    >
      {/* Botón circular de colapso/expansión en escritorio */}
      <button
        type="button"
        className="sn-collapse-btn"
        onClick={onTogglePin}
        aria-label={isPinned ? 'Contraer barra lateral' : 'Expandir barra lateral'}
        title={isPinned ? 'Contraer menú' : 'Expandir menú'}
      >
        {isPinned ? <ChevronLeft size={14} /> : <ChevronRight size={14} />}
      </button>

      {/* Cabecera de Perfil / Organización */}
      <div className="sn-header">
        <button
          type="button"
          className="sn-avatar-btn"
          onClick={() => {
            onCloseMobileMenu();
            onNavigateHome();
          }}
          title="Ir al Panel de Aplicaciones"
          aria-label="Ir al Panel de Aplicaciones"
        >
          {orgLogoUrl ? <img src={orgLogoUrl} alt={orgName || 'MATEO'} /> : initials}
        </button>

        <div className="sn-user-meta">
          <div className="sn-user-role">{labelFor(userRole)}</div>
          <div className="sn-user-name" title={userName}>
            {userName}
          </div>
        </div>

        <button
          type="button"
          className="sn-mobile-close"
          onClick={onCloseMobileMenu}
          aria-label="Cerrar menú de navegación"
        >
          ×
        </button>
      </div>

      {/* Navegación por módulos principales */}
      <nav className="sn-scroll">
        <div>
          <div className="sn-section-label">Principal</div>
          <ul className="sn-list">
            <li className="sn-item-wrap">
              <button
                type="button"
                className="sn-link"
                onClick={() => {
                  onCloseMobileMenu();
                  onNavigateHome();
                }}
                title="Panel de Aplicaciones"
              >
                <span className="sn-item-icon">
                  <LayoutGrid size={18} strokeWidth={1.8} />
                </span>
                <span className="sn-item-label">Panel de Apps</span>
              </button>
            </li>
            {principalModules.map(renderModuleItem)}
          </ul>
        </div>

        {operationModules.length > 0 && (
          <div>
            <div className="sn-section-label">Finanzas y Operación</div>
            <ul className="sn-list">{operationModules.map(renderModuleItem)}</ul>
          </div>
        )}

        {managementModules.length > 0 && (
          <div>
            <div className="sn-section-label">Comunidad y Gestión</div>
            <ul className="sn-list">{managementModules.map(renderModuleItem)}</ul>
          </div>
        )}
      </nav>

      {/* Pie del Sidebar: Tarjeta CTA rápida + Cerrar Sesión */}
      <div className="sn-footer">
        <div className="sn-cta-card">
          <div className="sn-cta-card-copy">
            <div className="sn-cta-title">Ruta Guiada</div>
            <div className="sn-cta-desc">
              {orgName ? `Configura y audita ${orgName}` : 'Paso a paso para tu organización'}
            </div>
          </div>
          <button
            type="button"
            className="sn-cta-btn"
            onClick={() => {
              onCloseMobileMenu();
              onOpenGuide();
            }}
            title="Abrir Ruta Guiada"
          >
            <Compass size={16} />
            <span className="sn-item-label" style={{ flex: 'none' }}>
              Abrir Guía
            </span>
          </button>
        </div>

        <button
          type="button"
          className="sn-logout-btn"
          onClick={() => {
            onCloseMobileMenu();
            onLogout();
          }}
          title="Cerrar Sesión"
        >
          <span className="sn-item-icon">
            <LogOut size={18} strokeWidth={1.8} />
          </span>
          <span className="sn-item-label">Cerrar Sesión</span>
        </button>
      </div>
    </aside>
  );
};
