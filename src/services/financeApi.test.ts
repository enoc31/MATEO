import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../services/api', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./api')>();
  return {
    ...actual,
    isSimulationMode: true,
    api: {
      ...actual.api,
      getBeneficiaries: vi.fn().mockResolvedValue([
        {
          id: 'ben-1',
          jornada_id: 'jor-1',
          nombre: 'Carlos',
          apellido: 'Mendoza',
          cedula: '18555444',
          sexo: 'Masculino',
          fecha_nacimiento: '1990-01-01',
        },
      ]),
      createDonation: vi.fn().mockImplementation(async (d) => ({
        ...d,
        id: 'don-sim-99',
        created_at: new Date().toISOString(),
      })),
    },
  };
});

import {
  financeApi,
  findDuplicateReferences,
  type ReporteAporte,
  type SubmitReporteAporteInput,
} from './financeApi';
import { api, type Beneficiary, type Donation } from './api';

const aporte: SubmitReporteAporteInput = {
  ong_id: 'ong-1',
  cuenta_receptora_id: null,
  es_anonimo: false,
  nombre_aportante: null,
  telefono_aportante: null,
  cedula_aportante: '18555444',
  categoria_aporte: 'diezmo',
  moneda: 'VES',
  monto_original: 500,
  tasa_bcv: 50,
  monto_usd: 10,
  monto_ves: 500,
  medio_pago: 'pago_movil',
  referencia: '123456',
  sin_referencia_mismo_banco: false,
  banco_emisor: 'Banesco',
  telefono_emisor: '04141234567',
  fecha_pago: '2026-11-21',
  actividad_o_responsable: null,
  comprobante_url: null,
};

describe('financeApi (Modo Simulación)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('detects duplicate references across pending reports and confirmed donations', () => {
    const reportes: ReporteAporte[] = [
      {
        id: 'rep-1',
        codigo_confirmacion: 'APO-111111',
        ong_id: 'ong-1',
        cuenta_receptora_id: null,
        miembro_id: null,
        es_anonimo: false,
        nombre_aportante: 'Juan',
        telefono_aportante: null,
        cedula_aportante: null,
        categoria_aporte: 'diezmo',
        moneda: 'VES',
        monto_original: 1000,
        tasa_bcv: 100,
        monto_usd: 10,
        monto_ves: 1000,
        medio_pago: 'pago_movil',
        referencia: '998877',
        sin_referencia_mismo_banco: false,
        banco_emisor: 'Banesco',
        telefono_emisor: '04141112233',
        fecha_pago: '2026-11-21',
        actividad_o_responsable: null,
        comprobante_url: null,
        estado: 'pendiente',
        motivo_rechazo: null,
        verificado_por: null,
        verificado_at: null,
        donacion_id: null,
        created_at: new Date().toISOString(),
      },
    ];

    const donations: Donation[] = [
      {
        id: 'don-1',
        proyecto_id: null,
        transaccion_id: null,
        donante: 'Juan',
        monto: 10,
        descripcion: 'Diezmo',
        fecha: '2026-11-20',
        moneda: 'VES',
        medio_pago: 'pago_movil',
        monto_original: 1000,
        tasa_bcv: 100,
        monto_usd: 10,
        monto_ves: 1000,
        referencia: '998877',
      },
    ];

    const dups = findDuplicateReferences(reportes, donations);
    expect(dups['rep-1'].hasDuplicate).toBe(true);
  });

  it('submits, approves, and creates a confirmed donation with member link', async () => {
    localStorage.setItem(
      'cnbv_beneficiaries',
      JSON.stringify([
        {
          id: 'ben-1',
          jornada_id: 'jor-1',
          nombre: 'Carlos',
          apellido: 'Mendoza',
          cedula: '18555444',
          sexo: 'Masculino',
          fecha_nacimiento: '1990-01-01',
        },
      ]),
    );

    const report = await financeApi.submitReporteAporte(aporte);

    expect(report.codigo_confirmacion).toMatch(/^APO-/);
    expect(report.estado).toBe('pendiente');

    const donationId = await financeApi.aprobarReporteAporte({
      reporteId: report.id,
      tasaBcv: 100,
      verifierUserId: 'tesorero-1',
    });

    expect(donationId).toBeTruthy();
    const storedReportes = await financeApi.getReportesAportes('ong-1');
    expect(storedReportes[0].estado).toBe('aprobado');
    expect(storedReportes[0].monto_usd).toBe(5);
    expect(storedReportes[0].miembro_nombre).toBe('Carlos Mendoza');
    expect(storedReportes[0].miembro_cedula).toBe('18555444');

    const samplePdf = new File(['%PDF-1.4 dummy'], 'recibo.pdf', { type: 'application/pdf' });
    const dataUrl = await financeApi.uploadComprobanteAporte(samplePdf);
    expect(dataUrl.startsWith('data:application/pdf;base64,')).toBe(true);
  });

  it.each([
    ['one without a letter', ['18555444'], '0'],
    ['the one with the same letter first', ['18555444', 'v-18.555.444'], '1'],
    ['none with another letter', ['E-18555444'], null],
    ['none when two have the digits', ['18555444', '18.555.444'], null],
  ])('relates the cedula of a report to a Persona: %s', async (_caso, cedulas, esperada) => {
    vi.mocked(api.getBeneficiaries).mockResolvedValueOnce(
      cedulas.map((cedula, i) => ({ id: String(i), cedula }) as Beneficiary),
    );
    const report = await financeApi.submitReporteAporte({
      ...aporte,
      cedula_aportante: 'V-18555444',
    });
    expect(report.miembro_id).toBe(esperada);
  });

  it.each([
    ['EUR', 100, 1.08, 108],
    ['COP', 50000, 4100, 12.2],
  ] as const)(
    'keeps everything written in an internal cash count in %s once approved',
    async (moneda, monto_original, tasa_bcv, monto_usd) => {
      vi.mocked(api.getBeneficiaries).mockResolvedValue([
        {
          id: 'sin-cedula',
          nombre: 'Sara',
          apellido: 'Paz',
          cedula: null,
        } as unknown as Beneficiary,
      ]);
      const conteo = {
        ong_id: 'ong-1',
        miembro_id: 'sin-cedula',
        donante_nombre: 'Sara Paz',
        moneda,
        monto_original,
        tasa_bcv,
        monto_usd,
        monto_ves: null,
        medio_pago: 'efectivo' as const,
        fecha: '2026-12-20',
        actividad_o_responsable: 'Culto',
      };
      const descripcion =
        'DIEZMO — Registro Interno (Culto) | Responsable: Ana | Conteo adicional: Luis | Lote: ACTA-1';
      // The page registers each category of the count in turn.
      const diezmo = await financeApi.registrarAporteInterno({
        ...conteo,
        categoria_aporte: 'diezmo',
        descripcion,
      });
      const ofrenda = await financeApi.registrarAporteInterno({
        ...conteo,
        categoria_aporte: 'ofrenda',
      });
      expect(diezmo.estado).toBe('pendiente');

      await financeApi.aprobarReporteAporte({ reporteId: diezmo.id });
      expect(api.createDonation).toHaveBeenLastCalledWith(
        expect.objectContaining({
          descripcion,
          miembro_id: 'sin-cedula',
          donante: 'Sara Paz',
          moneda,
          monto_original,
          tasa_bcv,
          monto_usd,
          categoria_aporte: 'diezmo',
          reporte_origen_id: diezmo.id,
        }),
      );
      await expect(financeApi.aprobarReporteAporte({ reporteId: diezmo.id })).rejects.toThrow(
        'ya fue procesado',
      );
      expect(ofrenda.id).not.toBe(diezmo.id);
    },
  );

  it('rejects a pending report requiring a mandatory reason', async () => {
    const report = await financeApi.submitReporteAporte({
      ong_id: 'ong-1',
      cuenta_receptora_id: null,
      es_anonimo: true,
      nombre_aportante: null,
      telefono_aportante: null,
      cedula_aportante: null,
      categoria_aporte: 'ofrenda',
      moneda: 'USD',
      monto_original: 25,
      tasa_bcv: null,
      monto_usd: 25,
      monto_ves: null,
      medio_pago: 'efectivo',
      referencia: null,
      sin_referencia_mismo_banco: false,
      banco_emisor: null,
      telefono_emisor: null,
      fecha_pago: '2026-11-21',
      actividad_o_responsable: 'Culto Dominical',
      comprobante_url: null,
    });

    await expect(financeApi.rechazarReporteAporte(report.id, '   ')).rejects.toThrow(
      /motivo de rechazo/i,
    );

    await financeApi.rechazarReporteAporte(report.id, 'No entregado en caja');
    const updated = await financeApi.getReportesAportes('ong-1');
    expect(updated[0].estado).toBe('rechazado');
    expect(updated[0].motivo_rechazo).toBe('No entregado en caja');
  });
});
