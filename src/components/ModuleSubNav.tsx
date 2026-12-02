import React from 'react';
import { Link } from 'react-router-dom';
import { NativeNavLink } from './NativeNavLink';
import { getMenuIcon, isSubmoduleActive, type ResolvedNavigationModule } from './menuConfig';
import './ModuleSubNav.css';

export interface ModuleSubNavProps {
  module: ResolvedNavigationModule;
  currentPath: string;
  nativeLinks?: boolean;
}

/**
 * Barra horizontal de submódulos fija en la parte superior del área de contenido.
 * Se muestra cuando el módulo activo en la barra lateral contiene múltiples submódulos.
 */
export const ModuleSubNav: React.FC<ModuleSubNavProps> = ({
  module,
  currentPath,
  nativeLinks = false,
}) => {
  if (module.submodules.length < 2) {
    return null;
  }

  const NavigationLink = nativeLinks ? NativeNavLink : Link;

  return (
    <nav
      className="msn-bar"
      aria-label={`Submódulos de ${module.label}`}
      data-testid="module-subnav"
    >
      <div className="msn-module-badge" aria-hidden="true">
        <span className="msn-module-icon">{getMenuIcon(module.iconName, 16)}</span>
        <span className="msn-module-title">{module.label}</span>
      </div>

      <ul className="msn-tabs">
        {module.submodules.map((sub) => {
          const active = isSubmoduleActive(sub, currentPath);
          const icon = sub.iconName ? getMenuIcon(sub.iconName, 15) : null;

          if (sub.disabled) {
            return (
              <li key={sub.id} className="msn-tab-item">
                <span
                  className="msn-tab msn-tab--disabled"
                  aria-disabled="true"
                  title={`${sub.label} (Próximamente)`}
                >
                  {icon && <span className="msn-tab-icon">{icon}</span>}
                  <span>{sub.label}</span>
                  <span className="msn-soon-badge">Próx.</span>
                </span>
              </li>
            );
          }

          return (
            <li key={sub.id} className="msn-tab-item">
              <NavigationLink
                to={sub.to}
                className={`msn-tab ${active ? 'msn-tab--active' : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                {icon && <span className="msn-tab-icon">{icon}</span>}
                <span>{sub.label}</span>
              </NavigationLink>
            </li>
          );
        })}
      </ul>
    </nav>
  );
};
