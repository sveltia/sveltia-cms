// @vitest-environment happy-dom

import { beforeAll, describe, expect, test, vi } from 'vitest';

import { getMetaData } from '$lib/services/api/preview-references';
import { collectors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { getValueFilterChoices } from '$lib/services/contents/collection/view/value-filters';
import { getBacklinks } from '$lib/services/contents/entry/relations/backlinks';
import { planCascadeDelete } from '$lib/services/contents/entry/relations/cascade/delete';
import { collectRenameTargets } from '$lib/services/contents/entry/relations/cascade/update';
import { getFieldDisplayValue } from '$lib/services/contents/entry/values';
import { getRefEntries } from '$lib/services/contents/fields/relation/helpers';
import {
  getFieldOptions,
  getReferencedOptionLabel,
  getRelationTargetLabel,
} from '$lib/services/contents/fields/relation/helpers/field-options';
import { getLocalizedRelationValue } from '$lib/services/contents/fields/relation/helpers/locale';
import { getReferencedItem } from '$lib/services/contents/fields/relation/helpers/lookup';
import { getOwnedValues } from '$lib/services/contents/fields/relation/helpers/ownership';
import { getRelationTargets } from '$lib/services/contents/fields/relation/helpers/targets';
import { selectPendingEntry } from '$lib/services/contents/fields/relation/quick-add/create';
import {
  getEditableEntries,
  replaceEntryValues,
} from '$lib/services/contents/fields/relation/quick-add/edit';
import {
  getCreatableCollection,
  getCreatableTargets,
} from '$lib/services/contents/fields/relation/quick-add/offer';
import { createMockEntry, initTestConfig, setEntries } from '$lib/test/config';

/**
 * @import { Entry } from '$lib/types/private';
 * @import { RelationField } from '$lib/types/public';
 */

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

const titleField = { name: 'title', widget: 'string' };

/** Fields of the collection holding the references. Those of bare slugs collide on purpose. */
const relationFields = [
  {
    name: 'link',
    widget: 'relation',
    required: false,
    value_field: '{{slug}}',
    collections: ['posts', 'pages'],
  },
  {
    name: 'reverse',
    widget: 'relation',
    required: false,
    value_field: '{{slug}}',
    collections: ['pages', 'posts'],
  },
  {
    name: 'links',
    widget: 'relation',
    multiple: true,
    required: false,
    value_field: '{{slug}}',
    collections: ['posts', 'pages'],
  },
  { name: 'typed', widget: 'relation', required: false, collections: ['posts', 'pages'] },
  {
    name: 'tagged',
    widget: 'relation',
    required: false,
    value_field: '{{slug}}',
    display_fields: ['{{title}} ({{collection}})'],
    collections: [
      { collection: 'posts', filters: [{ field: 'title', values: ['Keep'] }] },
      'pages',
    ],
  },
  { name: 'single', widget: 'relation', required: false, collection: 'notes' },
];

/**
 * Build a referenced entry.
 * @param {string} folder Folder.
 * @param {string} slug Slug.
 * @param {string} title Title.
 * @returns {Entry} Entry.
 */
const createEntry = (folder, slug, title) =>
  createMockEntry({ slug, folder: `content/${folder}`, content: { _default: { title } } });

/**
 * Build the entry holding the references.
 * @param {Record<string, any>} content Content.
 * @returns {Entry} Entry.
 */
const createDoc = (content) =>
  createMockEntry({
    slug: 'doc',
    folder: 'content/docs',
    content: { _default: { title: 'Doc', ...content } },
  });

const postAbout = createEntry('posts', 'about', 'About post');
const pageAbout = createEntry('pages', 'about', 'About page');
const postNews = createEntry('posts', 'news', 'Keep');
const note = createEntry('notes', 'memo', 'Memo');

/**
 * Get a parsed field configuration.
 * @param {string} name Field name.
 * @returns {RelationField} Field configuration.
 */
const getFieldConfig = (name) =>
  /** @type {any} */ (getCollection('docs')).fields.find(
    (/** @type {any} */ field) => field.name === name,
  );

/**
 * Load the entries.
 * @param {Entry} doc Referencing entry.
 * @returns {void}
 */
const load = (doc) => setEntries([postAbout, pageAbout, postNews, note, doc]);

/**
 * Delete an entry.
 * @param {string} collectionName Collection.
 * @param {Entry} entry Entry.
 * @returns {Record<string, any> | undefined} Content of the referencing entry after the delete.
 */
const remove = (collectionName, entry) =>
  planCascadeDelete({
    collection: /** @type {any} */ (getCollection(collectionName)),
    entries: [entry],
  }).targets[0]?.entry.locales._default.content;

/**
 * Rename an entry.
 * @param {string} collectionName Collection.
 * @param {Entry} entry Entry.
 * @returns {Record<string, any> | undefined} Content of the referencing entry after the rename.
 */
const rename = (collectionName, entry) =>
  collectRenameTargets({
    collection: /** @type {any} */ (getCollection(collectionName)),
    originalEntry: entry,
    savingEntry: { ...entry, slug: 'renamed' },
  })[0]?.entry.locales._default.content;

describe('Relation fields with the `collections` option', () => {
  beforeAll(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    collectors.relationFields.clear();
    await initTestConfig({
      collections: /** @type {any} */ ([
        ...['posts', 'pages', 'notes'].map((name) => ({
          name,
          folder: `content/${name}`,
          fields: [titleField, { name: 'collection', widget: 'string', required: false }],
        })),
        {
          name: 'data',
          files: [{ name: 'authors', label: 'Authors', file: 'data.yaml', fields: [titleField] }],
        },
        {
          name: 'tree',
          folder: 'content/tree',
          fields: [
            titleField,
            {
              name: 'parent',
              widget: 'relation',
              display_fields: ['{{title}} {{parent}}'],
              collections: ['tree'],
            },
          ],
        },
        {
          name: 'docs',
          folder: 'content/docs',
          fields: [
            titleField,
            ...relationFields,
            {
              name: 'sections',
              widget: 'list',
              required: false,
              fields: [{ ...relationFields[0], name: 'item' }],
            },
          ],
        },
      ]),
    });
  });

  test('lists the options of each collection in order, grouped, dropping shared values', () => {
    load(createDoc({}));

    const options = getFieldOptions({ locale: '_default', fieldConfig: getFieldConfig('link') });

    expect(options.map(({ value, label, group }) => [value, label, group])).toEqual([
      ['about', 'About post', 'posts'],
      ['news', 'Keep', 'posts'],
    ]);
    expect(getFieldOptions({ locale: '_default', fieldConfig: getFieldConfig('link') })).toBe(
      options,
    );
    expect(
      getFieldOptions({ locale: '_default', fieldConfig: getFieldConfig('reverse') }).map(
        ({ value, group }) => [value, group],
      ),
    ).toEqual([
      ['about', 'pages'],
      ['news', 'posts'],
    ]);
  });

  test('stores the collection name with the slug by default', () => {
    load(createDoc({}));

    expect(
      getFieldOptions({ locale: '_default', fieldConfig: getFieldConfig('typed') }).map(
        ({ value, label }) => [value, label],
      ),
    ).toEqual([
      ['posts/about', 'About post'],
      ['posts/news', 'Keep'],
      ['pages/about', 'About page'],
    ]);
  });

  test('keeps `{{collection}}` a field name with the `collection` option', () => {
    const fieldConfig = /** @type {RelationField} */ ({
      name: 'x',
      widget: 'relation',
      collection: 'notes',
      value_field: '{{collection}}',
    });

    setEntries([
      createMockEntry({
        slug: 'memo',
        folder: 'content/notes',
        content: { _default: { title: 'Memo', collection: 'from field' } },
      }),
    ]);

    expect(getFieldOptions({ locale: '_default', fieldConfig }).map(({ value }) => value)).toEqual([
      'from field',
    ]);
  });

  test('leaves a later entry out when a filtered one of an earlier collection owns the value', () => {
    load(createDoc({}));

    // `about` is a post too, left out by the filter. A page option for it would resolve to the post
    expect(
      getFieldOptions({ locale: '_default', fieldConfig: getFieldConfig('tagged') }).map(
        ({ value, label }) => [value, label],
      ),
    ).toEqual([['news', 'Keep (posts)']]);
  });

  test('resolves a value to the first collection with an entry going by it', () => {
    load(createDoc({ link: 'about', reverse: 'about' }));

    const locale = '_default';

    expect(
      getReferencedItem({ locale, fieldConfig: getFieldConfig('link'), value: 'about' })?.refEntry,
    ).toBe(postAbout);
    expect(
      getReferencedItem({ locale, fieldConfig: getFieldConfig('reverse'), value: 'about' })?.target
        .collection,
    ).toBe('pages');
    expect(
      getReferencedOptionLabel({
        locale,
        fieldConfig: getFieldConfig('reverse'),
        valueMap: { reverse: 'about' },
        keyPath: 'reverse',
      }),
    ).toBe('About page');
    expect(
      getFieldDisplayValue({
        collectionName: 'docs',
        valueMap: { link: 'about' },
        keyPath: 'link.@title',
        locale,
      }),
    ).toBe('About post');
  });

  test('removes a reference only along with the entry that owns it', () => {
    const doc = createDoc({ link: 'about', reverse: 'about' });

    load(doc);

    expect(remove('pages', pageAbout)).toEqual({ title: 'Doc', link: 'about', reverse: '' });
    expect(remove('posts', postAbout)).toEqual({ title: 'Doc', link: '', reverse: 'about' });
  });

  test('keeps a reference while another entry of the earlier collection owns the value', () => {
    // Two posts go by the same title, and so does the page
    const twin = createEntry('posts', 'twin', 'About post');
    const page = createEntry('pages', 'other', 'About post');

    const fieldConfig = /** @type {any} */ ({
      name: 'x',
      widget: 'relation',
      value_field: 'title',
      collections: ['posts', 'pages'],
    });

    setEntries([postAbout, twin, page]);

    /**
     * Get the values the page owns while the given entries are being changed.
     * @param {Entry[]} changed Entries.
     * @returns {any[]} Values.
     */
    const getPageValues = (changed) =>
      getOwnedValues({
        fieldConfig,
        collectionName: 'pages',
        locale: '_default',
        entries: [page],
        excludeIds: new Set(changed.map(({ id }) => id)),
      });

    expect(getPageValues([page])).toEqual([]);
    expect(getPageValues([page, postAbout])).toEqual([]);
    expect(getPageValues([page, postAbout, twin])).toEqual(['About post']);
  });

  test('rewrites a reference only along with the entry that owns it', () => {
    load(createDoc({ link: 'about', reverse: 'about' }));

    expect(rename('pages', pageAbout)).toEqual({ title: 'Doc', link: 'about', reverse: 'renamed' });
    expect(rename('posts', postAbout)).toEqual({ title: 'Doc', link: 'renamed', reverse: 'about' });
  });

  test('handles `multiple` and fields in a list, writing each entry once', () => {
    load(createDoc({ 'links.0': 'about', 'links.1': 'news', 'sections.0.item': 'about' }));

    const { targets } = planCascadeDelete({
      collection: /** @type {any} */ (getCollection('posts')),
      entries: [postAbout, postNews],
    });

    expect(targets).toHaveLength(1);
    expect(targets[0].entry.locales._default.content).toEqual({
      title: 'Doc',
      links: [],
      'sections.0.item': '',
    });
    expect(remove('pages', pageAbout)).toBeUndefined();
  });

  test('tells collections apart by the default value', () => {
    load(createDoc({ typed: 'pages/about' }));

    expect(remove('posts', postAbout)).toBeUndefined();
    expect(remove('pages', pageAbout)).toEqual({ title: 'Doc', typed: '' });
    expect(rename('pages', pageAbout)).toEqual({ title: 'Doc', typed: 'pages/renamed' });
  });

  test('lists backlinks by the same rule', () => {
    load(createDoc({ link: 'about' }));

    expect(getBacklinks({ collectionName: 'posts', entry: postAbout })).toHaveLength(1);
    expect(getBacklinks({ collectionName: 'pages', entry: pageAbout })).toHaveLength(0);
  });

  test('nests preview metadata under the collection owning the value', () => {
    load(createDoc({}));

    /**
     * Get the preview metadata for a stored value.
     * @param {string} value Value.
     * @returns {Record<string, any>} Metadata.
     */
    const getMeta = (value) =>
      getMetaData({
        locale: '_default',
        getFieldArgs: { collectionName: 'docs', valueMap: { reverse: value } },
      }).toJS();

    expect(Object.keys(/** @type {any} */ (getMeta('about')).reverse)).toEqual(['pages']);
    expect(Object.keys(/** @type {any} */ (getMeta('news')).reverse)).toEqual(['posts']);
    expect(getMeta('gone')).toEqual({});
  });

  test('labels the value filter choices from all the collections', () => {
    load(createDoc({ typed: 'pages/about' }));

    expect(
      getValueFilterChoices({
        entries: [createDoc({ typed: 'pages/about' })],
        collection: /** @type {any} */ (getCollection('docs')),
        valueFilter: /** @type {any} */ ({ field: 'typed', fieldConfig: getFieldConfig('typed') }),
      }).map(({ label }) => label),
    ).toEqual(['About page']);
  });

  test('labels a group after its file or collection', () => {
    expect(getRelationTargetLabel(/** @type {any} */ ({ collection: 'gone' }))).toBe('gone');
    expect(
      getRelationTargetLabel(/** @type {any} */ ({ collection: 'data', file: 'authors' })),
    ).toBe('Authors');
    expect(getRelationTargetLabel(/** @type {any} */ ({ collection: 'data', file: 'other' }))).toBe(
      'other',
    );
  });

  test('leaves out an item without a collection', () => {
    expect(
      getRelationTargets(/** @type {any} */ ({ name: 'x', collections: [{}, null, 'posts'] })),
    ).toEqual([expect.objectContaining({ collection: 'posts' })]);
  });

  test('does not recurse through a label referring back to the field', () => {
    const fieldConfig = /** @type {any} */ (getCollection('tree')).fields.find(
      (/** @type {any} */ field) => field.name === 'parent',
    );

    setEntries(
      ['a', 'b'].map((slug) =>
        createMockEntry({
          slug,
          folder: 'content/tree',
          content: { _default: { title: slug, parent: `tree/${slug === 'a' ? 'b' : 'a'}` } },
        }),
      ),
    );

    const options = getFieldOptions({
      locale: '_default',
      fieldConfig: /** @type {any} */ (fieldConfig),
    });

    expect(options.map(({ value }) => value)).toEqual(['tree/a', 'tree/b']);
  });

  /**
   * Build a draft of the referencing entry.
   * @param {Record<string, any>} values Values.
   * @param {any[]} [pendingEntries] Pending entries.
   * @returns {any} Draft.
   */
  const createDraft = (values, pendingEntries = []) => ({
    id: 'docs/doc',
    collection: getCollection('docs'),
    collectionName: 'docs',
    currentValues: { _default: values },
    extraValues: { _default: { ...values } },
    pendingEntries,
    expanderStates: { _: {} },
  });

  test('offers each collection an entry can be created in', () => {
    load(createDoc({}));

    // Only a target tells which collection
    expect(
      getCreatableCollection({ fieldConfig: getFieldConfig('link'), draft: createDraft({}) }),
    ).toBeUndefined();

    expect(
      getCreatableTargets({
        fieldConfig: getFieldConfig('tagged'),
        draft: createDraft({}),
      }).map(({ target, collection }) => [target.collection, collection.name]),
    ).toEqual([
      ['posts', 'posts'],
      ['pages', 'pages'],
    ]);
    expect(
      getCreatableTargets({
        fieldConfig: /** @type {any} */ ({ name: 'x', collections: ['notes', 'notes', 'data'] }),
        draft: createDraft({}),
      }),
    ).toHaveLength(1);
  });

  test('gives each editable entry its target', () => {
    load(createDoc({}));

    const result = getEditableEntries({
      draft: createDraft({}),
      locale: '_default',
      fieldConfig: getFieldConfig('typed'),
      getTargetEntries: getRefEntries,
      currentValue: ['pages/about', 'gone'],
    });

    expect(result.map(({ entry, target }) => [entry.id, target.collection])).toEqual([
      [pageAbout.id, 'pages'],
    ]);
  });

  test('selects a pending entry by its value, even one belonging to another entry', () => {
    load(createDoc({}));

    const draft = createDraft({ link: '' });

    const args = {
      draft,
      locale: '_default',
      keyPath: 'link',
      valueStoreKey: /** @type {const} */ ('currentValues'),
      fieldConfig: getFieldConfig('link'),
    };

    // `about` belongs to the post, but the page would be left out of the save if not selected
    selectPendingEntry({
      ...args,
      pendingEntry: /** @type {any} */ ({ collectionName: 'pages', entry: pageAbout }),
    });
    expect(draft.currentValues._default.link).toBe('about');

    selectPendingEntry({
      ...args,
      pendingEntry: /** @type {any} */ ({
        collectionName: 'pages',
        entry: createEntry('pages', 'fresh', 'Fresh'),
      }),
    });
    expect(draft.currentValues._default.link).toBe('fresh');
  });

  test('replaces the values of an entry edited from the field', () => {
    load(createDoc({}));

    const edited = { ...pageAbout, slug: 'renamed' };
    const values = { link: 'about', reverse: 'about' };

    const draft = createDraft(values, [
      { collectionName: 'pages', entry: edited, baseEntry: pageAbout },
    ]);

    replaceEntryValues({
      draft,
      keyPath: 'reverse',
      valueStoreKey: 'extraValues',
      fieldConfig: getFieldConfig('reverse'),
      previousEntry: pageAbout,
      entry: edited,
    });

    expect(draft.currentValues._default).toEqual({ link: 'about', reverse: 'renamed' });
    expect(draft.extraValues._default).toEqual({ link: 'about', reverse: 'renamed' });

    // Without the pending entry, the collection isn’t known, so nothing is replaced
    draft.pendingEntries = [];
    replaceEntryValues({
      draft,
      keyPath: 'link',
      valueStoreKey: 'currentValues',
      fieldConfig: getFieldConfig('link'),
      previousEntry: edited,
      entry: pageAbout,
    });
    expect(draft.currentValues._default.reverse).toBe('renamed');
  });

  test('localizes a value if any collection stores the locale', () => {
    const fieldConfig = /** @type {any} */ ({
      name: 'x',
      widget: 'relation',
      collections: ['posts', { collection: 'pages', value_field: '{{locale}}/{{slug}}' }],
    });

    expect(
      getLocalizedRelationValue({
        fieldConfig,
        value: 'en/a',
        sourceLocale: 'en',
        targetLocale: 'fr',
      }),
    ).toBe('fr/a');
  });

  test('localizes a value with the locale after the collection name', () => {
    /**
     * Localize a value.
     * @param {string} value Value.
     * @param {Record<string, any>} [options] Field options.
     * @returns {any} Localized value.
     */
    const localize = (value, options = { collections: ['posts', 'pages'] }) =>
      getLocalizedRelationValue({
        fieldConfig: /** @type {any} */ ({
          name: 'x',
          widget: 'relation',
          value_field: '{{collection}}/{{locale}}/{{slug}}',
          ...options,
        }),
        value,
        sourceLocale: 'en',
        targetLocale: 'fr',
      });

    expect(localize('pages/en/about')).toBe('pages/fr/about');
    expect(localize('other/en/about')).toBe('other/en/about');
    // The tag is a field name with the `collection` option
    expect(localize('pages/en/about', { collection: 'pages' })).toBe('pages/en/about');
  });
});

describe('Relation fields with the `collections` option and a `{{locale}}` value', () => {
  const posts = {
    name: 'posts',
    folder: 'content/posts',
    i18n: true,
    fields: [{ ...titleField, i18n: true }],
  };

  /**
   * Build an entry of a collection with i18n.
   * @param {string} folder Folder.
   * @param {string} slug Slug.
   * @param {Record<string, any>} content Content per locale.
   * @returns {Entry} Entry stored in a file per locale.
   */
  const createLocalized = (folder, slug, content) => {
    const item = createMockEntry({ slug, folder: `content/${folder}`, content });

    Object.entries(item.locales).forEach(([locale, localized]) => {
      localized.path = `content/${folder}/${slug}.${locale}.md`;
    });

    return item;
  };

  const titles = { en: { title: 'About' }, fr: { title: 'À propos' } };
  const post = createLocalized('posts', 'about', titles);
  const page = createLocalized('pages', 'about', titles);

  const doc = createLocalized('docs', 'doc', {
    en: { title: 'Doc', link: 'en/about' },
    fr: { title: 'Doc', link: 'fr/about' },
  });

  beforeAll(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    collectors.relationFields.clear();
    await initTestConfig({
      i18n: { structure: 'multiple_files', locales: ['en', 'fr'] },
      collections: /** @type {any} */ ([
        posts,
        { ...posts, name: 'pages', folder: 'content/pages' },
        {
          name: 'docs',
          folder: 'content/docs',
          i18n: true,
          fields: [
            { ...titleField, i18n: true },
            {
              name: 'link',
              widget: 'relation',
              required: false,
              i18n: true,
              value_field: '{{locale}}/{{slug}}',
              collections: ['posts', 'pages'],
            },
          ],
        },
      ]),
    });
    setEntries([post, page, doc]);
  });

  test('judges ownership per locale', () => {
    /**
     * Plan the deletion of an entry.
     * @param {string} name Collection name.
     * @param {Entry} target Entry.
     * @returns {any[]} Entries to update.
     */
    const del = (name, target) =>
      planCascadeDelete({
        collection: /** @type {any} */ (getCollection(name)),
        entries: [target],
      }).targets;

    expect(del('pages', page)).toHaveLength(0);
    expect(del('posts', post)[0].entry.locales.fr.content).toEqual({ title: 'Doc', link: '' });
  });
});
