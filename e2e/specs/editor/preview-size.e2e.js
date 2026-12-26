import { addScripts, BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { getEditor } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

/**
 * Preview style whose colour changes in a narrow viewport.
 */
const STYLE = `
  body { color: rgb(0, 0, 255); }
  @media (width < 500px) { body { color: rgb(255, 0, 0); } }
`;

const COLLECTION = {
  ...BASE_CONFIG.collections[0],
  fields: [
    { name: 'title', label: 'Title' },
    { name: 'body', label: 'Body', widget: 'text' },
  ],
};

const ENTRY = `---\ntitle: Hello\nbody: ${'Lorem ipsum dolor sit amet. '.repeat(200)}\n---\n`;

/**
 * Open the entry with a preview style registered.
 * @param {any} args Fixtures.
 * @param {Page} args.page Page.
 * @param {any} args.cms CMS.
 */
const openEntry = async ({ page, cms }) => {
  await addScripts(page, {
    after: `CMS.registerPreviewStyle(${JSON.stringify(STYLE)}, { raw: true });`,
  });
  await cms.start({ 'content/posts/hello.md': ENTRY });
  await page.getByRole('row', { name: /Hello/ }).click();
};

/**
 * Get the colour of the preview frame’s body.
 * @param {Page} page Page.
 * @returns {Promise<string>} Colour.
 */
const getColor = (page) =>
  page
    .frameLocator('iframe')
    .locator('body')
    .evaluate((body) => getComputedStyle(body).color);

/**
 * Get the width of the frame’s viewport.
 * @param {Page} page Page.
 * @returns {Promise<number>} Width.
 */
const getFrameWidth = (page) =>
  page
    .frameLocator('iframe')
    .locator('body')
    .evaluate(() => window.innerWidth);

test.describe('built-in sizes', () => {
  test.use({ config: { ...BASE_CONFIG, collections: [COLLECTION] } });

  test('applies the size to the frame without loading it again', async ({ cms, page }) => {
    await openEntry({ page, cms });

    const editor = getEditor(page);
    const body = page.frameLocator('iframe').locator('body');

    await expect(body).toContainText('Hello');
    await body.evaluate(() => {
      /** @type {any} */ (window).marker = 1;
    });

    await editor.getByRole('button', { name: 'Responsive Design Mode' }).click();
    // Mobile, the first size
    await expect.poll(() => getFrameWidth(page)).toBe(390);
    await expect.poll(() => getColor(page)).toBe('rgb(255, 0, 0)');

    await editor.getByRole('combobox', { name: 'Preview Size', exact: true }).click();
    await page.getByRole('option', { name: 'Desktop' }).click();
    await expect.poll(() => getFrameWidth(page)).toBe(1440);
    await expect.poll(() => getColor(page)).toBe('rgb(0, 0, 255)');

    // Scaled down to fit
    const box = await page.locator('iframe').first().boundingBox();

    expect(box?.width).toBeLessThan(700);
    expect(await body.evaluate(() => /** @type {any} */ (window).marker)).toBe(1);
  });

  test('highlights the field of an element clicked in the scaled frame', async ({ cms, page }) => {
    await openEntry({ page, cms });

    const editor = getEditor(page);

    await editor.getByRole('button', { name: 'Responsive Design Mode' }).click();
    await editor.getByRole('combobox', { name: 'Preview Size', exact: true }).click();
    await page.getByRole('option', { name: 'Desktop' }).click();
    await expect.poll(() => getFrameWidth(page)).toBe(1440);
    await page.frameLocator('iframe').getByText('Hello', { exact: true }).click();
    await expect(editor.getByRole('textbox', { name: 'Title' })).toBeFocused();
  });

  test('syncs the scrolling of the scaled frame with the editor', async ({ cms, page }) => {
    await openEntry({ page, cms });

    const editor = getEditor(page);

    await editor.getByRole('button', { name: 'Responsive Design Mode' }).click();
    await expect.poll(() => getFrameWidth(page)).toBe(390);

    const frame = page.locator('iframe').first();

    await frame.hover();
    await page.mouse.wheel(0, 2000);
    await expect
      .poll(() =>
        page
          .frameLocator('iframe')
          .locator('html')
          .evaluate((root) => root.scrollTop),
      )
      .toBeGreaterThan(0);
    // The pane itself doesn’t scroll, while the edit pane follows the frame
    await expect
      .poll(() =>
        editor
          .getByRole('textbox', { name: 'Title' })
          .evaluate((input) => input.closest('.content')?.scrollTop ?? 0),
      )
      .toBeGreaterThan(0);
  });

  test('scrolls a frame larger than the pane without changing the panes', async ({ cms, page }) => {
    await openEntry({ page, cms });

    const editor = getEditor(page);
    const panes = editor.locator('.pane');
    const zoomMenu = editor.getByRole('combobox', { name: 'Zoom' });
    /**
     * Get the positions of the panes.
     * @returns {Promise<any[]>} Positions.
     */
    const getPanes = async () => Promise.all((await panes.all()).map((pane) => pane.boundingBox()));

    await expect(page.frameLocator('iframe').locator('body')).toContainText('Hello');

    const original = await getPanes();

    await editor.getByRole('button', { name: 'Responsive Design Mode' }).click();
    await editor.getByRole('combobox', { name: 'Preview Size', exact: true }).click();
    await page.getByRole('option', { name: 'Desktop' }).click();
    await expect.poll(() => getFrameWidth(page)).toBe(1440);
    expect(await getPanes()).toEqual(original);

    /**
     * Pick a zoom, and check that the panes stay as they are and the label isn’t cut off.
     * @param {string} name Zoom.
     * @param {number} [width] Width of the scaled frame.
     */
    const checkZoom = async (name, width) => {
      await zoomMenu.click();
      await page.getByRole('option', { name }).click();
      await expect(zoomMenu).toContainText(name);

      if (width) {
        await expect
          .poll(async () => (await page.locator('iframe').first().boundingBox())?.width)
          .toBe(width);
      }

      expect(await getPanes()).toEqual(original);
      expect(
        await zoomMenu.evaluate((menu) =>
          [menu, ...menu.querySelectorAll('*')].every(
            (element) =>
              getComputedStyle(element).textOverflow !== 'ellipsis' ||
              element.scrollWidth <= element.clientWidth,
          ),
        ),
      ).toBe(true);
    };

    await checkZoom('100%', 1440);
    await checkZoom('Fit');
    await checkZoom('75%', 1080);
  });

  test('keeps the state when the entry is opened again', async ({ cms, page }) => {
    await openEntry({ page, cms });

    const editor = getEditor(page);
    const handle = editor.getByRole('separator', { name: 'Resize Preview Width' });

    await editor.getByRole('button', { name: 'Responsive Design Mode' }).click();
    await handle.focus();
    await page.keyboard.press('Shift+ArrowRight');
    await expect.poll(() => getFrameWidth(page)).toBe(440);

    // Drag the handle with the pointer, which keeps working over the frame
    const box = /** @type {{ x: number, y: number }} */ (await handle.boundingBox());

    await page.mouse.move(box.x + 4, box.y + 100);
    await page.mouse.down();
    await page.mouse.move(box.x - 46, box.y + 100, { steps: 5 });
    await page.mouse.up();
    await expect.poll(() => getFrameWidth(page)).toBeLessThan(440);

    const width = await getFrameWidth(page);

    await editor.getByRole('button', { name: 'Cancel Editing' }).click();
    await page.getByRole('row', { name: /Hello/ }).click();
    await expect(editor.getByRole('button', { name: 'Responsive Design Mode' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect.poll(() => getFrameWidth(page)).toBe(width);
  });
});

test.describe('configured sizes', () => {
  test.use({
    config: {
      ...BASE_CONFIG,
      collections: [COLLECTION],
      editor: { preview_sizes: [{ label: 'Kiosk', width: 600, height: 400 }] },
    },
  });

  test('offers the sizes of the `preview_sizes` option', async ({ cms, page }) => {
    await openEntry({ page, cms });

    const editor = getEditor(page);

    await editor.getByRole('button', { name: 'Responsive Design Mode' }).click();
    await expect(editor.getByRole('combobox', { name: 'Preview Size', exact: true })).toContainText(
      'Kiosk',
    );
    await expect.poll(() => getFrameWidth(page)).toBe(600);
    await editor.getByRole('combobox', { name: 'Preview Size', exact: true }).click();
    await expect(page.getByRole('option')).toHaveCount(1);
    await expect(page.getByRole('option', { name: 'Kiosk' })).toBeVisible();
  });
});
