import { expect, test } from '../../fixtures/test.js';

test.use({
  config: {
    backend: { name: 'test-repo' },
    media_folder: 'static/uploads',
    collections: [
      { name: 'posts', folder: 'content/posts', create: true, fields: [{ name: 'title' }] },
    ],
  },
});

test('resizes the sidebar over the preview, for every panel', async ({ cms, page }) => {
  await cms.start({ 'content/posts/a.md': '---\ntitle: Hello\n---\n' });
  await page.getByRole('row', { name: /Hello/ }).click();
  await page.getByRole('radio', { name: 'AI Assistant' }).click();

  const handle = page.getByRole('separator', { name: 'AI Assistant' });
  const content = page.locator('#entry-sidebar-content');

  await expect(handle).toHaveAttribute('aria-valuenow', '320');

  const box = /** @type {{ x: number, y: number }} */ (await handle.boundingBox());

  await page.mouse.move(box.x + 4, box.y + 200);
  await page.mouse.down();
  // Farther than the sidebar can go, then back
  await page.mouse.move(100, box.y + 220, { steps: 5 });
  await expect(handle).toHaveAttribute('aria-valuenow', '640');
  await page.mouse.move(box.x + 4 - 100, box.y + 220, { steps: 5 });
  await page.mouse.up();
  await expect(handle).toHaveAttribute('aria-valuenow', '420');
  expect((await content.boundingBox())?.width).toBe(420);

  // The other panels have the same width
  await page.getByRole('radio', { name: 'Validation' }).click();
  await expect(page.getByRole('separator', { name: 'Validation' })).toHaveAttribute(
    'aria-valuenow',
    '420',
  );
});
