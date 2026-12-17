import { expect, test, type Page } from '@playwright/test';
import { loginAs, prepareSimulatedApp } from './support/app';

/*
 * Usuario ↔ Persona (#101) in Modo Demostración: the demo Iglesia's Pastor is
 * linked with his Persona, and its Tesorera shares her email with hers.
 */
async function abrirAcceso(page: Page, nombre: RegExp) {
  await page.getByRole('row', { name: nombre }).getByRole('button', { name: 'Ver más' }).click();
  await page.getByRole('button', { name: /Eclesiástico & Ministerios/ }).click();
  return page.getByRole('region', { name: 'Acceso al sistema' });
}

test.describe('Acceso de una Persona al sistema', () => {
  test.beforeEach(async ({ page }) => {
    await prepareSimulatedApp(page, { skipWelcomeFor: 'Admin Iglesia' });
    await loginAs(page, 'Admin Iglesia');
    await page.goto('/app/miembros');
  });

  test('la ficha muestra el Usuario vinculado con sus Roles de sistema', async ({ page }) => {
    const acceso = await abrirAcceso(page, /Pedro Salazar/);

    await expect(acceso.getByText(/Usuario vinculado:/)).toContainText('Pedro Salazar');
    await expect(acceso.getByRole('list', { name: 'Roles de sistema' })).toHaveText(
      'Pastor / Consejo Directivo',
    );
  });

  test('el Administrador vincula el Usuario que comparte el email de la Persona', async ({
    page,
  }) => {
    const acceso = await abrirAcceso(page, /Lucía Fernández/);
    const vincular = acceso.getByRole('form', { name: 'Vincular Usuario' });

    await expect(vincular.getByLabel('Usuario existente')).toHaveValue('user-demo-tesorera');
    await expect(vincular.getByRole('option', { selected: true })).toContainText('(mismo email)');
    await vincular.getByRole('button', { name: 'Vincular' }).click();

    await expect(acceso.getByRole('status')).toHaveText('Usuario vinculado.');
    await expect(acceso.getByRole('list', { name: 'Roles de sistema' })).toHaveText('Tesorero');
  });
});
