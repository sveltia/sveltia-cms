// @ts-nocheck

import { describe, expect, test, vi } from 'vitest';

import {
  addTemplateFolders,
  getDuplicateParentPath,
  getNestedPathTemplate,
  getTemplateParentPath,
} from '$lib/services/contents/collection/nested/template';

describe('getNestedPathTemplate()', () => {
  /**
   * Create a nested collection with the given `path` template.
   * @param {string} [subPath] Normalized `path` option.
   * @param {object} [overrides] Property overrides.
   * @returns {any} Collection.
   */
  const createCollection = (subPath, overrides = {}) => ({
    fields: [],
    name: 'pages',
    folder: 'content/pages',
    nested: {},
    meta: { path: { index_file: 'index' } },
    _file: { subPath },
    ...overrides,
  });

  test('returns a template with folders that ends with the shared file name', () => {
    expect(getNestedPathTemplate(createCollection('{{year}}/{{slug}}/index'))).toEqual({
      template: '{{year}}/{{slug}}/index',
      folderCount: 2,
    });
  });

  test.each([undefined, 'index', '{{slug}}', '{{slug}}/other'])(
    'returns undefined for the template %s',
    (subPath) => {
      expect(getNestedPathTemplate(createCollection(subPath))).toBeUndefined();
    },
  );

  test('returns undefined without a shared file name or a file config', () => {
    expect(
      getNestedPathTemplate(createCollection('{{slug}}/index', { nested: { subfolders: false } })),
    ).toBeUndefined();
    expect(
      getNestedPathTemplate(createCollection('{{slug}}/index', { _file: undefined })),
    ).toBeUndefined();
  });
});

describe('getTemplateParentPath()', () => {
  const collection = { name: 'pages', folder: 'content/pages', fields: [], nested: {} };

  /**
   * Trim the given folder for a template filled for an entry dated 2077-07-03 in the `news`
   * category.
   * @param {string} dirPath Browsed folder.
   * @param {string} template Template.
   * @param {Record<string, string>} [values] Tag values to override.
   * @returns {string} Trimmed folder.
   */
  const trim = (dirPath, template, values = {}) => {
    /** @type {Record<string, string>} */
    const tagValues = {
      year: '2077',
      month: '07',
      day: '03',
      slug: 'hello',
      'fields.category': 'news',
      ...values,
    };

    return getTemplateParentPath({
      collection,
      dirPath,
      template,
      filledPath: template.replace(/{{(.+?)}}/g, (_match, tag) => tagValues[tag.trim()]),
    });
  };

  test.each([
    ['', ''],
    ['2077', ''],
    ['docs', 'docs'],
    ['docs/2077', 'docs'],
    ['2077/parent', '2077/parent'],
    ['20770', '20770'],
    ['x2077', 'x2077'],
  ])('trims “%s” to “%s” for a year folder', (dirPath, expected) => {
    expect(trim(dirPath, '{{year}}/{{slug}}/index')).toBe(expected);
  });

  test.each([
    ['2077', ''],
    ['2077/07', ''],
    ['docs/2077/07', 'docs'],
    ['07', '07'],
  ])('trims “%s” to “%s” for year and month folders', (dirPath, expected) => {
    expect(trim(dirPath, '{{year}}/{{month}}/{{slug}}/index')).toBe(expected);
  });

  test('compares a date folder by its shape rather than its value', () => {
    expect(trim('2077', '{{year}}/{{slug}}/index', { year: '2026' })).toBe('');
    expect(trim('y2077-05', 'y{{year}}-{{ month }}/{{slug}}/index')).toBe('');
    expect(trim('2077.05', '{{year}}-{{month}}/{{slug}}/index')).toBe('2077.05');
  });

  test.each([
    ['news', ''],
    ['sports', 'sports'],
  ])('compares “%s” with the filled value of a field folder', (dirPath, expected) => {
    expect(trim(dirPath, '{{fields.category}}/{{slug}}/index')).toBe(expected);
  });

  test('compares a folder of literal text or with a transformation by its value', () => {
    expect(trim('blog', 'blog/{{slug}}/index')).toBe('');
    expect(
      getTemplateParentPath({
        collection,
        dirPath: '2077',
        template: "{{year | default('x')}}/{{slug}}/index",
        filledPath: '2026/hello/index',
      }),
    ).toBe('2077');
  });

  test('never drops the entry’s own folder', () => {
    expect(trim('2077-07-03-hello', '{{year}}-{{month}}-{{day}}-{{slug}}/index')).toBe(
      '2077-07-03-hello',
    );
    expect(trim('2077', '{{year}}-{{slug}}/index')).toBe('2077');
  });

  test('leaves the folder alone if a filled tag changes the number of folders', () => {
    expect(trim('2077', '{{year}}/{{slug}}/index', { slug: 'a/b' })).toBe('2077');
  });

  test.each([
    [undefined, 'docs/guides', false, 'docs/guides'],
    [undefined, '2077', false, ''],
    [undefined, '2077', true, '2077'],
    [4, 'docs', false, 'docs'],
    [4, 'docs/2077', false, 'docs'],
    // No room for the year folder
    [4, 'docs/guides', false, 'docs'],
    [3, 'docs', false, ''],
    [3, 'docs', true, ''],
    // The year folder left isn’t doubled
    [4, '2077/docs', true, ''],
    // The template alone is too deep
    [2, 'docs', false, ''],
  ])(
    'with the depth %s, starts from “%s” (picked: %s) in “%s”',
    (depth, dirPath, picked, expected) => {
      expect(
        getTemplateParentPath({
          collection: { ...collection, nested: { depth } },
          dirPath,
          template: '{{year}}/{{slug}}/index',
          filledPath: '2077/hello/index',
          picked,
        }),
      ).toBe(expected);
    },
  );
});

describe('addTemplateFolders()', () => {
  /**
   * Move an entry dated 2077-07-03 to the given folder.
   * @param {string} dirPath Picked folder.
   * @param {string} template Template.
   * @param {string} originalDirPath Folder holding the entry’s own folder.
   * @param {string} [filledPath] Filled template.
   * @returns {string} Folder to hold the entry’s own folder.
   */
  const move = (dirPath, template, originalDirPath, filledPath) =>
    addTemplateFolders({
      dirPath,
      template,
      originalDirPath,
      /**
       * Fill the template.
       * @returns {string} Sub path.
       */
      fill: () =>
        filledPath ??
        template
          .replaceAll('{{year}}', '2077')
          .replaceAll('{{month}}', '07')
          .replaceAll('{{slug}}', 'hello')
          .replaceAll('{{fields.category}}', 'updates'),
    });

  test.each([
    ['', '2077', '2077'],
    ['', 'docs/2077', '2077'],
    ['', 'docs', '2077'],
    ['', '', '2077'],
    ['docs', '2077', 'docs'],
    ['2078', '2077', '2078'],
  ])('moves to “%s” from “%s” with a year folder', (dirPath, original, expected) => {
    expect(move(dirPath, '{{year}}/{{slug}}/index', original)).toBe(expected);
  });

  test.each([
    ['', '2077/07', '2077/07'],
    ['2077', '2077/07', '2077/07'],
    ['2078', '2077/07', '2078/07'],
    ['docs', '2077/07', 'docs/2077/07'],
    ['', '2077', '2077/07'],
  ])('moves to “%s” from “%s” with year and month folders', (dirPath, original, expected) => {
    expect(move(dirPath, '{{year}}/{{month}}/{{slug}}/index', original)).toBe(expected);
  });

  test.each([
    ['blog/{{slug}}/index', 'docs', 'blog', 'docs/blog'],
    ['blog/{{slug}}/index', '', 'blog', 'blog'],
    ['blog/{{slug}}/index', 'docs/blog', 'blog', 'docs/blog'],
    ['{{year}}/blog/{{slug}}/index', '2078', '2077/blog', '2078/blog'],
    ['{{year}}/blog/{{slug}}/index', 'docs/2078', '2077/blog', 'docs/2078/blog'],
    ['{{year}}/blog/{{slug}}/index', 'docs/guides', '2077/blog', 'docs/guides/2077/blog'],
    ['y{{year}}/{{slug}}/index', 'docs', 'y2077', 'docs/y2077'],
  ])('puts the fixed text of %s in place in “%s”', (template, dirPath, original, expected) => {
    expect(move(dirPath, template, original)).toBe(expected);
  });

  test('keeps a field folder the entry is in', () => {
    expect(move('', '{{fields.category}}/{{slug}}/index', 'docs/news')).toBe('news');
    expect(move('', '{{fields.category}}/{{slug}}/index', '')).toBe('updates');
  });

  test('doesn’t fill the template if the picked folder has enough folders', () => {
    const fill = vi.fn();
    const args = { originalDirPath: '2077', fill };

    expect(addTemplateFolders({ ...args, dirPath: 'docs', template: '{{year}}/x/index' })).toBe(
      'docs',
    );
    expect(addTemplateFolders({ ...args, dirPath: '', template: '{{slug}}/index' })).toBe('');
    expect(fill).not.toHaveBeenCalled();
  });

  test('keeps the current folders if the template can’t be compared', () => {
    const template = '{{year}}/{{month}}/{{slug}}/index';

    expect(move('2077', template, 'docs', '2077/07/a/b/index')).toBe('2077/docs/07');
  });
});

describe('getDuplicateParentPath()', () => {
  test.each([
    ['{{year}}/{{slug}}/index', '2077/hello', ''],
    ['{{year}}/{{slug}}/index', 'docs/2077/hello', 'docs'],
    // Filed in a year folder picked by hand
    ['{{year}}/{{slug}}/index', '2077/2077/hello', '2077'],
    // Moved out of the template’s folders
    ['{{year}}/{{slug}}/index', 'docs/hello', 'docs'],
    ['{{year}}/{{slug}}/index', '2077/docs/hello', '2077/docs'],
    ['{{year}}/{{month}}/{{slug}}/index', 'docs/2077/07/hello', 'docs'],
    ['{{year}}/{{month}}/{{slug}}/index', '2077/docs/hello', '2077/docs'],
    ['{{fields.category}}/{{slug}}/index', 'docs/news/hello', 'docs'],
    ['{{year}}-{{slug}}/index', 'docs/2077-hello', 'docs'],
    // Less deep than the template
    ['{{year}}/{{month}}/{{slug}}/index', '2077/hello', ''],
    ['{{year}}/{{slug}}/index', '', ''],
    [undefined, 'docs/hello', 'docs'],
    [undefined, 'hello', ''],
  ])('with %s, starts a copy of “%s” from “%s”', (subPath, dirPath, expected) => {
    const collection = {
      name: 'pages',
      folder: 'content/pages',
      fields: [],
      nested: {},
      meta: { path: { index_file: 'index' } },
      _file: { subPath },
    };

    expect(getDuplicateParentPath({ collection, dirPath })).toBe(expected);
  });
});
