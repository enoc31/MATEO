import { expect, test } from '@playwright/test';
import { loginAs, prepareSimulatedApp } from './support/app';

test('imports a bank statement and reconciles an expense', async ({ page }) => {
  await prepareSimulatedApp(page, { skipWelcomeFor: 'Admin ONG' });
  await loginAs(page, 'Admin ONG');
  await page.goto('/app/reconciliation');
  await page.locator('input[type="file"]').setInputFiles({
    name: 'bank.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from(
      'Fecha,Referencia,Descripcion,Monto\n2026-06-08,E2E-123,Pago E2E,-4850.00\n',
    ),
  });
  await expect(page.getByRole('heading', { name: 'Importar Extracto Bancario' })).toBeVisible();
  await expect(page.getByText('1 Nuevos listos')).toBeVisible();
  await page.getByRole('button', { name: 'Importar 1 movimientos' }).click();
  await expect(page.getByRole('status')).toContainText(
    'Extracto importado (1 nuevos, 0 duplicados omitidos).',
  );

  await page.getByRole('tab', { name: /Conciliación Manual/ }).click();
  await page.getByText('Pago E2E', { exact: true }).click();
  await page
    .getByText(/Compra de víveres, arroz, granos y harina/)
    .first()
    .click();
  await page.getByRole('button', { name: /Conciliar par seleccionado/ }).click();
  await expect(page.getByRole('status')).toContainText(
    'Conciliación manual registrada exitosamente.',
  );
  await expect(page.getByText('Pago E2E', { exact: true })).toHaveCount(0);
});
