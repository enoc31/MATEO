import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import App from './App';
import * as AuthContextModule from './context/AuthContext';

// Mockeamos react-router-dom para evitar errores de window.location en jsdom
vi.mock('react-router-dom', async () => {
  const actual: any = await vi.importActual('react-router-dom');
  return {
    ...actual,
    BrowserRouter: ({ children }: any) => (
      <actual.MemoryRouter initialEntries={[window.location?.pathname || '/']}>
        {children}
      </actual.MemoryRouter>
    ),
  };
});

// Mockeamos el contexto de Auth
vi.mock('./context/AuthContext', () => {
  return {
    AuthProvider: ({ children }: any) => <div data-testid="auth-provider">{children}</div>,
    useAuth: vi.fn(),
  };
});

describe('Security & Access Control (App.tsx)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('debería bloquear el acceso al Dashboard a un auxiliar_campo', async () => {
    // Simulamos un usuario logueado con rol auxiliar_campo
    (AuthContextModule.useAuth as any).mockReturnValue({
      user: { id: '123', email_confirmed_at: '2026-01-01T00:00:00Z' },
      profile: { roles: ['auxiliar_campo'], aprobado: true },
      loading: false,
    });

    // Simulamos que la URL intenta ir al dashboard inicializando MemoryRouter
    // Como mockeamos BrowserRouter con MemoryRouter, usará la ruta por defecto ('/')
    // pero `App` lee params. Para forzarlo en el test, podemos mockear `window.location`
    // solo con los props mínimos que `App` lee:
    Object.defineProperty(window, 'location', {
      value: {
        search: '',
        pathname: '/app/dashboard',
        href: 'http://localhost/app/dashboard',
        origin: 'http://localhost',
      },
      writable: true,
    });

    render(<App />);

    // El sistema debería haber evaluado el rol y renderizado AccessDenied
    const accessDeniedMsg = await screen.findByText(/Acceso Denegado/i);
    expect(accessDeniedMsg).toBeInTheDocument();
  });

  it('requires an approved profile, also from an Administrador', async () => {
    vi.mocked(AuthContextModule.useAuth).mockReturnValue({
      user: { id: '123', email_confirmed_at: '2026-01-01T00:00:00Z' },
      profile: { roles: ['administrador'], aprobado: false },
      loading: false,
    } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
    Object.defineProperty(window, 'location', {
      value: {
        search: '',
        pathname: '/app/dashboard',
        href: 'http://localhost/app/dashboard',
        origin: 'http://localhost',
      },
      writable: true,
    });

    render(<App />);

    expect(await screen.findByText(/Registro Pendiente/i)).toBeInTheDocument();
  });

  it.each(['/app/requisitions', '/app/budgets', '/app/dashboard'])(
    'debería bloquear la ruta ONG %s para organizaciones tipo ekklesia',
    async (pathname) => {
      (AuthContextModule.useAuth as ReturnType<typeof vi.fn>).mockReturnValue({
        user: { id: '123', email_confirmed_at: '2026-01-01T00:00:00Z' },
        profile: { roles: ['administrador'], aprobado: true },
        activeOng: { id: 'iglesia-1', nombre: 'Iglesia Test', tipo_organizacion: 'ekklesia' },
        loading: false,
      });

      Object.defineProperty(window, 'location', {
        value: {
          search: '',
          pathname,
          href: `http://localhost${pathname}`,
          origin: 'http://localhost',
        },
        writable: true,
      });

      render(<App />);

      expect(
        await screen.findByText(/Módulo no disponible para Mateo Ekklesia/i),
      ).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Ir a Ingresos y Gastos/i })).toHaveAttribute(
        'href',
        '/app/ingresos-gastos',
      );
    },
  );
});
