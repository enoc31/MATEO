import { expect, test, type Page } from '@playwright/test';
import { loginAs, prepareSimulatedApp } from './support/app';

/*
 * The Organigrama on a phone, «Por niveles» (#106), in Modo Demostración. What
 * needs a real browser: touch, the focus, the Back button, and that nothing
 * overflows the width of the screen.
 */

test.use({ viewport: { width: 375, height: 740 }, hasTouch: true, isMobile: true });

const nivel = (page: Page, unidad: string) =>
  page.getByRole('heading', { level: 2, name: unidad, exact: true });

async function expectSinDesborde(page: Page) {
  const sobra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sobra).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ page }) => {
  await prepareSimulatedApp(page, { skipWelcomeFor: 'Admin Iglesia' });
  await loginAs(page, 'Admin Iglesia');
  await page.goto('/app/estructura');
});

test('en el teléfono se navega por niveles: con toques, por la ruta y con Atrás', async ({
  page,
}) => {
  await expect(page.getByRole('tab', { name: /^Sub-unidades/ })).toBeVisible();
  await expect(page.locator('.react-flow')).toHaveCount(0);
  await expectSinDesborde(page);

  await page.getByRole('button', { name: 'Ministerio de Jóvenes, Ministerio' }).tap();
  await page.getByRole('button', { name: 'Adolescentes, Ministerio' }).tap();
  await page.getByRole('button', { name: 'Discipulado de Adolescentes, Ministerio' }).tap();
  await expect(nivel(page, 'Discipulado de Adolescentes')).toBeFocused();
  await expectSinDesborde(page);

  // The path is on screen, not under the app's sticky header.
  const ruta = page.getByRole('navigation', { name: 'Ruta desde la raíz' });
  const tapada = await ruta
    .getByRole('button')
    .first()
    .evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect();
      return document.elementFromPoint(x + width / 2, y + height / 2) !== el;
    });
  expect(tapada).toBe(false);
  await ruta.getByRole('button', { name: 'Ministerio de Jóvenes' }).tap();
  await expect(nivel(page, 'Ministerio de Jóvenes')).toBeVisible();
  await page.goBack();
  await expect(nivel(page, 'Discipulado de Adolescentes')).toBeVisible();

  // The address keeps the level.
  await page.reload();
  await expect(nivel(page, 'Discipulado de Adolescentes')).toBeVisible();
});

test('el «+» abre la hoja inferior, y el teclado entra en ella y vuelve al botón', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Ministerio de Damas, Ministerio' }).tap();
  const mas = page.getByRole('button', { name: 'Acciones de Ministerio de Damas' });
  await mas.tap();
  const hoja = page.getByRole('dialog', { name: 'Ministerio de Damas' });
  await expect(hoja.getByRole('heading', { name: 'Ministerio de Damas' })).toBeFocused();
  const caja = await hoja.boundingBox();
  expect(caja && Math.round(caja.y + caja.height)).toBe(740);

  // Tab stays inside, from the last action to «Cerrar».
  await hoja.getByRole('button', { name: 'Archivar' }).focus();
  await page.keyboard.press('Tab');
  await expect(hoja.getByRole('button', { name: 'Cerrar' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(hoja).toBeHidden();
  await expect(mas).toBeFocused();

  await page.keyboard.press('Enter');
  await hoja.getByRole('button', { name: 'Asignar Cargo' }).tap();
  await hoja.getByLabel('Persona').fill('torres');
  await hoja.getByRole('button', { name: /^Javier Torres/ }).tap();
  await hoja.getByText('Miembro', { exact: true }).tap();
  await expectSinDesborde(page);
  await hoja.getByRole('button', { name: 'Asignar Cargo' }).tap();

  await expect(hoja).toBeHidden();
  await expect(mas).toBeFocused();
  await expect(page.getByRole('tabpanel', { name: /^Personas/ })).toContainText('Javier Torres');
});

test('con algo escrito, Atrás pregunta antes de cerrar la hoja, y no deja el nivel', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'Ministerio de Damas, Ministerio' }).tap();
  const mas = page.getByRole('button', { name: 'Acciones de Ministerio de Damas' });
  await mas.tap();
  const hoja = page.getByRole('dialog', { name: 'Ministerio de Damas' });
  await hoja.getByRole('button', { name: 'Agregar sub-Unidad' }).tap();
  await hoja.getByLabel('Nombre').fill('Costura');

  await page.goBack();
  await hoja.getByRole('button', { name: 'Seguir escribiendo' }).tap();
  await expect(hoja.getByLabel('Nombre')).toHaveValue('Costura');
  await expect(hoja.getByLabel('Nombre')).toBeFocused();

  await page.goBack();
  await hoja.getByRole('button', { name: 'Descartar' }).tap();
  await expect(hoja).toBeHidden();
  await expect(mas).toBeFocused();
  await expect(nivel(page, 'Ministerio de Damas')).toBeVisible();

  // The sheet left no entry behind: the next Back is the level above.
  await expect.poll(() => page.evaluate(() => window.history.state?.orgHoja)).toBeFalsy();
  await page.goBack();
  await expect(nivel(page, 'Iglesia Bautista Emanuel (Simulado)')).toBeVisible();

  const archivadas = await page.getByText('Archivadas', { exact: true }).boundingBox();
  expect(archivadas?.height).toBeGreaterThanOrEqual(44);
});
