import { describe, expect, test } from 'vitest';

import {
  getCompanionFiles,
  getCompanionI18nOption,
  getCompanionRawCollection,
  isCompanionCollection,
} from './companion-config';

const FILE = { name: 'validity', path: '/{{slug}}/validity/', fields: [] };

describe('getCompanionFiles()', () => {
  test('gets the usable companion files', () => {
    expect(
      getCompanionFiles({
        folder: 'content',
        companion_files: [FILE, null, { name: '' }, { name: 'a' }, { name: 'b', path: 'x' }],
      }),
    ).toEqual([FILE]);
  });

  test('returns nothing without a folder or a list', () => {
    expect(getCompanionFiles({ companion_files: [FILE] })).toEqual([]);
    expect(getCompanionFiles({ folder: 'content', companion_files: {} })).toEqual([]);
    expect(getCompanionFiles(undefined)).toEqual([]);
  });
});

describe('getCompanionI18nOption()', () => {
  /** @type {[any, any, any][]} */
  const cases = [
    [true, undefined, false],
    [true, false, false],
    [undefined, true, false],
    [true, true, true],
    [{ locales: ['en'] }, true, { locales: ['en'] }],
    [true, { locales: ['fr'] }, { locales: ['fr'] }],
    [
      { structure: 'single_file' },
      { locales: ['fr'] },
      { structure: 'single_file', locales: ['fr'] },
    ],
  ];

  test.each(cases)('combines %o with %o', (parent, option, expected) => {
    expect(getCompanionI18nOption({ i18n: parent }, /** @type {any} */ ({ i18n: option }))).toEqual(
      expected,
    );
  });
});

describe('getCompanionRawCollection()', () => {
  test('takes over the parent’s options, but not those of the main file', () => {
    const collection = getCompanionRawCollection(
      {
        name: 'application',
        label: 'Applications',
        label_singular: 'Application',
        folder: '/content/application/',
        path: '{{slug}}/index',
        format: 'frontmatter',
        preview_path: '{{slug}}',
        readonly: true,
        _fieldGroups: [],
        _file: {},
        fields: [],
        companion_files: [FILE],
      },
      /** @type {any} */ ({ ...FILE, _fieldGroups: ['g'] }),
    );

    expect(collection).toMatchObject({
      name: 'application>validity',
      label: 'Applications',
      label_singular: 'Application',
      folder: 'content/application',
      path: '{{slug}}/validity',
      format: undefined,
      readonly: true,
      _fieldGroups: ['g'],
      _companion: { collectionName: 'application', name: 'validity', label: 'validity' },
    });
    expect(collection).not.toHaveProperty('preview_path');
    expect(collection).not.toHaveProperty('_file');
    expect(collection).not.toHaveProperty('companion_files');
    expect(isCompanionCollection(collection)).toBe(true);
    expect(isCompanionCollection({})).toBe(false);
  });

  test('uses the name as the label of a parent without one', () => {
    const collection = getCompanionRawCollection(
      { name: 'a', folder: 'a' },
      /** @type {any} */ ({ name: 'b', label: 'B', fields: [] }),
    );

    expect(collection.label).toBe('a');
    expect(collection).not.toHaveProperty('label_singular');
    expect(collection._companion.label).toBe('B');
    expect(collection.path).toBe('');
  });
});
