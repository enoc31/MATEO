import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import * as AuthContextModule from '../../context/AuthContext';
import { directorioApi } from '../../services/directorio';
import { personasDemoIglesia, usuariosDemoIglesia } from '../../services/personasDemo';
import { SIMULATED_IGLESIA } from '../../services/simulatedTenants';
import { BeneficiaryRegistry } from './BeneficiaryRegistry';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));

/** Andrés Rojas in the demo, who leads Jóvenes, with these Roles de sistema. */
function entrarComo(roles: string[], id = 'user-demo-lider') {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    activeOng: SIMULATED_IGLESIA,
    profile: { id, nombre_completo: 'Andrés Rojas', roles },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
}

// Carmen serves in Jóvenes; these are the sensitive data of her file.
const CEDULA = 'V-SENSIBLE-1';
const DIRECCION = 'Calle Reservada 7';
const SALUD = 'Asma de prueba';

describe('The directory of an Iglesia by Rol de sistema (#103)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    sessionStorage.clear();
    localStorage.clear();
    const personas = personasDemoIglesia().map((p) =>
      p.nombre === 'Carmen'
        ? {
            ...p,
            cedula: CEDULA,
            direccion: DIRECCION,
            enfermedad: SALUD,
            telefono: '0414-5550101',
            email: 'carmen@example.com',
          }
        : p,
    );
    localStorage.setItem('cnbv_beneficiaries', JSON.stringify(personas));
    localStorage.setItem(
      'cnbv_profiles',
      JSON.stringify(Object.fromEntries(usuariosDemoIglesia().map((u) => [u.id, u]))),
    );
  });

  it('gives a Líder basic cards: contact, Condición and Cargos, and nothing sensitive', async () => {
    entrarComo(['lider_ministerio']);
    const { container } = render(<BeneficiaryRegistry />);

    const lista = await screen.findByRole('list', { name: 'Personas de tu Alcance' });
    const carmen = within(lista)
      .getByRole('heading', { name: /^Carmen/ })
      .closest('li') as HTMLElement;
    expect(within(carmen).getByRole('link', { name: '0414-5550101' })).toBeInTheDocument();
    expect(within(carmen).getByRole('link', { name: 'carmen@example.com' })).toBeInTheDocument();
    expect(within(carmen).getByText('Congregante')).toBeInTheDocument();
    expect(
      await within(carmen).findByRole('list', { name: /^Cargos de Carmen/ }),
    ).toHaveTextContent('Jóvenes');

    for (const dato of [CEDULA, DIRECCION, SALUD]) expect(container).not.toHaveTextContent(dato);
    expect(screen.queryByRole('button', { name: /Registrar|Editar|Eliminar/ })).toBeNull();

    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'carmen@' } });
    expect(within(lista).getAllByRole('heading')).toHaveLength(1);
  });

  it.each([[['pastor']], [['tesorero']], [['pastor', 'lider_ministerio']]])(
    'gives %j the whole files, with the cédula',
    async (roles) => {
      entrarComo(roles);
      const { container } = render(<BeneficiaryRegistry />);

      expect((await screen.findAllByText(/Carmen/)).length).toBeGreaterThan(0);
      expect(container).toHaveTextContent(CEDULA);
    },
  );

  it('tells a Líder without Alcance what to ask for', async () => {
    entrarComo(['lider_ministerio'], 'user-sin-persona');
    render(<BeneficiaryRegistry />);
    expect(await screen.findByText(/Todavía no tienes Alcance/)).toBeInTheDocument();
  });

  it('says when the directory cannot be read, and tries again', async () => {
    entrarComo(['lider_ministerio']);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(directorioApi, 'tarjetas').mockRejectedValueOnce(new Error('Sin conexión.'));
    render(<BeneficiaryRegistry />);

    expect(await screen.findByRole('alert')).toHaveTextContent('Sin conexión.');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(await screen.findByRole('heading', { name: /^Carmen/ })).toBeInTheDocument();
  });
});
