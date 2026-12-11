import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SidebarNav } from './SidebarNav';
import { getVisibleNavigationModules } from './menuConfig';
import { NO_ROLE_LABELS, RoleLabelsContext } from '../context/roleLabels';

describe('SidebarNav', () => {
  const ekklesiaModules = getVisibleNavigationModules('ekklesia', ['administrador']);

  const defaultProps = {
    visibleModules: ekklesiaModules,
    activeModuleId: 'ingresos-gastos',
    isPinned: true,
    onTogglePin: vi.fn(),
    isMobileMenuOpen: false,
    onCloseMobileMenu: vi.fn(),
    userName: 'Gerardo Herrera',
    userRole: 'administrador',
    orgName: 'Primera Iglesia Bautista',
    onNavigateHome: vi.fn(),
    onOpenGuide: vi.fn(),
    onLogout: vi.fn(),
  };

  it("shows the Iglesia's own name for the Usuario's role", () => {
    render(
      <MemoryRouter>
        <RoleLabelsContext.Provider
          value={{
            labels: NO_ROLE_LABELS,
            loadError: null,
            labelFor: (rol) => (rol === 'administrador' ? 'Pastor principal' : rol),
            refresh: async () => undefined,
          }}
        >
          <SidebarNav {...defaultProps} />
        </RoleLabelsContext.Provider>
      </MemoryRouter>,
    );

    expect(screen.getByText('Pastor principal')).toBeInTheDocument();
  });

  it('renders user profile, top-level modules, and quick guide CTA', () => {
    render(
      <MemoryRouter>
        <SidebarNav {...defaultProps} />
      </MemoryRouter>,
    );

    expect(screen.getByText('Gerardo Herrera')).toBeInTheDocument();
    expect(screen.getByText('Administrador General')).toBeInTheDocument();
    expect(screen.getByText('Panel de Apps')).toBeInTheDocument();
    expect(screen.queryByText('Tablero')).not.toBeInTheDocument();
    expect(screen.queryByText('Presupuesto')).not.toBeInTheDocument();
    expect(screen.getByText('Tesorería')).toBeInTheDocument();
    expect(screen.getByText('Ingresos y Gastos')).toBeInTheDocument();
    expect(screen.getByText('Contabilidad')).toBeInTheDocument();
    expect(screen.getByText('Comunidad')).toBeInTheDocument();
    expect(screen.getByText('Inventario')).toBeInTheDocument();
    expect(screen.getByText('Configuración')).toBeInTheDocument();
    expect(screen.getByText('Abrir Guía')).toBeInTheDocument();
  });

  it('does not render nested submodule links inside the sidebar', () => {
    render(
      <MemoryRouter>
        <SidebarNav {...defaultProps} activeModuleId="tesoreria" />
      </MemoryRouter>,
    );

    expect(screen.queryByText('Bancos')).not.toBeInTheDocument();
    expect(screen.queryByText('Efectivo')).not.toBeInTheDocument();
    expect(screen.queryByText('Gestión de Usuarios')).not.toBeInTheDocument();
  });

  it('highlights the active module and links directly to its first enabled submodule', () => {
    render(
      <MemoryRouter>
        <SidebarNav {...defaultProps} activeModuleId="tesoreria" />
      </MemoryRouter>,
    );

    const tesoreriaLink = screen.getByRole('link', { name: 'Tesorería' });
    expect(tesoreriaLink).toHaveAttribute('href', '/app/tesoreria');
    expect(tesoreriaLink).toHaveAttribute('aria-current', 'page');
    expect(tesoreriaLink).toHaveClass('active');

    const ingresosGastosLink = screen.getByRole('link', { name: 'Ingresos y Gastos' });
    expect(ingresosGastosLink).toHaveAttribute('href', '/app/ingresos-gastos');
  });

  it('toggles collapse button and marks disabled modules as aria-disabled', () => {
    const onTogglePin = vi.fn();
    render(
      <MemoryRouter>
        <SidebarNav {...defaultProps} onTogglePin={onTogglePin} />
      </MemoryRouter>,
    );

    fireEvent.click(screen.getByRole('button', { name: /Contraer barra lateral/i }));
    expect(onTogglePin).toHaveBeenCalledTimes(1);

    const inventario = screen.getByText('Inventario').closest('span.sn-link');
    expect(inventario).toHaveAttribute('aria-disabled', 'true');
  });
});
