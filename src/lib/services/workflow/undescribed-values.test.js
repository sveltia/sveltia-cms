// @vitest-environment happy-dom
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfigErrors, cmsConfigVersion } from '$lib/services/config';
import { getCompanionEntryItems } from '$lib/services/workflow/companion-entries';
import {
  formatValue,
  getUndescribedChanges,
  showInvisible,
} from '$lib/services/workflow/undescribed-values';
import { initTestConfig, setEntries } from '$lib/test/config';
import { createEntry } from '$lib/test/workflow';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));
vi.mock('$lib/services/workflow/companion-entries', () => ({
  getCompanionEntryItems: vi.fn(() => []),
}));

const CONFIG = {
  publish_mode: /** @type {const} */ ('editorial_workflow'),
  i18n: { structure: /** @type {const} */ ('single_file'), locales: ['en', 'fr'] },
  collections: [
    {
      name: 'posts',
      folder: 'content/posts',
      create: true,
      slug: '{{title | localize}}',
      preview_path: 'posts/{{slug}}',
      slug_field: true,
      permalink_field: true,
      i18n: { structure: /** @type {const} */ ('multiple_files') },
      fields: [{ name: 'title', widget: 'string', i18n: true }],
      companion_files: [
        {
          name: 'meta',
          path: '{{slug}}/meta',
          extension: 'yaml',
          format: 'yaml',
          fields: [{ name: 'title', widget: 'string' }],
        },
      ],
    },
    {
      name: 'news',
      folder: 'content/news',
      filter: { field: 'title', value: 'News' },
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'role', widget: 'hidden' },
      ],
    },
    {
      name: 'site',
      files: [
        {
          name: 'general',
          file: 'data/general.yaml',
          fields: [{ name: 'title', widget: 'string' }],
        },
      ],
    },
  ],
};

/**
 * Make an entry with the given content in each locale.
 * @param {Record<string, Record<string, any>>} contents Content of each locale.
 * @param {object} [workflow] Workflow properties.
 * @returns {any} Entry.
 */
const create = (contents, workflow = {}) => {
  const entry = createEntry('hello');

  return {
    ...entry,
    locales: Object.fromEntries(
      Object.entries(contents).map(([locale, content]) => [
        locale,
        { slug: 'hello', path: `content/posts/hello.${locale}.md`, content },
      ]),
    ),
    workflow: { ...entry.workflow, ...workflow },
  };
};

/**
 * Get the changed keys of an entry.
 * @param {any} entry Entry.
 * @returns {string[]} Keys and values.
 */
const list = (entry) =>
  getUndescribedChanges(entry).changes.map(({ key, value }) => `${key}=${value}`);

describe('getUndescribedChanges', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(/** @type {any} */ (CONFIG));
    expect(cmsConfigErrors.current).toEqual([]);
    cmsConfigVersion.current = 'x';
    setEntries([]);
  });

  test('tells a date by its kind and time', () => {
    const published = create({ en: { title: 'A', day: new Date(0), other: new Date(0) } });

    delete (/** @type {any} */ (published).workflow);
    setEntries([published]);

    expect(
      list(
        create({ en: { title: 'A', day: new Date(0), other: new Date(1), bad: new Date('x') } }),
      ),
    ).toEqual(['other=1970-01-01T00:00:00.001Z', 'bad=Invalid Date']);
  });

  test('ignores the URL slug and stale canonical slug a save writes', () => {
    expect(list(create({ en: {}, fr: { slug: 'salut' } }))).toEqual([]);
    expect(list(create({ en: { slug: 'x' }, fr: { slug: 'a/b' } }))).toEqual([
      'slug="x"',
      'slug="a/b"',
    ]);
    // Only a string or a number can be a slug
    expect(list(create({ en: {}, fr: { slug: true } }))).toEqual(['slug=true']);
    expect(list(create({ en: {}, fr: { slug: null } }))).toEqual(['slug=null']);

    const published = create({ en: { translationKey: 'k' }, fr: { slug: 's' } });

    delete (/** @type {any} */ (published).workflow);
    setEntries([published]);
    expect(list(create({ en: {}, fr: {} }))).toEqual([]);
    expect(list(create({ en: { translationKey: 'other' }, fr: { slug: 's' } }))).toEqual([
      'translationKey="other"',
    ]);
  });

  test('compares the aliases as a list', () => {
    const published = create({
      en: { 'aliases.0': '/a', 'aliases.1': '/posts/hello' },
      fr: { aliases: '/x' },
    });

    delete (/** @type {any} */ (published).workflow);
    setEntries([published]);

    // Removing an alias that is the entry’s own path, and moving the others
    expect(list(create({ en: { 'aliases.0': '/a' }, fr: { aliases: '/x' } }))).toEqual([]);
    expect(list(create({ en: { 'aliases.0': '/b' }, fr: { aliases: '/x' } }))).toEqual([
      'aliases.0="/b"',
    ]);
    // Anything but a list of strings is compared as it is
    expect(list(create({ en: { 'aliases.0': 1 }, fr: { aliases: '/x' } }))).toEqual([
      'aliases.0=1',
      'aliases.1=undefined',
    ]);
  });

  test('lists the values of a collection file and of an unknown collection', () => {
    const file = create({ _default: { title: 'A', extra: 1 } }, { collectionName: 'site' });

    file.slug = 'general';
    expect(list(file)).toEqual(['extra=1']);
    expect(list(create({ _default: { title: 'A' } }, { collectionName: 'gone' }))).toEqual([
      'title="A"',
    ]);
  });

  test('lists the values removed along with a companion file, and of an unconfigured one', () => {
    const entry = create(
      { en: {} },
      {
        companionFiles: [
          { name: 'meta', entry: undefined },
          {
            name: 'gone',
            entry: {
              slug: 'hello',
              locales: { _default: { path: 'x', content: { a: 1 } } },
            },
          },
          { name: 'none', entry: undefined },
        ],
      },
    );

    const companion = {
      id: 'meta',
      slug: 'hello',
      subPath: 'hello/meta',
      locales: {
        _default: { slug: 'hello', path: 'content/posts/hello/meta.yaml', content: { b: 2 } },
      },
    };

    setEntries([companion]);

    expect(
      getUndescribedChanges(entry).changes.map(
        ({ source, key, value }) => `${source} ${key}=${value}`,
      ),
    ).toEqual(['meta b=undefined', 'gone a=1']);
  });

  test('reads an empty body as none, and a locale turned off', () => {
    expect(list(create({ en: { body: '' }, fr: { body: null } }))).toEqual([]);
    expect(list(create({ en: { body: '\r\n\n' }, fr: {} }))).toEqual([]);

    const published = create({ en: { title: 'A' }, fr: { title: 'B', note: 1, permalink: '/x' } });

    delete (/** @type {any} */ (published).workflow);
    setEntries([published]);

    const entry = create({ en: { title: 'A' } });

    // A file without content, which a locale turned off leaves
    entry.locales.fr = { path: 'content/posts/hello.fr.md' };
    expect(list(entry)).toEqual(['note=undefined']);
  });

  test('ignores the permalink of a locale without the default one', () => {
    expect(list(create({ fr: { permalink: '/posts/hello' } }))).toEqual([]);
    expect(list(create({ en: {}, fr: { permalink: '/x' } }))).toEqual(['permalink="/x"']);
  });

  // The sizes make quadratic code take tens of seconds, while linear code takes far less than the
  // limit even on a slow machine
  test.each([
    ['line breaks in a body', () => ({ body: `${'\n'.repeat(200000)}x` })],
    [
      'empty lists and objects',
      () =>
        Object.fromEntries(
          Array.from({ length: 40000 }, (_item, index) => [`k${index}`, index % 2 ? [] : {}]),
        ),
    ],
    [
      'aliases',
      () =>
        Object.fromEntries(
          Array.from({ length: 100000 }, (_item, index) => [`aliases.${index}`, `/old/${index}`]),
        ),
      // Every alias replaced with another
      () =>
        Object.fromEntries(
          Array.from({ length: 100000 }, (_item, index) => [`aliases.${index}`, `/new/${index}`]),
        ),
    ],
  ])(
    'takes time in proportion to the number of %s',
    (_name, getContent, getNewContent = () => ({})) => {
      const published = create({ en: getContent() });

      delete (/** @type {any} */ (published).workflow);
      setEntries([published]);

      const entry = create({ en: getNewContent() });
      const start = performance.now();

      expect(getUndescribedChanges(entry).failed).toBe(false);
      expect(performance.now() - start).toBeLessThan(10000);
    },
    60000,
  );

  test('lists those of an entry moved from another collection in the same folder', () => {
    const news = { _default: { title: 'News', role: 'admin' } };
    const workflow = { collectionName: 'news' };

    setEntries([create({ _default: { title: 'Other', role: 'admin' } })]);
    expect(list(create(news, workflow))).toEqual(['role="admin"']);
    // Unchanged in the collection
    setEntries([create({ _default: { title: 'News', role: 'admin' } })]);
    expect(list(create(news, workflow))).toEqual([]);
  });

  test('says when the changes couldn’t be worked out', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(getCompanionEntryItems).mockImplementationOnce(() => {
      throw new Error('Boom');
    });

    expect(getUndescribedChanges(create({ en: {} }))).toEqual({ changes: [], failed: true });
  });
});

describe('formatValue', () => {
  test('writes a value so its type can be told', () => {
    expect([false, 'false', null, [], {}, Number.NaN, 1n].map(formatValue)).toEqual([
      'false',
      '"false"',
      'null',
      '[]',
      '{}',
      'NaN',
      '1',
    ]);
    expect(formatValue(new Set([1n, new Map([['a', new Set()]])]))).toBe('Set ["1",[["a",[]]]]');
    expect(formatValue(new Map([['a', 1]]))).toBe('Map [["a",1]]');
  });
});

describe('showInvisible', () => {
  test('writes the characters that can’t be seen as escapes', () => {
    expect(showInvisible('a\u202E\u200B\u00A0\u{E0001}\n')).toBe(
      'a\\u202E\\u200B\\u00A0\\u{E0001}\\u000A',
    );
    expect(showInvisible('a b\u3000c \u2764\uFE0F')).toBe('a b\u3000c \u2764\uFE0F');
    expect(showInvisible('a\uFE0F')).toBe('a\\uFE0F');
    expect(showInvisible(`a${' '.repeat(500)}b${'\u3000'.repeat(8)}c${' '.repeat(7)}`)).toBe(
      `a\\u0020×500b\\u3000×8c${' '.repeat(7)}`,
    );
  });
});
