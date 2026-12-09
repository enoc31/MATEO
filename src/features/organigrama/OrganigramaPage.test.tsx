import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import * as AuthContextModule from '../../context/AuthContext';
import { organizacionApi } from '../../services/organizacion';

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

function inOrganization(tipo_organizacion: 'ekklesia' | 'ong') {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    profile: { id: 'u-1', rol: 'pastor', roles: ['pastor'] },
    activeOng: { id: 'iglesia-1', nombre: 'Iglesia Bautista Emanuel', tipo_organizacion },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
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

describe('OrganigramaPage: the Iglesia’s Organigrama on desktop (simulation)', () => {
  beforeEach(() => {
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

  it('a click on a box only focuses it', async () => {
    await openOrganigrama();

    fireEvent.click(await findBox('Comité de Finanzas'));

    expect(await findBox('Comité de Finanzas')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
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
