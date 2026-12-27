import { createRawSnippet } from 'svelte';
import { beforeAll, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { createMockEntry, initTestConfig } from '$lib/test/config';
import { createMockDraft } from '$lib/test/draft';

import RevisionDiff from './revision-diff.svelte';

/**
 * @import { FlattenedEntryContent } from '$lib/types/private';
 * @import { Field } from '$lib/types/public';
 * @import { Revision } from '$lib/services/contents/entry/revisions/fetch';
 */

/** @type {Field[]} */
const fields = [{ name: 'title', label: 'Title', widget: 'string' }];

/**
 * Build a revision.
 * @param {Record<string, FlattenedEntryContent>} content Content of each locale.
 * @param {Partial<Revision>} [props] Properties to override.
 * @returns {Revision} Revision.
 */
const createRevision = (content, props = {}) => ({
  entry: createMockEntry({ slug: 'hello', content }),
  files: { 'content/posts/hello.md': 'text' },
  deleted: false,
  unparsable: false,
  ...props,
});

/**
 * Render the diff.
 * @param {object} props Props, other than the draft.
 * @param {Revision} [props.from] Older revision.
 * @param {Revision} props.to Newer revision.
 * @param {string[]} [locales] Locales, if i18n is enabled.
 */
const renderDiff = async (props, locales = undefined) => {
  const draft = createMockDraft({
    fields,
    values: Object.fromEntries((locales ?? ['_default']).map((locale) => [locale, {}])),
    i18n: locales
      ? { allLocales: locales, initialLocales: locales, defaultLocale: locales[0] }
      : {},
  });

  await render(RevisionDiff, { draft, ...props });
};

describe('RevisionDiff', () => {
  beforeAll(async () => {
    await initTestConfig({
      collections: [{ name: 'posts', label: 'Posts', folder: 'content/posts', fields }],
    });
  });

  test('says when there is no older revision', async () => {
    await renderDiff({ to: createRevision({ _default: { title: 'A' } }) });

    await expect.element(page.getByRole('region', { name: 'Title' })).toBeVisible();
    expect(document.querySelectorAll('.message')).toHaveLength(1);
    // The only locale has no heading
    expect(page.getByRole('heading', { name: /English|_default/ }).query()).toBeNull();
  });

  test('says when nothing has changed', async () => {
    const revision = createRevision({ _default: { title: 'A' } });

    await renderDiff({ from: revision, to: revision });

    await expect.poll(() => document.querySelectorAll('.message').length).toBe(1);
    expect(page.getByRole('region', { name: 'Title' }).query()).toBeNull();
  });

  test('names the locales, or shows the code of one without a name', async () => {
    await renderDiff(
      {
        from: createRevision({ fr: { title: 'A' }, invalid_locale_code: { title: 'A' } }),
        to: createRevision({ fr: { title: 'B' }, invalid_locale_code: { title: 'B' } }),
      },
      ['fr', 'invalid_locale_code'],
    );

    await expect.element(page.getByRole('heading', { name: 'French' })).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'invalid_locale_code' })).toBeVisible();
  });

  test('takes its own message for a new entry, and renders content below each field', async () => {
    const fieldActions = createRawSnippet((getField) => ({
      /**
       * Render the field.
       * @returns {string} HTML.
       */
      render: () => {
        const { locale, keyPath, label } = /** @type {any} */ (getField());

        return `<button type="button">${locale} ${keyPath} ${label}</button>`;
      },
    }));

    await renderDiff(
      /** @type {any} */ ({
        to: createRevision({ _default: { title: 'A', extra: 'B' } }),
        newMessage: 'All new',
        fieldActions,
      }),
    );

    await expect.element(page.getByText('All new')).toBeVisible();
    await expect.element(page.getByRole('button', { name: '_default title Title' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: '_default extra extra' })).toBeVisible();
  });
});
