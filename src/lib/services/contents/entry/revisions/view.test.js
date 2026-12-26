// @vitest-environment happy-dom
// @ts-nocheck

import { beforeAll, describe, expect, test } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { diffText } from '$lib/services/contents/entry/revisions/diff';
import { initTestConfig } from '$lib/test/config';

import {
  createDraftRevision,
  getAdaptationNotices,
  getFilePaths,
  getFilesText,
  getLocaleDiffs,
  getRawDiffRows,
  hasChanges,
  isSameContent,
} from './view';

const FIELDS = [
  { name: 'title', label: 'Title', widget: 'string', i18n: true },
  { name: 'body', label: 'Body', widget: 'markdown', i18n: true },
  { name: 'count', widget: 'number' },
];

beforeAll(async () => {
  // The configuration is only loaded in a secure context
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig({
    i18n: { structure: 'multiple_files', locales: ['en', 'fr', 'ja'] },
    collections: [{ name: 'posts', folder: 'content/posts', i18n: true, fields: FIELDS }],
  });
});

/**
 * Create a revision.
 * @param {Record<string, Record<string, any> | undefined>} contentMap Content of each locale.
 * @returns {any} Revision.
 */
const createRevision = (contentMap) => ({
  entry: {
    id: 'posts/hello',
    locales: Object.fromEntries(
      Object.entries(contentMap).map(([locale, content]) => [
        locale,
        { slug: 'hello', path: `content/posts/hello.${locale}.md`, content },
      ]),
    ),
  },
  files: {},
  deleted: false,
  unparsable: false,
});

/**
 * Create an entry draft of the `posts` collection.
 * @param {object} [props] Properties to override.
 * @returns {any} Draft.
 */
const createDraft = (props = {}) => {
  const collection = getCollection('posts');

  return {
    collectionName: 'posts',
    fileName: undefined,
    isIndexFile: false,
    collection,
    collectionFile: undefined,
    fields: collection.fields,
    ...props,
  };
};

describe('isSameContent()', () => {
  test('compares the content of a revision and an entry', () => {
    const revision = createRevision({ en: { title: 'A' }, fr: { title: 'B' } });

    expect(
      isSameContent(revision, createRevision({ en: { title: 'A' }, fr: { title: 'B' } }).entry),
    ).toBe(true);
    // A locale without content doesn’t count
    expect(
      isSameContent(
        revision,
        createRevision({ en: { title: 'A' }, fr: { title: 'B' }, ja: undefined }).entry,
      ),
    ).toBe(true);
    expect(isSameContent(revision, createRevision({ en: { title: 'A' } }).entry)).toBe(false);
    expect(
      isSameContent(revision, createRevision({ en: { title: 'C' }, fr: { title: 'B' } }).entry),
    ).toBe(false);
  });

  test('returns `false` if the revision or the entry is missing', () => {
    const { entry } = createRevision({ en: { title: 'A' } });

    expect(isSameContent(undefined, entry)).toBe(false);
    expect(isSameContent({ files: {}, deleted: true, unparsable: false }, entry)).toBe(false);
    expect(isSameContent(createRevision({ en: { title: 'A' } }), undefined)).toBe(false);
  });
});

describe('getFilesText()', () => {
  test('joins the text of the files under their paths', () => {
    expect(getFilesText({ files: { 'a.md': 'A', 'b.md': 'B' } })).toBe('a.md\n\nA\n\nb.md\n\nB');
    expect(getFilesText({ files: {} })).toBe('');
    expect(getFilesText(undefined)).toBe('');
  });
});

describe('getFilePaths()', () => {
  test('lists the paths of the files of both revisions', () => {
    expect(
      getFilePaths({ files: { 'a.md': '', 'b.md': '' } }, { files: { 'b.md': '', 'c.md': '' } }),
    ).toBe('a.md, b.md, c.md');
    expect(getFilePaths(undefined, { files: { 'a.md': '' } })).toBe('a.md');
    expect(getFilePaths({ files: { 'a.md': '' } }, undefined)).toBe('a.md');
    expect(getFilePaths(undefined, undefined)).toBe('');
  });
});

describe('getRawDiffRows()', () => {
  test('compares the files if either revision can’t be parsed', () => {
    const from = { files: { 'a.md': 'one' }, deleted: false, unparsable: false };
    const to = { files: { 'a.md': 'two' }, deleted: false, unparsable: true };
    const expected = diffText('a.md\n\none', 'a.md\n\ntwo', { multiline: true });

    expect(getRawDiffRows(from, to)).toEqual(expected);
    expect(getRawDiffRows({ ...from, unparsable: true }, { ...to, unparsable: false })).toEqual(
      expected,
    );
    // The first revision
    expect(getRawDiffRows(undefined, to)).toEqual(diffText('', 'a.md\n\ntwo', { multiline: true }));
  });

  test('returns nothing if both revisions have been parsed', () => {
    expect(getRawDiffRows(createRevision({}), createRevision({}))).toEqual([]);
    expect(getRawDiffRows(undefined, undefined)).toEqual([]);
  });
});

describe('getLocaleDiffs()', () => {
  test('returns nothing if either revision can’t be parsed', () => {
    const draft = createDraft();
    const revision = createRevision({ en: { title: 'A' } });

    expect(
      getLocaleDiffs({ draft, from: { ...revision, unparsable: true }, to: revision }),
    ).toEqual([]);
    expect(
      getLocaleDiffs({ draft, from: revision, to: { ...revision, unparsable: true } }),
    ).toEqual([]);
  });

  test('compares the revisions in each locale either has', () => {
    const diffs = getLocaleDiffs({
      draft: createDraft(),
      from: createRevision({ en: { title: 'A', count: 1, old: 'x' }, ja: { title: 'エー' } }),
      to: createRevision({ en: { title: 'B', count: 1 }, fr: { title: 'Bé' } }),
    });

    expect(diffs.map(({ locale }) => locale)).toEqual(['en', 'fr', 'ja']);
    // The unchanged values are left out
    expect(diffs[0].values.map(({ keyPath }) => keyPath)).toEqual(['title']);
    expect(diffs[0].values[0].labels).toEqual(['Title']);
    expect(diffs[0].others.map(({ keyPath }) => keyPath)).toEqual(['old']);
    expect(diffs[1].values).toEqual([
      expect.objectContaining({ keyPath: 'title', changed: true, rows: diffText('', 'Bé') }),
    ]);
    expect(diffs[2].values).toEqual([
      expect.objectContaining({ keyPath: 'title', changed: true, rows: diffText('エー', '') }),
    ]);
    expect(diffs[2].others).toEqual([]);
  });

  test('includes the unchanged values if requested', () => {
    const diffs = getLocaleDiffs({
      draft: createDraft(),
      from: createRevision({ en: { title: 'A', count: 1 } }),
      to: createRevision({ en: { title: 'B', count: 1 } }),
      showUnchanged: true,
    });

    expect(diffs[0].values.map(({ keyPath, changed }) => [keyPath, changed])).toEqual([
      ['title', true],
      ['count', false],
    ]);
  });

  test('compares the first revision with nothing', () => {
    const diffs = getLocaleDiffs({
      draft: createDraft(),
      from: undefined,
      to: createRevision({ en: { title: 'A' } }),
    });

    expect(diffs).toEqual([
      {
        locale: 'en',
        values: [
          {
            keyPath: 'title',
            labels: ['Title'],
            known: true,
            changed: true,
            rows: diffText('', 'A'),
          },
        ],
        others: [],
      },
    ]);
  });

  test('returns nothing for a deleted entry compared with nothing', () => {
    expect(
      getLocaleDiffs({
        draft: createDraft(),
        from: undefined,
        to: { files: {}, deleted: true, unparsable: false },
      }),
    ).toEqual([]);
  });

  test('takes the locales of the collection file if any', () => {
    const draft = createDraft({ collectionFile: { _i18n: { allLocales: ['ja'] } } });

    const diffs = getLocaleDiffs({
      draft,
      from: createRevision({ en: { title: 'A' }, ja: { title: 'エー' } }),
      to: createRevision({ en: { title: 'B' }, ja: { title: 'ビー' } }),
    });

    expect(diffs.map(({ locale }) => locale)).toEqual(['ja']);
  });
});

describe('createDraftRevision()', () => {
  test('holds the content of the locales enabled in the draft', () => {
    const { entry } = createRevision({ en: { title: 'A' }, fr: { title: 'B' } });
    const values = { en: { title: 'A2' }, fr: { title: 'B2' }, ja: { title: 'C' } };

    const draft = createDraft({
      originalEntry: entry,
      currentLocales: { en: true, fr: false, ja: true },
      // The value maps of a draft are proxies, which can’t be cloned
      currentValues: Object.fromEntries(
        Object.entries(values).map(([locale, content]) => [locale, new Proxy(content, {})]),
      ),
    });

    const revision = createDraftRevision(draft);

    expect(revision).toMatchObject({ files: {}, deleted: false, unparsable: false, unsaved: true });
    expect(revision.entry.id).toBe(entry.id);
    expect(revision.entry.locales).toEqual({
      en: { slug: 'hello', path: 'content/posts/hello.en.md', content: { title: 'A2' } },
      ja: { content: { title: 'C' } },
    });
    // A copy that the edits that follow don’t change
    values.en.title = 'A3';
    expect(revision.entry.locales.en.content.title).toBe('A2');
  });

  test('leaves out the values of fields hidden by their condition', () => {
    const fields = [
      { name: 'title', widget: 'string', i18n: true },
      { name: 'count', widget: 'number', i18n: true, condition: { field: 'title', eq: 'A' } },
    ];

    const saved = createRevision({ en: { title: 'A', count: 3 } });

    const draft = createDraft({
      fields,
      defaultLocale: 'en',
      files: {},
      originalEntry: saved.entry,
      currentLocales: { en: true },
      currentValues: { en: { title: 'B', count: 3 } },
    });

    const unsaved = createDraftRevision(draft);

    expect(unsaved.entry.locales.en.content).toEqual({ title: 'B' });

    // The value is shown as removed, as it’s going to be
    const [diff] = getLocaleDiffs({ draft, from: saved, to: unsaved });

    expect(diff.values.map(({ keyPath }) => keyPath)).toEqual(['title', 'count']);
  });
});

describe('getLocaleDiffs() with the unsaved changes', () => {
  test('fills in the values the draft has for the fields a revision lacks', () => {
    const saved = createRevision({ en: { title: 'A', body: 'Hi' } });
    const unsaved = { ...createRevision({ en: { title: 'B', body: 'Hi', count: null } }) };

    unsaved.unsaved = true;

    const draft = createDraft({ defaultLocale: 'en', files: {} });
    const [diff] = getLocaleDiffs({ draft, from: saved, to: unsaved });

    // The empty number the draft holds isn’t a change
    expect(diff.values.map(({ keyPath }) => keyPath)).toEqual(['title']);
    // The revision isn’t changed
    expect(saved.entry.locales.en.content).toEqual({ title: 'A', body: 'Hi' });

    const [reversed] = getLocaleDiffs({ draft, from: unsaved, to: saved });

    expect(reversed.values.map(({ keyPath }) => keyPath)).toEqual(['title']);
  });
});

describe('getLocaleDiffs() with an unsaved file', () => {
  test('shows the name of a file not saved yet in place of its blob URL', () => {
    const blobURL = `blob:${window.location.origin}/${crypto.randomUUID()}`;
    const saved = createRevision({ en: { title: 'A', body: '![](/a.png)' } });
    const unsaved = { ...createRevision({ en: { title: 'A', body: `![](${blobURL})` } }) };

    unsaved.unsaved = true;

    const draft = createDraft({
      defaultLocale: 'en',
      files: { [blobURL]: { file: new File([''], 'photo.png') } },
    });

    const [diff] = getLocaleDiffs({ draft, from: saved, to: unsaved });
    const text = diff.values[0].rows.map(({ right }) => right.segments.map((s) => s.text).join(''));

    expect(text.join('\n')).toBe('![](photo.png)');
  });
});

describe('hasChanges()', () => {
  test('checks if any value differs', () => {
    expect(hasChanges([])).toBe(false);
    expect(
      hasChanges([
        { locale: 'en', values: [{ changed: false }], others: [{ changed: false }] },
        { locale: 'fr', values: [], others: [] },
      ]),
    ).toBe(false);
    expect(
      hasChanges([{ locale: 'en', values: [{ changed: false }], others: [{ changed: true }] }]),
    ).toBe(true);
    expect(hasChanges([{ locale: 'en', values: [{ changed: true }], others: [] }])).toBe(true);
  });
});

describe('getAdaptationNotices()', () => {
  test('returns nothing without an adaptation', () => {
    expect(getAdaptationNotices(undefined, FIELDS)).toEqual([]);
  });

  test('returns nothing if the revision fits the current configuration', () => {
    expect(
      getAdaptationNotices(
        { contentMap: { en: {} }, kept: { en: [] }, unconverted: { en: [] }, dropped: { en: [] } },
        FIELDS,
      ),
    ).toEqual([]);
  });

  test('lists the fields and properties concerned, with the field labels', () => {
    expect(
      getAdaptationNotices(
        {
          contentMap: {},
          kept: { en: ['title', 'count'], fr: ['title'] },
          unconverted: { en: [], fr: ['body', 'unknown'] },
          dropped: { en: ['title', 'old'], fr: ['old'] },
        },
        FIELDS,
      ),
    ).toEqual([
      { key: 'kept_notice', fields: 'Title, count' },
      { key: 'unconverted_notice', fields: 'Body, unknown' },
      // Property names as they are, without the labels of the fields
      { key: 'dropped_notice', fields: 'title, old' },
    ]);
  });

  test('leaves out the notices with nothing to list', () => {
    expect(
      getAdaptationNotices(
        { contentMap: {}, kept: {}, unconverted: { en: ['count'] }, dropped: {} },
        FIELDS,
      ),
    ).toEqual([{ key: 'unconverted_notice', fields: 'count' }]);
  });
});
