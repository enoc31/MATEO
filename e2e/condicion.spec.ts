import { expect, test } from '@playwright/test';
import { loginAs, prepareSimulatedApp } from './support/app';

/*
 * Condición de membresía (#95) in Modo Demostración: the demo Iglesia has
 * Personas in every Condición, and its Administrador changes one from the
 * Persona's file.
 */
test.describe('Condición de membresía en el directorio', () => {
  test.beforeEach(async ({ page }) => {
    await prepareSimulatedApp(page, { skipWelcomeFor: 'Admin Iglesia' });
    await loginAs(page, 'Admin Iglesia');
    await page.goto('/app/miembros');
  });

  test('el directorio muestra la Condición de cada Persona y Bautizado aparte', async ({
    page,
  }) => {
    const table = page.getByRole('table');
    await expect(table.getByRole('columnheader', { name: 'Condición' })).toBeVisible();

    for (const condicion of ['Visitante', 'Congregante', 'Miembro formal']) {
      await expect(table.getByText(condicion, { exact: true }).first()).toBeVisible();
    }
    const rosa = table.getByRole('row', { name: /Rosa Villalobos/ });
    await expect(rosa).toContainText('Inactivo · Fallecido');
    await expect(rosa).toContainText('Bautizado');
  });

  test('el Administrador cambia la Condición desde la ficha y queda en el historial', async ({
    page,
  }) => {
    const carmen = page.getByRole('row', { name: /Carmen Díaz/ });
    await expect(carmen).toContainText('Congregante');
    await carmen.getByRole('button', { name: 'Ver más' }).click();

    await page.getByRole('button', { name: /Eclesiástico & Ministerios/ }).click();
    const panel = page.getByRole('region', { name: 'Condición de membresía' });
    await panel.getByLabel('Nueva Condición').selectOption('miembro_formal');
    await panel.getByRole('button', { name: 'Guardar Condición' }).click();

    await expect(panel.getByRole('status')).toHaveText('Condición actualizada: Miembro formal.');
    const historial = panel.getByRole('list', { name: 'Historial de la Condición' });
    await expect(historial.getByRole('listitem')).toHaveCount(2);
    await expect(historial.getByRole('listitem').first()).toContainText(
      'por Raquel Méndez (Admin Iglesia)',
    );
    await expect(carmen).toContainText('Miembro formal');
  });
});
