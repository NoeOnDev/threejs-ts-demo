import { test, expect, type Page } from '@playwright/test';

/** Recoge errores de consola y excepciones no capturadas de la página. */
function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  return errors;
}

test.describe('smoke', () => {
  test('la escena se pinta con WebGL y la física se carga', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');

    const canvas = page.locator('#app canvas');
    await expect(canvas).toBeVisible();

    // El renderer de Three.js creó un contexto WebGL2 sobre el canvas.
    const hasWebGL = await canvas.evaluate((el) => (el as HTMLCanvasElement).getContext('webgl2') !== null);
    expect(hasWebGL).toBe(true);

    await expect(page.getByRole('heading', { name: 'Three.js + TypeScript' })).toBeVisible();

    // El aviso de carga desaparece cuando Rapier (WASM) está activo.
    await expect(page.locator('#physics-status')).toHaveCount(0, { timeout: 15_000 });

    expect(errors).toEqual([]);
  });

  test('el canvas sigue el tamaño de la ventana', async ({ page }) => {
    await page.goto('/');
    const canvas = page.locator('#app canvas');
    await expect.poll(() => bufferSize(page)).toEqual([1280, 720]);

    await page.setViewportSize({ width: 600, height: 500 });
    await expect.poll(() => bufferSize(page)).toEqual([600, 500]);
    await expect(canvas).toHaveJSProperty('clientWidth', 600);
  });

  test('soltar figuras y reiniciar no produce errores', async ({ page }) => {
    const errors = collectErrors(page);
    await page.goto('/');
    await expect(page.locator('#physics-status')).toHaveCount(0, { timeout: 15_000 });

    await page.locator('#app canvas').focus();
    for (let i = 0; i < 10; i++) await page.keyboard.press('Space');
    await page.keyboard.press('KeyR');

    // Deja correr la simulación unos frames.
    await page.waitForTimeout(1_500);

    expect(errors).toEqual([]);
  });
});

test.describe('pantalla de alta densidad (devicePixelRatio 3)', () => {
  test.use({ deviceScaleFactor: 3 });

  test('la resolución interna se limita a 2x', async ({ page }) => {
    await page.goto('/');
    // 1280x720 CSS a 3x serían 3840x2160; con el límite de 2x deben ser 2560x1440.
    // Con WebGL por software (CI, headless) cada frame a esta resolución es lento: más margen.
    await expect.poll(() => bufferSize(page), { timeout: 15_000 }).toEqual([2560, 1440]);
  });
});

/** Tamaño del búfer de dibujo del canvas (píxeles reales, no CSS). */
async function bufferSize(page: Page): Promise<[number, number]> {
  return page.locator('#app canvas').evaluate((el) => {
    const canvas = el as HTMLCanvasElement;
    return [canvas.width, canvas.height] as [number, number];
  });
}
