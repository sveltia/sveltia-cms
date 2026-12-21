import { MEDIA_CONFIG, MEDIA_FILES } from '../../fixtures/configs/media.js';
import { expect, test } from '../../fixtures/test.js';
import { getEditor, openCollection, openFolder } from '../../fixtures/ui.js';

/**
 * @import { CMS } from '../../fixtures/test.js';
 */

/**
 * A PNG image of a single pixel.
 */
const IMAGE =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

/**
 * Get the paths of the generated images in the repository.
 * @param {CMS} cms CMS.
 * @returns {Promise<string[]>} Paths, with the date and time replaced.
 */
const getImagePaths = async (cms) =>
  Object.keys(await cms.readRepo())
    .filter((path) => path.includes('/ai-'))
    .map((path) => path.replace(/\d{8}-\d{6}/, '*'));

test.use({ config: MEDIA_CONFIG });

test('generates an image with OpenAI and inserts it into an entry', async ({ cms, page }) => {
  // A made-up key in the service’s format
  const apiKey = `sk-${'a'.repeat(48)}`;
  /** @type {Record<string, any>[]} */
  const requests = [];

  await page.route('https://api.openai.com/v1/images/generations', async (route) => {
    const request = route.request();

    requests.push({ ...request.postDataJSON(), key: request.headers().authorization });

    // The first description is blocked
    if (requests.length === 1) {
      await route.fulfill({
        status: 400,
        json: { error: { code: 'moderation_blocked', message: 'Rejected by the safety system.' } },
      });
    } else {
      await route.fulfill({ json: { data: [{ b64_json: IMAGE }] } });
    }
  });

  await cms.start(MEDIA_FILES);
  await openCollection(page, 'Projects');
  await page.getByRole('row', { name: 'Bridge' }).click();

  const editor = getEditor(page);

  await editor.getByRole('button', { name: 'Replace Image' }).click();

  const picker = page.getByRole('dialog', { name: 'Select Image' });

  await picker.getByRole('option', { name: 'AI', exact: true }).click();
  await picker.getByRole('combobox', { name: 'Model' }).click();
  await page.getByRole('option', { name: 'GPT-Image-2.6 Sunburst' }).click();
  await picker.getByRole('textbox', { name: /OpenAI GPT.* API Key/ }).fill(apiKey);
  await picker.getByRole('button', { name: 'Save' }).click();

  const prompt = picker.getByRole('textbox', { name: 'Describe the image you want' });

  await prompt.fill('Something unsafe');
  await picker.getByRole('button', { name: 'Generate' }).click();
  await expect(picker.getByText('Rejected by the safety system.')).toBeVisible();

  await prompt.fill('A bridge at night');
  await picker.getByRole('button', { name: 'Generate' }).click();
  await expect(picker.getByRole('img', { name: 'Image Preview' })).toBeVisible();
  expect(requests[1]).toEqual({
    model: 'gpt-image-2.6-sunburst',
    prompt: 'A bridge at night',
    output_format: 'webp',
    output_compression: 90,
    key: `Bearer ${apiKey}`,
  });

  await picker.getByRole('button', { name: 'Done' }).click();
  await picker.getByRole('button', { name: 'Insert' }).click();
  await editor.getByRole('button', { name: 'Save' }).click();
  await expect.poll(() => getImagePaths(cms)).toEqual(['static/projects/ai-*.webp']);
});

test('generates an image with Gemini and uploads it to the Asset Library', async ({
  cms,
  page,
}) => {
  await page.route(
    'https://generativelanguage.googleapis.com/v1beta/models/*:generateContent',
    (route) =>
      route.fulfill({
        json: {
          candidates: [
            { content: { parts: [{ inlineData: { mimeType: 'image/png', data: IMAGE } }] } },
          ],
        },
      }),
  );

  await cms.start(MEDIA_FILES);
  await page.getByRole('radio', { name: 'Assets' }).click();
  await openFolder(page, /Global Assets/);
  await page.getByRole('button', { name: 'New Image' }).click();

  const dialog = page.getByRole('dialog', { name: 'Create Image' });

  await dialog.getByRole('option', { name: 'AI', exact: true }).click();
  await dialog.getByRole('combobox', { name: 'Model' }).click();
  await page.getByRole('option', { name: 'Nano Banana 3' }).click();
  await dialog
    .getByRole('textbox', { name: /Google Gemini.* API Key/ })
    .fill(`AIza${'a'.repeat(35)}`);
  await dialog.getByRole('button', { name: 'Save' }).click();
  await dialog.getByRole('textbox', { name: 'Describe the image you want' }).fill('A banana');
  await dialog.getByRole('button', { name: 'Generate' }).click();
  await expect(dialog.getByRole('img', { name: 'Image Preview' })).toBeVisible();
  await dialog.getByRole('button', { name: 'Done' }).click();
  await page
    .getByRole('alertdialog', { name: 'Upload New Assets' })
    .getByRole('button', { name: 'Upload' })
    .click();
  // Gemini has returned a PNG image, which is converted to the format selected by default
  await expect.poll(() => getImagePaths(cms)).toEqual(['static/uploads/ai-*.webp']);
});
