import { expect, test } from '../../fixtures/test.js';
import { getEditor } from '../../fixtures/ui.js';

/**
 * Reviews with a rating picked from a range, which is shown with a slider, followed by a unit.
 */
const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/uploads',
  collections: [
    {
      name: 'reviews',
      label: 'Reviews',
      label_singular: 'Review',
      folder: 'content/reviews',
      extension: 'yml',
      create: true,
      slug: '{{title}}',
      fields: [
        { name: 'title', label: 'Title' },
        {
          name: 'score',
          label: 'Score',
          widget: 'number',
          min: 0,
          max: 100,
          after_input: 'points',
        },
      ],
    },
  ],
};

test.use({ config: CONFIG });

test('saves the number picked with the slider', async ({ cms, page }, testInfo) => {
  await cms.open();
  await cms.signIn();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const input = editor.getByRole('spinbutton', { name: 'Score' });
  const slider = editor.getByRole('slider', { name: 'Score' });

  await editor.getByRole('textbox', { name: 'Title' }).fill('Lunch');

  const box = /** @type {NonNullable<Awaited<ReturnType<typeof slider.boundingBox>>>} */ (
    await slider.boundingBox()
  );

  const unit = /** @type {NonNullable<Awaited<ReturnType<typeof slider.boundingBox>>>} */ (
    await editor.getByText('points').boundingBox()
  );

  // The unit stays next to the input, ahead of the slider
  expect(unit.x).toBeLessThan(box.x);

  // Drag the thumb to the right of the track. Hovering waits for the thumb to stop moving
  await slider.hover();
  await page.mouse.down();
  await page.mouse.move(box.x + 1000, box.y + box.height / 2, { steps: 5 });
  await page.mouse.up();
  await expect(input).toHaveValue('100');

  await slider.press('ArrowLeft');
  await expect(input).toHaveValue('99');
  await page.screenshot({ path: testInfo.outputPath('slider.png') });
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect
    .poll(async () => (await cms.readRepo())['content/reviews/lunch.yml'])
    .toBe('title: Lunch\nscore: 99\n');
});
