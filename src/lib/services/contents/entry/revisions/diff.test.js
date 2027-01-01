// @vitest-environment happy-dom
import { beforeAll, describe, expect, test } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { initTestConfig } from '$lib/test/config';

import { diffContent, diffInline, diffText } from './diff';
import { toDiffText } from './diff-text';

/**
 * @import { Field } from '$lib/types/public';
 */

/** @type {Field[]} */
const FIELDS = [
  { name: 'title', label: 'Title', widget: 'string', i18n: true },
  { name: 'summary', label: 'Summary', label_localized: { ja: '概要' }, i18n: true },
  { name: 'body', label: 'Body', widget: 'markdown' },
  {
    name: 'authors',
    label: 'Authors',
    widget: 'list',
    fields: [{ name: 'name', label: 'Name', widget: 'string' }],
  },
  { name: 'tags', label: 'Tags', widget: 'list' },
  { name: 'draft', label: 'Draft', widget: 'boolean' },
  { name: 'cover', label: 'Cover', widget: 'image' },
  { name: 'gallery', label: 'Gallery', widget: 'list', field: { name: 'src', widget: 'image' } },
  { name: 'attachments', label: 'Attachments', widget: 'file', multiple: true },
];

beforeAll(async () => {
  // The configuration is only loaded in a secure context
  Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  await initTestConfig({
    i18n: { structure: 'single_file', locales: ['en', 'ja'] },
    collections: /** @type {any} */ ([
      { name: 'posts', folder: 'content/posts', i18n: true, fields: FIELDS },
    ]),
  });
});

/**
 * Get the field list of the `posts` collection, as resolved from the configuration.
 * @returns {Field[]} Fields.
 */
const getFields = () => /** @type {any} */ (getCollection('posts')).fields;

describe('toDiffText()', () => {
  test('converts a value to text', () => {
    expect(toDiffText(undefined)).toBe('');
    expect(toDiffText(null)).toBe('');
    expect(toDiffText('')).toBe('');
    expect(toDiffText('Hello')).toBe('Hello');
    expect(toDiffText(42)).toBe('42');
    expect(toDiffText(0)).toBe('0');
    expect(toDiffText(false)).toBe('false');
    expect(toDiffText(new Date('2024-01-02T03:04:05Z'))).toBe('2024-01-02T03:04:05.000Z');
    expect(toDiffText(new Date('invalid'))).toBe('Invalid Date');
    expect(toDiffText({ a: 1 })).toBe('{"a":1}');
    expect(toDiffText(['a'])).toBe('["a"]');
    // A list or object placeholder
    expect(toDiffText({})).toBe('');
    expect(toDiffText([])).toBe('');
  });
});

describe('diffInline()', () => {
  test('diffs two strings word by word', () => {
    expect(diffInline('The quick fox', 'The slow fox')).toEqual({
      left: [{ text: 'The ' }, { text: 'quick', changed: true }, { text: ' fox' }],
      right: [{ text: 'The ' }, { text: 'slow', changed: true }, { text: ' fox' }],
    });
  });

  test('returns unchanged segments for the same strings', () => {
    expect(diffInline('Same', 'Same')).toEqual({
      left: [{ text: 'Same' }],
      right: [{ text: 'Same' }],
    });
  });

  test('finds a difference in whitespace only, keeping the text of each side', () => {
    const segmenter = new Intl.Segmenter('en', { granularity: 'word' });

    [undefined, segmenter].forEach((seg) => {
      expect(diffInline('  - item', '    - item', seg)).toEqual({
        left: [{ text: '  ', changed: true }, { text: '- item' }],
        right: [{ text: '    ', changed: true }, { text: '- item' }],
      });
      expect(diffInline('Hello ', 'Hello', seg)).toEqual({
        left: [{ text: 'Hello' }, { text: ' ', changed: true }],
        right: [{ text: 'Hello' }],
      });
    });
  });

  test('marks the spaces between changed words along with them', () => {
    expect(diffInline('The quick brown fox', 'The slow red fox')).toEqual({
      left: [{ text: 'The ' }, { text: 'quick brown', changed: true }, { text: ' fox' }],
      right: [{ text: 'The ' }, { text: 'slow red', changed: true }, { text: ' fox' }],
    });
  });

  test('gives up on long texts with little in common', () => {
    const from = Array.from({ length: 600 }, (_, i) => `a${i}`).join(' ');
    const to = Array.from({ length: 600 }, (_, i) => `b${i}`).join(' ');

    expect(diffInline(from, to)).toEqual({
      left: [{ text: from, changed: true }],
      right: [{ text: to, changed: true }],
    });
    expect(diffInline('', 'New')).toEqual({ left: [], right: [{ text: 'New', changed: true }] });
  });

  test('uses the given word segmenter', () => {
    const segmenter = new Intl.Segmenter('ja', { granularity: 'word' });
    const { left, right } = diffInline('今日は晴れです', '今日は雨です', segmenter);

    expect(left.filter(({ changed }) => changed).map(({ text }) => text)).toEqual(['晴れ']);
    expect(right.filter(({ changed }) => changed).map(({ text }) => text)).toEqual(['雨']);
  });
});

describe('diffText()', () => {
  test('leaves the side of an empty text blank', () => {
    const blank = { type: 'empty', segments: [] };
    const added = { type: 'added', segments: [{ text: 'New', changed: true }] };
    const removed = { type: 'removed', segments: [{ text: 'Old', changed: true }] };

    expect(diffText('', 'New')).toEqual([{ left: blank, right: added }]);
    expect(diffText('Old', '')).toEqual([{ left: removed, right: blank }]);
    expect(diffText('', 'New', { multiline: true })).toEqual([{ left: blank, right: added }]);
    expect(diffText('Old', '', { multiline: true })).toEqual([{ left: removed, right: blank }]);
  });

  test('diffs a single line', () => {
    expect(diffText('Hello world', 'Hello there')).toEqual([
      {
        left: {
          type: 'removed',
          segments: [{ text: 'Hello ' }, { text: 'world', changed: true }],
        },
        right: {
          type: 'added',
          segments: [{ text: 'Hello ' }, { text: 'there', changed: true }],
        },
      },
    ]);
  });

  test('marks an unchanged single line', () => {
    expect(diffText('Hello', 'Hello')).toEqual([
      {
        left: { type: 'unchanged', segments: [{ text: 'Hello' }] },
        right: { type: 'unchanged', segments: [{ text: 'Hello' }] },
      },
    ]);
  });

  test('segments the words by the content locale', () => {
    const [row] = diffText('今日は晴れです', '今日は雨です', { locale: 'ja' });

    expect(row.left.segments.find(({ changed }) => changed)?.text).toBe('晴れ');
    expect(row.right.segments.find(({ changed }) => changed)?.text).toBe('雨');
  });

  test('falls back to the default segmentation for an invalid or missing locale', () => {
    const expected = diffText('a b', 'a c');

    expect(diffText('a b', 'a c', { locale: 'not a locale!' })).toEqual(expected);
    expect(diffText('a b', 'a c', { locale: '_default' })).toEqual(expected);
  });

  test('pairs removed and added lines in a multiline diff', () => {
    const rows = diffText('one\ntwo\nthree', 'one\n2\nthree', { multiline: true });

    expect(rows).toEqual([
      {
        left: { type: 'unchanged', segments: [{ text: 'one' }] },
        right: { type: 'unchanged', segments: [{ text: 'one' }] },
      },
      {
        left: { type: 'removed', segments: [{ text: 'two', changed: true }] },
        right: { type: 'added', segments: [{ text: '2', changed: true }] },
      },
      {
        left: { type: 'unchanged', segments: [{ text: 'three' }] },
        right: { type: 'unchanged', segments: [{ text: 'three' }] },
      },
    ]);
  });

  test('pads the side with fewer lines', () => {
    const rows = diffText('a\nb\nc\nz', 'a\nB\nz', { multiline: true });

    expect(rows.map(({ left, right }) => [left.type, right.type])).toEqual([
      ['unchanged', 'unchanged'],
      ['removed', 'added'],
      ['removed', 'empty'],
      ['unchanged', 'unchanged'],
    ]);
    expect(rows[2]).toEqual({
      left: { type: 'removed', segments: [{ text: 'c', changed: true }] },
      right: { type: 'empty', segments: [] },
    });

    const rows2 = diffText('a\nz', 'a\nb\nc\nz', { multiline: true });

    expect(rows2.map(({ left, right }) => [left.type, right.type])).toEqual([
      ['unchanged', 'unchanged'],
      ['empty', 'added'],
      ['empty', 'added'],
      ['unchanged', 'unchanged'],
    ]);
    expect(rows2[1]).toEqual({
      left: { type: 'empty', segments: [] },
      right: { type: 'added', segments: [{ text: 'b', changed: true }] },
    });
  });

  test('lays out removed lines at the end', () => {
    const rows = diffText('a\nb', 'a', { multiline: true });

    expect(rows.map(({ left, right }) => [left.type, right.type])).toEqual([
      ['unchanged', 'unchanged'],
      ['removed', 'empty'],
    ]);
  });

  test('ignores the difference between line breaks', () => {
    const rows = diffText('a\r\nb\rc', 'a\nb\nc', { multiline: true });

    expect(
      rows.every(({ left, right }) => left.type === 'unchanged' && right.type === 'unchanged'),
    ).toBe(true);
    expect(rows).toHaveLength(3);
  });
});

describe('diffContent()', () => {
  test('shows a blob URL it knows the file name of as that name', () => {
    const oldURL = `blob:${window.location.origin}/${crypto.randomUUID()}`;
    const newURL = `blob:${window.location.origin}/${crypto.randomUUID()}`;

    const [cover] = diffContent({
      from: { cover: oldURL },
      to: { cover: newURL },
      fields: getFields(),
      collectionName: 'posts',
      fileNames: { [newURL]: 'new.png' },
    });

    // An unknown one is shown as is
    expect(cover.rows[0].left.segments.map(({ text }) => text).join('')).toBe(oldURL);
    expect(cover.rows[0].right.segments.map(({ text }) => text).join('')).toBe('new.png');
    // The thumbnail is found by the URL
    expect(cover.media?.to).toBe(newURL);
  });

  test('tells the files a File or Image field refers to on each side', () => {
    const diffs = diffContent({
      from: {
        cover: '/images/red.png',
        'gallery.0': '/images/a.png',
        'attachments.0': 'files/a.pdf',
        title: 'Same',
      },
      to: {
        cover: '/images/blue.png',
        'gallery.0': '/images/a.png',
        'gallery.1': '/images/b.png',
        'attachments.0': '  ',
        title: 'Same',
      },
      fields: getFields(),
      collectionName: 'posts',
      locale: 'en',
    });

    const media = Object.fromEntries(diffs.map(({ keyPath, media: m }) => [keyPath, m]));

    // A field that holds no file has none
    expect(media.title).toBeUndefined();
    expect(media.cover).toMatchObject({
      field: { name: 'cover', widget: 'image' },
      typedKeyPath: 'cover',
      from: '/images/red.png',
      to: '/images/blue.png',
    });
    // The item of a List field with a single Image subfield
    expect(media['gallery.0']).toMatchObject({
      field: { name: 'src', widget: 'image' },
      from: '/images/a.png',
      to: '/images/a.png',
    });
    // An item added since
    expect(media['gallery.1']).toMatchObject({ from: undefined, to: '/images/b.png' });
    // The item of a File field with `multiple`, which is empty on one side
    expect(media['attachments.0']).toMatchObject({
      field: { name: 'attachments', widget: 'file' },
      typedKeyPath: 'attachments',
      from: 'files/a.pdf',
      to: undefined,
    });
  });

  test('compares the values in the order of the fields, with labels', () => {
    const diffs = diffContent({
      from: { title: 'Old', body: 'Same', 'authors.0.name': 'Alice' },
      to: { body: 'Same', 'authors.0.name': 'Alice', 'authors.1.name': 'Bob', title: 'New' },
      fields: getFields(),
      collectionName: 'posts',
      locale: 'en',
    });

    expect(diffs.map(({ keyPath }) => keyPath)).toEqual([
      'title',
      'body',
      'authors.0.name',
      'authors.1.name',
    ]);
    expect(diffs.map(({ labels }) => labels)).toEqual([
      ['Title'],
      ['Body'],
      ['Authors', '1', 'Name'],
      ['Authors', '2', 'Name'],
    ]);
    expect(diffs.map(({ known }) => known)).toEqual([true, true, true, true]);
    expect(diffs.map(({ changed }) => changed)).toEqual([true, false, false, true]);
    expect(diffs[0].rows).toEqual(diffText('Old', 'New'));
    expect(diffs[3].rows).toEqual(diffText('', 'Bob'));
  });

  test('takes the label for the content locale', () => {
    const [diff] = diffContent({
      from: { summary: 'a' },
      to: { summary: 'b' },
      fields: getFields(),
      collectionName: 'posts',
      locale: 'ja',
    });

    expect(diff.labels).toEqual(['概要']);
  });

  test('compares a long text field line by line', () => {
    const [title, body] = diffContent({
      // Only a long text field is split at a bare carriage return
      from: { body: 'Hello\rworld', title: 'Line 1\nLine 2' },
      to: { body: 'Hello\rthere', title: 'Line 1' },
      fields: getFields(),
      collectionName: 'posts',
    });

    expect(body.rows).toHaveLength(2);
    expect(body.rows).toEqual(diffText('Hello\rworld', 'Hello\rthere', { multiline: true }));
    // Any value with a line break
    expect(title.rows).toHaveLength(2);
    expect(title.rows).toEqual(diffText('Line 1\nLine 2', 'Line 1', { multiline: true }));
  });

  test('compares a short text field on a single row', () => {
    const [title] = diffContent({
      from: { title: 'Hello\rworld' },
      to: { title: 'Hello\rthere' },
      fields: getFields(),
      collectionName: 'posts',
    });

    expect(title.rows).toHaveLength(1);
  });

  test('takes a field without a type as a String field', () => {
    const [diff] = diffContent({
      from: { summary: 'a b' },
      to: { summary: 'a c' },
      fields: getFields(),
      collectionName: 'posts',
    });

    expect(diff.rows).toEqual(diffText('a b', 'a c'));
  });

  test('lists the values no field describes last, under their property names', () => {
    const diffs = diffContent({
      from: { removed: 'x', title: 'A', 'old.0.name': 'Alice' },
      to: { title: 'A', 'authors.0.extra': 'y', slug: 'hello' },
      fields: getFields(),
      collectionName: 'posts',
    });

    expect(diffs.map(({ keyPath, labels, known }) => ({ keyPath, labels, known }))).toEqual([
      { keyPath: 'title', labels: ['Title'], known: true },
      // A property the field doesn’t describe
      { keyPath: 'authors.0.extra', labels: ['Authors', '1', 'extra'], known: true },
      { keyPath: 'slug', labels: ['slug'], known: false },
      { keyPath: 'removed', labels: ['removed'], known: false },
      { keyPath: 'old.0.name', labels: ['old', '1', 'name'], known: false },
    ]);
  });

  test('leaves out the empty placeholders', () => {
    const diffs = diffContent({
      from: { title: 'A', tags: [], authors: [] },
      to: { title: 'A', 'tags.0': 'a', draft: false },
      fields: getFields(),
      collectionName: 'posts',
    });

    expect(diffs.map(({ keyPath }) => keyPath)).toEqual(['title', 'tags.0', 'draft']);
    expect(diffs.map(({ labels }) => labels)).toEqual([['Title'], ['Tags', '1'], ['Draft']]);
    expect(diffs[2].rows).toEqual(diffText('', 'false'));
  });

  test('leaves out the placeholder of a list or object whose items are listed', () => {
    const diffs = diffContent({
      from: { title: 'A', tags: [], years: {}, 'years.2024': 'a' },
      to: { title: 'A', 'tags.0': 'a', years: {}, 'years.2024': 'a', draft: '' },
      fields: getFields(),
      collectionName: 'posts',
      exact: true,
    });

    expect(diffs.filter(({ changed }) => changed).map(({ keyPath }) => keyPath)).toEqual([
      'tags.0',
      'draft',
    ]);
    expect(diffs.map(({ keyPath }) => keyPath)).not.toContain('years');
  });

  test.each([
    ['tags', { 'tags.0': 'a' }, { tags: {}, 'tags.0': 'a' }],
    ['a.0', { 'a.0.0': 'x' }, { 'a.0': {}, 'a.0.0': 'x' }],
  ])(
    'shows a list turned into an object at `%s`, and the other way around',
    (path, list, object) => {
      const args = { fields: getFields(), collectionName: 'posts', exact: true };

      /**
       * Get the rows of the changed values.
       * @param {any} from Older content.
       * @param {any} to Newer content.
       * @returns {any[]} Key path and rows of each.
       */
      const getChanged = (from, to) =>
        diffContent({ ...args, from, to })
          .filter(({ changed }) => changed)
          .map(({ keyPath, rows }) => [keyPath, rows]);

      expect(getChanged(list, object)).toEqual([[path, diffText('[]', '{}')]]);
      expect(getChanged(object, list)).toEqual([[path, diffText('{}', '[]')]]);
    },
  );

  test.each([
    ['a boolean', false, 'false'],
    ['text that reads as a boolean', 'false', '"false"'],
    ['text that reads as a list', '[]', '"[]"'],
    ['nothing', null, 'null'],
    ['an empty object', {}, '{}'],
  ])('shows a list replaced with %s, and the other way around', (_, value, text) => {
    const args = { fields: getFields(), collectionName: 'posts', exact: true };
    const list = { 'tags.0': 'a' };

    /**
     * Get the rows of the list itself.
     * @param {any} from Older content.
     * @param {any} to Newer content.
     * @returns {any} Rows.
     */
    const getRows = (from, to) =>
      diffContent({ ...args, from, to }).find(({ keyPath }) => keyPath === 'tags')?.rows;

    expect(getRows(list, { tags: value })).toEqual(diffText('', text));
    expect(getRows({ tags: value }, list)).toEqual(diffText(text, ''));
  });

  test.each([
    ['list', { 'tags.0': 'a' }, { tags: [] }],
    ['object', { 'meta.a': 'a' }, { meta: {} }],
    ['object with a key like a list index', { years: {}, 'years.2024': 'a' }, { years: {} }],
  ])('only shows the items of a filled or emptied %s', (_, filled, emptied) => {
    const args = { fields: getFields(), collectionName: 'posts', exact: true };

    expect(diffContent({ ...args, from: filled, to: emptied })).toHaveLength(1);
    expect(diffContent({ ...args, from: emptied, to: filled })).toHaveLength(1);
    expect(diffContent({ ...args, from: filled, to: {} })).toHaveLength(1);
  });

  test.each([[true], [false]])(
    'only counts list items from 1 in the labels (exact: %s)',
    (exact) => {
      const diffs = diffContent({
        from: {},
        to: {
          years: {},
          'years.2024': 'a',
          'old.0': 'c',
          'old.1.1': 'd',
          'old.1.0': 'e',
        },
        fields: getFields(),
        collectionName: 'posts',
        exact,
      });

      expect(diffs.map(({ labels }) => labels)).toEqual([
        ['years', '2024'],
        ['old', '1'],
        ['old', '2', '2'],
        ['old', '2', '1'],
      ]);
    },
  );

  test('takes no value from a property every object has', () => {
    const native = String(Object);

    const [diff] = diffContent({
      from: {},
      to: { constructor: native },
      fields: getFields(),
      collectionName: 'posts',
      exact: true,
    });

    expect(diff).toMatchObject({ keyPath: 'constructor', changed: true });
    expect(diff.rows).toEqual(diffText('', native));
  });

  test('leaves out an empty value both sides have', () => {
    expect(
      diffContent({
        from: { title: '', tags: [] },
        to: { title: '', tags: [] },
        fields: getFields(),
        collectionName: 'posts',
        exact: true,
      }),
    ).toEqual([]);
  });

  test('lists a property named like an internal one', () => {
    const diffs = diffContent({
      from: {},
      to: { 'meta.__sc_x': 'text' },
      fields: getFields(),
      collectionName: 'posts',
    });

    expect(diffs.map(({ keyPath, changed }) => [keyPath, changed])).toEqual([
      ['meta.__sc_x', true],
    ]);
  });

  test('looks up a value only the older content has in it', () => {
    const [diff] = diffContent({
      from: { 'authors.0.name': 'Alice' },
      to: {},
      fields: getFields(),
      collectionName: 'posts',
    });

    expect(diff).toEqual({
      keyPath: 'authors.0.name',
      labels: ['Authors', '1', 'Name'],
      known: true,
      changed: true,
      rows: diffText('Alice', ''),
    });
  });

  test('returns nothing for empty content', () => {
    expect(diffContent({ from: {}, to: {}, fields: getFields(), collectionName: 'posts' })).toEqual(
      [],
    );
  });
});
