import { useEffect, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as AuthContextModule from '../../context/AuthContext';
import { organizacionApi } from '../../services/organizacion';
import { personasDemoIglesia } from '../../services/personasDemo';

vi.mock('../../supabaseConfig', () => ({
  supabaseConfig: {
    url: 'https://placeholder-url.supabase.co',
    anonKey: 'placeholder-anon-key',
    isSimulationMode: true,
  },
}));
vi.mock('../../supabaseClient', () => ({ supabase: {} }));
vi.mock('../../context/AuthContext', () => ({ useAuth: vi.fn() }));

import { OrganigramaPage } from './OrganigramaPage';

const RUTA = '/app/estructura';
const { pushState, replaceState } = window.history;

/** The page with its address, as Next gives it: `search` follows the browser's history. */
function PaginaConDireccion() {
  const [search, setSearch] = useState(window.location.search);
  useEffect(() => {
    const leer = () => setSearch(window.location.search);
    window.history.pushState = (...args) => {
      pushState.apply(window.history, args);
      leer();
    };
    window.history.replaceState = (...args) => {
      replaceState.apply(window.history, args);
      leer();
    };
    window.addEventListener('popstate', leer);
    return () => window.removeEventListener('popstate', leer);
  }, []);
  return <OrganigramaPage search={search} />;
}

function conRoles(roles: string[]) {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    profile: { id: 'u-1', roles, nombre_completo: 'Marta Ruiz' },
    activeOng: { id: 'iglesia-1', nombre: 'Iglesia Emanuel', tipo_organizacion: 'ekklesia' },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
}

/** Signs in as Andrés Rojas, who leads Jóvenes in the demo. */
function comoLiderDeJovenes() {
  localStorage.setItem(
    'cnbv_profiles',
    JSON.stringify({ 'u-1': { id: 'u-1', ong_id: 'iglesia-1', persona_id: 'demo-persona-3' } }),
  );
  conRoles(['lider_ministerio']);
}

/** Opens the Organigrama on a phone, on the level of the address, and waits for that Unidad. */
async function abrir(unidad: string, unidadId?: string) {
  replaceState.call(window.history, null, '', unidadId ? `${RUTA}?unidad=${unidadId}` : RUTA);
  render(<PaginaConDireccion />);
  await enNivel(unidad);
}

const enNivel = (unidad: string) => screen.findByRole('heading', { level: 2, name: unidad });
const ruta = () => screen.getByRole('navigation', { name: 'Ruta desde la raíz' });
const pestana = (nombre: RegExp) => screen.getByRole('tab', { name: nombre });
const mas = () => screen.queryByRole('button', { name: /^Acciones de/ });

async function abrirHoja(unidad: string) {
  const boton = screen.getByRole('button', { name: `Acciones de ${unidad}` });
  // A tap focuses the button in a browser; jsdom's click does not.
  boton.focus();
  fireEvent.click(boton);
  return screen.findByRole('dialog', { name: unidad });
}

/** Lets the browser finish a move through its history. */
const asentar = () => new Promise((r) => setTimeout(r, 50));

describe('OrganigramaPage under 900 px: «Por niveles» (simulation)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify(personasDemoIglesia().map((p) => ({ ...p, ong_id: 'iglesia-1' }))),
    );
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('max-width: 899'),
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
    conRoles(['secretario']);
  });
  afterEach(async () => {
    // A sheet still open leaves its entry of the history; the next test starts after that.
    cleanup();
    await asentar();
    window.history.pushState = pushState;
    window.history.replaceState = replaceState;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows one Unidad per screen, climbs to any level of the path, and Back undoes a step', async () => {
    await abrir('Iglesia Emanuel');
    expect(screen.queryByRole('region', { name: 'Organigrama' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Ministerio de Jóvenes, Ministerio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Adolescentes, Ministerio' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Discipulado de Adolescentes, Ministerio' }),
    );
    expect(await enNivel('Discipulado de Adolescentes')).toHaveFocus();
    expect(
      within(ruta())
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Iglesia Emanuel', 'Ministerio de Jóvenes', 'Adolescentes']);

    // Not only its Unidad superior: any level.
    fireEvent.click(within(ruta()).getByRole('button', { name: 'Ministerio de Jóvenes' }));
    expect(await enNivel('Ministerio de Jóvenes')).toHaveFocus();

    act(() => window.history.back());
    await enNivel('Discipulado de Adolescentes');
  });

  it('a Líder enters at their Unidad, and only gives Cargos on it', async () => {
    comoLiderDeJovenes();
    await abrir('Ministerio de Jóvenes');

    const hoja = await abrirHoja('Ministerio de Jóvenes');
    const acciones = within(hoja).getByRole('list');
    expect(within(acciones).getAllByRole('button')).toHaveLength(1);
    expect(within(acciones).getByRole('button', { name: 'Asignar Cargo' })).toBeInTheDocument();
  });

  it('outside the Alcance, Personas and Historial show the notice, and there is no «+»', async () => {
    comoLiderDeJovenes();
    await abrir('Ministerio de Damas', 'demo-u-damas');

    expect(screen.getByRole('region', { name: 'Líderes' })).toHaveTextContent('Lucía Fernández');
    for (const nombre of [/^Personas/, /^Historial/]) {
      fireEvent.click(pestana(nombre));
      expect(screen.getByRole('tabpanel')).toHaveTextContent(/fuera de tu Alcance/);
      expect(within(screen.getByRole('tabpanel')).queryByRole('listitem')).toBeNull();
    }
    expect(mas()).toBeNull();
  });

  it('adds a sub-Unidad from the «+», shows it, and gives the focus back', async () => {
    await abrir('Ministerio de Damas', 'demo-u-damas');
    const hoja = await abrirHoja('Ministerio de Damas');
    fireEvent.click(within(hoja).getByRole('button', { name: 'Agregar sub-Unidad' }));
    fireEvent.change(within(hoja).getByLabelText('Nombre'), { target: { value: 'Costura' } });
    fireEvent.click(within(hoja).getByRole('button', { name: 'Agregar sub-Unidad' }));

    expect(await screen.findByRole('button', { name: /^Costura,/ })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('status')).toHaveTextContent('Sub-Unidad «Costura» agregada.');
    expect(mas()).toHaveFocus();
  });

  it('Escape goes from a step to the list of actions, and from there closes the sheet', async () => {
    await abrir('Ministerio de Damas', 'demo-u-damas');
    const hoja = await abrirHoja('Ministerio de Damas');
    fireEvent.click(within(hoja).getByRole('button', { name: 'Renombrar' }));
    expect(within(hoja).getByLabelText('Nombre')).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(within(hoja).getByRole('button', { name: 'Renombrar' })).toBeInTheDocument();
    expect(within(hoja).getByRole('heading', { name: 'Ministerio de Damas' })).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(mas()).toHaveFocus();
  });

  it('ends a Cargo from Personas; its button is gone, so the title takes the focus', async () => {
    await abrir('Ministerio de Damas', 'demo-u-damas');
    fireEvent.click(pestana(/^Personas/));
    const terminar = screen.getByRole('button', { name: /^Terminar el Cargo de Lucía Fernández/ });
    terminar.focus();
    fireEvent.click(terminar);
    const hoja = await screen.findByRole('dialog', { name: 'Ministerio de Damas' });
    fireEvent.click(within(hoja).getByRole('button', { name: /^Terminar/ }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(terminar).not.toBeInTheDocument();
    expect(await enNivel('Ministerio de Damas')).toHaveFocus();
  });

  it('archiving goes on at the Unidad superior; the archived one is read with «Archivadas», without a «+»', async () => {
    await abrir('Ministerio de Damas', 'demo-u-damas');
    const hoja = await abrirHoja('Ministerio de Damas');
    fireEvent.click(within(hoja).getByRole('button', { name: 'Archivar' }));
    fireEvent.click(within(hoja).getByRole('button', { name: 'Archivar' }));

    await enNivel('Iglesia Emanuel');
    expect(screen.getByRole('status')).toHaveTextContent(/^Se archivó Ministerio de Damas/);
    expect(screen.queryByRole('button', { name: /^Ministerio de Damas/ })).toBeNull();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Archivadas' }));
    fireEvent.click(
      screen.getByRole('button', { name: 'Ministerio de Damas, Ministerio, archivada' }),
    );
    await enNivel('Ministerio de Damas');
    expect(mas()).toBeNull();
    fireEvent.click(pestana(/^Historial/));
    expect(await screen.findByText(/^Lucía Fernández/)).toBeInTheDocument();
  });

  it.each(['Cancelar', 'Cerrar'])(
    '«%s» on ending a Cargo gives the focus back to its button',
    async (salida) => {
      await abrir('Ministerio de Damas', 'demo-u-damas');
      fireEvent.click(pestana(/^Personas/));
      const terminar = screen.getByRole('button', { name: /^Terminar el Cargo de Lucía/ });
      terminar.focus();
      fireEvent.click(terminar);
      const hoja = await screen.findByRole('dialog', { name: 'Ministerio de Damas' });
      expect(within(hoja).getByRole('button', { name: 'Terminar Cargo' })).toHaveFocus();

      fireEvent.click(within(hoja).getByRole('button', { name: salida }));
      expect(terminar).toHaveFocus();
    },
  );

  /** Archives Damas, reached from the root, with an answer that waits to be released. */
  async function archivarDamasDespacio() {
    const real = organizacionApi.archivar;
    let responder: { ok: () => void; fallar: () => void } | undefined;
    vi.spyOn(organizacionApi, 'archivar').mockImplementation(async (...args) => {
      await new Promise<void>((ok, fallo) => {
        responder = { ok, fallar: () => fallo(new Error('Sin conexión.')) };
      });
      return real(...args);
    });
    await abrir('Iglesia Emanuel');
    fireEvent.click(screen.getByRole('button', { name: 'Ministerio de Jóvenes, Ministerio' }));
    fireEvent.click(within(ruta()).getByRole('button', { name: 'Iglesia Emanuel' }));
    fireEvent.click(screen.getByRole('button', { name: 'Ministerio de Damas, Ministerio' }));
    const hoja = await abrirHoja('Ministerio de Damas');
    fireEvent.click(within(hoja).getByRole('button', { name: 'Archivar' }));
    fireEvent.click(within(hoja).getByRole('button', { name: 'Archivar' }));
    await waitFor(() => expect(responder).toBeDefined());
    return { hoja, responder: responder! };
  }
  /** Goes back that many entries, and waits for the browser to settle. */
  const atras = (pasos = 1) =>
    act(async () => {
      window.history.go(-pasos);
      await asentar();
    });

  it('Back while archiving waits for the result, and leaves no repeated entry', async () => {
    const { hoja, responder } = await archivarDamasDespacio();
    await atras();
    expect(hoja).toBeInTheDocument();

    await act(async () => responder.ok());
    await enNivel('Iglesia Emanuel');
    expect(screen.getByRole('status')).toHaveTextContent(/^Se archivó Ministerio de Damas/);
    await atras();
    expect(await enNivel('Ministerio de Jóvenes')).toBeInTheDocument();
  });

  it('Back while archiving, and it fails: the sheet says why', async () => {
    const { hoja, responder } = await archivarDamasDespacio();
    await atras();
    await act(async () => responder.fallar());
    expect(within(hoja).getByRole('alert')).toHaveTextContent('Sin conexión.');
  });

  // The browser's list of entries jumps over what holds the sheet.
  it.each([
    ['ok', /^Se archivó Ministerio de Damas/],
    ['fallar', /Ministerio de Damas. Sin conexión/],
  ] as const)(
    'when the Usuario is already on another level, the result (%s) is said there',
    async (resultado, texto) => {
      const { responder } = await archivarDamasDespacio();
      await atras(3);
      await enNivel('Ministerio de Jóvenes');
      const direccion = window.location.href;

      await act(async () => responder[resultado]());
      expect(screen.getByRole('status')).toHaveTextContent(texto);
      expect(await enNivel('Ministerio de Jóvenes')).toBeInTheDocument();
      expect(window.location.href).toBe(direccion);
    },
  );

  it('asks before discarding what is written: outside goes to the list, Back closes the sheet', async () => {
    await abrir('Iglesia Emanuel');
    fireEvent.click(screen.getByRole('button', { name: 'Ministerio de Damas, Ministerio' }));
    const hoja = await abrirHoja('Ministerio de Damas');
    const escribir = () => {
      fireEvent.click(within(hoja).getByRole('button', { name: 'Agregar sub-Unidad' }));
      fireEvent.change(within(hoja).getByLabelText('Nombre'), { target: { value: 'Costura' } });
    };
    const tocarFuera = () => fireEvent.mouseDown(hoja.parentElement!);

    escribir();
    tocarFuera();
    fireEvent.click(within(hoja).getByRole('button', { name: 'Seguir escribiendo' }));
    expect(within(hoja).getByLabelText('Nombre')).toHaveValue('Costura');
    tocarFuera();
    fireEvent.click(within(hoja).getByRole('button', { name: 'Descartar' }));
    expect(within(hoja).getByRole('button', { name: 'Renombrar' })).toBeInTheDocument();
    await act(asentar);

    escribir();
    await atras();
    fireEvent.click(within(hoja).getByRole('button', { name: 'Descartar' }));
    await waitFor(() => expect(hoja).not.toBeInTheDocument());
    expect(await enNivel('Ministerio de Damas')).toBeInTheDocument();
    expect(mas()).toHaveFocus();
  });
});
