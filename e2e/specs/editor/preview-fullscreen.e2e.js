import { addScripts, BASE_CONFIG, expect, test } from '../../fixtures/test.js';
import { getEditor, getPreviewField } from '../../fixtures/ui.js';

/**
 * @import { Page } from '@playwright/test';
 */

const COLLECTION = {
  ...BASE_CONFIG.collections[0],
  fields: [
    { name: 'title', label: 'Title' },
    { name: 'body', label: 'Body', widget: 'text' },
  ],
};

const ENTRY = `---\ntitle: Hello\nbody: ${'Lorem ipsum dolor sit amet. '.repeat(500)}\n---\n`;

test.use({ config: { ...BASE_CONFIG, collections: [COLLECTION] } });

/**
 * Open the entry.
 * @param {any} args Fixtures.
 * @param {Page} args.page Page.
 * @param {any} args.cms CMS.
 */
const openEntry = async ({ page, cms }) => {
  await cms.start({ 'content/posts/hello.md': ENTRY });
  await page.getByRole('row', { name: /Hello/ }).click();
};

/**
 * Get the Preview Pane in fullscreen mode.
 * @param {Page} page Page.
 * @returns {import('@playwright/test').Locator} Pane.
 */
const getFullscreenPane = (page) => page.getByRole('dialog', { name: /^Preview/ });

test('fills the page with the preview, and ignores a field clicked in it', async ({
  cms,
  page,
}) => {
  await openEntry({ page, cms });

  const editor = getEditor(page);
  const enter = editor.getByRole('button', { name: 'Enter Fullscreen' });
  const pane = getFullscreenPane(page);

  await enter.click();
  await expect(pane.getByRole('button', { name: 'Exit Fullscreen' })).toBeFocused();
  expect(await pane.boundingBox()).toEqual({ x: 0, y: 0, ...page.viewportSize() });

  await getPreviewField(pane, 'Title').click();
  // Give the request the time it would take to move the focus
  await page.waitForTimeout(500);
  await expect(pane).toBeVisible();
  await expect(editor.getByRole('textbox', { name: 'Title' })).not.toBeFocused();

  await pane.getByRole('button', { name: 'Exit Fullscreen' }).click();
  await expect(pane).toBeHidden();
  await expect(enter).toBeFocused();
});

test('leaves with the Escape key, keeping the editor open', async ({ cms, page }) => {
  await openEntry({ page, cms });

  const editor = getEditor(page);
  const enter = editor.getByRole('button', { name: 'Enter Fullscreen' });
  const pane = getFullscreenPane(page);

  await enter.click();
  await expect(pane).toBeVisible();
  // Move the pointer away, as the Escape key first dismisses a tooltip shown
  await page.mouse.move(0, 400);
  await expect(page.getByRole('tooltip')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(pane).toBeHidden();
  await expect(enter).toBeFocused();
  await expect(editor).toBeVisible();
});

test.describe('with a preview style', () => {
  test.beforeEach(async ({ cms, page }) => {
    await addScripts(page, {
      after: "CMS.registerPreviewStyle('body { margin: 8px; }', { raw: true });",
    });
    await openEntry({ page, cms });
    await expect(page.frameLocator('iframe').locator('body')).toContainText('Hello');
  });

  test('keeps the frame as it is, and leaves with the Escape key in it', async ({ page }) => {
    const editor = getEditor(page);
    const enter = editor.getByRole('button', { name: 'Enter Fullscreen' });
    const pane = getFullscreenPane(page);
    const body = page.frameLocator('iframe').locator('body');

    /**
     * Get the marker and scroll position of the frame.
     * @returns {Promise<any>} State.
     */
    const getFrameState = () =>
      body.evaluate(() => ({
        marker: /** @type {any} */ (window).marker,
        scrollTop: document.documentElement.scrollTop,
      }));

    await body.evaluate(() => {
      /** @type {any} */ (window).marker = 1;
      document.documentElement.scrollTop = 100;
    });
    await enter.click();
    await expect(pane).toBeVisible();
    expect(await getFrameState()).toEqual({ marker: 1, scrollTop: 100 });

    // The key pressed in the frame doesn’t reach the pane
    // With the mouse, as clicking the locator would scroll the body into view
    const box = /** @type {{ x: number, y: number }} */ (
      await page.locator('iframe').first().boundingBox()
    );

    await page.mouse.click(box.x + 4, box.y + 100);
    await page.keyboard.press('Escape');
    await expect(pane).toBeHidden();
    await expect(enter).toBeFocused();
    await expect(editor).toBeVisible();
    expect(await getFrameState()).toEqual({ marker: 1, scrollTop: 100 });
  });

  test('offers the responsive design mode, fitted to the page', async ({ page }) => {
    const editor = getEditor(page);
    const frame = page.locator('iframe').first();
    /**
     * Get the shown width of the frame.
     * @returns {Promise<number>} Width.
     */
    const getShownWidth = async () => (await frame.boundingBox())?.width ?? 0;

    await editor.getByRole('button', { name: 'Responsive Design Mode' }).click();
    await editor.getByRole('combobox', { name: 'Preview Size', exact: true }).click();
    await page.getByRole('option', { name: 'Desktop' }).click();
    await expect.poll(getShownWidth).toBeLessThan(700);

    const paneWidth = await getShownWidth();

    await editor.getByRole('button', { name: 'Enter Fullscreen' }).click();

    const pane = getFullscreenPane(page);

    // Scaled to fit the page instead
    await expect.poll(getShownWidth).toBeGreaterThan(paneWidth);
    await pane.getByRole('combobox', { name: 'Preview Size', exact: true }).click();
    await page.getByRole('option', { name: 'Mobile' }).click();
    await expect.poll(() => getShownWidth()).toBeLessThanOrEqual(390);
    await pane.getByRole('button', { name: 'Exit Fullscreen' }).click();
    await expect(pane).toBeHidden();
  });
});
