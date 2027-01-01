// @vitest-environment happy-dom
/**
 * What an ordinary save of the CMS writes is all in the editor, or is what the CMS writes by
 * itself, so none of it is listed as a value the editor can’t show.
 */
import { beforeAll, describe, expect, test, vi } from 'vitest';

import { customFieldTypeRegistry } from '$lib/services/api/registries';
import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { createDraft } from '$lib/services/contents/draft/create';
import { createSavingEntryData } from '$lib/services/contents/draft/save/changes';
import { getSlugs } from '$lib/services/contents/draft/slugs';
import { EntryDraftState } from '$lib/services/contents/draft/state.svelte';
import { updateComputedValues } from '$lib/services/contents/draft/update/compute';
import { user } from '$lib/services/user/account.svelte';
import { allUnpublishedEntries } from '$lib/services/workflow';
import { convertPullRequest } from '$lib/services/workflow/entries';
import { getUndescribedChanges } from '$lib/services/workflow/undescribed-values';
import { initTestConfig, setEntries } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

const types = [
  { name: 'hero', fields: [{ name: 'heading', widget: 'string' }] },
  {
    name: 'quote',
    fields: [
      { name: 'text', widget: 'string', i18n: true },
      { name: 'by', widget: 'string', i18n: 'duplicate' },
    ],
  },
];

/**
 * Values the editor adds to a list item along with it.
 * @returns {Record<string, any>} Values.
 */
const rowDefaults = () => ({
  'rows.0.key': '0f8e5c1a-9d3b-4f6a-8c2e-1b7d9a4e6f30',
  'rows.0.kind': 'row',
  'rows.1.key': '1a2b3c4d-5e6f-4a1b-9c2d-3e4f5a6b7c8d',
  'rows.1.kind': 'row',
});

const parts = [
  { name: 'label', widget: 'string', i18n: true },
  { name: 'code', widget: 'string' },
];

const fields = [
  { name: 'title', widget: 'string', i18n: true },
  { name: 'body', widget: 'markdown', i18n: true },
  { name: 'draft', widget: 'boolean' },
  { name: 'date', widget: 'datetime', i18n: 'duplicate' },
  { name: 'weight', widget: 'number', i18n: 'duplicate' },
  { name: 'uid', widget: 'uuid' },
  { name: 'secret', widget: 'hidden', default: 'h' },
  { name: 'seo', widget: 'object', fields: [{ name: 'description', widget: 'string' }] },
  { name: 'meta', widget: 'object', i18n: true, fields: structuredClone(parts) },
  { name: 'shared', widget: 'object', i18n: 'duplicate', fields: structuredClone(parts) },
  { name: 'tags', widget: 'list' },
  { name: 'words', widget: 'list', i18n: true },
  {
    name: 'links',
    widget: 'list',
    i18n: true,
    field: { name: 'url', widget: 'string', i18n: true },
  },
  {
    name: 'plain',
    widget: 'list',
    i18n: true,
    default: ['x'],
    field: { name: 'url', widget: 'string' },
  },
  { name: 'photos', widget: 'list', i18n: 'duplicate', field: { name: 'p', widget: 'string' } },
  { name: 'authors', widget: 'list', i18n: true, fields: structuredClone(parts) },
  { name: 'blocks', widget: 'list', i18n: true, types: structuredClone(types) },
  { name: 'sections', widget: 'list', i18n: 'duplicate', types: structuredClone(types) },
  { name: 'fixed', widget: 'list', types: structuredClone(types) },
  { name: 'kv', widget: 'keyvalue', i18n: true },
  { name: 'dkv', widget: 'keyvalue', i18n: 'duplicate_keys' },
  { name: 'nkv', widget: 'keyvalue' },
  { name: 'snippet', widget: 'code', i18n: 'duplicate' },
  { name: 'raw', widget: 'code', output_code_only: true },
  { name: 'spot', widget: 'map' },
  { name: 'picks', widget: 'select', multiple: true, options: ['a', 'b'] },
  { name: 'tr_picks', widget: 'select', multiple: true, i18n: true, options: ['a', 'b'] },
  {
    name: 'related',
    widget: 'relation',
    multiple: true,
    i18n: 'duplicate',
    collection: 'pages',
    value_field: '{{slug}}',
  },
  { name: 'score', widget: 'rating', i18n: 'duplicate' },
  { name: 'extra', widget: 'rating' },
  { name: 'cover', widget: 'image', fields: ['src', 'alt'] },
  { name: 'start', widget: 'datetime', fields: ['datetime', 'timezone'] },
  { name: 'h_number', widget: 'hidden', default: 5 },
  { name: 'h_bool', widget: 'hidden', default: false, i18n: true },
  { name: 'h_object', widget: 'hidden', default: { a: { b: 'c' }, d: [1, 2], e: [] } },
  { name: 'h_locale', widget: 'hidden', default: 'site-{{locale}}', i18n: true },
  { name: 'h_upper', widget: 'hidden', default: '{{locale | upper}}', i18n: 'duplicate' },
  { name: 'h_unknown', widget: 'hidden', default: '({{nothing}})' },
  { name: 'h_time', widget: 'hidden', default: '{{datetime}}', i18n: true },
  { name: 'h_uuid', widget: 'hidden', default: '{{uuid}}', i18n: 'duplicate' },
  { name: 'h_short', widget: 'hidden', default: 'id-{{uuid_short}}.{{uuid_shorter}}', i18n: true },
  {
    name: 'rows',
    widget: 'list',
    i18n: true,
    fields: [
      { name: 'label', widget: 'string', i18n: true },
      { name: 'key', widget: 'hidden', default: '{{uuid}}' },
      { name: 'kind', widget: 'hidden', default: 'row', i18n: true },
    ],
  },
  { name: 'c_upper', widget: 'compute', value: '{{fields.title | upper}}', i18n: true },
  { name: 'c_sum', widget: 'compute', value: '{{fields.weight}}', value_type: 'int' },
  { name: 'c_id', widget: 'compute', value: 'n-{{uuid_short}}' },
  { name: 'more', widget: 'boolean' },
  {
    name: 'detail',
    widget: 'string',
    i18n: true,
    condition: { field: 'more', value: true },
  },
  {
    name: 'box',
    widget: 'object',
    condition: { field: 'more', value: true },
    fields: [
      { name: 'a', widget: 'string' },
      { name: 'k', widget: 'hidden', default: 'k' },
    ],
  },
  {
    name: 'cond_rows',
    widget: 'list',
    fields: [
      { name: 'on', widget: 'boolean' },
      { name: 'value', widget: 'string', condition: { field: 'on', value: true } },
    ],
  },
  {
    name: 'cond_single',
    widget: 'list',
    field: { name: 'v', widget: 'string', condition: { field: 'more', value: true } },
  },
  { name: 'ratio', widget: 'number', value_type: 'float/string' },
  { name: 'count', widget: 'number', value_type: 'int/string' },
  { name: 'level', widget: 'select', options: [1, 2, 3] },
  { name: 'choice', widget: 'select', required: false, options: ['x', 'y'] },
  { name: 'one', widget: 'relation', collection: 'pages', value_field: '{{slug}}' },
  { name: 'day', widget: 'datetime', type: 'date' },
  { name: 'time', widget: 'datetime', type: 'time' },
  { name: 'fmt', widget: 'datetime', format: 'YYYY年M月D日 HH:mm', i18n: true },
  { name: 'color', widget: 'color' },
  { name: 'alpha', widget: 'color', enableAlpha: true },
  { name: 'numbered', widget: 'keyvalue' },
];

const collections = [
  {
    name: 'posts',
    folder: 'content/posts',
    create: true,
    i18n: true,
    slug: '{{title}}',
    fields,
  },
  {
    name: 'pages',
    folder: 'content/pages',
    create: true,
    fields: [{ name: 'title', widget: 'string' }],
  },
];

/**
 * Values typed in each locale.
 * @type {Record<string, Record<string, any>>}
 */
const typed = {
  en: {
    title: 'Hello',
    body: 'Body',
    draft: true,
    weight: 3,
    'seo.description': 'D',
    'meta.label': 'L',
    'meta.code': 'C',
    'shared.label': 'SL',
    'shared.code': 'SC',
    'tags.0': 't',
    'words.0': 'w',
    'links.0': 'https://example.com/',
    'photos.0': 'p',
    'authors.0.label': 'A',
    'authors.0.code': 'c',
    'blocks.0.type': 'hero',
    'blocks.0.heading': 'H',
    'blocks.1.type': 'quote',
    'blocks.1.text': 'Q',
    'blocks.1.by': 'B',
    'sections.0.type': 'quote',
    'sections.0.text': 'Q',
    'sections.0.by': 'B',
    'fixed.0.type': 'hero',
    'fixed.0.heading': 'H',
    'kv.a': '1',
    'dkv.b': '2',
    'nkv.c': '3',
    'snippet.code': 'x',
    'snippet.lang': 'js',
    raw: 'y',
    spot: '{"type":"Point","coordinates":[0,0]}',
    'picks.0': 'a',
    'picks.1': 'b',
    'tr_picks.0': 'a',
    'related.0': 'one',
    'related.1': 'two',
    score: 4,
    extra: 5,
    'cover.src': '/a.png',
    'cover.alt': 'Alt',
    'start.datetime': '2026-01-01T00:00:00Z',
    'rows.0.label': 'one',
    'rows.1.label': 'two',
    more: false,
    detail: 'gone',
    'box.a': 'gone',
    'cond_rows.0.on': false,
    'cond_rows.0.value': 'gone',
    'cond_rows.1.on': true,
    'cond_rows.1.value': 'kept',
    'cond_single.0': 'gone',
    ratio: '1.5',
    count: '3',
    level: 2,
    choice: '',
    one: 'one',
    day: '2026-03-04',
    time: '12:34',
    fmt: '2026年3月4日 05:06',
    color: '#ff0000',
    alpha: '#ff000080',
    'numbered.0': 'zero',
    'numbered.1': 'one',
  },
  fr: {
    title: 'Salut',
    body: 'Corps',
    'meta.label': 'L',
    'words.0': 'm',
    'links.0': 'https://example.fr/',
    'authors.0.label': 'A',
    'blocks.0.type': 'quote',
    'blocks.0.text': 'Q',
    'sections.0.type': 'quote',
    'sections.0.text': 'Q',
    'kv.a': '1',
    'dkv.b': 'deux',
    'tr_picks.0': 'b',
  },
};

describe.each([
  'single_file',
  'single_file_default_root',
  'multiple_files',
  'multiple_folders',
  'multiple_root_folders',
])('what a save writes (%s)', (structure) => {
  beforeAll(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    customFieldTypeRegistry.set('rating', /** @type {any} */ ({ control: {} }));
    await initTestConfig(
      /** @type {any} */ ({
        publish_mode: 'editorial_workflow',
        media_folder: 'media',
        i18n: { structure, locales: ['en', 'fr'] },
        collections: structuredClone(collections),
      }),
    );
    expect(cmsConfigErrors.current).toEqual([]);
    cmsConfigVersion.current = structure;
    setEntries([]);
    _resetEntriesByCollectionCache();
  });

  /**
   * Save a draft and read the files as a pull request.
   * @param {any} draft Draft.
   * @returns {Promise<any>} Unpublished entry.
   */
  const save = async (draft) => {
    updateComputedValues(draft, { saving: true });

    const { changes } = await createSavingEntryData({
      draft,
      slugs: getSlugs({ draft }),
      runPreSave: false,
    });

    const files = await Promise.all(
      changes
        .filter(({ action }) => action !== 'delete')
        .map(async ({ path, data }) => ({
          path,
          name: path.split('/').pop(),
          sha: path,
          size: 1,
          text: typeof data === 'string' ? data : await /** @type {Blob} */ (data).text(),
        })),
    );

    const { entries } = await convertPullRequest(
      /** @type {any} */ ({
        number: 1,
        branch: 'cms/posts/hello',
        headSHA: 'head',
        status: 'draft',
        files,
      }),
    );

    allUnpublishedEntries.current = entries;

    return entries[0];
  };

  /**
   * Create a draft, new or of an existing entry.
   * @param {any} [originalEntry] Existing entry.
   * @returns {any} Draft.
   */
  const open = (originalEntry) => {
    const collection = /** @type {any} */ (getCollection('posts'));
    const entryDraft = new EntryDraftState();

    createDraft({ entryDraft, collection, originalEntry });

    return entryDraft.current;
  };

  /**
   * Values of a custom control, which the CMS can’t tell whether it shows in full.
   */
  const custom = [
    { key: 'score', partial: true },
    { key: 'extra', partial: true },
  ];

  /**
   * Get the listed changes without the languages and values.
   * @param {any} entry Entry.
   * @returns {any[]} Changes.
   */
  const list = (entry) => {
    const { changes, failed } = getUndescribedChanges(entry);

    expect(failed).toBe(false);

    return [...new Map(changes.map(({ key, partial }) => [key, { key, partial }])).values()];
  };

  test('lists only what a custom control holds for a new entry', async () => {
    setEntries([]);

    const draft = open();

    Object.entries(typed).forEach(([locale, values]) => {
      Object.assign(draft.currentValues[locale], values);
    });

    Object.assign(draft.currentValues.en, rowDefaults());
    Object.assign(draft.currentValues.fr, { 'rows.0.label': 'un', ...rowDefaults() });
    delete draft.currentValues.fr['rows.1.key'];
    delete draft.currentValues.fr['rows.1.kind'];

    const entry = await save(draft);
    // The other values are written as they were typed
    const french = entry.locales.fr.content;
    const english = entry.locales.en.content;

    expect(french['meta.label']).toBe('L');
    expect(french['links.0']).toBe('https://example.fr/');
    expect(french['snippet.code']).toBe('x');
    expect(french.h_locale).toBe('site-fr');
    expect(english.h_number).toBe(5);
    expect(english['h_object.a.b']).toBe('c');
    expect(english.h_time).toMatch(/:00\.000Z$/);
    expect(english.h_uuid).toMatch(/^[0-9a-f-]{36}$/);
    expect(english.c_upper).toBe('HELLO');
    expect(english.c_id).toMatch(/^n-[0-9a-f]{12}$/);
    expect(english['numbered.0']).toBe('zero');
    expect(english['rows.1.key']).toBeDefined();
    expect('detail' in english).toBe(false);
    expect('cond_rows.0.value' in english).toBe(false);
    expect(list(entry)).toEqual(custom);
  });

  test('lists only what a custom control holds as the entry is edited', async () => {
    setEntries([]);

    const first = open();

    Object.entries(typed).forEach(([locale, values]) => {
      Object.assign(first.currentValues[locale], values);
    });

    Object.assign(first.currentValues.en, rowDefaults());
    Object.assign(first.currentValues.fr, rowDefaults());

    const published = await save(first);

    allUnpublishedEntries.current = [];
    setEntries([published]);
    _resetEntriesByCollectionCache();

    const draft = open(published);
    const { en, fr } = draft.currentValues;

    // A condition turned on, values of each kind changed and list items swapped and removed
    Object.assign(en, {
      title: 'Hello again',
      weight: 4,
      draft: false,
      more: true,
      detail: 'shown',
      'box.a': 'shown',
      'box.k': 'k',
      'cond_rows.0.on': true,
      'cond_rows.0.value': 'now',
      'cond_rows.1.on': false,
      'cond_single.0': 'now',
      ratio: '2.5',
      count: '4',
      level: 3,
      choice: 'y',
      one: 'two',
      day: '2026-05-06',
      time: '01:02',
      fmt: '2026年5月6日 07:08',
      'numbered.0': 'nil',
      'kv.z': '26',
      score: 6,
      extra: 7,
      'rows.0.label': 'two',
      'rows.0.key': en['rows.1.key'],
    });
    Object.assign(fr, { detail: 'montré', h_bool: false });
    ['rows.1.label', 'rows.1.key', 'rows.1.kind'].forEach((key) => {
      delete en[key];
    });

    const entry = await save(draft);

    expect(list(entry)).toEqual(custom);

    // Turned off again, which removes the dependent values
    allUnpublishedEntries.current = [];
    setEntries([entry]);
    _resetEntriesByCollectionCache();

    const again = open(entry);

    Object.assign(again.currentValues.en, { more: false, 'cond_rows.0.on': false });
    expect(list(await save(again))).toEqual([]);
    setEntries([published]);
    _resetEntriesByCollectionCache();

    // The published entry is what it’s compared with
    entry.locales.en.content.h_number = 6;
    expect(list(entry)).toContainEqual({ key: 'h_number', partial: false });
  });

  test('lists a hidden author value unless the pull request is by that author', async () => {
    const { account } = user;

    user.account = /** @type {any} */ ({ name: 'Me', login: 'me', email: 'me@example.com' });
    collections[0].fields.push({ name: 'who', widget: 'hidden', default: '{{author-name}}' });
    await initTestConfig(
      /** @type {any} */ ({
        publish_mode: 'editorial_workflow',
        media_folder: 'media',
        i18n: { structure, locales: ['en', 'fr'] },
        collections: structuredClone(collections),
      }),
    );
    collections[0].fields.pop();
    cmsConfigVersion.current = `${structure}-author`;
    setEntries([]);
    _resetEntriesByCollectionCache();

    const draft = open();

    Object.assign(draft.currentValues.en, typed.en);
    Object.assign(draft.currentValues.fr, typed.fr);

    const entry = await save(draft);

    expect(list(entry)).toContainEqual({ key: 'who', partial: false });
    entry.workflow.pullRequest.author = { name: 'Someone Else', email: '', login: 'other' };
    expect(list(entry)).toContainEqual({ key: 'who', partial: false });
    entry.workflow.pullRequest.author = { name: 'Me', email: '', login: 'me' };
    expect(list(entry).map(({ key }) => key)).toEqual(['score', 'extra']);
    user.account = account;
  });
});
