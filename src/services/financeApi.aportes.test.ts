import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  filas: {} as Record<string, unknown[]>,
  /** If the base has aportes_internos. */
  conDetalle: true,
}));
vi.mock('./api', () => ({ api: {}, isSimulationMode: false }));
vi.mock('../supabaseClient', () => ({
  supabase: {
    rpc: mocks.rpc,
    from: (tabla: string) => {
      let respuesta = Promise.resolve({ data: mocks.filas[tabla], error: null as unknown });
      const consulta = {
        select: (columnas: string) => {
          if (columnas.includes('aportes_internos') && !mocks.conDetalle)
            respuesta = Promise.resolve({ data: [], error: { code: 'PGRST200', message: 'no' } });
          return consulta;
        },
        order: () => consulta,
        eq: () => respuesta,
        in: () => respuesta,
      };
      return consulta;
    },
  },
}));

import { financeApi } from './financeApi';

describe('the Persona of the pending reports', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.filas = {
      reportes_aportes: [
        { id: 'r1', estado: 'pendiente', miembro_id: null, cedula_aportante: 'V-12345678' },
        { id: 'r2', estado: 'pendiente', miembro_id: null, cedula_aportante: 'V-99999999' },
      ],
      beneficiarios: [{ id: 'p1', nombre: 'Ana', apellido: 'Rojas', cedula: '12345678' }],
    };
  });

  it('comes from the base, only for the reports it relates', async () => {
    mocks.rpc.mockResolvedValue({ data: [{ reporte_id: 'r1', miembro_id: 'p1' }], error: null });
    const [r1, r2] = await financeApi.getReportesAportes('ong-1');
    expect(mocks.rpc).toHaveBeenCalledWith('personas_de_aportes', { p_ong_id: 'ong-1' });
    expect(r1).toMatchObject({ miembro_id: 'p1', miembro_nombre: 'Ana Rojas' });
    expect(r2.miembro_id).toBeNull();
  });

  it('is left out while the base does not have the function, and other errors are not hidden', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.rpc.mockResolvedValue({ data: null, error: { code: 'PGRST202', message: 'no' } });
    expect(await financeApi.getReportesAportes('ong-1')).toHaveLength(2);
    mocks.rpc.mockResolvedValue({ data: null, error: { code: '57014' } });
    await expect(financeApi.getReportesAportes('ong-1')).rejects.toMatchObject({ code: '57014' });
  });

  it('still comes while the base does not have the detail of the internal ones', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mocks.conDetalle = false;
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    expect(await financeApi.getReportesAportes('ong-1')).toHaveLength(2);
    mocks.conDetalle = true;
  });

  it('is read by a Pastor of an Iglesia where the cédula does not come', async () => {
    mocks.filas.aportes_sin_cedula = [
      { id: 'r1', estado: 'aprobado', miembro_id: 'p1', cedula_aportante: null },
    ];
    const iglesia = { id: 'ong-1', nombre: 'Iglesia' };
    const como = (...roles: string[]) => ({ iglesia, usuario: { id: 'u1', roles } });
    mocks.rpc.mockResolvedValue({ data: [], error: null });

    expect(await financeApi.getReportesAportes('ong-1', como('pastor'))).toMatchObject([
      { cedula_aportante: null, miembro_nombre: 'Ana Rojas' },
    ]);
    // An ONG gives no `lector`.
    expect(await financeApi.getReportesAportes('ong-1', null)).toHaveLength(2);
  });
});
