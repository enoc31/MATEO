import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as AuthContextModule from '../../context/AuthContext';
import { cargosApi } from '../../services/cargos';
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

// React Flow measures the DOM; jsdom does not. Shims from React Flow's testing guide, with
// a realistic canvas size: with 1 × 1 the mini map computes NaN and loops.
beforeAll(() => {
  class ResizeObserverShim {
    private readonly callback: ResizeObserverCallback;
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback;
    }
    observe(target: Element) {
      this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    unobserve() {}
    disconnect() {}
  }
  class DOMMatrixReadOnlyShim {
    m22: number;
    constructor(transform?: string) {
      const scale = transform?.match(/scale\(([1-9.])\)/)?.[1];
      this.m22 = scale !== undefined ? Number(scale) : 1;
    }
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverShim);
  // d3's animated zoom yields NaN in jsdom; the chart honours reduced motion, so ask for it.
  vi.stubGlobal(
    'matchMedia',
    vi.fn((query: string) => ({
      matches: query === '(prefers-reduced-motion: reduce)',
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  );
  vi.stubGlobal('DOMMatrixReadOnly', DOMMatrixReadOnlyShim);
  const width = { get: (el: HTMLElement) => parseFloat(el.style.width) || 1000 };
  const height = { get: (el: HTMLElement) => parseFloat(el.style.height) || 600 };
  Object.defineProperties(HTMLElement.prototype, {
    offsetHeight: {
      configurable: true,
      get(this: HTMLElement) {
        return height.get(this);
      },
    },
    offsetWidth: {
      configurable: true,
      get(this: HTMLElement) {
        return width.get(this);
      },
    },
    clientHeight: {
      configurable: true,
      get(this: HTMLElement) {
        return height.get(this);
      },
    },
    clientWidth: {
      configurable: true,
      get(this: HTMLElement) {
        return width.get(this);
      },
    },
  });
});

function inOrganization(tipo_organizacion: 'ekklesia' | 'ong', roles: string[] = ['pastor']) {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    profile: { id: 'u-1', rol: roles[0], roles, nombre_completo: 'Marta Ruiz' },
    activeOng: { id: 'iglesia-1', nombre: 'Iglesia Bautista Emanuel', tipo_organizacion },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
}

const SECRETARIA = { id: 'u-1', nombre: 'Marta Ruiz', roles: ['secretario'] };

/** Signs in as Andrés Rojas, who leads Jóvenes in the demo (#102). */
function comoLiderDeJovenes(roles: string[] = ['lider_ministerio']) {
  localStorage.setItem(
    'cnbv_profiles',
    JSON.stringify({ 'u-1': { id: 'u-1', ong_id: 'iglesia-1', persona_id: 'demo-persona-3' } }),
  );
  inOrganization('ekklesia', roles);
}

const chart = () => screen.getByRole('region', { name: 'Organigrama' });
const navigator = () => screen.getByRole('complementary', { name: 'Navegador del Organigrama' });
/** A box of the chart by the Unidad's name («Coro, Ministerio»), not its +N / − toggle. */
const boxName = (nombre: string) => new RegExp(`^${nombre},`);
// React Flow draws the boxes a moment after the page, so the chart is always awaited.
const findBox = (nombre: string) => within(chart()).findByRole('button', { name: boxName(nombre) });
const expectNoBox = (nombre: string) =>
  waitFor(() =>
    expect(within(chart()).queryByRole('button', { name: boxName(nombre) })).toBeNull(),
  );

async function openOrganigrama() {
  render(<OrganigramaPage />);
  await screen.findByRole('heading', { name: 'Estructura y Ministerios' });
  await findBox('Iglesia Bautista Emanuel');
}

/** Opens the Organigrama and the detail of a Unidad shown in the chart. */
async function abrirDetalle(unidad: string) {
  await openOrganigrama();
  fireEvent.click(await findBox(unidad));
  return screen.findByRole('dialog', { name: unidad });
}

async function cerrar(detalle: HTMLElement) {
  fireEvent.click(within(detalle).getByRole('button', { name: 'Cerrar' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
}

/** The Iglesia of the tests, saved in the simulation with the given Convención. */
function conConvencion(nombre: string, contacto: string | null) {
  localStorage.setItem(
    'cnbv_ongs',
    JSON.stringify([
      {
        id: 'iglesia-1',
        nombre: 'Iglesia Bautista Emanuel',
        logo_url: null,
        tipo_organizacion: 'ekklesia',
        convencion_nombre: nombre,
        convencion_contacto: contacto,
      },
    ]),
  );
}

describe('OrganigramaPage: the Iglesia’s Organigrama on desktop (simulation)', () => {
  beforeEach(() => {
    localStorage.clear();
    inOrganization('ekklesia');
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('opens on the root and its first level, in the navigator and in the chart', async () => {
    await openOrganigrama();

    expect(screen.getByText('Organigrama de Iglesia Bautista Emanuel')).toBeInTheDocument();
    expect(
      within(navigator()).getByRole('button', { name: 'Iglesia Bautista Emanuel, Iglesia' }),
    ).toBeInTheDocument();
    expect(await findBox('Iglesia Bautista Emanuel')).toHaveAccessibleName(
      'Iglesia Bautista Emanuel, Iglesia',
    );
    expect(await findBox('Ministerio de Jóvenes')).toBeInTheDocument();
    expect(await findBox('Consejo de Ancianos')).toBeInTheDocument();
    await expectNoBox('Adolescentes');
    expect(
      within(chart()).getByRole('button', {
        name: 'Mostrar 1 sub-unidad de Ministerio de Evangelismo',
      }),
    ).toBeInTheDocument();
  });

  it('shows the Convención above the root, as information that opens nothing', async () => {
    conConvencion('Convención Bautista Regional', '0212-555-0100');
    await openOrganigrama();

    expect(await within(chart()).findByText('Convención Bautista Regional')).toBeInTheDocument();
    expect(within(chart()).getByText('0212-555-0100')).toBeInTheDocument();
    expect(
      within(chart()).queryByRole('button', { name: /Convención Bautista Regional/ }),
    ).not.toBeInTheDocument();

    // It is not a Unidad: neither the navigator nor its search lists it.
    expect(within(navigator()).queryByText(/Convención/)).not.toBeInTheDocument();
    fireEvent.change(within(navigator()).getByRole('searchbox', { name: 'Buscar Unidad' }), {
      target: { value: 'Convención' },
    });
    expect(within(navigator()).getByText('Ninguna Unidad se llama así.')).toBeInTheDocument();
  });

  it('shows the Organigrama without the Convención when it cannot be read, and says so', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    localStorage.setItem('cnbv_ongs', '{dañado');
    inOrganization('ekklesia', ['secretario']);

    await openOrganigrama();

    expect(screen.getByRole('status')).toHaveTextContent(
      'No pudimos cargar la Convención de la Iglesia. El Organigrama se muestra sin ella.',
    );
    expect(within(chart()).queryByText('Convención')).not.toBeInTheDocument();
    expect(warn).toHaveBeenCalled();
  });

  it('without a Convención registered there is no box above the root', async () => {
    await openOrganigrama();

    expect(within(chart()).queryByText('Convención')).not.toBeInTheDocument();
  });

  it('expands and collapses a branch from its box', async () => {
    await openOrganigrama();

    fireEvent.click(
      await within(chart()).findByRole('button', {
        name: 'Mostrar 2 sub-unidades de Ministerio de Jóvenes',
      }),
    );
    expect(await findBox('Adolescentes')).toBeInTheDocument();
    expect(await findBox('Jóvenes Adultos')).toBeInTheDocument();

    fireEvent.click(
      within(chart()).getByRole('button', {
        name: 'Ocultar las sub-unidades de Ministerio de Jóvenes',
      }),
    );
    await expectNoBox('Adolescentes');
  });

  it('picking a Unidad in the navigator opens its path in the chart and focuses it', async () => {
    await openOrganigrama();

    fireEvent.change(within(navigator()).getByRole('searchbox', { name: 'Buscar Unidad' }), {
      target: { value: 'discipulado' },
    });
    fireEvent.click(
      within(navigator()).getByRole('button', { name: 'Discipulado de Adolescentes, Ministerio' }),
    );

    expect(await findBox('Discipulado de Adolescentes')).toHaveAttribute('aria-pressed', 'true');
    expect(await findBox('Adolescentes')).toBeInTheDocument();
  });

  it('the Secretario moves a Unidad with its branch, and the chart frames it where it landed', async () => {
    inOrganization('ekklesia', ['secretario']);
    await openOrganigrama();
    fireEvent.change(within(navigator()).getByRole('searchbox', { name: 'Buscar Unidad' }), {
      target: { value: 'adolescentes' },
    });
    fireEvent.click(within(navigator()).getByRole('button', { name: 'Adolescentes, Ministerio' }));
    const detalle = await screen.findByRole('dialog', { name: 'Adolescentes' });

    fireEvent.click(within(detalle).getByRole('button', { name: 'Mover' }));
    const destino = within(detalle).getByLabelText('Nueva Unidad superior');
    const opciones = within(destino)
      .getAllByRole('option')
      .map((o) => o.textContent);
    // Only valid destinations: not where it is, not archived, not inside its own branch.
    expect(opciones).toContain('Iglesia Bautista Emanuel');
    expect(opciones).toContain('Ministerio de Alabanza › Coro');
    expect(opciones).not.toContain('Ministerio de Jóvenes');
    expect(opciones).not.toContain('Comité Pro-Templo');
    expect(opciones.some((o) => o?.includes('Discipulado'))).toBe(false);
    expect(within(detalle).getByText(/Se mueve con todas sus sub-Unidades/)).toBeInTheDocument();

    fireEvent.change(destino, { target: { value: 'demo-u-alabanza' } });
    fireEvent.click(within(detalle).getByRole('button', { name: 'Mover' }));

    expect(await within(detalle).findByRole('status')).toHaveTextContent(
      'Adolescentes ahora está bajo Ministerio de Alabanza.',
    );
    const ruta = within(detalle).getByRole('navigation', { name: 'Ruta desde la raíz' });
    expect(
      within(ruta).getByRole('button', { name: 'Ministerio de Alabanza' }),
    ).toBeInTheDocument();
    expect(await findBox('Adolescentes')).toHaveAttribute('aria-pressed', 'true');
    expect(
      within(chart()).getByRole('button', {
        name: /^Ocultar las sub-unidades de Ministerio de Alabanza/,
      }),
    ).toBeInTheDocument();
  });

  it('asks where to move the Unidad before moving it', async () => {
    inOrganization('ekklesia', ['admin_iglesia']);
    const mover = vi.spyOn(organizacionApi, 'moverUnidad');
    await openOrganigrama();
    fireEvent.click(await findBox('Comité de Finanzas'));
    const detalle = await screen.findByRole('dialog', { name: 'Comité de Finanzas' });

    fireEvent.click(within(detalle).getByRole('button', { name: 'Mover' }));
    fireEvent.click(within(detalle).getByRole('button', { name: 'Mover' }));

    expect(within(detalle).getByRole('alert')).toHaveTextContent('Elige la nueva Unidad superior.');
    expect(mover).not.toHaveBeenCalled();
  });

  it('while searching, shows every match with its path and nothing to fold', async () => {
    await openOrganigrama();

    fireEvent.change(within(navigator()).getByRole('searchbox', { name: 'Buscar Unidad' }), {
      target: { value: 'discipulado' },
    });

    expect(
      within(navigator()).getByRole('button', { name: 'Ministerio de Jóvenes, Ministerio' }),
    ).toBeInTheDocument();
    expect(
      within(navigator()).queryByRole('button', { name: /^(Expandir|Contraer) / }),
    ).not.toBeInTheDocument();
    expect(
      within(navigator()).queryByRole('button', { name: 'Coro, Ministerio' }),
    ).not.toBeInTheDocument();
  });

  it('a click on a box focuses it and opens the detail of its Unidad, read only for a Pastor', async () => {
    await openOrganigrama();
    const jovenes = await findBox('Ministerio de Jóvenes');
    jovenes.focus();

    fireEvent.click(jovenes);

    expect(jovenes).toHaveAttribute('aria-pressed', 'true');
    const detalle = await screen.findByRole('dialog', { name: 'Ministerio de Jóvenes' });
    expect(within(detalle).getByText('Ministerio', { selector: '.org-modal-tipo' })).toBeVisible();
    expect(
      within(within(detalle).getByRole('navigation', { name: 'Ruta desde la raíz' })).getByRole(
        'button',
        { name: 'Iglesia Bautista Emanuel' },
      ),
    ).toBeInTheDocument();
    expect(within(detalle).getByRole('button', { name: 'Jóvenes Adultos' })).toBeInTheDocument();
    expect(
      within(detalle).queryByRole('button', { name: 'Agregar sub-Unidad' }),
    ).not.toBeInTheDocument();
    expect(within(detalle).queryByRole('button', { name: 'Renombrar' })).not.toBeInTheDocument();
    expect(within(detalle).queryByRole('button', { name: 'Mover' })).not.toBeInTheDocument();

    // A sub-Unidad is a link to its own detail.
    fireEvent.click(within(detalle).getByRole('button', { name: 'Adolescentes' }));
    const adolescentes = await screen.findByRole('dialog', { name: 'Adolescentes' });
    expect(within(adolescentes).getByRole('heading', { name: 'Adolescentes' })).toHaveFocus();
    expect(
      within(adolescentes).getByRole('button', { name: 'Ministerio de Jóvenes' }),
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(jovenes).toHaveFocus();
  });

  it('a click in the navigator opens the detail too', async () => {
    await openOrganigrama();

    fireEvent.click(
      within(navigator()).getByRole('button', { name: 'Comité de Finanzas, Comité' }),
    );

    expect(await screen.findByRole('dialog', { name: 'Comité de Finanzas' })).toBeInTheDocument();
  });

  it('the Secretario adds a sub-Unidad and the chart shows it at once', async () => {
    inOrganization('ekklesia', ['secretario']);
    await openOrganigrama();
    fireEvent.click(await findBox('Ministerio de Alabanza'));
    const detalle = await screen.findByRole('dialog', { name: 'Ministerio de Alabanza' });

    fireEvent.click(within(detalle).getByRole('button', { name: 'Agregar sub-Unidad' }));
    const form = within(detalle).getByRole('form', { name: 'Nueva sub-Unidad' });
    expect(within(form).getByLabelText('Nombre')).toHaveFocus();
    fireEvent.change(within(form).getByLabelText('Nombre'), { target: { value: 'Danza' } });
    expect(within(form).getByLabelText('Tipo de unidad')).toHaveValue('demo-tipo-ministerio');
    fireEvent.click(within(form).getByRole('button', { name: 'Agregar sub-Unidad' }));

    expect(await within(detalle).findByRole('status')).toHaveTextContent(
      'Sub-Unidad «Danza» agregada.',
    );
    expect(within(detalle).getByRole('button', { name: 'Danza' })).toBeInTheDocument();
    expect(await findBox('Danza')).toHaveAccessibleName('Danza, Ministerio');
  });

  it('the Administrador renames a Unidad and changes its Tipo; the root keeps its name', async () => {
    inOrganization('ekklesia', ['admin_iglesia']);
    await openOrganigrama();
    fireEvent.click(await findBox('Iglesia Bautista Emanuel'));
    const raiz = await screen.findByRole('dialog', { name: 'Iglesia Bautista Emanuel' });
    expect(within(raiz).getByRole('button', { name: 'Agregar sub-Unidad' })).toBeInTheDocument();
    expect(within(raiz).queryByRole('button', { name: 'Renombrar' })).not.toBeInTheDocument();
    expect(within(raiz).queryByRole('button', { name: 'Cambiar Tipo' })).not.toBeInTheDocument();
    expect(within(raiz).queryByRole('button', { name: 'Mover' })).not.toBeInTheDocument();
    expect(within(raiz).getByText(/La raíz lleva el nombre de la Iglesia/)).toBeInTheDocument();

    fireEvent.click(within(raiz).getByRole('button', { name: 'Comité de Finanzas' }));
    const comite = await screen.findByRole('dialog', { name: 'Comité de Finanzas' });
    fireEvent.click(within(comite).getByRole('button', { name: 'Renombrar' }));
    fireEvent.change(within(comite).getByLabelText('Nombre'), {
      target: { value: 'Comité de Mayordomía' },
    });
    fireEvent.click(within(comite).getByRole('button', { name: 'Guardar nombre' }));

    expect(await within(comite).findByRole('status')).toHaveTextContent(
      'Unidad renombrada: «Comité de Mayordomía».',
    );
    expect(
      within(comite).getByRole('heading', { name: 'Comité de Mayordomía' }),
    ).toBeInTheDocument();

    fireEvent.click(within(comite).getByRole('button', { name: 'Cambiar Tipo' }));
    fireEvent.change(within(comite).getByLabelText('Tipo de unidad'), {
      target: { value: 'demo-tipo-ministerio' },
    });
    fireEvent.click(within(comite).getByRole('button', { name: 'Guardar Tipo' }));

    expect(await within(comite).findByRole('status')).toHaveTextContent(
      'Comité de Mayordomía ahora es Ministerio.',
    );
    expect(await findBox('Comité de Mayordomía')).toHaveAccessibleName(
      'Comité de Mayordomía, Ministerio',
    );
  });

  it('lists the archived sub-Unidades only with «Archivadas»', async () => {
    await openOrganigrama();
    fireEvent.click(await findBox('Iglesia Bautista Emanuel'));
    let raiz = await screen.findByRole('dialog', { name: 'Iglesia Bautista Emanuel' });
    expect(within(raiz).getByRole('button', { name: 'Consejo de Ancianos' })).toBeInTheDocument();
    expect(
      within(raiz).queryByRole('button', { name: 'Comité Pro-Templo' }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(raiz).getByRole('button', { name: 'Cerrar' }));

    fireEvent.click(screen.getByRole('checkbox', { name: 'Archivadas' }));
    fireEvent.click(await findBox('Iglesia Bautista Emanuel'));
    raiz = await screen.findByRole('dialog', { name: 'Iglesia Bautista Emanuel' });
    expect(within(raiz).getByRole('button', { name: 'Comité Pro-Templo' })).toBeInTheDocument();
  });

  it('an archived Unidad admits no new sub-Unidades, but is still renamed', async () => {
    inOrganization('ekklesia', ['admin_iglesia']);
    await openOrganigrama();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Archivadas' }));

    fireEvent.click(await findBox('Comité Pro-Templo'));

    const detalle = await screen.findByRole('dialog', { name: 'Comité Pro-Templo' });
    expect(
      within(detalle).getByText('Unidad archivada: no admite sub-Unidades ni Cargos nuevos.'),
    ).toBeInTheDocument();
    expect(
      within(detalle).queryByRole('button', { name: 'Agregar sub-Unidad' }),
    ).not.toBeInTheDocument();
    expect(
      within(detalle).queryByRole('button', { name: 'Asignar Cargo' }),
    ).not.toBeInTheDocument();
    expect(within(detalle).getByRole('button', { name: 'Cambiar Tipo' })).toBeInTheDocument();
    expect(within(detalle).queryByRole('button', { name: 'Archivar' })).not.toBeInTheDocument();

    fireEvent.click(within(detalle).getByRole('button', { name: 'Renombrar' }));
    fireEvent.change(within(detalle).getByLabelText('Nombre'), {
      target: { value: 'Comité Pro-Templo (2019)' },
    });
    fireEvent.click(within(detalle).getByRole('button', { name: 'Guardar nombre' }));

    expect(await within(detalle).findByRole('status')).toHaveTextContent(
      'Unidad renombrada: «Comité Pro-Templo (2019)».',
    );
  });

  it('Escape leaves a step for the detail, and nothing closes the dialog while saving', async () => {
    inOrganization('ekklesia', ['admin_iglesia']);
    let terminar: () => void = () => undefined;
    vi.spyOn(organizacionApi, 'renombrar').mockImplementation(
      (_iglesia, org) =>
        new Promise((resolve) => {
          terminar = () => resolve(org);
        }),
    );
    await openOrganigrama();
    fireEvent.click(await findBox('Comité de Finanzas'));
    const detalle = await screen.findByRole('dialog', { name: 'Comité de Finanzas' });

    fireEvent.click(within(detalle).getByRole('button', { name: 'Renombrar' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(within(detalle).queryByRole('form')).not.toBeInTheDocument();
    expect(within(detalle).getByRole('button', { name: 'Renombrar' })).toBeInTheDocument();

    fireEvent.click(within(detalle).getByRole('button', { name: 'Renombrar' }));
    fireEvent.click(within(detalle).getByRole('button', { name: 'Guardar nombre' }));
    expect(await within(detalle).findByRole('button', { name: 'Guardando…' })).toBeDisabled();
    expect(within(detalle).getByRole('button', { name: 'Cerrar' })).toBeDisabled();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Comité de Finanzas' })).toBeInTheDocument();

    terminar();
    expect(await within(detalle).findByRole('status')).toHaveTextContent('Unidad renombrada');
    expect(within(detalle).getByRole('button', { name: 'Cerrar' })).toBeEnabled();
  });

  it('says why a change was not saved, and keeps the form', async () => {
    inOrganization('ekklesia', ['admin_iglesia']);
    vi.spyOn(organizacionApi, 'agregarSubunidad').mockRejectedValueOnce(
      new Error('Una Unidad archivada no admite sub-Unidades nuevas.'),
    );
    await openOrganigrama();
    fireEvent.click(await findBox('Ministerio de Niños'));
    const detalle = await screen.findByRole('dialog', { name: 'Ministerio de Niños' });
    fireEvent.click(within(detalle).getByRole('button', { name: 'Agregar sub-Unidad' }));
    const form = within(detalle).getByRole('form', { name: 'Nueva sub-Unidad' });

    fireEvent.click(within(form).getByRole('button', { name: 'Agregar sub-Unidad' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Escribe el nombre de la Unidad.');

    fireEvent.change(within(form).getByLabelText('Nombre'), { target: { value: 'Cuna 2' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Agregar sub-Unidad' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'Una Unidad archivada no admite sub-Unidades nuevas.',
    );
    expect(within(form).getByLabelText('Nombre')).toHaveValue('Cuna 2');
  });

  it('shows the archived Unidades only with «Archivadas»', async () => {
    await openOrganigrama();
    await expectNoBox('Comité Pro-Templo');

    fireEvent.click(screen.getByRole('checkbox', { name: 'Archivadas' }));

    const archivada = await findBox('Comité Pro-Templo');
    expect(archivada).toHaveAccessibleName('Comité Pro-Templo, Comité, archivada');
    expect(archivada.closest('.org-box')).toHaveClass('is-archived');
    expect(
      within(navigator()).getByRole('button', { name: 'Comité Pro-Templo, Comité, archivada' }),
    ).toBeInTheDocument();
  });

  it('expands every branch and collapses back to the first level', async () => {
    await openOrganigrama();

    fireEvent.click(screen.getByRole('button', { name: 'Expandir todo' }));
    expect(await findBox('Discipulado de Adolescentes')).toBeInTheDocument();
    expect(await findBox('Misiones')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Contraer' }));
    await expectNoBox('Misiones');
    expect(await findBox('Ministerio de Evangelismo')).toBeInTheDocument();
  });

  it('says so when the Organigrama cannot be loaded, and retries', async () => {
    const cargar = vi
      .spyOn(organizacionApi, 'cargar')
      .mockRejectedValueOnce(new Error('No se pudo cargar el Organigrama: sin red'));

    render(<OrganigramaPage />);

    expect(await screen.findByRole('alert')).toHaveTextContent('sin red');
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }));
    expect(
      await screen.findByRole('heading', { name: 'Estructura y Ministerios' }),
    ).toBeInTheDocument();
    expect(cargar).toHaveBeenCalledTimes(2);
  });

  it('is only for Iglesias', () => {
    inOrganization('ong');

    render(<OrganigramaPage />);

    expect(
      screen.getByText('El Organigrama está disponible para las Iglesias.'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Organigrama' })).not.toBeInTheDocument();
  });
});

// ── Cargos (#96): leaders and Personas in the boxes, the navigator and the detail ─────────
describe('OrganigramaPage: the Cargos of the Iglesia (simulation)', () => {
  beforeEach(() => {
    localStorage.clear();
    // The demo directory, as Personas of the Iglesia of the tests.
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify(personasDemoIglesia().map((p) => ({ ...p, ong_id: 'iglesia-1' }))),
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('each box says its leaders and how many Personas have a Cargo, or «Sin líder»', async () => {
    inOrganization('ekklesia', ['secretario']);
    await openOrganigrama();

    const jovenes = await findBox('Ministerio de Jóvenes');
    expect(jovenes).toHaveAccessibleDescription('Líderes: Andrés Rojas, Carmen Díaz. 4 Personas.');
    expect(jovenes).toHaveTextContent('Andrés Rojas');
    expect(jovenes).toHaveTextContent('Carmen Díaz');
    expect(jovenes).toHaveTextContent('4 Personas');
    expect(await findBox('Consejo de Diáconos')).toHaveAccessibleDescription(
      'Sin líder. 1 Persona.',
    );
    expect(await findBox('Iglesia Bautista Emanuel')).toHaveAccessibleDescription(
      'Líderes: Pedro Salazar, Lucía Fernández. 2 Personas.',
    );
    expect(
      within(navigator()).getByRole('button', { name: 'Ministerio de Jóvenes, Ministerio' }),
    ).toHaveAccessibleDescription('Líderes: Andrés Rojas, Carmen Díaz. 4 Personas.');
    expect(within(navigator()).getByText('Ministerio · 4 Personas')).toBeInTheDocument();
  });

  it('a box with more than two leaders names two and shows «+N»', async () => {
    inOrganization('ekklesia', ['secretario']);
    const iglesia = { id: 'iglesia-1', nombre: 'Iglesia Bautista Emanuel' };
    const [org, cargos, [pedro]] = await Promise.all([
      organizacionApi.cargar(iglesia),
      organizacionApi.cargar(iglesia).then((o) => cargosApi.cargar(iglesia, o, SECRETARIA)),
      cargosApi.buscarPersonas(iglesia, 'salazar'),
    ]);
    await cargosApi.asignar(
      iglesia,
      org,
      cargos,
      { persona: pedro, unidadId: 'demo-u-jovenes', cargoId: 'demo-cargo-lider' },
      SECRETARIA,
    );

    await openOrganigrama();

    const jovenes = await findBox('Ministerio de Jóvenes');
    // What the box shows; the summary for a screen reader names every leader.
    const visibles = jovenes.querySelector('.org-box-lideres');
    expect(visibles).toHaveTextContent('Andrés Rojas');
    expect(visibles).toHaveTextContent('Pedro Salazar');
    expect(visibles).not.toHaveTextContent('Carmen Díaz');
    expect(visibles).toHaveTextContent('+1');
    expect(jovenes).toHaveAccessibleDescription(
      'Líderes: Andrés Rojas, Pedro Salazar, Carmen Díaz. 5 Personas.',
    );
  });

  it('the detail lists the leaders, the integrantes with their Cargo and Condición, and the history', async () => {
    inOrganization('ekklesia', ['secretario']);
    await openOrganigrama();

    fireEvent.click(await findBox('Ministerio de Caballeros'));
    const caballeros = await screen.findByRole('dialog', { name: 'Ministerio de Caballeros' });
    expect(within(caballeros).getByText('Sin líder.')).toBeInTheDocument();
    const historial = within(caballeros).getByRole('region', { name: 'Historial de Cargos' });
    expect(await within(historial).findByText('Miguel Paredes · Líder')).toBeInTheDocument();
    expect(within(historial).getByText('Del 06/02/2022 al 19/04/2026')).toBeInTheDocument();
    expect(
      within(historial).getByText(
        'Asignado por Secretaría de la Iglesia · terminado por Secretaría de la Iglesia',
      ),
    ).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    fireEvent.click(await findBox('Ministerio de Jóvenes'));
    const jovenes = await screen.findByRole('dialog', { name: 'Ministerio de Jóvenes' });
    const lideres = within(jovenes).getByRole('region', { name: 'Líderes' });
    expect(
      within(lideres)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['ARAndrés RojasLíder', 'CDCarmen DíazColíder']);
    const integrantes = within(jovenes).getByRole('region', { name: 'Integrantes (4)' });
    expect(within(integrantes).getByText('Javier Torres').closest('li')).toHaveTextContent(
      'Javier TorresMiembroVisitante',
    );
    expect(await within(jovenes).findByText('Sofía Herrera · Miembro')).toBeInTheDocument();
  });

  it('a Líder enters at their Unidad, and outside their Alcance sees only structure and leaders', async () => {
    comoLiderDeJovenes();
    await openOrganigrama();

    // Their branch is open; the others are not.
    expect(await findBox('Adolescentes')).toHaveAccessibleDescription('Sin líder. Sin Personas.');
    await expectNoBox('Misiones');
    const jovenes = await findBox('Ministerio de Jóvenes');
    expect(jovenes).toHaveTextContent('4 Personas');
    expect(jovenes.closest('.org-box')).not.toHaveClass('is-fuera');

    const damas = await findBox('Ministerio de Damas');
    expect(damas).toHaveAccessibleDescription('Líder: Lucía Fernández. Fuera de tu Alcance.');
    expect(damas.closest('.org-box')).toHaveClass('is-fuera');
    expect(screen.queryByText(/Todavía no tienes Alcance/)).not.toBeInTheDocument();

    fireEvent.click(damas);
    const detalle = await screen.findByRole('dialog', { name: 'Ministerio de Damas' });
    expect(
      within(detalle).getByText(
        'Esta Unidad está fuera de tu Alcance: ves su estructura y sus líderes, pero no a sus integrantes.',
      ),
    ).toBeInTheDocument();
    expect(within(detalle).getByRole('region', { name: 'Líderes' })).toHaveTextContent(
      'Lucía Fernández',
    );
    expect(within(detalle).queryByRole('region', { name: /Integrantes/ })).toBeNull();
    expect(within(detalle).queryByRole('region', { name: 'Historial de Cargos' })).toBeNull();
    expect(within(detalle).queryByRole('button', { name: 'Asignar Cargo' })).toBeNull();
  });

  it.each([
    { roles: ['pastor'], aviso: true },
    { roles: ['lider_ministerio'], aviso: true },
    { roles: ['tesorero', 'lider_ministerio'], aviso: false },
    { roles: ['auditor_iglesia'], aviso: false },
  ])(
    '$roles without a Persona: «Todavía no tienes Alcance» is $aviso',
    async ({ roles, aviso }) => {
      inOrganization('ekklesia', roles);
      await openOrganigrama();

      expect(screen.queryAllByText(/^Todavía no tienes Alcance/)).toHaveLength(aviso ? 1 : 0);
    },
  );

  it('shows the Organigrama without its Cargos when they cannot be read, and says so', async () => {
    inOrganization('ekklesia', ['secretario']);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(cargosApi, 'cargar').mockRejectedValueOnce(new Error('sin red'));

    await openOrganigrama();

    expect(
      screen.getByText(
        'No pudimos cargar los Cargos de la Iglesia. El Organigrama se muestra sin líderes ni Personas.',
      ),
    ).toBeInTheDocument();
    const jovenes = await findBox('Ministerio de Jóvenes');
    expect(jovenes).not.toHaveAccessibleDescription();
    expect(jovenes).not.toHaveTextContent('Personas');
  });

  it('says why the history could not be read, and retries', async () => {
    inOrganization('ekklesia', ['secretario']);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const historial = vi
      .spyOn(cargosApi, 'historial')
      .mockRejectedValueOnce(new Error('No se pudo cargar el historial de Cargos de la Unidad.'));
    await openOrganigrama();

    fireEvent.click(await findBox('Ministerio de Jóvenes'));
    const detalle = await screen.findByRole('dialog', { name: 'Ministerio de Jóvenes' });
    expect(await within(detalle).findByRole('alert')).toHaveTextContent(
      'No se pudo cargar el historial de Cargos de la Unidad.',
    );
    fireEvent.click(within(detalle).getByRole('button', { name: 'Reintentar' }));

    expect(await within(detalle).findByText('Sofía Herrera · Miembro')).toBeInTheDocument();
    expect(historial).toHaveBeenCalledTimes(2);
  });
});

describe('OrganigramaPage: assigning and ending Cargos (simulation)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify(personasDemoIglesia().map((p) => ({ ...p, ong_id: 'iglesia-1' }))),
    );
    inOrganization('ekklesia', ['secretario']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function abrirAsignar(unidad: string) {
    const detalle = await abrirDetalle(unidad);
    fireEvent.click(within(detalle).getByRole('button', { name: 'Asignar Cargo' }));
    return { detalle, form: within(detalle).getByRole('form', { name: 'Asignar Cargo' }) };
  }

  /** Searches by part of the name and picks the Persona from the results. */
  async function elegirPersona(form: HTMLElement, texto: string, nombre: string) {
    fireEvent.change(within(form).getByLabelText('Persona'), { target: { value: texto } });
    fireEvent.click(await within(form).findByRole('button', { name: new RegExp(`^${nombre}`) }));
  }

  it('gives a Cargo to a Persona of the Iglesia, and the box shows it without reloading', async () => {
    const { detalle, form } = await abrirAsignar('Ministerio de Damas');
    expect(within(form).getByLabelText('Persona')).toHaveFocus();

    await elegirPersona(form, 'salazar', 'Pedro Salazar');
    expect(within(form).getByRole('group', { name: 'Persona elegida' })).toHaveFocus();
    fireEvent.click(within(form).getByRole('button', { name: 'Cambiar Persona' }));
    expect(within(form).getByLabelText('Persona')).toHaveFocus();
    await elegirPersona(form, 'salazar', 'Pedro Salazar');
    fireEvent.click(within(form).getByRole('radio', { name: 'Colíder' }));
    expect(within(form).queryByText(/no Miembro formal/)).not.toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Asignar Cargo' }));

    expect(
      await within(detalle).findByText('Pedro Salazar ahora es Colíder en Ministerio de Damas.'),
    ).toBeInTheDocument();
    expect(await within(detalle).findByText('Pedro Salazar · Colíder')).toBeInTheDocument();
    expect(within(detalle).getByText('Asignado por Marta Ruiz')).toBeInTheDocument();

    await cerrar(detalle);
    expect(await findBox('Ministerio de Damas')).toHaveAccessibleDescription(
      'Líderes: Lucía Fernández, Pedro Salazar. 2 Personas.',
    );
  });

  it('registers someone not in the Iglesia as Visitante with the Cargo (#98)', async () => {
    const { detalle, form } = await abrirAsignar('Ministerio de Damas');
    expect(
      within(form).queryByRole('button', { name: 'Registrar Visitante nuevo' }),
    ).not.toBeInTheDocument();

    fireEvent.change(within(form).getByLabelText('Persona'), { target: { value: 'nora  vega' } });
    expect(
      await within(form).findByText('Nadie activo con ese nombre en la Iglesia.'),
    ).toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Registrar Visitante nuevo' }));

    const nueva = within(form).getByRole('group', { name: 'Visitante nuevo' });
    expect(within(nueva).getByLabelText('Nombre')).toHaveFocus();
    expect(within(nueva).getByLabelText('Nombre')).toHaveValue('nora');
    expect(within(nueva).getByLabelText('Apellido')).toHaveValue('vega');
    fireEvent.change(within(nueva).getByLabelText('Nombre'), { target: { value: 'Nora' } });
    fireEvent.change(within(nueva).getByLabelText('Apellido'), { target: { value: 'Vega' } });
    fireEvent.change(within(nueva).getByLabelText('Fecha de nacimiento'), {
      target: { value: '2001-05-14' },
    });
    fireEvent.click(within(form).getByRole('radio', { name: 'Líder' }));
    expect(
      within(form).getByText(
        'Líder es un Cargo de liderazgo y la Persona nueva entra como Visitante, no Miembro formal. Puedes asignarlo igual.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Registrar y asignar' }));

    expect(
      await within(detalle).findByText(
        'Se registró a Nora Vega como Visitante; ahora es Líder en Ministerio de Damas.',
      ),
    ).toBeInTheDocument();
    const integrantes = within(detalle).getByRole('region', { name: 'Integrantes (2)' });
    expect(integrantes).toHaveTextContent('Nora Vega');
    expect(integrantes).toHaveTextContent('Visitante');
    const directorio = JSON.parse(localStorage.getItem('cnbv_beneficiaries') ?? '[]');
    expect(directorio[0]).toMatchObject({
      nombre: 'Nora',
      apellido: 'Vega',
      fecha_nacimiento: '2001-05-14',
      condicion: 'visitante',
    });
  });

  it('asks for what the new Visitante is missing, and goes back to the search', async () => {
    const { form } = await abrirAsignar('Ministerio de Damas');
    fireEvent.change(within(form).getByLabelText('Persona'), { target: { value: 'rita' } });
    fireEvent.click(await within(form).findByRole('button', { name: 'Registrar Visitante nuevo' }));
    fireEvent.click(within(form).getByRole('radio', { name: 'Miembro' }));

    fireEvent.click(within(form).getByRole('button', { name: 'Registrar y asignar' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'Escribe el nombre y el apellido del Visitante.',
    );
    fireEvent.change(within(form).getByLabelText('Apellido'), { target: { value: 'Paz' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Registrar y asignar' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'Escribe la fecha de nacimiento del Visitante.',
    );

    fireEvent.click(
      within(form).getByRole('button', { name: 'Buscar a la Persona en la Iglesia' }),
    );
    // The error spoke of the Visitante's fields, which are gone.
    expect(within(form).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(form).getByLabelText('Persona')).toHaveFocus();
    expect(within(form).getByLabelText('Persona')).toHaveValue('rita');
    expect(within(form).getByRole('button', { name: 'Asignar Cargo' })).toBeInTheDocument();
  });

  it('warns when a Cargo de liderazgo goes to someone who is not a Miembro formal, and explains the replacement', async () => {
    const { detalle, form } = await abrirAsignar('Ministerio de Jóvenes');

    await elegirPersona(form, 'torres', 'Javier Torres');
    expect(
      within(form).getByText(
        'Javier Torres ya es Miembro en esta Unidad. Si eliges otro Cargo, ese termina hoy y empieza el nuevo.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(within(form).getByRole('radio', { name: 'Colíder' }));
    expect(
      within(form).getByText(
        'Colíder es un Cargo de liderazgo y Javier Torres es Visitante, no Miembro formal. Puedes asignarlo igual.',
      ),
    ).toBeInTheDocument();
    fireEvent.click(within(form).getByRole('button', { name: 'Asignar Cargo' }));

    expect(
      await within(detalle).findByText(
        'Javier Torres ahora es Colíder en Ministerio de Jóvenes. Su Cargo de Miembro terminó hoy.',
      ),
    ).toBeInTheDocument();
    await cerrar(detalle);
    expect(await findBox('Ministerio de Jóvenes')).toHaveAccessibleDescription(
      'Líderes: Andrés Rojas, Carmen Díaz, Javier Torres. 4 Personas.',
    );
  });

  it('refuses the Cargo the Persona already has in the Unidad, and asks for what is missing', async () => {
    const { form } = await abrirAsignar('Ministerio de Jóvenes');

    fireEvent.click(within(form).getByRole('button', { name: 'Asignar Cargo' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Busca y elige a la Persona.');

    await elegirPersona(form, 'rojas', 'Andrés Rojas');
    fireEvent.click(within(form).getByRole('button', { name: 'Asignar Cargo' }));
    expect(within(form).getByRole('alert')).toHaveTextContent('Elige un Cargo.');

    fireEvent.click(within(form).getByRole('radio', { name: 'Líder' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Asignar Cargo' }));
    expect(within(form).getByRole('alert')).toHaveTextContent(
      'Andrés Rojas ya es Líder en esta Unidad.',
    );
  });

  it('finds nobody Inactivo, and says why a search failed', async () => {
    const { form } = await abrirAsignar('Ministerio de Jóvenes');
    fireEvent.change(within(form).getByLabelText('Persona'), { target: { value: 'paredes' } });
    expect(
      await within(form).findByText('Nadie activo con ese nombre en la Iglesia.'),
    ).toBeInTheDocument();

    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(cargosApi, 'buscarPersonas').mockRejectedValue(
      new Error('No se pudo buscar Personas. Revisa tu conexión.'),
    );
    fireEvent.change(within(form).getByLabelText('Persona'), { target: { value: 'pedro' } });
    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'No se pudo buscar Personas. Revisa tu conexión.',
    );
  });

  it('ends a Cargo after confirming it, and the history keeps who ended it', async () => {
    const detalle = await abrirDetalle('Ministerio de Jóvenes');

    fireEvent.click(
      within(detalle).getByRole('button', { name: 'Terminar el Cargo de Sofía Herrera (Miembro)' }),
    );
    const form = within(detalle).getByRole('form', { name: 'Terminar Cargo' });
    expect(form).toHaveTextContent(
      'Sofía Herrera deja de ser Miembro en Ministerio de Jóvenes. El Cargo termina hoy y queda en el historial.',
    );
    expect(within(form).getByRole('button', { name: 'Terminar Cargo' })).toHaveFocus();
    fireEvent.click(within(form).getByRole('button', { name: 'Terminar Cargo' }));

    expect(
      await within(detalle).findByText('El Cargo de Miembro de Sofía Herrera terminó hoy.'),
    ).toBeInTheDocument();
    expect(within(detalle).getByRole('region', { name: 'Integrantes (3)' })).not.toHaveTextContent(
      'Sofía Herrera',
    );
    expect(
      await within(detalle).findByText(
        'Asignado por Secretaría de la Iglesia · terminado por Marta Ruiz',
      ),
    ).toBeInTheDocument();

    await cerrar(detalle);
    expect(await findBox('Ministerio de Jóvenes')).toHaveAccessibleDescription(
      'Líderes: Andrés Rojas, Carmen Díaz. 3 Personas.',
    );
  });

  it('a Líder gives and ends Cargos in their Alcance, but those of leadership are blocked', async () => {
    comoLiderDeJovenes();
    const { detalle, form } = await abrirAsignar('Ministerio de Jóvenes');

    for (const nombre of ['Pastor', 'Copastor', 'Líder', 'Colíder']) {
      const chip = within(form).getByRole('radio', { name: nombre });
      expect(chip).toBeDisabled();
      expect(chip.closest('label')).toHaveAttribute(
        'title',
        'Solo Administración asigna Cargos de liderazgo',
      );
    }
    expect(within(form).getByText(/De quien está fuera de tu Alcance/)).toBeInTheDocument();

    // Carmen is a Colíder there: a Líder does not replace that Cargo.
    await elegirPersona(form, 'carmen', 'Carmen Díaz');
    fireEvent.click(within(form).getByRole('radio', { name: 'Miembro' }));
    fireEvent.click(within(form).getByRole('button', { name: 'Asignar Cargo' }));
    expect(await within(form).findByRole('alert')).toHaveTextContent(/Cargos de liderazgo/);

    fireEvent.click(within(form).getByRole('button', { name: 'Cambiar Persona' }));
    await elegirPersona(form, 'salazar', 'Pedro Salazar');
    fireEvent.click(within(form).getByRole('button', { name: 'Asignar Cargo' }));
    await within(detalle).findByText('Pedro Salazar ahora es Miembro en Ministerio de Jóvenes.');

    expect(
      within(detalle)
        .getAllByRole('button', { name: /^Terminar el Cargo/ })
        .map((b) => b.getAttribute('aria-label')),
    ).toEqual([
      'Terminar el Cargo de Javier Torres (Miembro)',
      'Terminar el Cargo de Pedro Salazar (Miembro)',
      'Terminar el Cargo de Sofía Herrera (Miembro)',
    ]);
  });
});

describe('OrganigramaPage: archiving a Unidad (simulation)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify(personasDemoIglesia().map((p) => ({ ...p, ong_id: 'iglesia-1' }))),
    );
    inOrganization('ekklesia', ['secretario']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('names the Cargos that end before archiving, then goes on at the Unidad superior', async () => {
    const detalle = await abrirDetalle('Consejo de Diáconos');
    fireEvent.click(within(detalle).getByRole('button', { name: 'Archivar' }));

    const form = within(detalle).getByRole('form', { name: 'Archivar Unidad' });
    expect(form).toHaveTextContent('Este Cargo termina hoy y queda en su historial:');
    expect(within(form).getByRole('listitem')).toHaveTextContent('Andrés Rojas, Diácono');
    // Irreversible: «Cancelar» takes the focus, and both buttons say what ends.
    expect(within(form).getByRole('button', { name: 'Cancelar' })).toHaveFocus();
    expect(within(form).getByRole('button', { name: 'Cancelar' })).toHaveAccessibleDescription(
      /Andrés Rojas, Diácono/,
    );
    const archivar = within(form).getByRole('button', { name: 'Archivar' });
    expect(archivar).toHaveAccessibleDescription(/Andrés Rojas, Diácono/);
    fireEvent.click(archivar);

    const raiz = await screen.findByRole('dialog', { name: 'Iglesia Bautista Emanuel' });
    expect(within(raiz).getByRole('status')).toHaveTextContent(
      'Se archivó Consejo de Diáconos. Su Cargo activo terminó hoy.',
    );
    const titulo = within(raiz).getByRole('heading', { name: 'Iglesia Bautista Emanuel' });
    expect(titulo).toHaveFocus();
    expect(titulo).toHaveAccessibleDescription(
      'Se archivó Consejo de Diáconos. Su Cargo activo terminó hoy.',
    );
    expect(
      within(raiz).queryByRole('button', { name: 'Consejo de Diáconos' }),
    ).not.toBeInTheDocument();
    await cerrar(raiz);
    await expectNoBox('Consejo de Diáconos');

    // Archived, it keeps its history: the Cargo ended by whoever archived it,
    // and the Cargos on screen were read again.
    fireEvent.click(screen.getByRole('checkbox', { name: 'Archivadas' }));
    fireEvent.click(await findBox('Consejo de Diáconos'));
    const archivada = await screen.findByRole('dialog', { name: 'Consejo de Diáconos' });
    expect(await within(archivada).findByText(/terminado por Marta Ruiz/)).toBeInTheDocument();
    expect(within(archivada).getByRole('region', { name: 'Integrantes (0)' })).toBeInTheDocument();
    expect(within(archivada).queryByRole('button', { name: 'Archivar' })).not.toBeInTheDocument();
  });

  it('says why a Unidad with active sub-Unidades is not archived, and opens them', async () => {
    const detalle = await abrirDetalle('Ministerio de Alabanza');
    fireEvent.click(within(detalle).getByRole('button', { name: 'Archivar' }));

    const paso = within(detalle).getByRole('region', { name: 'Archivar Unidad' });
    const volver = within(paso).getByRole('button', { name: 'Volver' });
    expect(volver).toHaveFocus();
    expect(volver).toHaveAccessibleDescription(
      'No se puede archivar «Ministerio de Alabanza» mientras tenga sub-Unidades activas: archívalas o muévelas primero.',
    );
    expect(
      within(within(paso).getByRole('list', { name: 'Sub-Unidades activas' }))
        .getAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(['Coro', 'Sonido y Multimedia']);
    expect(within(paso).queryByRole('button', { name: 'Archivar' })).not.toBeInTheDocument();

    fireEvent.click(within(paso).getByRole('button', { name: 'Coro' }));
    expect(await screen.findByRole('dialog', { name: 'Coro' })).toBeInTheDocument();
  });

  it('with «Archivadas» on, the archived Unidad stays open, marked', async () => {
    await openOrganigrama();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Archivadas' }));
    fireEvent.click(await findBox('Comité de Eventos'));
    const detalle = await screen.findByRole('dialog', { name: 'Comité de Eventos' });
    fireEvent.click(within(detalle).getByRole('button', { name: 'Archivar' }));
    const form = within(detalle).getByRole('form', { name: 'Archivar Unidad' });
    fireEvent.click(within(form).getByRole('button', { name: 'Archivar' }));

    expect(await within(detalle).findByRole('status')).toHaveTextContent(
      'Se archivó Comité de Eventos.',
    );
    expect(screen.getByRole('dialog', { name: 'Comité de Eventos' })).toHaveTextContent(
      'Comité · archivada',
    );
    expect(await findBox('Comité de Eventos')).toHaveAccessibleName(
      'Comité de Eventos, Comité, archivada',
    );
  });

  it('says why archiving failed, and keeps the step', async () => {
    vi.spyOn(organizacionApi, 'archivar').mockRejectedValue(
      new Error('No se pudo guardar el cambio en el Organigrama. Inténtalo de nuevo.'),
    );
    const detalle = await abrirDetalle('Comité de Eventos');
    fireEvent.click(within(detalle).getByRole('button', { name: 'Archivar' }));
    const form = within(detalle).getByRole('form', { name: 'Archivar Unidad' });
    expect(form).toHaveTextContent('No tiene Cargos activos.');

    fireEvent.click(within(form).getByRole('button', { name: 'Archivar' }));

    expect(await within(form).findByRole('alert')).toHaveTextContent(
      'No se pudo guardar el cambio en el Organigrama. Inténtalo de nuevo.',
    );
    expect(within(form).getByRole('button', { name: 'Archivar' })).toBeEnabled();
  });

  it('still archives when the Cargos could not be read, and says the active ones end', async () => {
    vi.spyOn(cargosApi, 'cargar').mockRejectedValue(new Error('sin red'));
    const detalle = await abrirDetalle('Consejo de Diáconos');
    fireEvent.click(within(detalle).getByRole('button', { name: 'Archivar' }));
    const form = within(detalle).getByRole('form', { name: 'Archivar Unidad' });
    expect(form).toHaveTextContent(
      'No pudimos leer sus Cargos: los que tenga activos terminarán hoy.',
    );

    fireEvent.click(within(form).getByRole('button', { name: 'Archivar' }));

    const raiz = await screen.findByRole('dialog', { name: 'Iglesia Bautista Emanuel' });
    expect(within(raiz).getByRole('status')).toHaveTextContent(
      'Se archivó Consejo de Diáconos. Si tenía Cargos activos, terminaron hoy.',
    );
  });

  it('the root is never archived', async () => {
    const detalle = await abrirDetalle('Iglesia Bautista Emanuel');
    expect(within(detalle).queryByRole('button', { name: 'Archivar' })).not.toBeInTheDocument();
  });

  it('a Pastor archives nothing', async () => {
    inOrganization('ekklesia', ['pastor']);
    const detalle = await abrirDetalle('Ministerio de Damas');
    expect(within(detalle).queryByRole('button', { name: 'Archivar' })).not.toBeInTheDocument();
  });
});

describe('OrganigramaPage: the Personas tab (simulation)', () => {
  const IGLESIA = { id: 'iglesia-1', nombre: 'Iglesia Bautista Emanuel' };

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify(personasDemoIglesia().map((p) => ({ ...p, ong_id: 'iglesia-1' }))),
    );
  });

  async function abrirPersonas() {
    await openOrganigrama();
    fireEvent.click(within(navigator()).getByRole('tab', { name: 'Personas' }));
    return within(navigator()).getByRole('list', { name: 'Personas' });
  }

  /** The boxes highlighted, by name: the order of the DOM says nothing. */
  const resaltadas = () =>
    [...chart().querySelectorAll('.org-box.is-persona .org-box-main')]
      .map((box) => box.getAttribute('aria-label') ?? '')
      .sort((a, b) => a.localeCompare(b, 'es'));

  it('lists every Persona of the Iglesia, by name, with her Condición and how many Cargos she has', async () => {
    inOrganization('ekklesia', ['secretario']);
    const lista = await abrirPersonas();

    const filas = within(lista).getAllByRole('button');
    // Miguel and Rosa have no Cargo now, and are Inactivas: they are listed too.
    expect(filas.map((f) => f.querySelector('.org-persona-nombre')?.textContent)).toEqual([
      'Andrés Rojas',
      'Carmen Díaz',
      'Javier Torres',
      'Lucía Fernández',
      'Miguel Paredes',
      'Pedro Salazar',
      'Rosa Villalobos',
      'Sofía Herrera',
    ]);
    expect(filas[0]).toHaveTextContent('Andrés RojasCongregante2 Cargos');
    expect(filas[2]).toHaveTextContent('Javier TorresVisitante1 Cargo');
    expect(filas[4]).toHaveTextContent('Miguel ParedesInactivoSin Cargos');

    fireEvent.change(within(navigator()).getByRole('searchbox', { name: 'Buscar Persona' }), {
      target: { value: 'fer' },
    });
    expect(
      within(lista)
        .getAllByRole('button')
        .map((f) => f.textContent),
    ).toEqual(['Lucía FernándezMiembro formal2 Cargos']);
  });

  it('highlights every Unidad of the Persona chosen, with her Cargo, and opens her branches', async () => {
    inOrganization('ekklesia', ['secretario']);
    // Carmen also serves in Adolescentes, a sub-Unidad of Jóvenes the chart starts with closed.
    const org = await organizacionApi.cargar(IGLESIA);
    const cargos = await cargosApi.cargar(IGLESIA, org, SECRETARIA);
    await cargosApi.asignar(
      IGLESIA,
      org,
      cargos,
      {
        persona: { id: 'demo-persona-4', nombre: 'Carmen Díaz', condicion: 'congregante' },
        unidadId: 'demo-u-adolescentes',
        cargoId: 'demo-cargo-miembro',
      },
      SECRETARIA,
    );
    const lista = await abrirPersonas();
    await expectNoBox('Adolescentes');

    fireEvent.click(within(lista).getByRole('button', { name: /^Carmen Díaz/ }));

    expect(within(lista).getByRole('button', { name: /^Carmen Díaz/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await findBox('Adolescentes')).toHaveAccessibleDescription(
      'Carmen Díaz es Miembro. Sin líder. 1 Persona.',
    );
    expect(await findBox('Ministerio de Alabanza')).toHaveAccessibleDescription(
      /^Carmen Díaz es Líder\. /,
    );
    expect(resaltadas()).toEqual([
      'Adolescentes, Ministerio',
      'Ministerio de Alabanza, Ministerio',
      'Ministerio de Jóvenes, Ministerio',
    ]);
    expect(within(navigator()).getByRole('status')).toHaveTextContent(
      'Carmen Díaz: 3 Unidades resaltadas en el organigrama.',
    );
    expect(
      within(navigator())
        .getByRole('list', { name: 'Cargos de Carmen Díaz' })
        .querySelectorAll('li'),
    ).toHaveLength(3);
  });

  it('opens a Unidad from the card, and stops highlighting when asked or when leaving the tab', async () => {
    inOrganization('ekklesia', ['secretario']);
    const lista = await abrirPersonas();
    fireEvent.click(within(lista).getByRole('button', { name: /^Pedro Salazar/ }));
    const tarjeta = within(navigator()).getByRole('region', { name: 'Pedro Salazar' });

    fireEvent.click(
      within(tarjeta).getByRole('button', { name: 'Anciano en Consejo de Ancianos' }),
    );
    const detalle = await screen.findByRole('dialog', { name: 'Consejo de Ancianos' });
    await cerrar(detalle);

    fireEvent.click(
      within(tarjeta).getByRole('button', { name: 'Dejar de resaltar a Pedro Salazar' }),
    );
    await waitFor(() => expect(resaltadas()).toEqual([]));
    expect(within(navigator()).queryByRole('region')).not.toBeInTheDocument();
    // The card went away with the focus: it goes back to her row.
    expect(within(lista).getByRole('button', { name: /^Pedro Salazar/ })).toHaveFocus();

    fireEvent.click(within(lista).getByRole('button', { name: /^Lucía Fernández/ }));
    await waitFor(() => expect(resaltadas()).toHaveLength(2));
    fireEvent.click(within(navigator()).getByRole('tab', { name: 'Unidades' }));
    await waitFor(() => expect(resaltadas()).toEqual([]));
  });

  it('chooses a Persona without Cargos: nothing lights up, and her card says why', async () => {
    inOrganization('ekklesia', ['secretario']);
    const lista = await abrirPersonas();

    fireEvent.click(within(lista).getByRole('button', { name: /^Miguel Paredes/ }));

    const tarjeta = within(navigator()).getByRole('region', { name: 'Miguel Paredes' });
    expect(tarjeta).toHaveTextContent('Inactivo');
    expect(tarjeta).toHaveTextContent('Sin Cargos activos.');
    expect(within(navigator()).getByRole('status')).toHaveTextContent(
      'Miguel Paredes no tiene Cargos activos: ninguna Unidad resaltada.',
    );
    expect(resaltadas()).toEqual([]);
  });

  it('keeps a Persona chosen when her last Cargo ends, and lights up her next one', async () => {
    inOrganization('ekklesia', ['secretario']);
    const lista = await abrirPersonas();
    fireEvent.click(within(lista).getByRole('button', { name: /^Sofía Herrera/ }));
    fireEvent.click(
      within(navigator()).getByRole('button', { name: 'Miembro en Ministerio de Jóvenes' }),
    );
    const detalle = await screen.findByRole('dialog', { name: 'Ministerio de Jóvenes' });

    fireEvent.click(
      within(detalle).getByRole('button', { name: 'Terminar el Cargo de Sofía Herrera (Miembro)' }),
    );
    const terminar = within(detalle).getByRole('form', { name: 'Terminar Cargo' });
    fireEvent.click(within(terminar).getByRole('button', { name: 'Terminar Cargo' }));
    await within(detalle).findByText('El Cargo de Miembro de Sofía Herrera terminó hoy.');
    expect(resaltadas()).toEqual([]);
    expect(within(navigator()).getByRole('region', { name: 'Sofía Herrera' })).toHaveTextContent(
      'Sin Cargos activos.',
    );

    // Still chosen, her new Cargo lights up.
    fireEvent.click(within(detalle).getByRole('button', { name: 'Asignar Cargo' }));
    const asignar = within(detalle).getByRole('form', { name: 'Asignar Cargo' });
    fireEvent.change(within(asignar).getByLabelText('Persona'), { target: { value: 'herrera' } });
    fireEvent.click(await within(asignar).findByRole('button', { name: /^Sofía Herrera/ }));
    fireEvent.click(within(asignar).getByRole('radio', { name: 'Miembro' }));
    fireEvent.click(within(asignar).getByRole('button', { name: 'Asignar Cargo' }));
    await within(detalle).findByText('Sofía Herrera ahora es Miembro en Ministerio de Jóvenes.');
    expect(resaltadas()).toEqual(['Ministerio de Jóvenes, Ministerio']);
    expect(
      within(navigator()).getByRole('button', { name: 'Miembro en Ministerio de Jóvenes' }),
    ).toBeInTheDocument();
  });

  it('opens on the Unidad an address asks for, its branch open and its detail shown', async () => {
    inOrganization('ekklesia', ['secretario']);
    render(<OrganigramaPage search="?unidad=demo-u-adolescentes" />);

    const detalle = await screen.findByRole('dialog', { name: 'Adolescentes' });
    const caja = await findBox('Adolescentes');
    expect(caja).toHaveAttribute('aria-pressed', 'true');
    // Nothing opened it on the page: closing it leaves the focus on its box.
    await cerrar(detalle);
    expect(caja).toHaveFocus();
  });

  it('opens as usual when the Unidad of the address is not there', async () => {
    inOrganization('ekklesia', ['secretario']);
    render(<OrganigramaPage search="?unidad=otra-iglesia" />);

    await screen.findByRole('heading', { name: 'Estructura y Ministerios' });
    await findBox('Iglesia Bautista Emanuel');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await expectNoBox('Adolescentes');
  });

  it('moves between the tabs with the arrow keys', async () => {
    inOrganization('ekklesia', ['secretario']);
    await openOrganigrama();
    const unidades = within(navigator()).getByRole('tab', { name: 'Unidades' });
    unidades.focus();

    fireEvent.keyDown(unidades, { key: 'ArrowRight' });

    const personas = within(navigator()).getByRole('tab', { name: 'Personas' });
    expect(personas).toHaveFocus();
    expect(personas).toHaveAttribute('aria-selected', 'true');
    expect(personas).toHaveAttribute('tabindex', '0');
    expect(unidades).toHaveAttribute('tabindex', '-1');
    expect(within(navigator()).getByRole('tabpanel', { name: 'Personas' })).toBeVisible();
    fireEvent.keyDown(personas, { key: 'Home' });
    expect(unidades).toHaveFocus();
    expect(within(navigator()).getByRole('searchbox', { name: 'Buscar Unidad' })).toBeVisible();
  });

  it('lists to a Líder the Personas with a Cargo in their Alcance', async () => {
    comoLiderDeJovenes();
    const lista = await abrirPersonas();

    expect(
      within(lista)
        .getAllByRole('button')
        .map((f) => f.querySelector('.org-persona-nombre')?.textContent),
    ).toEqual(['Andrés Rojas', 'Carmen Díaz', 'Javier Torres', 'Sofía Herrera']);
  });
});

describe('OrganigramaPage: the catalogs (simulation)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify(personasDemoIglesia().map((p) => ({ ...p, ong_id: 'iglesia-1' }))),
    );
    inOrganization('ekklesia', ['secretario']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  async function abrirCatalogos() {
    await openOrganigrama();
    // A click focuses the button in a browser; jsdom needs it said.
    const boton = screen.getByRole('button', { name: 'Catálogos' });
    boton.focus();
    fireEvent.click(boton);
    return screen.getByRole('dialog', { name: 'Catálogos del Organigrama' });
  }

  async function cerrarCatalogos(catalogos: HTMLElement) {
    fireEvent.click(within(catalogos).getByRole('button', { name: 'Cerrar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  }

  it('is only for the Administrador and the Secretario', async () => {
    inOrganization('ekklesia', ['pastor', 'tesorero']);
    await openOrganigrama();

    expect(screen.queryByRole('button', { name: 'Catálogos' })).not.toBeInTheDocument();
  });

  it('a new Tipo de unidad is offered at once to a new sub-Unidad', async () => {
    const catalogos = await abrirCatalogos();
    // The demo's Unidades use Ministerio: it is not deleted.
    expect(
      within(catalogos).queryByRole('button', { name: 'Borrar Ministerio' }),
    ).not.toBeInTheDocument();
    const form = within(catalogos).getByRole('form', { name: 'Agregar Tipo de unidad' });
    fireEvent.change(within(form).getByLabelText('Nuevo Tipo de unidad'), {
      target: { value: 'Célula' },
    });
    fireEvent.click(within(form).getByRole('button', { name: 'Agregar' }));
    expect(
      await within(catalogos).findByText('«Célula» se agregó al final del catálogo.'),
    ).toBeInTheDocument();
    await cerrarCatalogos(catalogos);
    expect(screen.getByRole('button', { name: 'Catálogos' })).toHaveFocus();

    fireEvent.click(await findBox('Ministerio de Alabanza'));
    const detalle = await screen.findByRole('dialog', { name: 'Ministerio de Alabanza' });
    fireEvent.click(within(detalle).getByRole('button', { name: 'Agregar sub-Unidad' }));
    const nueva = within(detalle).getByRole('form', { name: 'Nueva sub-Unidad' });

    expect(
      within(within(nueva).getByLabelText('Tipo de unidad')).getByRole('option', {
        name: 'Célula',
      }),
    ).toBeInTheDocument();
  });

  it('a deactivated Tipo de unidad is not offered any more, and its Unidades keep it', async () => {
    const catalogos = await abrirCatalogos();
    fireEvent.click(within(catalogos).getByRole('button', { name: 'Desactivar Ministerio' }));
    expect(await within(catalogos).findByText(/«Ministerio» se desactivó/)).toBeInTheDocument();
    await cerrarCatalogos(catalogos);

    fireEvent.click(await findBox('Ministerio de Alabanza'));
    const detalle = await screen.findByRole('dialog', { name: 'Ministerio de Alabanza' });
    expect(detalle.querySelector('.org-modal-tipo')).toHaveTextContent('Ministerio');
    fireEvent.click(within(detalle).getByRole('button', { name: 'Agregar sub-Unidad' }));
    const nueva = within(detalle).getByRole('form', { name: 'Nueva sub-Unidad' });

    expect(
      within(within(nueva).getByLabelText('Tipo de unidad')).queryByRole('option', {
        name: 'Ministerio',
      }),
    ).not.toBeInTheDocument();
  });

  it('a deactivated Cargo is not offered any more, and who has it keeps it', async () => {
    const catalogos = await abrirCatalogos();
    fireEvent.click(within(catalogos).getByRole('tab', { name: 'Cargos' }));
    fireEvent.click(within(catalogos).getByRole('button', { name: 'Desactivar Colíder' }));
    expect(await within(catalogos).findByText(/«Colíder» se desactivó/)).toBeInTheDocument();
    await cerrarCatalogos(catalogos);

    fireEvent.click(await findBox('Ministerio de Jóvenes'));
    const detalle = await screen.findByRole('dialog', { name: 'Ministerio de Jóvenes' });
    const lideres = within(detalle).getByRole('region', { name: 'Líderes' });
    expect(lideres).toHaveTextContent('Carmen Díaz');
    expect(lideres).toHaveTextContent('Colíder');

    fireEvent.click(within(detalle).getByRole('button', { name: 'Asignar Cargo' }));
    const form = within(detalle).getByRole('form', { name: 'Asignar Cargo' });
    fireEvent.change(within(form).getByLabelText('Persona'), { target: { value: 'salazar' } });
    fireEvent.click(await within(form).findByRole('button', { name: /^Pedro Salazar/ }));
    expect(within(form).getByRole('radio', { name: 'Líder' })).toBeInTheDocument();
    expect(within(form).queryByRole('radio', { name: 'Colíder' })).not.toBeInTheDocument();
  });

  it('marking a Cargo in use of leadership warns first, and its Personas lead their Unidades', async () => {
    const catalogos = await abrirCatalogos();
    fireEvent.click(within(catalogos).getByRole('tab', { name: 'Cargos' }));

    fireEvent.click(
      within(catalogos).getByRole('button', { name: 'Marcar de liderazgo a Anciano' }),
    );
    const aviso = within(catalogos).getByRole('group', { name: 'Liderazgo de Anciano' });
    expect(aviso).toHaveTextContent('Hoy lo tiene 1 Persona.');
    fireEvent.click(within(aviso).getByRole('button', { name: 'Marcar de liderazgo' }));
    expect(
      await within(catalogos).findByText('«Anciano» ahora es de liderazgo.'),
    ).toBeInTheDocument();
    await cerrarCatalogos(catalogos);

    fireEvent.click(await findBox('Consejo de Ancianos'));
    const detalle = await screen.findByRole('dialog', { name: 'Consejo de Ancianos' });
    expect(within(detalle).getByRole('region', { name: 'Líderes' })).toHaveTextContent(
      'Pedro Salazar',
    );
  });
});
