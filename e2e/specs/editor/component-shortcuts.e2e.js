import { openEntryPullRequest, WORKFLOW_CONFIG } from '../../fixtures/configs/workflow.js';
import { moveCaretToEnd } from '../../fixtures/rich-text.js';
import { addScripts, expect, test } from '../../fixtures/test.js';
import { getEditor, openEntry } from '../../fixtures/ui.js';

/**
 * @import { Locator, Page } from '@playwright/test';
 */

/**
 * Content of an entry with an image component.
 */
const CONTENT = '---\ntitle: Note\n---\n\nText.\n\n![Canoe](/uploads/canoe.jpg)\n';

/**
 * Fields of the collection, with a rich text editor that renders the image component.
 */
const FIELDS = [
  { name: 'title', label: 'Title' },
  { name: 'body', label: 'Body', widget: 'richtext' },
];

/**
 * Get the image component in the editor.
 * @param {Page} page Page.
 * @returns {Locator} Component.
 */
const getComponent = (page) => getEditor(page).getByRole('group', { name: 'Image', exact: true });

/**
 * Press a shortcut, and tell whether the app has kept the browser from acting on it.
 * @param {Page} page Page.
 * @param {string} shortcut Shortcut.
 * @returns {Promise<boolean>} Result.
 */
const isPrevented = async (page, shortcut) => {
  // The block stops the propagation of some keys, so take the event on its way down, and look at
  // it once every listener has run
  await page.evaluate(() => {
    window.addEventListener(
      'keydown',
      (event) => {
        Object.assign(window, { lastKeyDown: event });
      },
      { capture: true },
    );
  });
  await page.keyboard.press(shortcut);

  return page.evaluate(
    () =>
      /** @type {Window & { lastKeyDown: KeyboardEvent }} */ (/** @type {unknown} */ (window))
        .lastKeyDown.defaultPrevented,
  );
};

test.describe('in a component block', () => {
  test.use({
    config: {
      backend: { name: 'test-repo' },
      media_folder: 'static/uploads',
      public_folder: '/uploads',
      collections: [{ name: 'notes', label: 'Notes', folder: 'content/notes', fields: FIELDS }],
    },
  });

  test.beforeEach(async ({ cms, page }) => {
    await cms.open();
    await cms.seed({ 'content/notes/note.md': CONTENT });
    await cms.signIn();
    await page.getByRole('row', { name: /Note/ }).click();
  });

  test('saves with Accel+S pressed on the block or in its field', async ({ cms, page }) => {
    const component = getComponent(page);
    const altText = component.getByRole('textbox', { name: 'Alt Text' });
    const saved = page.getByRole('status').filter({ hasText: 'Entry saved.' });

    await altText.fill('Raft');
    await component.focus();
    await page.keyboard.press('ControlOrMeta+s');
    await expect(saved).toBeVisible();
    expect((await cms.readRepo())['content/notes/note.md']).toContain('![Raft]');

    await page.getByRole('row', { name: /Note/ }).click();
    await altText.fill('Kayak');
    await altText.press('ControlOrMeta+s');
    await expect(getEditor(page)).toBeHidden();
    expect((await cms.readRepo())['content/notes/note.md']).toContain('![Kayak]');
  });

  test('leaves browser shortcuts to the browser, but not editing ones', async ({ page }) => {
    await getComponent(page).focus();

    expect(await isPrevented(page, 'ControlOrMeta+f')).toBe(false);
    expect(await isPrevented(page, 'ControlOrMeta+p')).toBe(false);
    // These would act on the rich text editor around the block
    expect(await isPrevented(page, 'ControlOrMeta+a')).toBe(true);
    expect(await isPrevented(page, 'ControlOrMeta+z')).toBe(true);
    await expect(getEditor(page).getByRole('button', { name: 'Save' })).toBeDisabled();
  });
});

test.describe('on a dialog component placeholder', () => {
  test.use({
    config: {
      backend: { name: 'test-repo' },
      media_folder: 'static/uploads',
      public_folder: '/uploads',
      collections: [
        {
          name: 'notes',
          label: 'Notes',
          folder: 'content/notes',
          extension: 'mdx',
          format: 'frontmatter',
          fields: FIELDS,
        },
      ],
    },
  });

  test.beforeEach(async ({ cms, page }) => {
    await addScripts(page, {
      after: `
        CMS.registerEditorComponent({
          id: 'icon',
          label: 'Icon',
          mode: 'dialog',
          jsx: { name: 'Icon', inline: true },
          fields: [{ name: 'name', label: 'Icon Name' }],
        });
      `,
    });
    await cms.open();
    await cms.seed({
      'content/notes/note.mdx':
        '---\ntitle: Note\n---\n\nHello <Icon name="home" /> there\n\nLast line\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Note/ }).click();
  });

  test('keeps Accel+A from the editor around it, but not Accel+Z', async ({ page }) => {
    const body = getEditor(page).getByRole('textbox', { name: 'Body' });
    const placeholder = body.getByRole('button', { name: 'Icon' });

    await moveCaretToEnd(body.getByRole('paragraph').first());
    await page.keyboard.type(' typed');
    await expect(getEditor(page).getByRole('button', { name: 'Save' })).toBeEnabled();

    await placeholder.focus();
    await page.keyboard.press('ControlOrMeta+a');
    // Selecting everything in the editor would move the focus there
    await expect(placeholder).toBeFocused();

    await page.keyboard.press('ControlOrMeta+z');
    await expect(body.getByRole('paragraph').first()).not.toContainText('typed');
  });

  test('keeps Enter and Backspace from the editor around it', async ({ page }) => {
    const body = getEditor(page).getByRole('textbox', { name: 'Body' });
    const placeholder = body.getByRole('button', { name: 'Icon' });
    const paragraphs = body.getByRole('paragraph');

    await moveCaretToEnd(paragraphs.last());
    await placeholder.focus();
    await page.keyboard.press('Enter');

    const dialog = page.getByRole('dialog', { name: 'Icon' });

    await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(dialog).toBeHidden();
    await expect(paragraphs).toHaveCount(2);

    await placeholder.focus();
    await page.keyboard.press('Backspace');
    await expect(placeholder).toHaveCount(0);
    await expect(paragraphs.last()).toHaveText('Last line');
  });
});

test.describe('on a pattern-based inline component', () => {
  test.use({
    config: {
      backend: { name: 'test-repo' },
      media_folder: 'static/uploads',
      public_folder: '/uploads',
      collections: [{ name: 'notes', label: 'Notes', folder: 'content/notes', fields: FIELDS }],
    },
  });

  test('keeps Enter and Accel+A from the editor around it', async ({ cms, page }) => {
    await addScripts(page, {
      after: `
        CMS.registerEditorComponent({
          type: 'inline',
          id: 'wikilink',
          label: 'Wikilink',
          pattern: /\\[\\[(?<page>[^\\]]+)\\]\\]/,
          fromInline: ({ groups }) => ({ page: groups.page }),
          toInline: ({ page }) => '[[' + page + ']]',
          toPreview: ({ page }) => page,
          onEdit: () => undefined,
        });
      `,
    });
    await cms.open();
    await cms.seed({
      'content/notes/note.md': '---\ntitle: Note\n---\n\nHello [[home]] there\n\nLast line\n',
    });
    await cms.signIn();
    await page.getByRole('row', { name: /Note/ }).click();

    const body = getEditor(page).getByRole('textbox', { name: 'Body' });
    const component = body.getByRole('button', { name: 'home' });
    const paragraphs = body.getByRole('paragraph');

    await moveCaretToEnd(paragraphs.last());
    await component.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await expect(component).toBeFocused();
    await page.keyboard.press('Enter');
    // Give the editor the chance to act on the key, which it shouldn’t
    await page.waitForTimeout(500);
    await expect(paragraphs).toHaveCount(2);
    await expect(component).toBeFocused();
  });
});

test.describe('in a component block with nothing to save in Editorial Workflow', () => {
  test.use({
    config: {
      ...WORKFLOW_CONFIG,
      media_folder: 'static/uploads',
      public_folder: '/uploads',
      collections: [{ ...WORKFLOW_CONFIG.collections[0], fields: FIELDS }],
    },
  });

  test('keeps the browser from saving the page with Accel+S', async ({ cms, github, page }) => {
    openEntryPullRequest(github, {
      slug: 'note',
      files: { 'content/posts/note.md': CONTENT },
      status: 'pending_publish',
    });

    await cms.open();
    // The image component has a Title field of its own
    await openEntry(page, 'Note', { checkTitle: false });
    await expect(getEditor(page).getByRole('button', { name: 'Publish Entry' })).toBeVisible();
    await getComponent(page).getByRole('textbox', { name: 'Alt Text' }).focus();

    expect(await isPrevented(page, 'ControlOrMeta+s')).toBe(true);
  });
});
