import { sleep } from '@sveltia/utils/misc';
import { beforeEach, describe, expect, test } from 'vitest';
import { page, userEvent } from 'vitest/browser';

import FieldEditor from '$lib/components/contents/details/editor/field-editor.svelte';
import { getCollection } from '$lib/services/contents/collection';
import { buildDraft } from '$lib/services/contents/draft/create';
import { isEntryModified } from '$lib/services/contents/draft/entry-modified';
import { getHeldValue } from '$lib/services/contents/draft/held-values';
import { validateAndRevealErrors } from '$lib/services/contents/draft/validate/reveal';
import { initTestConfig } from '$lib/test/config';
import { renderWithDraft } from '$lib/test/draft';

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

const TAG = '<img src=x onerror=void(0)>';
const MESSAGE = /add code that can run on your site/;
const ERROR = /hasn’t been saved because it would add code/;

/**
 * Create a draft of an existing entry in two locales.
 * @param {Record<string, any>} [fieldOptions] Options of the rich text field.
 * @returns {Promise<EntryDraft>} Draft.
 */
const createDraft = async (fieldOptions = {}) => {
  await initTestConfig(
    /** @type {any} */ ({
      i18n: { structure: 'multiple_files', locales: ['en', 'fr'], default_locale: 'en' },
      collections: [
        {
          name: 'posts',
          folder: 'content/posts',
          i18n: true,
          fields: [{ name: 'body', widget: 'richtext', i18n: true, ...fieldOptions }],
        },
      ],
    }),
  );

  const draft = buildDraft({
    collection: /** @type {any} */ (getCollection('posts')),
    originalEntry: /** @type {any} */ ({
      id: 'e',
      slug: 'e',
      subPath: 'e',
      locales: {
        en: { slug: 'e', path: 'content/posts/e.en.md', content: { body: 'Hello' } },
        fr: { slug: 'e', path: 'content/posts/e.fr.md', content: { body: 'Bonjour' } },
      },
    }),
  });

  draft.interacted = true;

  return draft;
};

/**
 * Show the field.
 * @param {EntryDraft} draft Draft.
 * @param {string} [text] Text the editor shows first.
 * @returns {Promise<{ props: any, unmount: () => any, getText: () => string }>} Props, a
 * function removing the field, and one returning the text in the editor.
 */
const show = async (draft, text = 'Hello') => {
  const props = $state({
    locale: 'en',
    keyPath: draft.fields[0].name,
    typedKeyPath: draft.fields[0].name,
    fieldConfig: draft.fields[0],
  });

  const { container, unmount } = await renderWithDraft(FieldEditor, { draft, props });
  /**
   * Get the text in the editor.
   * @returns {string} Text.
   */
  const getText = () => container.querySelector('.lexical-root')?.textContent ?? '';

  await expect.poll(getText).toContain(text);

  return { props, unmount, getText };
};

/**
 * Paste Markdown as such at the end of the text.
 * @param {string} text Markdown.
 */
const pasteAsMarkdown = async (text) => {
  const root = /** @type {HTMLElement} */ (document.querySelector('.lexical-root'));
  const isMac = navigator.platform.startsWith('Mac');
  const clipboardData = new DataTransfer();

  await userEvent.click(root);
  await userEvent.keyboard('{End}{Enter}');
  root.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'V',
      code: 'KeyV',
      shiftKey: true,
      metaKey: isMac,
      ctrlKey: !isMac,
      bubbles: true,
      cancelable: true,
    }),
  );
  clipboardData.setData('text/plain', text);
  root.dispatchEvent(
    new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData }),
  );
};

describe('A change held back in a rich text field', () => {
  /** @type {EntryDraft} */
  let draft;

  beforeEach(async () => {
    draft = await createDraft();
  });

  /**
   * Show the field, and paste code in it.
   * @returns {ReturnType<typeof show>} Result of {@link show}.
   */
  const holdChange = async () => {
    const result = await show(draft);

    await pasteAsMarkdown(TAG);
    await expect.poll(() => getHeldValue(draft, 'en', 'body')).toContain(TAG);

    return result;
  };

  test('blocks the save until it’s kept', async () => {
    expect(isEntryModified(draft)).toBe(false);
    await holdChange();
    expect(draft.currentValues.en.body).toBe('Hello');
    expect(isEntryModified(draft)).toBe(true);

    expect(await validateAndRevealErrors({ draft, enforceRequired: false })).toBe(false);
    await expect.element(page.getByText(ERROR)).toBeVisible();

    await page.getByRole('button', { name: 'Keep Code' }).click();
    await expect.poll(() => draft.currentValues.en.body).toContain(TAG);
    await expect.element(page.getByText(ERROR)).not.toBeInTheDocument();
    expect(getHeldValue(draft, 'en', 'body')).toBeUndefined();
    expect(await validateAndRevealErrors({ draft })).toBe(true);
  });

  test('goes away with an undo', async () => {
    await holdChange();
    expect(await validateAndRevealErrors({ draft })).toBe(false);
    await userEvent.click(/** @type {Element} */ (document.querySelector('.lexical-root')));
    await userEvent.keyboard('{ControlOrMeta>}z{/ControlOrMeta}');
    await expect.poll(() => getHeldValue(draft, 'en', 'body')).toBeUndefined();
    expect(await validateAndRevealErrors({ draft })).toBe(true);
  });

  test('is still there when the field is shown again', async () => {
    const { unmount } = await holdChange();
    const heldValue = getHeldValue(draft, 'en', 'body');

    await unmount();
    await sleep(50);
    expect(getHeldValue(draft, 'en', 'body')).toBe(heldValue);

    await show(draft);
    await expect.element(page.getByText(MESSAGE)).toBeVisible();
    await sleep(500);
    expect(getHeldValue(draft, 'en', 'body')).toBe(heldValue);
    expect(draft.currentValues.en.body).toBe('Hello');
  });

  test('stays with its locale', async () => {
    const { props, getText } = await holdChange();
    const heldValue = getHeldValue(draft, 'en', 'body');

    props.locale = 'fr';
    await expect.poll(getText).toBe('Bonjour');
    await expect.element(page.getByText(MESSAGE)).not.toBeInTheDocument();
    await sleep(500);
    expect(draft.heldValues?.fr ?? {}).toEqual({});
    expect(getHeldValue(draft, 'en', 'body')).toBe(heldValue);

    props.locale = 'en';
    await expect.element(page.getByText(MESSAGE)).toBeVisible();
    await sleep(500);
    expect(getHeldValue(draft, 'en', 'body')).toBe(heldValue);
    expect(draft.currentValues).toMatchObject({ en: { body: 'Hello' }, fr: { body: 'Bonjour' } });
  });

  test('is dropped by a revert, or by another value', async () => {
    const { getText } = await holdChange();

    await page.getByRole('button', { name: 'Show Field Options' }).click();
    await page.getByRole('menuitem', { name: 'Revert Changes' }).click();
    await expect.element(page.getByText(MESSAGE)).not.toBeInTheDocument();
    expect(getText()).toBe('Hello');
    expect(isEntryModified(draft)).toBe(false);

    await pasteAsMarkdown(TAG);
    await expect.poll(() => getHeldValue(draft, 'en', 'body')).toContain(TAG);
    draft.currentValues.en.body = 'New';
    await expect.poll(getText).toBe('New');
    expect(getHeldValue(draft, 'en', 'body')).toBeUndefined();
  });

  test.each([
    ['a list item', 'list', 'extra.0.text'],
    ['an object', 'object', 'extra.text'],
  ])('comes back with %s once restored', async (_label, widget, keyPath) => {
    draft = await createDraft({
      name: 'extra',
      widget,
      required: false,
      fields: [
        { name: 'title', widget: 'string', required: false },
        { name: 'text', widget: 'richtext' },
      ],
    });
    delete draft.currentValues.en.body;
    draft.currentValues.en[keyPath] = 'Hello';
    await show(draft);
    await pasteAsMarkdown(TAG);
    await expect.poll(() => getHeldValue(draft, 'en', keyPath)).toContain(TAG);

    const heldValue = getHeldValue(draft, 'en', keyPath);

    await (
      widget === 'list'
        ? page.getByRole('button', { name: 'Remove' })
        : page.getByRole('checkbox', { name: /Add/ })
    ).click();
    await expect.poll(() => draft.heldValues?.en).toEqual({});
    await page.getByRole('button', { name: 'Restore' }).click();
    await expect.element(page.getByText(MESSAGE)).toBeVisible();
    expect(getHeldValue(draft, 'en', keyPath)).toBe(heldValue);
    expect(draft.currentValues.en[keyPath]).toBe('Hello');
  });

  test('isn’t left behind by a field removed along with its editor', async () => {
    // The check waits for a pause in a long text, and is made as the editor is removed
    draft.currentValues.en.body = `Hello ${'a '.repeat(12000)}`;

    const { unmount } = await show(draft);
    const { body } = draft.currentValues.en;

    await pasteAsMarkdown(TAG);

    // The value goes away before the editor’s last write to the draft, which is deferred
    const unmounted = unmount();

    delete draft.currentValues.en.body;
    await unmounted;
    await sleep(100);
    expect(draft.heldValues?.en ?? {}).toEqual({});

    // Unlike one that is only hidden
    draft.currentValues.en.body = body;

    const { unmount: hide } = await show(draft);

    await pasteAsMarkdown(TAG);
    await hide();
    await expect.poll(() => getHeldValue(draft, 'en', 'body')).toContain(TAG);
  });

  test('is told apart from text in MDX', async () => {
    draft = await createDraft({ format: 'mdx' });
    await show(draft);
    await userEvent.click(/** @type {Element} */ (document.querySelector('.lexical-root p')));
    await userEvent.keyboard('{End} {{a}');
    await expect.poll(() => draft.currentValues.en.body).toBe('Hello \\{a\\}');

    await pasteAsMarkdown('{alert(1)}');
    await expect.poll(() => getHeldValue(draft, 'en', 'body')).toContain('\n\n{alert(1)}');
    expect(draft.currentValues.en.body).not.toContain('alert');
  });
});
