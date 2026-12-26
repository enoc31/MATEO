import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { ChurchMembersManager } from './ChurchMembersManager';
import { api, type Beneficiary } from '../../services/api';
import * as AuthContextModule from '../../context/AuthContext';
import { cargosApi } from '../../services/cargos';
import { directorioApi } from '../../services/directorio';

vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));

const addNotification = vi.hoisted(() => vi.fn());
vi.mock('../../components/NotificationProvider', () => ({
  useNotifications: () => ({ addNotification }),
}));

vi.mock('../../services/api', () => ({
  api: {
    saveBeneficiary: vi.fn(),
    getDonations: vi.fn().mockResolvedValue([]),
  },
}));

const IGLESIA_ID = 'd8ce7633-e4a0-4498-93ac-fa48f9242f96';

function signIn(roles: string[]) {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    activeOng: {
      id: IGLESIA_ID,
      nombre: 'Primera Iglesia Bautista de Los Teques',
      logo_url: null,
      tipo_organizacion: 'ekklesia',
    },
    profile: { id: 'u-1', nombre_completo: 'Usuario de prueba', roles },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
}

const persona = (overrides: Partial<Beneficiary>): Beneficiary => ({
  id: 'mem',
  jornada_id: 'jor-1',
  url_firma: null,
  created_at: '2026-11-21T00:00:00Z',
  nombre: 'Nombre',
  apellido: 'Apellido',
  cedula: 'V-1',
  sexo: 'Femenino',
  fecha_nacimiento: '1990-01-01',
  ...overrides,
});

const PERSONAS: Beneficiary[] = [
  persona({
    id: 'mem-1',
    nombre: 'Ricardo',
    apellido: 'Flores',
    cedula: 'V-21651947',
    sexo: 'Masculino',
    bautizado: true,
    condicion: 'miembro_formal',
  }),
  persona({
    id: 'mem-2',
    nombre: 'Rosa',
    apellido: 'Villalobos',
    condicion: 'inactivo',
    motivo_inactividad: 'fallecido',
    // The old mixed state is no longer read: Bautizado comes from its own field.
    tipo_donacion: ['Bautizado', 'Ekklesia'],
    bautizado: false,
  }),
  persona({
    id: 'mem-null',
    nombre: null as unknown as string,
    apellido: null as unknown as string,
    cedula: null as unknown as string,
    fecha_nacimiento: '',
    bautizado: false,
  }),
];

async function openNewPersonaForm() {
  render(<ChurchMembersManager />);
  await screen.findByText(/Ricardo Flores/i);
  fireEvent.click(screen.getByRole('button', { name: /Registrar Nuevo Miembro/ }));
  const nombre = await screen.findByPlaceholderText('Ej: Pedro');
  fireEvent.change(nombre, { target: { value: 'Pedro' } });
  fireEvent.change(screen.getByPlaceholderText('Ej: Pérez'), { target: { value: 'Pérez' } });
  const form = nombre.closest('form');
  if (!form) throw new Error('The form for a new Persona is missing');
  const fecha = form.querySelector('input[type="date"]');
  if (!fecha) throw new Error('The birth date field is missing');
  fireEvent.change(fecha, { target: { value: '1990-02-03' } });
  return form;
}

describe('ChurchMembersManager', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    sessionStorage.clear();
    vi.spyOn(cargosApi, 'activosPorPersona').mockResolvedValue(new Map());
    vi.spyOn(directorioApi, 'fichas').mockResolvedValue(PERSONAS);
    vi.mocked(api.saveBeneficiary).mockImplementation(async (b) => ({
      ...b,
      id: 'mem-new',
      url_firma: null,
      created_at: '2026-12-09T00:00:00Z',
    }));
  });

  it('renders members and filters safely even when nullable fields are missing', async () => {
    signIn(['admin_iglesia']);
    render(<ChurchMembersManager />);

    await waitFor(() => {
      expect(screen.getByText(/Ricardo Flores/i)).toBeInTheDocument();
    });

    // Verifica que inicia por defecto en modo lista (tabla)
    expect(screen.getByRole('table')).toBeInTheDocument();

    const searchInput = screen.getByPlaceholderText(/Buscar por Nombre, Cédula, Teléfono/i);
    fireEvent.change(searchInput, { target: { value: 'Ricardo' } });

    expect(screen.getByText(/Ricardo Flores/i)).toBeInTheDocument();
  });

  it('shows each Persona’s Cargos, read only, linked to the Organigrama on their Unidad', async () => {
    signIn(['pastor']);
    const activos = vi.spyOn(cargosApi, 'activosPorPersona').mockResolvedValue(
      new Map([
        [
          'mem-1',
          [
            {
              id: 'a-1',
              cargo: 'Pastor',
              liderazgo: true,
              unidad: 'Iglesia Central',
              unidadId: 'u-raiz',
            },
          ],
        ],
      ]),
    );
    render(<ChurchMembersManager />);

    const lista = await screen.findByRole('list', { name: 'Cargos de Ricardo Flores' });
    expect(lista.closest('table')).not.toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Cargos' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Pastor en Iglesia Central' })).toHaveAttribute(
      'href',
      '/app/estructura?unidad=u-raiz',
    );
    // A Pastor reads the Cargos of their Alcance, and the directory says so.
    expect(screen.getAllByText('Sin Cargos en tu Alcance').length).toBeGreaterThan(0);
    expect(screen.getByText(/ves sus Cargos en tu Alcance/)).toBeInTheDocument();
    expect(activos).toHaveBeenCalledWith(
      { id: IGLESIA_ID, nombre: 'Primera Iglesia Bautista de Los Teques' },
      expect.objectContaining({ roles: ['pastor'] }),
    );
  });

  it('lists and counts in «Líderes» only the Personas of the directory who lead', async () => {
    signIn(['pastor']);
    const lider = (id: string) => ({
      id,
      cargo: 'Coordinador',
      liderazgo: true,
      unidad: 'Coro',
      unidadId: 'u-coro',
    });
    vi.spyOn(cargosApi, 'activosPorPersona').mockResolvedValue(
      new Map([
        ['mem-1', [lider('a-1'), lider('a-2')]],
        ['mem-2', [{ ...lider('a-3'), liderazgo: false }]],
        // A Pastor reads who leads outside their Alcance, but not her file.
        ['fuera-del-alcance', [lider('a-4')]],
      ]),
    );
    render(<ChurchMembersManager />);
    await screen.findByRole('list', { name: 'Cargos de Ricardo Flores' });

    fireEvent.click(screen.getByRole('tab', { name: 'Líderes' }));

    expect(screen.getAllByRole('button', { name: 'Ver más' })).toHaveLength(1);
    expect(screen.getByText(/Ricardo Flores/)).toBeInTheDocument();
    expect(
      within(screen.getByRole('group', { name: 'Con Cargo de liderazgo' })).getByText('1'),
    ).toBeInTheDocument();
  });

  it('does not say that nobody leads when the Cargos cannot be read', async () => {
    signIn(['pastor']);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(cargosApi, 'activosPorPersona').mockRejectedValue(new Error('sin red'));
    render(<ChurchMembersManager />);

    const contador = await screen.findByRole('group', { name: 'Con Cargo de liderazgo' });
    await waitFor(() => expect(contador).toHaveTextContent('No disponible'));
    expect(contador).not.toHaveTextContent('0');
    fireEvent.click(screen.getByRole('tab', { name: 'Líderes' }));
    expect(screen.getByText(/No pudimos leer quién tiene/)).toBeInTheDocument();
    expect(screen.queryByText('No se encontraron miembros')).not.toBeInTheDocument();
  });

  it('shows neither zeros nor an empty list when the directory cannot be read', async () => {
    signIn(['pastor']);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.mocked(directorioApi.fichas).mockRejectedValue(new Error('sin red'));
    render(<ChurchMembersManager />);

    expect(await screen.findByText(/No pudimos leer las Personas/)).toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Con Cargo de liderazgo' })).toHaveTextContent(
      'No disponible',
    );
    for (const vista of ['Vista Lista', 'Vista Tarjetas']) {
      fireEvent.click(screen.getByRole('button', { name: vista }));
      expect(document.body).not.toHaveTextContent(
        /No se encontraron miembros|\b0\b|Todavía no tienes Alcance/,
      );
    }
  });

  it('says that a refresh failed and reads the Cargos again, so nobody keeps an ended one', async () => {
    signIn(['secretario']);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const lider = { id: 'a-1', cargo: 'Líder', liderazgo: true, unidad: 'Coro', unidadId: 'u-1' };
    const activos = vi
      .spyOn(cargosApi, 'activosPorPersona')
      .mockResolvedValue(new Map([['mem-1', [lider]]]));
    render(<ChurchMembersManager />);
    const contador = await screen.findByRole('group', { name: 'Con Cargo de liderazgo' });
    await waitFor(() => expect(contador).toHaveTextContent('1'));

    fireEvent.click(screen.getByRole('button', { name: 'Pendiente de revisar' }));
    activos.mockResolvedValue(new Map());
    vi.mocked(directorioApi.fichas).mockRejectedValue(new Error('sin red'));
    fireEvent.click(await screen.findByRole('button', { name: /Volver/ }));

    expect(await screen.findByText(/No pudimos actualizar el directorio/)).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByRole('group', { name: 'Con Cargo de liderazgo' })).toHaveTextContent('0'),
    );
    expect(screen.getByText(/Ricardo Flores/)).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Líder en Coro' })).not.toBeInTheDocument();
  });

  it('says once when the Cargos cannot be read, and still shows the directory', async () => {
    signIn(['secretario']);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(cargosApi, 'activosPorPersona').mockRejectedValue(new Error('sin red'));
    render(<ChurchMembersManager />);

    expect(
      await screen.findByText(/No pudimos leer los Cargos de las Personas/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Ricardo Flores/)).toBeInTheDocument();
    expect(screen.getAllByText('Cargos no disponibles').length).toBeGreaterThan(0);
  });

  it('shows each Persona’s Condición and filters by it', async () => {
    signIn(['pastor']);
    render(<ChurchMembersManager />);

    expect(await screen.findByText('Miembro formal')).toBeInTheDocument();
    expect(screen.getByText('Inactivo · Fallecido')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: 'Filtrar por Condición' }), {
      target: { value: 'inactivo' },
    });

    expect(screen.getByText(/Rosa Villalobos/)).toBeInTheDocument();
    expect(screen.queryByText(/Ricardo Flores/)).not.toBeInTheDocument();
  });

  it('counts the baptised from their own field, not from the old mixed state', async () => {
    signIn(['pastor']);
    render(<ChurchMembersManager />);
    await screen.findByText(/Ricardo Flores/i);

    fireEvent.change(screen.getByDisplayValue('Todos (Bautismo)'), {
      target: { value: 'bautizado' },
    });

    expect(screen.getByText(/Ricardo Flores/)).toBeInTheDocument();
    expect(screen.queryByText(/Rosa Villalobos/)).not.toBeInTheDocument();
  });

  it('asks the Secretario for the Condición of a new Persona and saves it', async () => {
    signIn(['secretario']);
    const form = await openNewPersonaForm();

    fireEvent.change(screen.getByLabelText('Condición de membresía'), {
      target: { value: 'inactivo' },
    });
    fireEvent.submit(form);
    expect(
      await screen.findByText('Indica por qué la Persona queda Inactiva.'),
    ).toBeInTheDocument();
    expect(api.saveBeneficiary).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Motivo de inactividad'), {
      target: { value: 'trasladado' },
    });
    fireEvent.submit(form);

    await waitFor(() => expect(api.saveBeneficiary).toHaveBeenCalled());
    const [guardado] = vi.mocked(api.saveBeneficiary).mock.calls[0];
    expect(guardado).toMatchObject({ condicion: 'inactivo', motivo_inactividad: 'trasladado' });
    expect(guardado.tipo_donacion).toEqual(['Ekklesia']);
  });

  it('registers a new Persona as Visitante when a Pastor adds it', async () => {
    signIn(['pastor']);
    const form = await openNewPersonaForm();

    expect(screen.queryByLabelText('Condición de membresía')).not.toBeInTheDocument();
    expect(screen.getByText(/Se registra como/)).toHaveTextContent('Visitante');
    fireEvent.submit(form);

    await waitFor(() => expect(api.saveBeneficiary).toHaveBeenCalled());
    expect(vi.mocked(api.saveBeneficiary).mock.calls[0][0]).toMatchObject({
      condicion: 'visitante',
      motivo_inactividad: null,
    });
    // Without a Cargo in their Alcance, she is not in the Pastor's directory (#103).
    await waitFor(() =>
      expect(addNotification).toHaveBeenCalledWith(
        expect.stringContaining('cuando tenga un Cargo en tu Alcance'),
        'success',
      ),
    );
    expect(await screen.findByText(/Ricardo Flores/)).toBeInTheDocument();
    expect(screen.queryByText(/Pedro Pérez/)).not.toBeInTheDocument();
  });

  it('tells a Pastor who leads no Unidad why the directory is empty', async () => {
    signIn(['pastor']);
    vi.mocked(directorioApi.fichas).mockResolvedValue([]);
    render(<ChurchMembersManager />);

    expect(await screen.findByText(/Todavía no tienes Alcance/)).toBeInTheDocument();
  });

  it('keeps no file in the browser, nor on screen when the roles change', async () => {
    signIn(['secretario']);
    const { rerender } = render(<ChurchMembersManager />);
    await screen.findByText(/Ricardo Flores/);
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain('Ricardo');

    signIn(['pastor']);
    vi.mocked(directorioApi.fichas).mockReturnValue(new Promise(() => undefined));
    rerender(<ChurchMembersManager />);
    await waitFor(() => expect(screen.queryByText(/Ricardo Flores/)).not.toBeInTheDocument());
  });

  it.each([
    [['tesorero', 'secretario'], true],
    [['admin_iglesia'], true],
    [['tesorero', 'pastor'], false],
  ])('offers «Pendiente de revisar» to %j: %s', async (roles, visible) => {
    signIn(roles);
    render(<ChurchMembersManager />);
    await screen.findByText(/Ricardo Flores/i);

    expect(screen.queryAllByRole('button', { name: 'Pendiente de revisar' })).toHaveLength(
      visible ? 1 : 0,
    );
  });

  it('sends only what was edited, without the address for whoever does not read it', async () => {
    signIn(['tesorero']);
    const limitada = persona({ id: 'mem-9', nombre: 'Rita', lee_datos_sensibles: false });
    vi.mocked(directorioApi.fichas).mockResolvedValue([limitada]);
    const editar = vi
      .spyOn(directorioApi, 'editar')
      .mockResolvedValue({ ...limitada, cedula: 'V-2' });
    render(<ChurchMembersManager />);
    await screen.findByText(/Rita/);

    fireEvent.click(screen.getByRole('button', { name: 'Más acciones para Rita' }));
    fireEvent.click(screen.getByText(/Editar miembro/));
    const cedula = await screen.findByDisplayValue('V-1');
    expect(screen.queryByText(/Dirección de Habitación/)).not.toBeInTheDocument();
    fireEvent.change(cedula, { target: { value: 'V-2' } });
    fireEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }));

    await waitFor(() => expect(editar).toHaveBeenCalledTimes(1));
    expect(editar.mock.calls[0].slice(2)).toEqual(['mem-9', { cedula: 'V-2' }]);
  });

  it('says that there was nothing to save, without choosing a sex that is not registered', async () => {
    signIn(['secretario']);
    vi.mocked(directorioApi.fichas).mockResolvedValue([
      persona({ id: 'mem-9', nombre: 'Rita', sexo: '' }),
    ]);
    const editar = vi.spyOn(directorioApi, 'editar');
    render(<ChurchMembersManager />);
    await screen.findByText(/Rita/);

    fireEvent.click(screen.getByRole('button', { name: 'Más acciones para Rita' }));
    fireEvent.click(screen.getByText(/Editar miembro/));
    expect(await screen.findByDisplayValue('No indicado')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Guardar Cambios/ }));

    await waitFor(() => expect(addNotification).toHaveBeenCalledWith(expect.any(String), 'info'));
    expect(editar).not.toHaveBeenCalled();
  });
});
