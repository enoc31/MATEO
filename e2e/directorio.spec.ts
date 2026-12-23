import { expect, test } from '@playwright/test';
import { loginAs, prepareSimulatedApp } from './support/app';

test('un Líder encuentra en el menú las tarjetas básicas de su Alcance, también en el teléfono', async ({
  page,
}) => {
  await prepareSimulatedApp(page, { skipWelcomeFor: 'Admin Iglesia' });
  await loginAs(page, 'Admin Iglesia');
  // The same demo session, as a Líder linked to Andrés Rojas, who leads Jóvenes.
  await page.evaluate(() => {
    const profiles = JSON.parse(localStorage.getItem('cnbv_profiles') ?? '{}');
    Object.assign(profiles['user-admin_iglesia'], {
      rol: 'lider_ministerio',
      roles: ['lider_ministerio'],
      persona_id: 'demo-persona-3',
    });
    localStorage.setItem('cnbv_profiles', JSON.stringify(profiles));
  });
  await page.goto('/app/estructura');
  await page.getByRole('button', { name: /Miembros y Comunidad/ }).click();
  await expect(page).toHaveURL(/\/app\/miembros$/);

  const personas = page.getByRole('list', { name: 'Personas de tu Alcance' });
  await expect(personas.getByRole('heading')).toHaveCount(4);
  await expect(personas).toContainText('Carmen Díaz');
  await expect(page.getByText(/Cédula/i)).toHaveCount(0);
  await page.screenshot({ path: 'test-results/directorio-escritorio.png' });

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(personas).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/directorio-movil.png' });
});
