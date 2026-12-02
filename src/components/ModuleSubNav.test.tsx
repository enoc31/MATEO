import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ModuleSubNav } from './ModuleSubNav';
import { getVisibleNavigationModules } from './menuConfig';

describe('ModuleSubNav', () => {
  const ekklesiaModules = getVisibleNavigationModules('ekklesia', 'administrador');

  it('renders horizontal submodule tabs and highlights the active submodule', () => {
    const tesoreria = ekklesiaModules.find((m) => m.id === 'tesoreria')!;

    render(
      <MemoryRouter>
        <ModuleSubNav module={tesoreria} currentPath="arqueo-efectivo" />
      </MemoryRouter>,
    );

    expect(
      screen.getByRole('navigation', { name: /Submódulos de Tesorería/i }),
    ).toBeInTheDocument();
    const bancosLink = screen.getByRole('link', { name: 'Bancos' });
    const efectivoLink = screen.getByRole('link', { name: 'Efectivo' });

    expect(bancosLink).toHaveAttribute('href', '/app/reconciliation');
    expect(bancosLink).not.toHaveClass('msn-tab--active');

    expect(efectivoLink).toHaveAttribute('href', '/app/arqueo-efectivo');
    expect(efectivoLink).toHaveClass('msn-tab--active');
    expect(efectivoLink).toHaveAttribute('aria-current', 'page');
  });

  it('renders disabled submodules with aria-disabled and soon badge', () => {
    const comunidad = ekklesiaModules.find((m) => m.id === 'comunidad')!;

    render(
      <MemoryRouter>
        <ModuleSubNav module={comunidad} currentPath="miembros" />
      </MemoryRouter>,
    );

    expect(screen.getByRole('link', { name: 'Miembros y Comunidad' })).toHaveClass(
      'msn-tab--active',
    );
    const estructura = screen.getByText('Estructura y Ministerios').closest('span.msn-tab');
    expect(estructura).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getAllByText('Próx.').length).toBe(2);
  });

  it('does not render when the module has fewer than 2 submodules', () => {
    const dashboard = ekklesiaModules.find((m) => m.id === 'dashboard')!;

    const { container } = render(
      <MemoryRouter>
        <ModuleSubNav module={dashboard} currentPath="dashboard" />
      </MemoryRouter>,
    );

    expect(container.firstChild).toBeNull();
  });
});
