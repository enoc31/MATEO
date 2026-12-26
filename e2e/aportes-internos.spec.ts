import { expect, test } from '@playwright/test';
import { loginAs, prepareSimulatedApp } from './support/app';

test('un arqueo y un aporte interno llegan completos al ingreso al aprobarlos', async ({
  page,
}) => {
  await prepareSimulatedApp(page, { skipWelcomeFor: 'Admin Iglesia' });
  await loginAs(page, 'Admin Iglesia');

  // Un arqueo de 100 € repartido en una categoría, con un contador adicional.
  await page.goto('/app/arqueo-efectivo');
  await page.getByLabel(/Culto \/ Servicio \/ Actividad asociada/).fill('Culto E2E');
  await page.getByTestId('additional-counter-input').fill('Contador Uno');
  await page.getByTestId('add-counter-btn').click();
  await page.getByTestId('cone-tab-EUR').click();
  await page.getByTestId('rate-input-EUR').fill('1.1');
  await page.getByTestId('bill-input-EUR-100').fill('1');
  await page.getByTestId('allocation-currency-0').selectOption('EUR');
  await page.getByTestId('allocation-fill-remaining-0').click();
  await page.getByRole('button', { name: /Guardar Arqueo en Efectivo/ }).click();
  await expect(page.getByText(/Queda en Por Verificar/)).toBeVisible();
  await expect(page).toHaveURL(/\/app\/finance$/);

  // Un aporte de una Persona.
  await page.goto('/app/registrar-aporte');
  await page.getByLabel(/Miembro vinculado/).fill('Lucía');
  await page.getByRole('option', { name: /Lucía/ }).first().click();
  await page.getByLabel(/Monto \(USD\)/).fill('25');
  await page.getByLabel(/Referencia/).fill('E2E-25');
  await page.getByRole('button', { name: /Guardar Aporte/ }).click();
  await expect(page.getByText(/Queda en Por Verificar/)).toBeVisible();
  await expect(page).toHaveURL(/\/app\/finance$/);

  // Quien aprueba ve el arqueo completo.
  await page.getByRole('tab', { name: /Por Verificar/ }).click();
  for (const [monto, detalle] of [
    ['€', /Conteo adicional: Contador Uno/],
    ['25,00', /Persona relacionada: Lucía/],
  ] as const) {
    await page
      .getByRole('row')
      .filter({ hasText: monto })
      .first()
      .getByRole('button', { name: 'Aprobar' })
      .click();
    const dialogo = page.getByRole('dialog');
    await expect(dialogo.getByText(detalle).first()).toBeVisible();
    await dialogo.locator('button[type=submit]').click();
    await expect(dialogo).toBeHidden();
  }

  const ingresos = await page.evaluate(
    () =>
      JSON.parse(localStorage.getItem('cnbv_donations') ?? '[]') as {
        reporte_origen_id?: string;
        moneda: string;
        monto_original: number;
        monto_usd: number;
        miembro_id: string | null;
        donante: string;
        descripcion: string;
      }[],
  );
  const aprobados = ingresos.filter((i) => i.reporte_origen_id);
  expect(aprobados).toHaveLength(2);
  const arqueo = aprobados.find((i) => i.moneda === 'EUR');
  expect(arqueo).toMatchObject({ monto_original: 100, monto_usd: 110 });
  expect(arqueo?.descripcion).toMatch(
    /Responsable: .+ \| Conteo adicional: Contador Uno \| Lote: .+ \| Arqueo EUR \[1 billete\]/,
  );
  expect(aprobados.find((i) => i.moneda === 'USD')).toMatchObject({
    monto_usd: 25,
    miembro_id: expect.any(String),
    donante: expect.stringContaining('Lucía'),
  });
});
