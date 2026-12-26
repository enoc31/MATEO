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
  await page.getByRole('link', { name: 'Miembros y Comunidad' }).click();
  await expect(page).toHaveURL(/\/app\/miembros$/);

  const personas = page.getByRole('list', { name: 'Personas de tu Alcance' });
  await expect(personas.getByRole('heading')).toHaveCount(4);
  await expect(personas).toContainText('Carmen Díaz');
  await expect(page.getByText(/Cédula/i)).toHaveCount(0);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(personas).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
});

test('el carnet se imprime solo y entero aunque la Persona tenga muchos Cargos', async ({
  page,
}) => {
  await prepareSimulatedApp(page, { skipWelcomeFor: 'Admin Iglesia' });
  await loginAs(page, 'Admin Iglesia');
  await page.evaluate(() => {
    const perfiles = JSON.parse(localStorage.getItem('cnbv_profiles') ?? '{}');
    const cargo = {
      id: 'c-1',
      nombre: 'Coordinación general',
      liderazgo: true,
      orden: 1,
      activo: true,
    };
    const asignaciones = Array.from({ length: 60 }, (_, i) => ({
      id: `a-${i}`,
      personaId: 'demo-persona-4',
      unidadId: 'demo-u-jovenes',
      cargoId: cargo.id,
      desde: '2026-01-01',
      hasta: null,
      asignadoPor: null,
      terminadoPor: null,
    }));
    localStorage.setItem(
      `mateo_cargos_v1_${perfiles['user-admin_iglesia'].ong_id}`,
      JSON.stringify({ catalogo: [cargo], asignaciones }),
    );
  });
  await page.goto('/app/miembros');
  await page.getByRole('tab', { name: 'Líderes' }).click();
  await page.getByRole('button', { name: 'Ver más' }).click();
  await page.getByRole('button', { name: 'Carnet Digital' }).click();
  const carnet = page.getByRole('group', { name: 'Carnet' });
  await expect(carnet).toContainText('Coordinación general en');

  await page.emulateMedia({ media: 'print' });
  await expect(carnet).toBeVisible();
  await expect(page.getByRole('button')).toHaveCount(0);
  // Nothing around it cuts the card: the page is at least as tall as the card.
  const { alto, pagina } = await carnet.evaluate((c) => ({
    alto: c.getBoundingClientRect().height,
    pagina: document.documentElement.scrollHeight,
  }));
  expect(alto).toBeGreaterThan(page.viewportSize()?.height ?? 0);
  expect(pagina).toBeGreaterThanOrEqual(Math.floor(alto));
});
