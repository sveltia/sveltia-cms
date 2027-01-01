import { post, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { createPNG } from '../../fixtures/files.js';
import { expect, test } from '../../fixtures/test.js';
import { confirmMarkingAsReady, getEditor, openEntry } from '../../fixtures/ui.js';

/**
 * Blog with Editorial Workflow whose posts have a cover image, with asset metadata enabled.
 */
const CONFIG = {
  ...WORKFLOW_CONFIG,
  media_libraries: { default: { config: { metadata: true } } },
  collections: [
    {
      ...WORKFLOW_CONFIG.collections[0],
      fields: [
        ...WORKFLOW_CONFIG.collections[0].fields,
        { name: 'cover', label: 'Cover', widget: 'image', required: false },
      ],
    },
  ],
};

const METADATA_PATH = '.sveltia/media/static/images/sunrise.png.json';

test.use({ config: CONFIG });

test.beforeEach(async ({ github }) => {
  github.commit({ 'content/posts/first-post.md': post('First Post', 'Hello, world!') });
});

test('edits the metadata of an image on the branch of an unpublished entry', async ({
  cms,
  github,
  page,
}) => {
  await cms.open();
  await page.getByRole('button', { name: 'Create New Entry' }).first().click();

  const editor = getEditor(page);
  const cover = editor.getByRole('group', { name: '“\u2068Cover\u2069” Field' });

  await editor.getByRole('textbox', { name: 'Title' }).fill('Second Post');
  await editor.getByRole('textbox', { name: 'Body' }).fill('Coming soon.');
  await cover
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'sunrise.png',
      mimeType: 'image/png',
      buffer: createPNG({ color: [40, 80, 160] }),
    });
  await expect(cover.getByRole('button', { name: 'Remove Image' })).toBeVisible();
  await editor.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();

  await expect
    .poll(() => github.readFile('content/posts/second-post.md', 'cms/posts/second-post'))
    .toMatch(/cover: \/images\/sunrise\.png/);

  // The image only lives on the branch; its metadata is edited in the entry
  await openEntry(page, 'Second Post');
  await cover.getByRole('button', { name: 'Edit Metadata' }).click();

  const dialog = page.getByRole('dialog', { name: 'Edit Metadata' });

  await dialog.getByRole('textbox', { name: 'Credit' }).fill('Photo by Jane');
  await dialog.getByRole('textbox', { name: 'Alternative Text' }).fill('A sunrise');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  await editor.getByRole('button', { name: 'Save' }).click();
  await page
    .getByRole('alertdialog', { name: 'Send for Review' })
    .getByRole('button', { name: 'Later' })
    .click();

  await expect
    .poll(() => {
      const text = github.readFile(METADATA_PATH, 'cms/posts/second-post');

      return text ? JSON.parse(text) : undefined;
    })
    .toEqual({ credit: 'Photo by Jane', alt: { _default: 'A sunrise' } });
  // Nothing is on the site until the entry is published
  expect(github.readFile(METADATA_PATH)).toBeUndefined();

  // Opened again with the metadata on the branch
  await openEntry(page, 'Second Post');
  await cover.getByRole('button', { name: 'Edit Metadata' }).click();
  await expect(dialog.getByRole('textbox', { name: 'Credit' })).toHaveValue('Photo by Jane');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  const [pullRequest] = github.pullRequests;

  await cms.chooseMenuItem(
    page.getByRole('button', { name: /Status: .*Draft/ }),
    page.getByRole('menuitem', { name: 'Mark as Ready' }),
  );
  await confirmMarkingAsReady(page, [
    'static/images/sunrise.png New',
    'static/images/sunrise.png File details added',
  ]);
  await expect.poll(() => pullRequest.labels).toEqual(['sveltia-cms/pending_publish']);
  await editor.getByRole('button', { name: 'Publish Entry' }).click();
  await page
    .getByRole('alertdialog', { name: 'Publish Entry' })
    .getByRole('button', { name: 'Publish', exact: true })
    .click();

  await expect.poll(() => pullRequest.state).toBe('merged');
  expect(JSON.parse(/** @type {string} */ (github.readFile(METADATA_PATH)))).toEqual({
    credit: 'Photo by Jane',
    alt: { _default: 'A sunrise' },
  });
});

test('leaves the metadata of a published image to the Asset Library', async ({
  cms,
  github,
  page,
}) => {
  github.commit({
    'static/images/sunrise.png': createPNG({ color: [40, 80, 160] }),
    [METADATA_PATH]: `${JSON.stringify({ credit: 'Photo by Jane' })}\n`,
    'content/posts/first-post.md':
      '---\ntitle: First Post\ncover: /images/sunrise.png\n---\n\nHello\n',
  });

  await cms.open();

  const editor = await openEntry(page, 'First Post');
  const cover = editor.getByRole('group', { name: '“\u2068Cover\u2069” Field' });

  // A reviewer wouldn’t see the metadata edited along with the entry, which applies wherever the
  // image is used
  await expect(cover.getByRole('button', { name: 'Remove Image' })).toBeVisible();
  await expect(cover.getByRole('button', { name: 'Edit Metadata' })).toHaveCount(0);
});
