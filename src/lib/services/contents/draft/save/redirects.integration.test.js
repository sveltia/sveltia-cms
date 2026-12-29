// @ts-nocheck
// @vitest-environment happy-dom
import { beforeAll, beforeEach, describe, expect, test } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { buildBulkEditChanges } from '$lib/services/contents/collection/entries/bulk-edit';
import { buildNestedMoveChanges } from '$lib/services/contents/collection/nested/move';
import { createSavingEntryData } from '$lib/services/contents/draft/save/changes';
import { getEarlierEntryPaths } from '$lib/services/contents/entry/earlier-paths';
import { user } from '$lib/services/user/account.svelte';
import { initTestConfig, setEntries } from '$lib/test/config';

const FIELDS = [
  { name: 'title' },
  { name: 'category', required: false },
  { name: 'summary', required: false, default: 'none' },
];

const CONFIG = {
  backend: { name: 'test-repo' },
  media_folder: 'static/images',
  collections: [
    {
      name: 'news',
      folder: 'content/news',
      fields: FIELDS,
      preview_path: '{{fields.category}}/{{slug}}',
      permalink_field: 'url',
    },
    {
      name: 'docs',
      folder: 'content/docs',
      fields: FIELDS,
      preview_path: '/{{slug}}/',
      permalink_field: 'url',
      nested: { depth: 100 },
      meta: { path: { widget: 'string', index_file: '_index' } },
    },
    {
      name: 'random',
      folder: 'content/random',
      fields: FIELDS,
      preview_path: "{{fields.category | default('{{uuid}}')}}/{{slug}}",
    },
  ],
};

/**
 * Create a stored entry.
 * @param {string} name Collection name.
 * @param {string} subPath Sub path.
 * @param {Record<string, any>} content Content.
 * @returns {any} Entry.
 */
const storedEntry = (name, subPath, content) => ({
  id: `${name}/${subPath}`,
  slug: subPath,
  subPath,
  locales: { _default: { slug: subPath, path: `content/${name}/${subPath}.md`, content } },
});

/**
 * Save an entry with the given changes.
 * @param {string} name Collection name.
 * @param {any} originalEntry Stored entry.
 * @param {Record<string, any>} [values] Changed values.
 * @param {string} [slug] New slug.
 * @param {string} [currentPath] New folder, for a nested entry.
 * @returns {Promise<any>} Saving entry data.
 */
const save = (name, originalEntry, values = {}, slug = undefined, currentPath = undefined) => {
  const collection = getCollection(name);
  const oldSlug = originalEntry.slug;

  return createSavingEntryData({
    draft: {
      id: originalEntry.id,
      isNew: false,
      isIndexFile: false,
      collection,
      collectionName: name,
      fields: collection.fields,
      originalEntry,
      originalLocales: { _default: true },
      currentLocales: { _default: true },
      currentValues: {
        _default: { ...originalEntry.locales._default.content, ...values },
      },
      originalPath: originalEntry.subPath.replace(/\/_index$/, ''),
      currentPath: currentPath ?? originalEntry.subPath.replace(/\/_index$/, ''),
      defaultLocale: '_default',
      files: {},
    },
    slugs: { defaultLocaleSlug: slug ?? oldSlug },
  });
};

/**
 * Get the content of the saved entry.
 * @param {any} result Saving entry data.
 * @returns {Record<string, any>} Content.
 */
const contentOf = ({ savingEntry }) => savingEntry.locales._default.content;

describe('recording redirects on save', () => {
  beforeAll(() => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  });

  beforeEach(async () => {
    await initTestConfig(CONFIG);
    user.account = /** @type {any} */ ({});
    setEntries([]);
  });

  const flood = storedEntry('news', 'flood', { title: 'Flood', category: 'local' });

  test('adds the previous path when a field in `preview_path` changes', async () => {
    setEntries([flood]);

    const content = contentOf(await save('news', flood, { category: 'world' }));

    expect(content['aliases.0']).toBe('/local/flood');
    expect(content.url).toBe('/world/flood');
  });

  test('adds nothing when saved without a relevant change', async () => {
    setEntries([flood]);

    const content = contentOf(await save('news', flood, { title: 'Big flood ' }));

    expect(content).not.toHaveProperty(['aliases.0']);
  });

  test('adds nothing with a random tag in `preview_path`', async () => {
    const entry = storedEntry('random', 'flood', { title: 'Flood' });

    setEntries([entry]);

    const content = contentOf(await save('random', entry, { category: 'world' }));

    expect(content).not.toHaveProperty(['aliases.0']);
  });

  test('adds the previous path and stores the new permalink for a moved entry', async () => {
    const entry = storedEntry('docs', 'a/_index', { title: 'A', url: '/a/' });

    setEntries([entry]);

    const result = await save('docs', entry, {}, undefined, 'b/a');

    expect(result.savingEntry.locales._default.path).toBe('content/docs/b/a/_index.md');
    expect(contentOf(result)).toMatchObject({ 'aliases.0': '/a/', url: '/b/a/' });
    expect(result.changes[0].data).toContain('url: /b/a/');
    expect(result.changes[0].data).toContain('- /a/');
  });

  test('adds the previous paths of the entries moved along with a nested folder', async () => {
    const parent = storedEntry('docs', 'a/_index', { title: 'A' });
    const child = storedEntry('docs', 'a/child/_index', { title: 'Child' });

    setEntries([parent, child]);

    const { savingEntry } = await save('docs', parent, {}, undefined, 'b/a');

    const { savingEntries } = await buildNestedMoveChanges({
      collection: getCollection('docs'),
      originalEntry: parent,
      savingEntry,
    });

    expect(savingEntries).toHaveLength(1);
    expect(savingEntries[0].locales._default.content).toMatchObject({
      'aliases.0': '/a/child/',
      url: '/b/a/child/',
    });
    // The new alias leads back to the earlier location of the file, with the moved one in the store
    setEntries(savingEntries);
    expect(
      getEarlierEntryPaths({
        collection: getCollection('docs'),
        fields: getCollection('docs').fields,
        entry: savingEntries[0],
      }),
    ).toEqual([{ subPath: 'a/child/_index', paths: ['content/docs/a/child/_index.md'] }]);
  });

  test('adds the previous path on a bulk edit', async () => {
    setEntries([flood]);

    const { savingEntries } = await buildBulkEditChanges({
      collection: getCollection('news'),
      entries: [flood],
      edits: { [flood.id]: { category: 'world' } },
    });

    expect(savingEntries[0].locales._default.content).toMatchObject({
      'aliases.0': '/local/flood',
      url: '/world/flood',
    });
  });

  test('doesn’t take an alias left by a field change for an earlier file', async () => {
    const collection = getCollection('news');

    const entry = storedEntry('news', 'flood', {
      title: 'Flood',
      category: 'world',
      'aliases.0': '/local/flood',
    });

    setEntries([entry]);

    expect(getEarlierEntryPaths({ collection, fields: collection.fields, entry })).toEqual([]);
  });

  test('fills the paths without the hidden or disabled default locale values', async () => {
    await initTestConfig({
      ...CONFIG,
      i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
      collections: [
        {
          name: 'news',
          folder: 'content/news',
          i18n: true,
          preview_path: '{{locale}}/{{fields.category}}/{{slug}}',
          permalink_field: 'url',
          fields: [
            { name: 'title', i18n: true },
            { name: 'kind' },
            { name: 'category', condition: { field: 'kind', eq: 'post' } },
          ],
        },
      ],
    });
    user.account = /** @type {any} */ ({});

    const collection = getCollection('news');
    const fr = { slug: 'flood', path: 'content/news/flood.fr.md', content: { title: 'Crue' } };

    const originalEntry = {
      id: 'news/flood',
      slug: 'flood',
      subPath: 'flood',
      locales: { fr },
    };

    setEntries([originalEntry]);

    const { savingEntry } = await createSavingEntryData({
      draft: {
        id: originalEntry.id,
        isNew: false,
        isIndexFile: false,
        collection,
        collectionName: 'news',
        fields: collection.fields,
        originalEntry,
        originalLocales: { en: false, fr: true },
        currentLocales: { en: false, fr: true },
        currentValues: {
          en: { kind: 'page', category: 'world' },
          fr: { title: 'Crue' },
        },
        defaultLocale: 'en',
        files: {},
      },
      slugs: { defaultLocaleSlug: 'flood' },
    });

    // The category is hidden, so it’s not taken from the draft
    expect(savingEntry.locales.fr.content).not.toHaveProperty('url');
  });
});
