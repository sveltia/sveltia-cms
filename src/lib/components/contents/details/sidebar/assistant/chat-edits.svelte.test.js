import { beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createEdits } from '$lib/services/contents/editor/assistant/edits';
import { AssistantChat } from '$lib/services/contents/editor/assistant/session.svelte';
import { getSnapshot } from '$lib/services/utils/state.svelte';
import { initTestConfig } from '$lib/test/config';
import { createMockDraft } from '$lib/test/draft';

import ChatEdits from './chat-edits.svelte';

/** @type {any[]} */
const fields = [
  { name: 'title', label: 'Title', i18n: true },
  { name: 'summary', label: 'Summary', required: false },
  { name: 'tags', label: 'Tags', widget: 'list' },
  { name: 'links', label: 'Links', widget: 'list', fields: [{ name: 'text', label: 'Text' }] },
];

/**
 * Render changes to a draft.
 * @param {any[]} proposals Changes.
 * @param {object} [options] Options for `createMockDraft()`.
 * @returns {Promise<any>} Draft.
 */
const renderEdits = async (proposals, options) => {
  const draft = createMockDraft({
    fields,
    values: { _default: { title: 'Hello', 'tags.0': 'a', 'links.0.text': 'One' } },
    ...options,
  });

  const edits = $state(
    createEdits({
      draft,
      locale: draft.defaultLocale,
      proposals,
      baseValues: getSnapshot(draft.currentValues),
      truncatedKeyPaths: [],
    }),
  );

  await render(ChatEdits, { edits, chat: new AssistantChat(['posts', 'a']), draft });

  return draft;
};

/**
 * Get the card of a change.
 * @param {string} name Field label.
 * @returns {ReturnType<typeof page.getByRole>} Card.
 */
const getCard = (name) => page.getByRole('group', { name, exact: true });

describe('ChatEdits', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [{ name: 'posts', label: 'Posts', folder: 'content/posts', fields }],
    });
  });

  test('applies and undoes a change', async () => {
    const draft = await renderEdits([{ keyPath: 'title', value: 'New' }]);
    const card = getCard('Title');

    await expect.element(card).toMatchTextContent(/Title\s*Before\s*Hello\s*After\s*New/);
    expect(page.getByRole('button', { name: 'Apply All' }).elements()).toHaveLength(0);

    await card.getByRole('button', { name: 'Apply' }).click();
    await expect.poll(() => draft.currentValues._default.title).toBe('New');
    await expect.element(card.getByRole('status')).toMatchTextContent('Applied');
    await expect.element(card).toMatchTextContent(/Before\s*Hello\s*After\s*New/);

    draft.currentValues._default.title = 'Newer';
    await expect.element(card).toMatchTextContent('This field has changed since.');
    await card.getByRole('button', { name: 'Undo Anyway' }).click();
    await expect.poll(() => draft.currentValues._default.title).toBe('Hello');

    await card.getByRole('button', { name: 'Apply' }).click();
    await card.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect.poll(() => draft.currentValues._default.title).toBe('Hello');
  });

  test('names a locale without a language name by its code', async () => {
    await renderEdits([{ keyPath: 'title', value: 'Novo' }], {
      i18n: { i18nEnabled: true, allLocales: ['pt_BR'], defaultLocale: 'pt_BR' },
      values: { pt_BR: { title: 'Olá' } },
    });

    await expect.element(getCard('Title').getByText('pt_BR')).toBeVisible();
  });

  test('discards a change', async () => {
    const draft = await renderEdits([{ keyPath: 'title', value: 'New' }]);

    await getCard('Title').getByRole('button', { name: 'Discard' }).click();
    await expect.element(getCard('Title')).toMatchTextContent(/Title\s*Discarded/);
    expect(getCard('Title').getByRole('button').elements()).toHaveLength(0);
    await expect.poll(() => draft.currentValues._default.title).toBe('Hello');
  });

  test('applies all the changes but those to a field the user has changed', async () => {
    const draft = await renderEdits([
      { keyPath: 'title', value: 'New' },
      { keyPath: 'summary', value: 'Short' },
      { keyPath: 'tags', value: ['b', 'c'] },
      { keyPath: 'links.0.text', value: 'Two' },
    ]);

    await expect.element(getCard('Summary')).toMatchTextContent('(Empty)');
    await expect.element(getCard('Tags').getByText('b c')).toBeVisible();
    // A field in a list item is told by its key path
    await expect.element(getCard('Text')).toMatchTextContent('links.0.text');

    draft.currentValues._default.title = 'Mine';
    await expect
      .element(getCard('Title').getByRole('button', { name: 'Apply Anyway' }))
      .toBeVisible();
    await page.getByRole('button', { name: 'Apply All' }).click();
    await expect
      .poll(() => getSnapshot(draft.currentValues._default))
      .toEqual({
        title: 'Mine',
        summary: 'Short',
        tags: [],
        'tags.0': 'b',
        'tags.1': 'c',
        'links.0.text': 'Two',
      });
    await expect.element(page.getByRole('button', { name: 'Apply All' })).not.toBeInTheDocument();
  });

  test('tells why a change can’t be applied', async () => {
    await renderEdits([
      { keyPath: 'title', value: { a: 1 } },
      { keyPath: 'unknown', value: null },
    ]);

    await expect
      .element(getCard('Title'))
      .toMatchTextContent('The proposed value doesn’t suit this field.');
    await expect
      .element(getCard('unknown'))
      .toMatchTextContent('This field can’t be changed here.');
    expect(page.getByRole('button', { name: 'Apply' }).elements()).toHaveLength(0);
  });

  test('tells the locale', async () => {
    const draft = await renderEdits([{ keyPath: 'title', value: 'Salut', locale: 'fr' }], {
      i18n: { i18nEnabled: true, allLocales: ['en', 'fr'], defaultLocale: 'en' },
      values: { en: { title: 'Hello' }, fr: { title: 'Bonjour' } },
    });

    await expect.element(getCard('Title')).toMatchTextContent(/Title\s*French/);
    await page.getByRole('button', { name: 'Apply' }).click();
    await expect.poll(() => draft.currentValues.fr.title).toBe('Salut');
    await expect.poll(() => draft.currentValues.en.title).toBe('Hello');
  });
});
