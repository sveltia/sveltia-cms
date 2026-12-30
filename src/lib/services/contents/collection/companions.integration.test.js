// @vitest-environment happy-dom
/**
 * The `companion_files` option, from the configuration to the linked entries: the example of the
 * feature request, with two entries, one of which has no companion file yet.
 */
import { beforeEach, describe, expect, test } from 'vitest';

import { allAssetFolders, getAssetFolder } from '$lib/services/assets/folders';
import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors } from '$lib/services/config';
import { allEntries, allEntryFolders } from '$lib/services/contents';
import { resolveTarget } from '$lib/services/contents/check/target';
import { getCollection, getValidCollections } from '$lib/services/contents/collection';
import { mergeLocalizedCompanionEntries } from '$lib/services/contents/collection/companion-merge';
import {
  getCollectionCompanions,
  getCompanionCollection,
  getCompanionEntryInfo,
  getCompanionFileEntries,
  getMainEntry,
  resolveMainEntries,
} from '$lib/services/contents/collection/companions';
import {
  _resetEntriesByCollectionCache,
  getEntriesByCollection,
  getEntriesInCollectionFolder,
  getListedCollections,
} from '$lib/services/contents/collection/entries';
import { getAssociatedAssets } from '$lib/services/contents/entry/assets';
import { getBacklinks } from '$lib/services/contents/entry/relations/backlinks';
import { planCascadeDelete } from '$lib/services/contents/entry/relations/cascade/delete';
import { prepareEntries } from '$lib/services/contents/file/process';
import { getEntryFoldersByPath } from '$lib/services/contents/folders';
import { getResaveTargets, planResave } from '$lib/services/contents/resave';
import { searchEntries } from '$lib/services/search/entries';
import { createMockAsset, initTestConfig, setAssets, setEntries } from '$lib/test/config';

const COLLECTION = {
  name: 'application',
  label: 'FIP Application',
  folder: 'content/application',
  path: '{{slug}}/index',
  i18n: true,
  media_folder: '',
  public_folder: '',
  fields: [
    { name: 'title', widget: 'string', i18n: true },
    { name: 'summary', widget: 'markdown', i18n: true, required: false },
  ],
  companion_files: [
    {
      name: 'validity',
      label: 'FIP Validity',
      path: '{{slug}}/validity',
      extension: 'yaml',
      format: 'yaml',
      i18n: false,
      fields: [
        { name: 'note', widget: 'string' },
        { name: 'photo', widget: 'image', media_folder: 'photos', required: false },
        {
          name: 'related',
          widget: 'relation',
          collection: 'tags',
          value_field: '{{slug}}',
          required: false,
        },
      ],
    },
  ],
};

const TAGS = {
  name: 'tags',
  folder: 'content/tags',
  fields: [{ name: 'title', widget: 'string' }],
};

const SITE = {
  i18n: { structure: 'multiple_files', locales: ['en', 'de', 'fr'], default_locale: 'en' },
};

/**
 * Load a site configuration, which the invalid ones of some tests don’t match the types of.
 * @param {any} config Configuration.
 * @returns {Promise<void>}
 */
const loadConfig = (config) => initTestConfig(config);

/** @type {Record<string, string>} */
const FILES = {
  'content/application/alpha/index.en.md': '---\ntitle: Alpha\n---\n',
  'content/application/alpha/index.de.md': '---\ntitle: Alpha DE\n---\n',
  'content/application/alpha/index.fr.md': '---\ntitle: Alpha FR\n---\n',
  'content/application/alpha/validity.yaml': 'note: Valid until spring\nrelated: news\n',
  'content/application/beta/index.en.md': '---\ntitle: Beta\n---\n',
  'content/application/beta/index.de.md': '---\ntitle: Beta DE\n---\n',
  'content/application/beta/index.fr.md': '---\ntitle: Beta FR\n---\n',
  'content/application/orphan/validity.yaml': 'note: Orphaned\n',
  'content/tags/news.md': '---\ntitle: News\n---\n',
};

/**
 * Load files the way a backend does.
 * @param {Record<string, string>} files File contents keyed by path.
 * @returns {Promise<any[]>} Entries.
 */
const load = async (files) => {
  const { entryFiles } = createFileList(
    Object.entries(files).map(([path, text]) => ({
      path,
      name: /** @type {string} */ (path.split('/').pop()),
      sha: path,
      size: text.length,
    })),
  );

  const { entries, errors } = await prepareEntries(
    entryFiles.map((file) => ({ ...file, text: files[file.path] })),
  );

  expect(errors).toEqual([]);
  setEntries(entries);
  _resetEntriesByCollectionCache();

  return entries;
};

/**
 * Find the entry stored in a file.
 * @param {string} path File path.
 * @returns {any} Entry.
 */
const byPath = (path) =>
  allEntries.current.find(({ locales }) => Object.values(locales).some((l) => l.path === path));

/**
 * Get the names of the collections a file belongs to.
 * @param {string} path File path.
 * @returns {string[]} Collection names.
 */
const match = (path) => getEntryFoldersByPath(path).map(({ collectionName }) => collectionName);

describe('companion files', () => {
  beforeEach(async () => {
    // The configuration loader requires a secure context, which happy-dom doesn’t report
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await loadConfig({ collections: [COLLECTION, TAGS], ...SITE });
    expect(cmsConfigErrors.current).toEqual([]);
    await load(FILES);
  });

  test('loads an internal collection that isn’t listed', () => {
    expect(getValidCollections().map(({ name }) => name)).toEqual(['application', 'tags']);

    const companion = /** @type {any} */ (getCompanionCollection('application', 'validity'));

    expect(companion.name).toBe('application>validity');
    expect(companion.label).toBe('FIP Application');
    expect(companion._companion).toEqual({
      collectionName: 'application',
      name: 'validity',
      label: 'FIP Validity',
    });
    expect(companion._i18n.i18nEnabled).toBe(false);
    expect(companion._file.extension).toBe('yaml');
    expect(companion.fields.map((/** @type {any} */ f) => f.name)).toContain('note');
    expect(getCollection('application>validity')).toBe(companion);
    expect(getCompanionCollection('application', 'nope')).toBeUndefined();
    expect(getCompanionCollection('nope', 'validity')).toBeUndefined();
    expect(getCollectionCompanions('application')).toEqual([
      { name: 'validity', label: 'FIP Validity', collectionName: 'application>validity' },
    ]);
    expect(getCollectionCompanions('tags')).toEqual([]);
    expect(getCollectionCompanions('nope')).toEqual([]);
  });

  test('matches a companion file’s path to the companion alone', () => {
    expect(match('content/application/alpha/validity.yaml')).toEqual(['application>validity']);
    expect(match('content/application/alpha/index.de.md')).toEqual(['application']);
    expect(allEntryFolders.current.map(({ collectionName }) => collectionName)).toContain(
      'application>validity',
    );
  });

  test('links the main and companion entries by slug', () => {
    expect(getEntriesByCollection('application').map(({ slug }) => slug)).toEqual([
      'alpha',
      'beta',
    ]);
    expect(getEntriesByCollection('application>validity').map(({ slug }) => slug)).toEqual([
      'alpha',
      'orphan',
    ]);

    const alpha = byPath('content/application/alpha/index.en.md');
    const beta = byPath('content/application/beta/index.en.md');
    const validity = byPath('content/application/alpha/validity.yaml');

    expect(Object.keys(alpha.locales)).toEqual(['en', 'de', 'fr']);
    expect(Object.keys(validity.locales)).toEqual(['_default']);
    expect(getCompanionFileEntries('application', alpha)[0].entry).toBe(validity);
    expect(getCompanionFileEntries('application', beta)[0].entry).toBeUndefined();
    expect(getMainEntry('application>validity', validity)).toBe(alpha);
    expect(getMainEntry('application', validity)).toBeUndefined();
    expect(
      getMainEntry('application>validity', byPath('content/application/orphan/validity.yaml')),
    ).toBeUndefined();
    expect(getCompanionEntryInfo(alpha)).toBeUndefined();
    expect(getCompanionEntryInfo(validity)?.mainEntry).toBe(alpha);
    expect(
      resolveMainEntries([
        alpha,
        validity,
        byPath('content/application/orphan/validity.yaml'),
        beta,
      ]),
    ).toEqual([alpha, beta]);
  });

  test('doesn’t count a companion file as another entry in the folder', () => {
    const folderEntries = getEntriesInCollectionFolder('application');

    expect(folderEntries.map(({ slug }) => slug)).toEqual(['alpha', 'beta']);
  });

  test('searches companion files along with the main entry', () => {
    const results = searchEntries({ entries: allEntries.current, terms: 'spring' });

    expect(results.map(({ entry }) => entry.slug)).toEqual(['alpha']);
    expect(results[0].entry).toBe(byPath('content/application/alpha/index.en.md'));
    expect(results[0].matches.map(({ collection }) => collection.name)).toEqual(['application']);
    expect(searchEntries({ entries: allEntries.current, terms: 'orphaned' })).toEqual([]);
    expect(getListedCollections(byPath('content/tags/news.md')).map(({ name }) => name)).toEqual([
      'tags',
    ]);
  });

  test('lists a Relation in a companion file as the main entry', () => {
    const backlinks = getBacklinks({
      collectionName: 'tags',
      entry: byPath('content/tags/news.md'),
    });

    expect(backlinks).toEqual([
      expect.objectContaining({
        collectionName: 'application',
        collectionLabel: 'FIP Application',
        entry: byPath('content/application/alpha/index.en.md'),
      }),
    ]);
  });

  test('cascades a deletion into a companion file', () => {
    const { targets, blockers } = planCascadeDelete({
      collection: /** @type {any} */ (getCollection('tags')),
      entries: [byPath('content/tags/news.md')],
    });

    expect(blockers).toEqual([]);
    expect(targets.map(({ collection }) => collection.name)).toEqual(['application>validity']);
    expect(targets[0].entry.locales._default.content.related).toBe('');
  });

  test('re-saves companion files under their parent collection', async () => {
    const names = getResaveTargets().map(({ collection }) => collection.name);

    expect(names).toContain('application>validity');

    const plan = await planResave();

    expect(plan.collections.map(({ name }) => name)).not.toContain('application>validity');
  });

  test('keeps the internal name out of the content check API', () => {
    expect(() => resolveTarget({ collection: 'application>validity' })).toThrow(
      'Unknown collection: "application>validity"',
    );
  });

  test('gives a companion field its own asset folder and the parent’s other ones', () => {
    const companionName = 'application>validity';

    expect(allAssetFolders.current.find(({ typedKeyPath }) => typedKeyPath === 'photo')).toEqual(
      expect.objectContaining({ collectionName: companionName }),
    );
    expect(getAssetFolder({ collectionName: companionName })).toBe(
      getAssetFolder({ collectionName: 'application' }),
    );
    expect(getAssetFolder({ collectionName: companionName, typedKeyPath: 'photo' })).toBeDefined();
  });

  test('merges the localized files of a companion with localized slugs', async () => {
    await loadConfig({
      ...SITE,
      collections: [
        {
          ...COLLECTION,
          slug: '{{title | localize}}',
          companion_files: [
            {
              ...COLLECTION.companion_files[0],
              i18n: true,
              fields: [{ name: 'note', widget: 'string', i18n: true }],
            },
          ],
        },
        TAGS,
      ],
    });
    expect(cmsConfigErrors.current).toEqual([]);

    await load({
      'content/application/en-slug/index.en.md': '---\ntitle: A\ntranslationKey: k\n---\n',
      'content/application/de-slug/index.de.md': '---\ntitle: B\ntranslationKey: k\n---\n',
      'content/application/en-slug/validity.en.yaml': 'note: en\n',
      'content/application/de-slug/validity.de.yaml': 'note: de\n',
      'content/application/other/validity.de.yaml': 'note: orphan\n',
    });

    const companions = getEntriesByCollection('application>validity');

    expect(companions.map(({ slug }) => slug).sort()).toEqual(['en-slug', 'other']);
    expect(Object.keys(companions.find(({ slug }) => slug === 'en-slug')?.locales ?? {})).toEqual([
      'en',
      'de',
    ]);
    expect(getEntriesByCollection('application')).toHaveLength(1);
    expect(
      getCompanionFileEntries('application', getEntriesByCollection('application')[0])[0].entry
        ?.slug,
    ).toBe('en-slug');
  });

  test('merges the files of a companion whose collection shares its folder with another', async () => {
    const localized = {
      ...COLLECTION,
      slug: '{{title | localize}}',
      filter: { field: 'kind', value: 'application' },
      fields: [...COLLECTION.fields, { name: 'kind', widget: 'hidden' }],
      companion_files: [
        {
          ...COLLECTION.companion_files[0],
          i18n: true,
          fields: [{ name: 'note', widget: 'string', i18n: true }],
        },
      ],
    };

    await loadConfig({
      ...SITE,
      collections: [
        // Listed first, so it’s the first match for every main file
        {
          name: 'page',
          folder: 'content/application',
          path: '{{slug}}/index',
          i18n: true,
          filter: { field: 'kind', value: 'page' },
          fields: [
            { name: 'title', widget: 'string', i18n: true },
            { name: 'kind', widget: 'hidden' },
          ],
        },
        localized,
        TAGS,
      ],
    });
    expect(cmsConfigErrors.current).toEqual([]);

    await load({
      'content/application/en-slug/index.en.md':
        '---\ntitle: A\nkind: application\ntranslationKey: k\n---\n',
      'content/application/de-slug/index.de.md':
        '---\ntitle: B\nkind: application\ntranslationKey: k\n---\n',
      'content/application/en-slug/validity.en.yaml': 'note: en\n',
      'content/application/de-slug/validity.de.yaml': 'note: de\n',
    });

    const companions = getEntriesByCollection('application>validity');

    expect(companions.map(({ slug }) => slug)).toEqual(['en-slug']);
    expect(Object.keys(companions[0].locales).sort()).toEqual(['de', 'en']);
  });

  test('gives a companion file matching two parents to the one with a main entry', async () => {
    /**
     * Define a collection with a companion file.
     * @param {string} name Collection name.
     * @param {string} path Path of the main files.
     * @returns {object} Collection.
     */
    const parent = (name, path) => ({
      ...COLLECTION,
      name,
      path,
      slug: '{{title | localize}}',
      companion_files: [
        {
          ...COLLECTION.companion_files[0],
          i18n: true,
          fields: [{ name: 'note', widget: 'string', i18n: true }],
        },
      ],
    });

    await loadConfig({
      ...SITE,
      collections: [
        // The companion files match this one first, while the main files are the other one’s
        parent('first', '{{slug}}/page'),
        parent('second', '{{slug}}/index'),
        TAGS,
      ],
    });

    await load({
      'content/application/en-slug/index.en.md':
        '---\ntitle: A\nkind: second\ntranslationKey: k\n---\n',
      'content/application/de-slug/index.de.md':
        '---\ntitle: B\nkind: second\ntranslationKey: k\n---\n',
      'content/application/en-slug/validity.en.yaml': 'note: en\n',
      'content/application/de-slug/validity.de.yaml': 'note: de\n',
    });

    const companions = getEntriesByCollection('second>validity');

    expect(companions.map(({ slug }) => slug)).toEqual(['en-slug']);
    expect(Object.keys(companions[0].locales).sort()).toEqual(['de', 'en']);
  });

  test('tells the files in one folder apart when they’re those of two entries', async () => {
    await loadConfig({
      ...SITE,
      collections: [
        {
          ...COLLECTION,
          slug: '{{title | localize}}',
          companion_files: [
            {
              ...COLLECTION.companion_files[0],
              i18n: true,
              fields: [{ name: 'note', widget: 'string', i18n: true }],
            },
          ],
        },
        TAGS,
      ],
    });

    await load({
      'content/application/about/index.en.md': '---\ntitle: A\ntranslationKey: a\n---\n',
      'content/application/over/index.en.md': '---\ntitle: B\ntranslationKey: b\n---\n',
      'content/application/about/index.de.md': '---\ntitle: B\ntranslationKey: b\n---\n',
      'content/application/about/validity.en.yaml': 'note: a\ntranslationKey: x\n',
      'content/application/about/validity.de.yaml': 'note: b\ntranslationKey: x\n',
      // The main entry has no file in this locale
      'content/application/about/validity.fr.yaml': 'note: a\n',
    });

    const notes = getEntriesByCollection('application').map((entry) => [
      entry.slug,
      Object.keys(getCompanionFileEntries('application', entry)[0].entry?.locales ?? {}),
    ]);

    expect(Object.fromEntries(notes)).toEqual({ about: ['en', 'fr'], over: ['de'] });

    // Another entry gets a file in the third locale, while the companion entries are kept
    const slug = 'about';
    const path = 'content/application/about/index.fr.md';
    const entries = getEntriesByCollection('application>validity');

    const [about, over] = ['about', 'over'].map(
      (s) => /** @type {any} */ (getEntriesByCollection('application').find((e) => e.slug === s)),
    );

    const moved = { ...over, locales: { ...over.locales, fr: { slug, path, content: {} } } };
    const merged = mergeLocalizedCompanionEntries([about, moved, ...entries]).slice(2);

    expect(merged.map((e) => [e.slug, Object.keys(e.locales).sort()])).toEqual([
      ['about', ['en']],
      ['over', ['de', 'fr']],
    ]);
    expect(new Set(merged.map(({ id }) => id)).size).toBe(2);
    // Nothing changes without a change to the main entries
    expect(mergeLocalizedCompanionEntries([about, over, ...entries]).slice(2)).toEqual(entries);
  });

  test('gives a file to the entry in the default locale when two entries have its slug', async () => {
    await loadConfig({
      ...SITE,
      collections: [
        {
          ...COLLECTION,
          companion_files: [
            {
              ...COLLECTION.companion_files[0],
              i18n: true,
              fields: [{ name: 'note', widget: 'string', i18n: true }],
            },
          ],
        },
        TAGS,
      ],
    });

    await load({
      'content/application/about/index.de.md': '---\ntitle: B\ntranslationKey: b\n---\n',
      'content/application/about/index.en.md': '---\ntitle: A\ntranslationKey: a\n---\n',
      'content/application/about/validity.de.yaml': 'note: b\n',
      'content/application/about/validity.fr.yaml': 'note: a\n',
    });

    const files = getEntriesByCollection('application').map((entry) => [
      Object.keys(entry.locales)[0],
      Object.keys(getCompanionFileEntries('application', entry)[0].entry?.locales ?? {}),
    ]);

    expect(Object.fromEntries(files)).toEqual({ de: ['de'], en: ['fr'] });
  });

  test('gives the main file’s own files precedence, apart from the index file', async () => {
    await loadConfig({
      collections: [
        {
          name: 'docs',
          folder: 'docs',
          fields: [{ name: 'title' }],
          companion_files: [
            { name: 'notes', path: '{{slug}}.notes', fields: [{ name: 'title' }] },
            { name: 'long', path: '{{slug}}.x.notes', fields: [{ name: 'title' }] },
            { name: 'tail', path: '{{slug}}tes', fields: [{ name: 'title' }] },
            { name: 'data', path: '{{slug}}', format: 'yaml', fields: [{ name: 'title' }] },
          ],
        },
      ],
    });
    expect(cmsConfigErrors.current).toEqual([]);

    expect(match('docs/a.notes.md')).toEqual(['docs>notes']);
    expect(match('docs/a.x.notes.md')).toEqual(['docs>long']);
    expect(match('docs/a.md')).toEqual(['docs']);
    expect(match('docs/a.yml')).toEqual(['docs>data']);
  });

  test('keeps the collection’s index file as a main file', async () => {
    await loadConfig({
      collections: [
        {
          name: 'docs',
          folder: 'docs',
          path: '{{slug}}/index',
          index_file: true,
          fields: [{ name: 'title' }],
          companion_files: [{ name: 'n', path: '{{slug}}', fields: [{ name: 'title' }] }],
        },
      ],
    });
    expect(cmsConfigErrors.current).toEqual([]);

    expect(match('docs/_index.md')).toEqual(['docs']);
  });

  test('labels a companion field’s blockers and lists one backlink per main entry', async () => {
    const related = { name: 'related', widget: 'relation', collection: 'tags' };

    await loadConfig({
      ...SITE,
      collections: [
        {
          ...COLLECTION,
          companion_files: [
            { name: 'a', path: '{{slug}}/a', fields: [related] },
            { name: 'b', path: '{{slug}}/b', fields: [{ ...related, required: false }] },
          ],
        },
        TAGS,
      ],
    });
    expect(cmsConfigErrors.current).toEqual([]);
    await load({
      'content/application/alpha/index.en.md': '---\ntitle: Alpha\n---\n',
      'content/application/alpha/a.md': '---\nrelated: news\n---\n',
      'content/application/alpha/b.md': '---\nrelated: news\n---\n',
      'content/tags/news.md': '---\ntitle: News\n---\n',
    });

    const news = byPath('content/tags/news.md');

    expect(getCollectionCompanions('application').map(({ label }) => label)).toEqual(['a', 'b']);
    expect(getBacklinks({ collectionName: 'tags', entry: news })).toHaveLength(1);

    const { blockers } = planCascadeDelete({
      collection: /** @type {any} */ (getCollection('tags')),
      entries: [news],
    });

    expect(blockers).toEqual([
      expect.objectContaining({
        collectionLabel: 'FIP Application',
        fieldLabel: 'a › related',
      }),
    ]);
  });

  test('finds the assets a companion entry stores with it', async () => {
    await loadConfig({
      ...SITE,
      collections: [
        {
          ...COLLECTION,
          companion_files: [
            { name: 'v', path: '{{slug}}/v', fields: [{ name: 'logo', widget: 'image' }] },
          ],
        },
      ],
    });
    expect(cmsConfigErrors.current).toEqual([]);
    await load({
      'content/application/alpha/index.en.md': '---\ntitle: Alpha\n---\n',
      'content/application/alpha/v.md': '---\nlogo: logo.png\n---\n',
    });
    setAssets([
      createMockAsset({
        name: 'logo.png',
        folderPath: 'content/application/alpha',
        asset: { folder: getAssetFolder({ collectionName: 'application' }) },
      }),
    ]);

    expect(
      getAssociatedAssets({
        entry: byPath('content/application/alpha/v.md'),
        collectionName: 'application>v',
        relative: true,
      }).map(({ path }) => path),
    ).toEqual(['content/application/alpha/logo.png']);
  });

  test('is only supported in an entry collection', async () => {
    const companions = [{ name: 'c', path: '{{slug}}/c', fields: [{ name: 'a' }] }];

    await loadConfig({
      collections: [
        {
          name: 'pages',
          companion_files: companions,
          files: [{ name: 'home', file: 'home.md', fields: [{ name: 'a' }] }],
        },
        {
          name: 'more',
          files: [
            {
              name: 'about',
              file: 'about.md',
              companion_files: companions,
              fields: [{ name: 'a' }],
            },
          ],
        },
      ],
    }).catch(() => {});

    expect(
      cmsConfigErrors.current.filter((error) => error.includes('unsupported_companion_files')),
    ).toHaveLength(2);
  });

  test('requires a localized field in a localized collection', async () => {
    await loadConfig({
      ...SITE,
      collections: [
        {
          name: 'a',
          folder: 'a',
          i18n: true,
          fields: [{ name: 'title' }],
          companion_files: [{ name: 'c', path: '{{slug}}/c', i18n: true }],
        },
      ],
    }).catch(() => {});

    expect(cmsConfigErrors.current.join('\n')).toContain('collection_i18n_no_fields');
    expect(cmsConfigErrors.current.join('\n')).toContain('companion_file_no_fields');
  });

  test('counts a localized companion file as using the collection’s locales', async () => {
    await loadConfig({
      ...SITE,
      collections: [
        {
          name: 'a',
          folder: 'a',
          i18n: true,
          fields: [{ name: 'title' }],
          companion_files: [
            {
              name: 'c',
              path: '{{slug}}/c',
              i18n: true,
              fields: [{ name: 'note', i18n: true }],
            },
          ],
        },
      ],
    });

    expect(cmsConfigErrors.current).toEqual([]);
  });

  test('keeps an entry that already has the main entry’s slug', () => {
    const main = /** @type {any} */ ({
      slug: 'alpha',
      locales: { en: { slug: 'alpha', path: 'content/application/alpha/index.en.md' } },
    });

    const companion = /** @type {any} */ ({
      slug: 'alpha',
      locales: { en: { slug: 'alpha', path: 'content/application/alpha/validity.yaml' } },
    });

    expect(mergeLocalizedCompanionEntries([main, companion])[1]).toBe(companion);

    // A localized slug is replaced with the main entry’s own
    const renamed = { ...companion, slug: 'alpha-en' };

    expect(mergeLocalizedCompanionEntries([main, renamed])[1].slug).toBe('alpha');
  });

  test('leaves an entry outside every folder as it is', () => {
    const stray = /** @type {any} */ ({ slug: 'x', locales: { _default: { path: 'x.txt' } } });

    expect(mergeLocalizedCompanionEntries([stray])).toEqual([stray]);
  });

  test('doesn’t list a companion file as a main entry without the `path` option', async () => {
    const collection = { ...COLLECTION, path: undefined };

    await loadConfig({ collections: [collection, TAGS], ...SITE });
    expect(cmsConfigErrors.current).toEqual([]);
    await load({
      'content/application/alpha.en.md': '---\ntitle: Alpha\n---\n',
      'content/application/alpha/validity.yaml': 'note: x\n',
    });

    expect(getEntriesByCollection('application')).toHaveLength(1);
    expect(getEntriesByCollection('application>validity')).toHaveLength(1);
  });
});
