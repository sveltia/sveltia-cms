import { describe, expect, test } from 'vitest';

import { checkCompanionFiles } from '$lib/services/config/parser/collections/companion-files';

const FIELDS = [{ name: 'note', widget: 'string' }];
const I18N_FIELDS = [{ name: 'note', widget: 'string', i18n: true }];

/**
 * Run the check on an entry collection.
 * @param {object} [options] Collection options to override.
 * @param {object} [siteOptions] Site-level options to add.
 * @returns {string[]} Keys of the reported errors, without the locators and the `config.error.`
 * prefix.
 */
const check = (options = {}, siteOptions = {}) => {
  const collectors = /** @type {any} */ ({
    errors: new Set(),
    warnings: new Set(),
    mediaFields: new Set(),
    relationFields: new Set(),
    formatLocales: new Set(),
  });

  checkCompanionFiles(
    /** @type {any} */ ({
      cmsConfig: { backend: { name: 'github' }, ...siteOptions },
      collection: {
        name: 'application',
        folder: 'content/application',
        path: '{{slug}}/index',
        fields: [{ name: 'title' }],
        companion_files: [{ name: 'validity', path: '{{slug}}/validity', fields: FIELDS }],
        ...options,
      },
    }),
    collectors,
  );

  return [...collectors.errors].map((message) => message.replace(/^.*config\.error\./, ''));
};

/**
 * Run the check with one companion file.
 * @param {object} companion Options of the companion file.
 * @param {object} [options] Collection options to override.
 * @param {object} [siteOptions] Site-level options to add.
 * @returns {string[]} Error keys.
 */
const checkFile = (companion, options = {}, siteOptions = {}) =>
  check(
    {
      companion_files: [{ name: 'v', path: '{{slug}}/v', fields: FIELDS, ...companion }],
      ...options,
    },
    siteOptions,
  );

const I18N = { i18n: { structure: 'multiple_files', locales: ['en', 'fr'] } };

describe('checkCompanionFiles', () => {
  test('accepts a valid configuration', () => {
    expect(check()).toEqual([]);
    expect(check({ companion_files: undefined })).toEqual([]);
    expect(check({ path: undefined })).toEqual([]);
    // An option without a value in YAML
    expect(check({ path: null })).toEqual([]);
    expect(checkFile({ path: '{{slug}}' }, { path: null })).toEqual(['duplicate_companion_path']);
    expect(checkFile({ path: '{{slug}}.validity' })).toEqual([]);
    expect(checkFile({ path: 'data/{{slug}}', extension: 'yaml' })).toEqual([]);
    expect(checkFile({ i18n: true, fields: I18N_FIELDS }, { i18n: true }, I18N)).toEqual([]);
  });

  test('takes the single-file structure where none is configured', () => {
    const siteOptions = { i18n: { locales: ['en', 'fr'] } };

    expect(checkFile({ i18n: true, fields: I18N_FIELDS }, { i18n: true }, siteOptions)).toEqual([]);
  });

  test('leaves the default locale out of the paths if configured', () => {
    const siteOptions = {
      i18n: {
        structure: 'multiple_files',
        locales: ['en', 'fr'],
        omit_default_locale_from_file_path: true,
      },
    };

    expect(checkFile({ i18n: true, fields: I18N_FIELDS }, { i18n: true }, siteOptions)).toEqual([]);
  });

  test('leaves a collection stored in one file to the other check', () => {
    expect(check({ file: 'data.json', nested: {} })).toEqual([]);
  });

  test('accepts companions of a collection without a folder', () => {
    expect(check({ folder: undefined })).toEqual([]);
  });

  test.each([
    [{ nested: { depth: 2 } }, 'companion_files_unsupported_option'],
    [{ meta: { path: {} } }, 'companion_files_unsupported_option'],
    [{ path: '{{year}}/{{slug}}' }, 'invalid_companion_path_tag'],
    [{ path: 'index' }, 'companion_path_slug_required'],
  ])('reports the collection option %o', (options, key) => {
    expect(check(options)).toEqual([key]);
  });

  test.each([
    [{ path: undefined }, 'companion_file_no_path'],
    [{ path: '' }, 'companion_file_no_path'],
    [{ path: '{{slug}}/../x' }, 'invalid_companion_file_path'],
    [{ path: '{{slug}}//x' }, 'invalid_companion_file_path'],
    [{ path: '{{slug}}/x.yaml' }, 'invalid_companion_file_path'],
    [{ path: '{{slug}}/x.data', extension: 'data' }, 'invalid_companion_file_path'],
    [{ path: '{{title}}/x' }, 'invalid_companion_path_tag'],
    [{ path: 'x' }, 'companion_path_slug_required'],
    [{ path: '{{slug}}/index' }, 'duplicate_companion_path'],
    [{ extension: 'yaml', format: 'json' }, 'file_format_mismatch'],
    [{ fields: [] }, 'companion_file_no_fields'],
  ])('reports the companion option %o', (companion, key) => {
    expect(checkFile(companion)).toContain(key);
  });

  test('reports nothing about a path of another type, left to the schema', () => {
    expect(checkFile({ path: 1 })).toEqual([]);
    expect(check({ path: 1 })).toEqual([]);
  });

  test('reports two companion files with the same path', () => {
    const companion = { path: '{{slug}}/x', fields: FIELDS };

    expect(
      check({
        companion_files: [
          { name: 'a', ...companion },
          { name: 'b', ...companion },
        ],
      }),
    ).toEqual(['duplicate_companion_path']);
  });

  test('reports the names', () => {
    const companion = { path: '{{slug}}/x', fields: FIELDS };

    expect(
      check({
        companion_files: [{ ...companion, name: '' }, { ...companion, name: 'a>b' }, null],
      }),
    ).toEqual(['missing_companion_file_name', 'invalid_companion_file_name']);
    expect(
      check({
        companion_files: [
          { ...companion, name: 'a' },
          { ...companion, path: '{{slug}}/y', name: 'a' },
        ],
      }),
    ).toEqual(['duplicate_companion_file_name']);
  });

  test('requires the `i18n` option with a locale folder', () => {
    const options = { folder: '{{locale}}/application', i18n: true };

    expect(checkFile({}, options, I18N)).toEqual(['companion_file_i18n_required']);
    expect(checkFile({ i18n: true, fields: I18N_FIELDS }, options, I18N)).toEqual([]);
  });

  test('tells the files of different locales apart by their paths', () => {
    // With a single file per entry, the `i18n` option doesn’t change the path
    expect(
      checkFile({ path: '{{slug}}/index', i18n: true, fields: I18N_FIELDS }, { i18n: true }, I18N),
    ).toEqual(['duplicate_companion_path']);

    // With multiple files, the main files have the locale in the name, and the companion doesn’t
    expect(checkFile({ path: '{{slug}}/index' }, { i18n: true }, I18N)).toEqual([]);
  });
});

describe('checkCompanionFiles with localized fields', () => {
  test('reports nothing about a localized companion file without fields', () => {
    expect(checkFile({ i18n: true, fields: undefined }, { i18n: true }, I18N)).toContain(
      'companion_file_no_fields',
    );
  });
});
