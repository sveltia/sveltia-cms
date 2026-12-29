// @ts-nocheck
// @vitest-environment happy-dom
import { beforeAll, describe, expect, test } from 'vitest';

import { getAssetFolder } from '$lib/services/assets/folders';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { getAssetMetadataChanges } from '$lib/services/assets/metadata-changes';
import { allAssets } from '$lib/services/assets/state';
import { getCollection } from '$lib/services/contents/collection';
import { buildDraft } from '$lib/services/contents/draft/create';
import { duplicateDraft } from '$lib/services/contents/draft/create/duplicate';
import { buildEntryAssetMoveChanges } from '$lib/services/contents/draft/save/asset-move';
import { createSavingEntryData } from '$lib/services/contents/draft/save/changes';
import { getMovedFolders } from '$lib/services/contents/draft/save/moved-folders';
import { getSlugs } from '$lib/services/contents/draft/slugs';
import { copyDefaultLocaleValues } from '$lib/services/contents/draft/update/locale';
import { getTakenSlugs, validateSlugs } from '$lib/services/contents/draft/validate/slugs';
import { getPreviewData } from '$lib/services/contents/editor/live-preview/draft-data';
import { getEarlierEntryPaths } from '$lib/services/contents/entry/earlier-paths';
import { getRevisionAdaptation } from '$lib/services/contents/entry/revisions/restore';
import { getSitePath } from '$lib/services/contents/entry/site-path';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import { getPendingEntrySlugs } from '$lib/services/contents/fields/relation/quick-add/create';
import { getDraftSitePath } from '$lib/services/contents/fields/seo/preview';
import { prepareEntries } from '$lib/services/contents/file/process';
import { getTemplateContent } from '$lib/services/contents/templates/content';
import { user } from '$lib/services/user/account.svelte';
import { convertPullRequest } from '$lib/services/workflow/entries';
import { findUnexpectedChanges } from '$lib/services/workflow/merge-checks';
import { initTestConfig, setAssets, setEntries } from '$lib/test/config';

/**
 * Entry collection layouts, with the file path of an entry in each, `{slug}` and `{locale}` in it
 * standing for the entry’s.
 */
const LAYOUTS = {
  multiple_folders: {
    structure: 'multiple_folders',
    folder: 'content/posts',
    file: 'content/posts/{locale}/{slug}.md',
  },
  multiple_files: {
    structure: 'multiple_files',
    folder: 'content/posts',
    file: 'content/posts/{slug}.{locale}.md',
  },
  locale_folder: {
    structure: 'multiple_files',
    folder: 'content/{{locale}}/posts',
    file: 'content/{locale}/posts/{slug}.md',
  },
};

/**
 * Get the file path of an entry.
 * @param {keyof typeof LAYOUTS} layout Layout.
 * @param {string} slug File slug.
 * @param {string} locale Locale.
 * @returns {string} Path.
 */
const getPath = (layout, slug, locale) =>
  LAYOUTS[layout].file.replace('{slug}', slug).replace('{locale}', locale);

/**
 * Load a configuration with a localized collection.
 * @param {object} [options] Options.
 * @param {keyof typeof LAYOUTS} [options.layout] Layout.
 * @param {Record<string, any>} [options.collection] Collection options to add.
 * @param {any[]} [options.fields] Fields.
 */
const init = async ({ layout = 'multiple_folders', collection = {}, fields } = {}) => {
  const { structure, folder } = LAYOUTS[layout];

  await initTestConfig({
    i18n: { structure, locales: ['en', 'fr'] },
    collections: [
      {
        name: 'posts',
        folder,
        i18n: true,
        slug: { template: '{{title}}', i18n: true },
        slug_field: true,
        preview_path: '/{{locale}}/posts/{{slug}}/',
        fields: fields ?? [{ name: 'title', i18n: true }],
        ...collection,
      },
    ],
  });
  user.account = /** @type {any} */ ({});
  setEntries([]);
};

/**
 * Parse files into entries.
 * @param {Record<string, string>} files Texts keyed by path.
 * @returns {Promise<any[]>} Entries.
 */
const parse = async (files) => {
  const { entries } = await prepareEntries(
    Object.entries(files).map(([path, text]) => ({
      path,
      text,
      name: path.split('/').pop(),
      sha: path,
      type: 'entry',
      folder: { collectionName: 'posts' },
    })),
  );

  return entries;
};

/**
 * Create the text of a file.
 * @param {Record<string, string>} properties Front matter.
 * @returns {string} Text.
 */
const text = (properties) =>
  `---\n${Object.entries(properties)
    .map(([key, value]) => `${key}: ${value}\n`)
    .join('')}---\n`;

/**
 * Save a draft the way the editor does.
 * @param {any} draft Draft.
 * @returns {Promise<any>} Saving data.
 */
const save = (draft) => createSavingEntryData({ draft, slugs: getSlugs({ draft }) });

/**
 * Check that the saved files are read back as the saved entry.
 * @param {any} result Saving data.
 * @returns {Promise<any>} Entry read back.
 */
const reread = async ({ changes, savingEntry }) => {
  const [entry] = await parse(
    Object.fromEntries(changes.filter(({ data }) => data).map(({ path, data }) => [path, data])),
  );

  expect({ slug: entry.slug, subPath: entry.subPath, locales: entry.locales }).toEqual({
    slug: savingEntry.slug,
    subPath: savingEntry.subPath,
    locales: savingEntry.locales,
  });

  return entry;
};

/**
 * Get the URL of an entry in a locale.
 * @param {any} entry Entry.
 * @param {string} locale Locale.
 * @returns {string | undefined} Path.
 */
const urlOf = (entry, locale) =>
  getSitePath({ collection: getCollection('posts'), locale, ...entry.locales[locale] });

/**
 * Open an entry.
 * @param {any} [originalEntry] Entry.
 * @returns {any} Draft.
 */
const open = (originalEntry) => buildDraft({ collection: getCollection('posts'), originalEntry });

beforeAll(() => {
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
});

describe.each(Object.keys(LAYOUTS))('the `slug_field` option with %s', (layout) => {
  /**
   * Get the file path of an entry in the layout.
   * @param {string} slug File slug.
   * @param {string} locale Locale.
   * @returns {string} Path.
   */
  const path = (slug, locale) => getPath(layout, slug, locale);

  test('names every file of a new entry after the default slug', async () => {
    await init({ layout });

    const draft = open();

    draft.currentValues.en.title = 'My Trip';
    draft.currentValues.fr.title = 'Mon voyage';
    expect(getDraftSitePath(draft, 'fr')).toBe('/fr/posts/mon-voyage/');

    const result = await save(draft);
    const { locales } = result.savingEntry;

    expect(locales.en.path).toBe(path('my-trip', 'en'));
    expect(locales.fr.path).toBe(path('my-trip', 'fr'));
    expect(locales.en.content).toEqual({ title: 'My Trip' });
    expect(locales.fr.content).toEqual({ title: 'Mon voyage', slug: 'mon-voyage' });

    const entry = await reread(result);

    expect(urlOf(entry, 'fr')).toBe('/fr/posts/mon-voyage/');
    expect(open(entry).currentSlugs).toEqual({ en: 'my-trip', fr: 'mon-voyage' });
  });

  test('leaves the property out when the slugs are the same', async () => {
    await init({ layout });

    const draft = open();

    draft.currentValues.en.title = 'Paris';
    draft.currentValues.fr.title = 'Paris';

    const result = await save(draft);

    expect(result.savingEntry.locales.fr.content).toEqual({ title: 'Paris' });
    expect(open(await reread(result)).currentSlugs).toEqual({ en: 'paris', fr: 'paris' });
  });

  test('adds an alias when a localized slug is edited', async () => {
    await init({ layout });

    const [entry] = await parse({
      [path('my-trip', 'en')]: text({ title: 'My Trip' }),
      [path('my-trip', 'fr')]: text({ title: 'Mon voyage', slug: 'mon-voyage' }),
    });

    setEntries([entry]);

    const draft = open(entry);

    draft.currentSlugs.fr = 'le-voyage';

    const result = await save(draft);

    expect(result.savingEntry.locales.fr.path).toBe(path('my-trip', 'fr'));
    expect(result.savingEntry.locales.fr.content).toMatchObject({
      slug: 'le-voyage',
      'aliases.0': '/fr/posts/mon-voyage/',
    });
    expect(result.savingEntry.locales.en.content).toEqual({ title: 'My Trip' });
    await reread(result);
  });

  test('moves every file on a rename of the default slug, keeping the other URLs', async () => {
    await init({ layout });

    const [entry] = await parse({
      [path('my-trip', 'en')]: text({ title: 'My Trip' }),
      [path('my-trip', 'fr')]: text({ title: 'Mon voyage', slug: 'mon-voyage' }),
    });

    setEntries([entry]);

    const draft = open(entry);

    draft.currentSlugs.en = 'the-trip';

    const result = await save(draft);
    const { locales } = result.savingEntry;

    expect(locales.en.path).toBe(path('the-trip', 'en'));
    expect(locales.fr.path).toBe(path('the-trip', 'fr'));
    expect(locales.fr.content).toEqual({ title: 'Mon voyage', slug: 'mon-voyage' });
    expect(locales.en.content['aliases.0']).toBe('/en/posts/my-trip/');
    expect(result.changes.map(({ action }) => action)).toEqual(['move', 'move']);

    const reloaded = await reread(result);

    setEntries([reloaded]);

    // The alias of the default locale tells the earlier location of every file
    expect(
      getEarlierEntryPaths({
        collection: getCollection('posts'),
        fields: getCollection('posts').fields,
        entry: reloaded,
      }),
    ).toEqual([{ subPath: 'my-trip', paths: [path('my-trip', 'en'), path('my-trip', 'fr')] }]);
  });

  test('migrates files named after localized slugs without an alias', async () => {
    await init({ layout });

    const [entry, ...rest] = await parse({
      [path('my-trip', 'en')]: text({ translationKey: 'my-trip', title: 'My Trip' }),
      [path('mon-voyage', 'fr')]: text({ translationKey: 'my-trip', title: 'Mon voyage' }),
    });

    expect(rest).toEqual([]);
    expect(urlOf(entry, 'fr')).toBe('/fr/posts/mon-voyage/');
    setEntries([entry]);

    const draft = open(entry);

    expect(draft.originalSlugs).toEqual({ en: 'my-trip', fr: 'mon-voyage' });
    expect(validateSlugs(draft).valid).toBe(true);

    const result = await save(draft);
    const { locales } = result.savingEntry;

    expect(locales.en).toEqual({
      slug: 'my-trip',
      path: path('my-trip', 'en'),
      content: { title: 'My Trip' },
    });
    expect(locales.fr).toEqual({
      slug: 'my-trip',
      path: path('my-trip', 'fr'),
      content: { title: 'Mon voyage', slug: 'mon-voyage' },
    });
    expect(result.changes.find(({ action }) => action === 'move').previousPath).toBe(
      path('mon-voyage', 'fr'),
    );
    await reread(result);
  });

  test('refuses a migration that would overwrite another entry’s file', async () => {
    await init({ layout });

    const entries = await parse({
      [path('restaurant', 'en')]: text({ translationKey: 'restaurant', title: 'Restaurant' }),
      [path('le-restaurant', 'fr')]: text({ translationKey: 'restaurant', title: 'Le' }),
      [path('dining', 'en')]: text({ translationKey: 'dining', title: 'Dining' }),
      [path('restaurant', 'fr')]: text({ translationKey: 'dining', title: 'Restaurant' }),
    });

    setEntries(entries);

    const draft = open(entries.find(({ slug }) => slug === 'restaurant'));
    const { valid, validities } = validateSlugs(draft);

    expect(valid).toBe(false);
    expect(validities.fr._slug.duplicateError).toBe(true);
    // Every file name of the other entries is taken in the default locale
    expect(getTakenSlugs(draft).en).toContain('dining');
  });
});

describe('the `slug_field` option', () => {
  /**
   * Get the file path of an entry in the `multiple_folders` layout.
   * @param {string} slug File slug.
   * @param {string} locale Locale.
   * @returns {string} Path.
   */
  const path = (slug, locale) => getPath('multiple_folders', slug, locale);

  test('uses a custom property name and keeps a hand-written value', async () => {
    await init({ collection: { slug_field: 'url_slug' } });

    const [entry] = await parse({
      [path('my-trip', 'en')]: text({ title: 'My Trip', url_slug: 'trip' }),
      [path('my-trip', 'fr')]: text({ title: 'Mon voyage', url_slug: 'Mon Voyage' }),
    });

    setEntries([entry]);

    const draft = open(entry);

    expect(draft.currentSlugs).toEqual({ en: 'my-trip', fr: 'Mon Voyage' });

    const result = await save(draft);

    expect(result.savingEntry.locales.en.content.url_slug).toBe('trip');
    expect(result.savingEntry.locales.fr.content.url_slug).toBe('Mon Voyage');
    expect(urlOf(result.savingEntry, 'en')).toBe('/en/posts/trip/');
    await reread(result);
  });

  test('reads an entry without the default locale by its own slug', async () => {
    await init();

    const [entry] = await parse({
      [path('mon-voyage', 'fr')]: text({ translationKey: 'my-trip', title: 'Mon voyage' }),
    });

    setEntries([entry]);

    const draft = open(entry);

    expect(draft.originalSlugs).toEqual({ en: 'mon-voyage', fr: 'mon-voyage' });
    // The key is all that links the file to a default locale file added later
    expect((await save(draft)).savingEntry.locales.fr.content).toEqual({
      translationKey: 'my-trip',
      title: 'Mon voyage',
    });

    const collection = getCollection('posts');

    expect(getEarlierEntryPaths({ collection, fields: collection.fields, entry })).toEqual([]);

    const [other] = await parse({ [path('my-trip', 'en')]: text({ title: 'My Trip' }) });

    expect(open(other).originalSlugs).toEqual({ en: 'my-trip', fr: undefined });
  });

  test('doesn’t take a translated alias or a hand-written slug for a file name', async () => {
    await init();

    const collection = getCollection('posts');

    const [entry] = await parse({
      [path('my-trip', 'en')]: text({ title: 'My Trip', slug: 'trip', aliases: '[/en/posts/x/]' }),
      [path('my-trip', 'fr')]: text({ title: 'Mon', aliases: '[/fr/posts/y/]' }),
    });

    setEntries([entry]);

    expect(getEarlierEntryPaths({ collection, fields: collection.fields, entry })).toEqual([]);
  });

  test('numbers slugs that collide with another entry', async () => {
    await init();

    setEntries(
      await parse({
        [path('other', 'en')]: text({ title: 'Other' }),
        [path('other', 'fr')]: text({ title: 'Autre', slug: 'mon-voyage' }),
        [path('old', 'en')]: text({ translationKey: 'old', title: 'Old' }),
        [path('my-trip', 'fr')]: text({ translationKey: 'old', title: 'Vieux' }),
      }),
    );

    const draft = open();

    draft.currentValues.en.title = 'My Trip';
    draft.currentValues.fr.title = 'Mon voyage';

    const result = await save(draft);

    expect(result.savingEntry.locales.en.slug).toBe('my-trip-1');
    expect(result.savingEntry.locales.fr.content.slug).toBe('mon-voyage-1');
    expect(getTakenSlugs(draft, ['fr']).fr).toEqual(['mon-voyage', 'my-trip']);
  });

  test('renames a pending entry along with the slugs following it', async () => {
    await init();

    const draft = open();

    draft.currentValues.en.title = 'Paris';
    draft.currentValues.fr.title = 'Parigi';

    const slugs = getPendingEntrySlugs({
      draft,
      pendingEntries: [{ collectionName: 'posts', entry: { slug: 'paris' } }],
    });

    expect(slugs.defaultLocaleSlug).toBe('paris-1');
    expect(slugs.urlSlugs).toEqual({ en: 'paris-1', fr: 'parigi' });

    draft.currentValues.fr.title = 'Paris';

    expect(
      getPendingEntrySlugs({
        draft,
        pendingEntries: [{ collectionName: 'posts', entry: { slug: 'paris' } }],
      }).urlSlugs.fr,
    ).toBe('paris-1');
  });

  test('moves a page bundle along with its media', async () => {
    await init({
      layout: 'multiple_files',
      collection: { path: '{{slug}}/index', media_folder: '', public_folder: '' },
    });

    const [entry] = await parse({
      'content/posts/my-trip/index.en.md': text({ translationKey: 'my-trip', title: 'My Trip' }),
      'content/posts/mon-voyage/index.fr.md': text({ translationKey: 'my-trip', title: 'Mon' }),
    });

    setEntries([entry]);

    const result = await save(open(entry));

    expect(result.savingEntry.locales.fr.path).toBe('content/posts/my-trip/index.fr.md');
    expect([
      ...getMovedFolders({
        collection: getCollection('posts'),
        originalEntry: entry,
        savingEntry: result.savingEntry,
      }),
    ]).toEqual([['content/posts/mon-voyage', 'content/posts/my-trip']]);
  });

  test('doesn’t copy the property into a duplicate or another locale', async () => {
    await init();

    const [entry] = await parse({
      [path('my-trip', 'en')]: text({ title: 'My Trip', slug: 'trip' }),
      [path('my-trip', 'fr')]: text({ title: 'Mon voyage', slug: 'mon-voyage' }),
    });

    setEntries([entry]);

    const draft = open(entry);

    expect(
      copyDefaultLocaleValues({ draft, content: {}, targetLanguage: 'fr' }),
    ).not.toHaveProperty('slug');

    const duplicate = await duplicateDraft({ current: draft });

    expect(duplicate.currentValues.en).not.toHaveProperty('slug');
    expect(duplicate.currentValues.fr).not.toHaveProperty('slug');
    expect(duplicate.currentSlugs).toEqual({});
  });

  test('isn’t restored from a revision or kept in a template', async () => {
    await init();

    const [entry] = await parse({
      [path('my-trip', 'en')]: text({ title: 'My Trip' }),
      [path('my-trip', 'fr')]: text({ title: 'Mon voyage', slug: 'mon-voyage' }),
    });

    const [revisionEntry] = await parse({
      [path('my-trip', 'en')]: text({ translationKey: 'my-trip', title: 'Trip' }),
      [path('my-trip', 'fr')]: text({ translationKey: 'my-trip', title: 'Voyage', slug: 'old' }),
    });

    setEntries([entry]);

    const draft = open(entry);
    const { contentMap, dropped } = getRevisionAdaptation({ draft, revisionEntry });

    expect(contentMap.fr).toEqual({ title: 'Voyage', slug: 'mon-voyage' });
    expect(dropped.fr).toEqual([]);
    expect(getTemplateContent(draft).fr).toEqual({ title: 'Mon voyage' });
  });

  test('is off with a field of the same name, which is then left as it is', async () => {
    await init({
      fields: [
        { name: 'title', i18n: true },
        { name: 'slug', i18n: true },
      ],
    });

    expect(getSlugKey({ collection: getCollection('posts') })).toBeUndefined();
  });

  test('changes nothing without the option', async () => {
    await init({ collection: { slug_field: false } });

    const draft = open();

    draft.currentValues.en.title = 'My Trip';
    draft.currentValues.fr.title = 'Mon voyage';

    const { savingEntry } = await save(draft);

    expect(savingEntry.locales.fr).toEqual({
      slug: 'mon-voyage',
      path: path('mon-voyage', 'fr'),
      content: { translationKey: 'my-trip', title: 'Mon voyage' },
    });
  });
});

describe('migrating page bundles with the `slug_field` option', () => {
  const fields = [
    { name: 'title', i18n: true },
    { name: 'image', widget: 'image', i18n: true, required: false },
    { name: 'body', widget: 'markdown', i18n: true },
  ];

  const english = {
    'content/posts/my-trip/index.en.md':
      '---\ntranslationKey: my-trip\ntitle: My Trip\nimage: hero.jpg\n---\n\n![](hero.jpg)\n',
  };

  const french = {
    'content/posts/mon-voyage/index.fr.md':
      '---\ntranslationKey: my-trip\ntitle: Mon\nimage: hero.jpg\n---\n\n' +
      '![](hero.jpg)\n\n![](./hero.jpg)\n',
  };

  /**
   * Load the bundles and their assets.
   * @param {[string, string][]} assets Name and Git object ID of each asset.
   * @returns {Promise<any>} Published entry.
   */
  const load = async (assets) => {
    await init({
      layout: 'multiple_files',
      fields,
      collection: { path: '{{slug}}/index', media_folder: '', public_folder: '' },
    });

    const [entry] = await parse({ ...english, ...french });

    setEntries([entry]);
    setAssets(
      assets.map(([name, sha]) => ({
        path: `content/posts/${name}`,
        name: name.split('/')[1],
        sha,
        size: 1,
        kind: 'image',
        file: new File([sha], name.split('/')[1]),
        folder: getAssetFolder({ collectionName: 'posts' }),
      })),
    );

    return entry;
  };

  /**
   * Save the entry and take the assets along.
   * @param {any} entry Published entry.
   * @returns {Promise<any>} Saving data.
   */
  const migrate = async (entry) => {
    const result = await save(open(entry));

    const { changes } = await buildEntryAssetMoveChanges({
      collection: getCollection('posts'),
      originalEntry: entry,
      savingEntry: result.savingEntry,
      changes: result.changes,
    });

    return { ...result, changes: [...result.changes, ...changes] };
  };

  /**
   * Check the pull request holding the given changes against the published entry.
   * @param {any[]} changes Changes.
   * @returns {Promise<string[]>} Unexpected paths.
   */
  const check = async (changes) => {
    const files = changes.map(({ action, path, previousPath, previousSha, data }) => ({
      path,
      previousPath,
      status:
        action === 'delete'
          ? 'removed'
          : action === 'move'
            ? 'renamed'
            : action === 'create'
              ? 'added'
              : 'modified',
      deleted: action === 'delete',
      mode: '100644',
      // A moved asset keeps its Git object ID, unlike an uploaded one
      sha: previousSha ?? path,
      size: 1,
      text: path.endsWith('.md') ? data : undefined,
    }));

    const { entries, assets } = await convertPullRequest({
      number: 1,
      nodeId: '1',
      title: 'Update',
      url: '',
      branch: 'cms/posts/my-trip',
      status: 'draft',
      createdDate: new Date(),
      updatedDate: new Date(),
      files,
    });

    const published = allAssets.current;

    // The files the pull request adds are listed along with the published ones
    setAssets([
      ...published,
      ...assets.filter(({ path }) => !published.some((a) => a.path === path)),
    ]);

    const unexpected = await findUnexpectedChanges(entries[0], files);

    setAssets(published);

    return unexpected;
  };

  test('accepts the assets moved along when only a translation’s bundle moves', async () => {
    const entry = await load([
      ['my-trip/hero.jpg', 'a'],
      ['mon-voyage/map.jpg', 'd'],
      ['mon-voyage/same.jpg', 'b'],
      ['my-trip/same.jpg', 'b'],
    ]);

    const { changes } = await migrate(entry);

    expect(await check(changes)).toEqual([]);
  });

  test('renames an image of the same name and rewrites the translation’s references', async () => {
    const entry = await load([
      ['my-trip/hero.jpg', 'a'],
      ['mon-voyage/hero.jpg', 'c'],
      // The free name has to skip this one, regardless of case
      ['my-trip/Hero-1.jpg', 'e'],
    ]);

    assetMetadataFiles.current = [
      { path: '.sveltia/media/content/posts/mon-voyage/hero.jpg.json', sha: 'm', text: '{}' },
    ];

    const { savingEntry, changes } = await migrate(entry);
    const { locales } = savingEntry;

    expect(locales.en.content).toMatchObject({ image: 'hero.jpg', body: '![](hero.jpg)' });
    expect(locales.fr.content).toMatchObject({
      image: 'hero-2.jpg',
      body: '![](hero-2.jpg)\n\n![](./hero-2.jpg)',
    });
    expect(
      changes
        .filter(({ path }) => path.endsWith('.jpg'))
        .map(({ action, path, previousPath }) => [action, previousPath, path]),
    ).toEqual([['move', 'content/posts/mon-voyage/hero.jpg', 'content/posts/my-trip/hero-2.jpg']]);

    const metadata = getAssetMetadataChanges(changes);
    const preview = await getPreviewData({ draft: open(entry), locale: 'fr' });

    expect(preview.movedFolders.get('content/posts/mon-voyage/hero.jpg')).toBe(
      'content/posts/my-trip/hero-2.jpg',
    );

    expect(metadata.map(({ path }) => path)).toContain(
      '.sveltia/media/content/posts/my-trip/hero-2.jpg.json',
    );
    expect(await check(changes)).toEqual([]);

    assetMetadataFiles.current = [];
  });

  test('keeps the default locale’s file names when its own folder moves too', async () => {
    const entry = await load([
      ['my-trip/hero.jpg', 'a'],
      ['mon-voyage/hero.jpg', 'c'],
    ]);

    const draft = open(entry);

    draft.currentSlugs.en = 'the-trip';

    const result = await save(draft);

    const { changes: moveChanges } = await buildEntryAssetMoveChanges({
      collection: getCollection('posts'),
      originalEntry: entry,
      savingEntry: result.savingEntry,
      changes: result.changes,
    });

    expect(moveChanges.map(({ previousPath, path }) => [previousPath, path])).toEqual([
      ['content/posts/my-trip/hero.jpg', 'content/posts/the-trip/hero.jpg'],
      ['content/posts/mon-voyage/hero.jpg', 'content/posts/the-trip/hero-1.jpg'],
    ]);
    expect(result.savingEntry.locales.en.content.body).toBe('![](hero.jpg)');
    expect(await check([...result.changes, ...moveChanges])).toEqual([]);
  });

  test('moves no asset on a later save', async () => {
    const entry = await load([['my-trip/hero.jpg', 'a']]);
    const { savingEntry } = await migrate(entry);

    setEntries([savingEntry]);

    const draft = open(savingEntry);

    draft.currentValues.fr.title = 'Autre';

    expect(await check((await migrate(savingEntry)).changes)).toEqual([]);
  });

  test('drops an identical file, or one an upload takes the place of', async () => {
    const entry = await load([
      ['mon-voyage/same.jpg', 'b'],
      ['my-trip/same.jpg', 'b'],
      ['mon-voyage/new.jpg', 'c'],
      // Renamed past an upload of the free name
      ['mon-voyage/hero.jpg', 'd'],
      ['my-trip/hero.jpg', 'a'],
    ]);

    const draft = open(entry);

    [
      ['new.jpg', 'en'],
      ['hero-1.jpg', 'fr'],
    ].forEach(([name, field]) => {
      const blobURL = `blob:${window.location.origin}/${crypto.randomUUID()}`;

      draft.files[blobURL] = {
        file: new File([name], name),
        folder: getAssetFolder({ collectionName: 'posts' }),
      };
      draft.currentValues[field].image = blobURL;
    });

    const result = await save(draft);

    const { changes: moveChanges } = await buildEntryAssetMoveChanges({
      collection: getCollection('posts'),
      originalEntry: entry,
      savingEntry: result.savingEntry,
      changes: result.changes,
    });

    const changes = [...result.changes, ...moveChanges];

    expect(
      moveChanges.map(({ action, path, previousPath }) => [action, previousPath ?? path]),
    ).toEqual([
      ['delete', 'content/posts/mon-voyage/new.jpg'],
      ['delete', 'content/posts/mon-voyage/same.jpg'],
      ['move', 'content/posts/mon-voyage/hero.jpg'],
    ]);
    expect(moveChanges[2].path).toBe('content/posts/my-trip/hero-2.jpg');
    expect(result.savingEntry.locales.fr.content.body).toBe('![](hero-2.jpg)\n\n![](./hero-2.jpg)');
    expect(await check(changes)).toEqual([]);
  });

  test('refuses a translation’s file written over one of the same name', async () => {
    const entry = await load([
      ['my-trip/map.jpg', 'a'],
      ['mon-voyage/map.jpg', 'c'],
    ]);

    const { changes } = await migrate(entry);

    expect(await check(changes)).toEqual([]);
    expect(
      await check(
        changes.map((change) =>
          change.path === 'content/posts/my-trip/map-1.jpg'
            ? { ...change, path: 'content/posts/my-trip/map.jpg' }
            : change,
        ),
      ),
    ).toEqual(['content/posts/my-trip/map.jpg']);
  });
});

describe('linking a pull request holding only a translation', () => {
  /**
   * Convert a pull request holding the given files.
   * @param {Record<string, string>} files Texts keyed by path.
   * @returns {Promise<any>} Entry.
   */
  const convert = async (files) => {
    const { entries } = await convertPullRequest({
      number: 1,
      nodeId: '1',
      title: 'Update',
      url: '',
      branch: 'cms/posts/my-trip',
      status: 'draft',
      createdDate: new Date(),
      updatedDate: new Date(),
      files: Object.entries(files).map(([path, value]) => ({
        path,
        text: value,
        sha: path,
        size: 1,
        mode: '100644',
      })),
    });

    return entries[0];
  };

  test.each([
    ['before', 'mon-voyage', { translationKey: 'my-trip', title: 'Mon' }],
    ['after', 'my-trip', { slug: 'mon-voyage', title: 'Mon' }],
  ])('%s the migration', async (_name, slug, properties) => {
    await init();

    const [entry] = await parse({
      'content/posts/en/my-trip.md': text(
        properties.translationKey ? { translationKey: 'my-trip', title: 'T' } : { title: 'T' },
      ),
      [`content/posts/fr/${slug}.md`]: text(properties),
    });

    setEntries([entry]);

    const unpublished = await convert({
      [`content/posts/fr/${slug}.md`]: text({ ...properties, title: 'Nouveau' }),
    });

    expect(unpublished.slug).toBe('my-trip');
    expect(Object.keys(unpublished.locales).sort()).toEqual(['en', 'fr']);
  });
});
