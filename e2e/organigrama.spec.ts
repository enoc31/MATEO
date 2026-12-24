import { expect, test, type Locator, type Page } from '@playwright/test';
import { loginAs, prepareSimulatedApp } from './support/app';

/*
 * Organigrama on desktop (#91), in Modo Demostración with the demo Iglesia.
 * The interaction criteria need a real browser: React Flow measures the page
 * and d3 drives the pan and zoom.
 */

const chart = (page: Page) => page.getByRole('region', { name: 'Organigrama' });
const box = (page: Page, nombre: string) =>
  chart(page).getByRole('button', { name: new RegExp(`^${nombre},`) });
/** The Convención's box above the root (#92). */
const convencionBox = (page: Page) => page.locator('.react-flow__node-convencion');

/** The canvas transform: translate(x, y) scale(zoom). */
async function viewport(page: Page): Promise<{ x: number; y: number; zoom: number }> {
  return page.locator('.react-flow__viewport').evaluate((el) => {
    const m = new DOMMatrixReadOnly(getComputedStyle(el).transform);
    return { x: m.e, y: m.f, zoom: m.a };
  });
}

async function center(locator: Locator): Promise<{ x: number; y: number }> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('The element is not on screen');
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

/** A point near the top of an element: the part of a box in the first row that is on screen. */
async function nearTop(locator: Locator): Promise<{ x: number; y: number }> {
  const b = await locator.boundingBox();
  if (!b) throw new Error('The element is not on screen');
  return { x: b.x + b.width / 2, y: b.y + 16 };
}

/** Every box is fully inside the canvas; retried while the view animates. */
async function expectInsideCanvas(page: Page, boxes: Locator) {
  await expect(async () => {
    const canvas = await page.locator('.org-canvas').boundingBox();
    if (!canvas) throw new Error('The chart is not on screen');
    for (const node of await boxes.all()) {
      const b = await node.boundingBox();
      if (!b) throw new Error('A box is not on screen');
      expect(b.x).toBeGreaterThanOrEqual(canvas.x);
      expect(b.y).toBeGreaterThanOrEqual(canvas.y);
      expect(b.x + b.width).toBeLessThanOrEqual(canvas.x + canvas.width);
      expect(b.y + b.height).toBeLessThanOrEqual(canvas.y + canvas.height);
    }
  }).toPass();
}

/** Lets the browser paint a few frames, long enough for a zoom transition to show. */
async function nextFrames(page: Page, frames: number) {
  await page.evaluate(
    (n) =>
      new Promise<void>((resolve) => {
        const step = (left: number) =>
          left === 0 ? resolve() : requestAnimationFrame(() => step(left - 1));
        step(n);
      }),
    frames,
  );
}

async function expectEveryLineDrawn(page: Page) {
  const nodes = await page.locator('.react-flow__node').count();
  await expect(page.locator('.react-flow__edge')).toHaveCount(nodes - 1);
  for (const path of await page.locator('.react-flow__edge-path').all()) {
    await expect(path).toHaveAttribute('d', /\S/);
  }
}

test.describe('Organigrama de la Iglesia en escritorio', () => {
  test.beforeEach(async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await prepareSimulatedApp(page, { skipWelcomeFor: 'Admin Iglesia' });
    await loginAs(page, 'Admin Iglesia');
  });

  test('la entrada «Estructura y Ministerios» abre el organigrama con la Convención y la raíz arriba al centro', async ({
    page,
  }) => {
    await page.getByRole('button', { name: /Estructura y Ministerios/ }).click();
    await expect(page).toHaveURL(/\/app\/estructura$/);

    const root = box(page, 'Iglesia Bautista Emanuel \\(Simulado\\)');
    await expect(root).toBeVisible();
    await expect(box(page, 'Ministerio de Jóvenes')).toBeVisible();

    // The demo Iglesia has an example Convención: it heads the chart, above the root.
    const convencion = convencionBox(page);
    await expect(convencion).toContainText('Convención Bautista de Ejemplo');

    const canvas = await page.locator('.org-canvas').boundingBox();
    const rootBox = await root.boundingBox();
    const topBox = await convencion.boundingBox();
    if (!canvas || !rootBox || !topBox) throw new Error('The chart is not on screen');
    const middle = canvas.x + canvas.width / 2;
    expect(Math.abs(topBox.x + topBox.width / 2 - middle)).toBeLessThan(4);
    expect(Math.abs(rootBox.x + rootBox.width / 2 - middle)).toBeLessThan(4);
    expect(topBox.y - canvas.y).toBeGreaterThan(0);
    expect(topBox.y - canvas.y).toBeLessThan(120);
    expect(rootBox.y).toBeGreaterThan(topBox.y + topBox.height);
    expect(rootBox.y + rootBox.height).toBeLessThan(canvas.y + canvas.height);
    await expectEveryLineDrawn(page);
  });

  test('el Administrador cambia la Convención en el Perfil de la Iglesia y el organigrama la refleja', async ({
    page,
  }) => {
    const editarConvencion = async (nombre: string, contacto: string) => {
      await page.goto('/app/organization');
      await page.getByRole('button', { name: 'Editar datos de la organización' }).click();
      await page.getByLabel('Nombre de la Convención').fill(nombre);
      await page.getByLabel('Contacto de la Convención').fill(contacto);
      await page.getByRole('button', { name: /Guardar datos de la organización/ }).click();
      await expect(
        page.getByRole('button', { name: 'Editar datos de la organización' }),
      ).toBeVisible();
    };

    await editarConvencion('Convención Bautista del Centro', 'secretaria@centro.example');
    await expect(
      page.getByRole('region', { name: 'Convención' }).getByText('Convención Bautista del Centro'),
    ).toBeVisible();

    await page.goto('/app/estructura');
    await expect(convencionBox(page)).toContainText('Convención Bautista del Centro');
    await expect(convencionBox(page)).toContainText('secretaria@centro.example');

    // Without a Convención there is neither a box nor a line above the root.
    await editarConvencion('', '');
    await expect(page.getByText('Sin Convención registrada.')).toBeVisible();
    await page.goto('/app/estructura');
    await expect(box(page, 'Ministerio de Jóvenes')).toBeVisible();
    await expect(convencionBox(page)).toHaveCount(0);
    await expectEveryLineDrawn(page);
  });

  test.describe('en el organigrama', () => {
    test.beforeEach(async ({ page }) => {
      await page.goto('/app/estructura');
      await expect(box(page, 'Ministerio de Jóvenes')).toBeVisible();
    });

    test('arrastrar mueve el lienzo, también empezando sobre una caja, y no activa la caja', async ({
      page,
    }) => {
      const jovenes = box(page, 'Ministerio de Jóvenes');
      const before = await viewport(page);
      const start = await nearTop(jovenes);

      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(start.x + 80, start.y + 30, { steps: 5 });
      await page.mouse.move(start.x + 160, start.y + 60, { steps: 5 });
      await page.mouse.up();

      const after = await viewport(page);
      expect(after.x - before.x).toBeCloseTo(160, 0);
      expect(after.y - before.y).toBeCloseTo(60, 0);
      await expect(jovenes).toHaveAttribute('aria-pressed', 'false');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    test('un clic en una caja la enfoca y abre el detalle de su Unidad', async ({ page }) => {
      await box(page, 'Comité de Finanzas').click();

      await expect(box(page, 'Comité de Finanzas')).toHaveAttribute('aria-pressed', 'true');
      const detalle = page.getByRole('dialog', { name: 'Comité de Finanzas' });
      await expect(detalle).toBeVisible();
      await expect(detalle.getByRole('navigation', { name: 'Ruta desde la raíz' })).toContainText(
        'Iglesia',
      );

      await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    });

    test('el Administrador agrega una sub-Unidad y aparece en el organigrama', async ({ page }) => {
      const nav = page.getByRole('complementary', { name: 'Navegador del Organigrama' });
      await nav.getByRole('button', { name: 'Ministerio de Alabanza, Ministerio' }).click();
      const detalle = page.getByRole('dialog', { name: 'Ministerio de Alabanza' });
      await detalle.getByRole('button', { name: 'Agregar sub-Unidad' }).click();
      await detalle.getByLabel('Nombre').fill('Danza');
      await detalle.getByRole('button', { name: 'Agregar sub-Unidad' }).click();

      await expect(detalle.getByRole('status')).toHaveText('Sub-Unidad «Danza» agregada.');
      await detalle.getByRole('button', { name: 'Cerrar' }).click();
      await expect(box(page, 'Danza')).toBeVisible();

      // It stays after reloading the page.
      await page.reload();
      await nav.getByRole('searchbox', { name: 'Buscar Unidad' }).fill('danza');
      await expect(nav.getByRole('button', { name: 'Danza, Ministerio' })).toBeVisible();
    });

    test('el Administrador mueve una Unidad con su rama y el Organigrama la encuadra donde quedó', async ({
      page,
    }) => {
      const nav = page.getByRole('complementary', { name: 'Navegador del Organigrama' });
      await nav.getByRole('searchbox', { name: 'Buscar Unidad' }).fill('adolescentes');
      await nav.getByRole('button', { name: 'Adolescentes, Ministerio', exact: true }).click();
      const detalle = page.getByRole('dialog', { name: 'Adolescentes' });
      await detalle.getByRole('button', { name: 'Mover' }).click();
      await detalle
        .getByLabel('Nueva Unidad superior')
        .selectOption({ label: 'Ministerio de Alabanza' });
      await detalle.getByRole('button', { name: 'Mover' }).click();

      await expect(detalle.getByRole('status')).toHaveText(
        'Adolescentes ahora está bajo Ministerio de Alabanza.',
      );
      await detalle.getByRole('button', { name: 'Cerrar' }).click();

      const movida = box(page, 'Adolescentes');
      await expect(movida).toHaveAttribute('aria-pressed', 'true');
      await expectInsideCanvas(page, movida);
      // Its branch came along, below it, and Alabanza is its Unidad superior now.
      const alabanza = await box(page, 'Ministerio de Alabanza').boundingBox();
      const adolescentes = await movida.boundingBox();
      if (!alabanza || !adolescentes) throw new Error('The boxes are not on screen');
      expect(adolescentes.y).toBeGreaterThan(alabanza.y + alabanza.height);
      await expect(
        chart(page).getByRole('button', { name: 'Mostrar 1 sub-unidad de Adolescentes' }),
      ).toBeVisible();
      await expectEveryLineDrawn(page);
    });

    test('la rueda hace zoom y el doble clic no', async ({ page }) => {
      const zoomLabel = page
        .getByRole('toolbar', { name: 'Vista del organigrama' })
        .getByText(/%$/);
      await expect(zoomLabel).toHaveText('85%');

      const canvas = await center(page.locator('.org-canvas'));
      await page.mouse.move(canvas.x, canvas.y + 150);
      await page.mouse.wheel(0, -400);
      await expect(zoomLabel).not.toHaveText('85%');
      const zoomed = (await viewport(page)).zoom;

      await page.mouse.dblclick(canvas.x, canvas.y + 150);
      await nextFrames(page, 20);
      expect((await viewport(page)).zoom).toBe(zoomed);
    });

    test('«Ajustar todo» muestra todas las Unidades visibles', async ({ page }) => {
      await page.getByRole('button', { name: 'Expandir todo' }).click();
      await expect(box(page, 'Discipulado de Adolescentes')).toBeAttached();

      await page.getByRole('button', { name: 'Ajustar todo a la pantalla' }).click();

      await expectInsideCanvas(page, page.locator('.react-flow__node'));
    });

    test('«Archivadas» muestra las Unidades archivadas tenues y con línea punteada', async ({
      page,
    }) => {
      await expect(box(page, 'Comité Pro-Templo')).toHaveCount(0);

      await page.getByRole('checkbox', { name: 'Archivadas' }).check();

      const archivada = box(page, 'Comité Pro-Templo');
      await expect(archivada).toBeVisible();
      await expect(page.locator('.org-box.is-archived')).toHaveCount(1);
      // The Convención's dotted line is not an archived one.
      const dashed = page.locator(
        '.react-flow__edge:not([data-testid="rf__edge-e-convencion"]) .react-flow__edge-path[style*="stroke-dasharray"]',
      );
      await expect(dashed).toHaveCount(1);
      await expectEveryLineDrawn(page);
    });

    test('al expandir y contraer ramas, las líneas no se pierden', async ({ page }) => {
      await expectEveryLineDrawn(page);

      const toggle = chart(page).getByRole('button', {
        name: 'Mostrar 2 sub-unidades de Ministerio de Jóvenes',
      });
      await toggle.click();
      await expect(box(page, 'Adolescentes')).toBeVisible();
      await expectEveryLineDrawn(page);

      await chart(page)
        .getByRole('button', { name: 'Ocultar las sub-unidades de Ministerio de Jóvenes' })
        .click();
      await expect(box(page, 'Adolescentes')).toHaveCount(0);
      await expectEveryLineDrawn(page);

      await page.getByRole('button', { name: 'Expandir todo' }).click();
      await expect(box(page, 'Misiones')).toBeAttached();
      await expectEveryLineDrawn(page);
    });

    test('el Administrador asigna un Cargo en una Unidad y se ve en ella y en el directorio, con enlace de vuelta', async ({
      page,
    }) => {
      const nav = page.getByRole('complementary', { name: 'Navegador del Organigrama' });
      await nav.getByRole('button', { name: 'Ministerio de Damas, Ministerio' }).click();
      const detalle = page.getByRole('dialog', { name: 'Ministerio de Damas' });
      await detalle.getByRole('button', { name: 'Asignar Cargo' }).click();
      const form = detalle.getByRole('form', { name: 'Asignar Cargo' });
      await form.getByLabel('Persona').fill('torres');
      await form.getByRole('button', { name: /^Javier Torres/ }).click();
      // The chips hide their radio: the Cargo is chosen by its label.
      await form.getByText('Miembro', { exact: true }).click();
      await form.getByRole('button', { name: 'Asignar Cargo' }).click();

      await expect(detalle.getByRole('status')).toHaveText(
        'Javier Torres ahora es Miembro en Ministerio de Damas.',
      );
      await expect(detalle.getByRole('region', { name: /^Integrantes/ })).toContainText(
        'Javier Torres',
      );

      // The directory shows it, read only; its link opens the Organigrama on that Unidad.
      await page.goto('/app/miembros');
      const javier = page.getByRole('row', { name: /Javier Torres/ });
      const enlace = javier.getByRole('link', { name: 'Miembro en Ministerio de Damas' });
      await expect(enlace).toBeVisible();
      await enlace.click();

      await expect(page).toHaveURL(/\/app\/estructura\?unidad=demo-u-damas$/);
      await expect(page.getByRole('dialog', { name: 'Ministerio de Damas' })).toBeVisible();
      await expect(box(page, 'Ministerio de Damas')).toHaveAttribute('aria-pressed', 'true');
    });

    test('elegir una Persona en la pestaña Personas resalta y encuadra todas sus Unidades', async ({
      page,
    }) => {
      const nav = page.getByRole('complementary', { name: 'Navegador del Organigrama' });
      await nav.getByRole('tab', { name: 'Personas' }).click();
      await nav.getByRole('button', { name: /^Carmen Díaz/ }).click();

      const suyas = page.locator('.org-box.is-persona');
      await expect(suyas).toHaveCount(2);
      await expect(suyas.locator('.org-box-cargo')).toHaveText(['Líder', 'Colíder'], {
        useInnerText: true,
      });
      await expectInsideCanvas(page, suyas);
    });

    test('elegir una Unidad en el navegador expande su camino y la encuadra', async ({ page }) => {
      const nav = page.getByRole('complementary', { name: 'Navegador del Organigrama' });
      await nav.getByRole('searchbox', { name: 'Buscar Unidad' }).fill('discipulado');
      await nav.getByRole('button', { name: 'Discipulado de Adolescentes, Ministerio' }).click();

      const target = box(page, 'Discipulado de Adolescentes');
      await expect(target).toHaveAttribute('aria-pressed', 'true');
      await expectInsideCanvas(page, target);
    });
  });

  test('un Líder entra con su Unidad arriba al centro y ve marcado lo que está fuera de su Alcance', async ({
    page,
  }) => {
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

    const jovenes = box(page, 'Ministerio de Jóvenes');
    await expect(jovenes).toContainText('4 Personas');
    await expect(async () => {
      const canvas = await page.locator('.org-canvas').boundingBox();
      const b = await jovenes.boundingBox();
      if (!canvas || !b) throw new Error('The chart is not on screen');
      expect(Math.abs(b.x + b.width / 2 - (canvas.x + canvas.width / 2))).toBeLessThan(4);
      expect(b.y - canvas.y).toBeGreaterThan(0);
      expect(b.y - canvas.y).toBeLessThan(120);
    }).toPass();
    await expect(page.locator('.org-box.is-fuera', { hasText: 'Damas' })).toHaveCount(1);
  });

  test('desde 900 px se ve el organigrama con su navegador; por debajo, por niveles', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 900, height: 900 });
    await page.goto('/app/estructura');
    const nav = page.getByRole('complementary', { name: 'Navegador del Organigrama' });
    await expect(nav).toBeVisible();
    await expect(box(page, 'Ministerio de Jóvenes')).toBeVisible();

    await page.setViewportSize({ width: 899, height: 900 });
    await expect(page.getByRole('tab', { name: /^Sub-unidades/ })).toBeVisible();
    await expect(nav).toHaveCount(0);
  });
});
