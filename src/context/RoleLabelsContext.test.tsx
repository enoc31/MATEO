import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import * as AuthContextModule from './AuthContext';
import { roleLabelsApi, type RoleLabels } from '../services/roleLabelsApi';
import { useRoleLabels } from './roleLabels';
import { RoleLabelsProvider } from './RoleLabelsContext';

vi.mock('../supabaseClient', () => ({ supabase: {} }));
vi.mock('./AuthContext', () => ({ useAuth: vi.fn() }));

function inOrganization(id: string, tipo_organizacion: 'ekklesia' | 'ong') {
  vi.mocked(AuthContextModule.useAuth).mockReturnValue({
    activeOng: { id, nombre: id, tipo_organizacion },
  } as unknown as ReturnType<typeof AuthContextModule.useAuth>);
}

function Probe() {
  const { labelFor, loadError } = useRoleLabels();
  return (
    <>
      <p data-testid="pastor">{labelFor('pastor')}</p>
      <p data-testid="tesorero">{labelFor('tesorero')}</p>
      <p data-testid="coordinador">{labelFor('coordinador')}</p>
      {loadError && <p role="alert">{loadError}</p>}
    </>
  );
}

function deferred<T>() {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

describe('RoleLabelsProvider: the active Iglesia’s role labels', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('shows the default labels without a provider', () => {
    render(<Probe />);

    expect(screen.getByTestId('pastor')).toHaveTextContent('Pastor / Consejo Directivo');
  });

  it('shows the Iglesia’s own label, and the default one for roles it did not rename', async () => {
    inOrganization('iglesia-1', 'ekklesia');
    vi.spyOn(roleLabelsApi, 'list').mockResolvedValue({ pastor: 'Obispo' });

    render(
      <RoleLabelsProvider>
        <Probe />
      </RoleLabelsProvider>,
    );

    expect(await screen.findByText('Obispo')).toBeInTheDocument();
    expect(screen.getByTestId('tesorero')).toHaveTextContent('Tesorero');
    expect(roleLabelsApi.list).toHaveBeenCalledWith('iglesia-1');
  });

  it('loads nothing for an ONG and shows its default labels', () => {
    inOrganization('ong-1', 'ong');
    const list = vi.spyOn(roleLabelsApi, 'list');

    render(
      <RoleLabelsProvider>
        <Probe />
      </RoleLabelsProvider>,
    );

    expect(list).not.toHaveBeenCalled();
    expect(screen.getByTestId('coordinador')).toHaveTextContent('Coordinador');
  });

  it('says so when the labels cannot be loaded, and falls back to the default ones', async () => {
    inOrganization('iglesia-1', 'ekklesia');
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.spyOn(roleLabelsApi, 'list').mockRejectedValue(new Error('sin red'));

    render(
      <RoleLabelsProvider>
        <Probe />
      </RoleLabelsProvider>,
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No se pudieron cargar los nombres propios de los roles',
    );
    expect(screen.getByTestId('pastor')).toHaveTextContent('Pastor / Consejo Directivo');
  });

  it('never shows a late answer for an Iglesia that is no longer active', async () => {
    const first = deferred<RoleLabels>();
    const second = deferred<RoleLabels>();
    vi.spyOn(roleLabelsApi, 'list')
      .mockReturnValueOnce(first.promise)
      .mockReturnValueOnce(second.promise);

    inOrganization('iglesia-1', 'ekklesia');
    const { rerender } = render(
      <RoleLabelsProvider>
        <Probe />
      </RoleLabelsProvider>,
    );
    inOrganization('iglesia-2', 'ekklesia');
    rerender(
      <RoleLabelsProvider>
        <Probe />
      </RoleLabelsProvider>,
    );

    await act(async () => {
      second.resolve({ pastor: 'Anciano' });
      await second.promise;
    });
    await act(async () => {
      first.resolve({ pastor: 'Obispo' });
      await first.promise;
    });

    expect(screen.getByTestId('pastor')).toHaveTextContent('Anciano');
  });
});
