// @vitest-environment happy-dom
/**
 * The errors of the `companion_files` option as the configuration editor shows them, checked with
 * the real parser. They name the collection and the companion file by their labels.
 */
import { beforeAll, describe, expect, test, vi } from 'vitest';

import { validateConfig } from './validate';

// Show the values of the messages along with their keys, so the locations can be checked
vi.mock('@sveltia/i18n', async (importOriginal) => ({
  ...(await importOriginal()),
  /**
   * Make a message of its key and values.
   * @param {string} key Message key.
   * @param {{ values?: Record<string, string> }} [options] Options.
   * @returns {string} Message.
   */
  _: (key, { values = {} } = {}) => [key, ...Object.values(values)].join(' '),
}));

/**
 * Build a configuration with companion files.
 * @param {Record<string, any>[]} companions Companion files.
 * @param {Record<string, any>} [options] Other options of the collection.
 * @returns {Record<string, any>} Configuration.
 */
const build = (companions, options = {}) => ({
  backend: { name: 'test-repo' },
  media_folder: 'static/uploads',
  collections: [
    {
      name: 'application',
      label: 'Application',
      folder: 'content/application',
      path: '{{slug}}/index',
      fields: [{ name: 'title' }],
      companion_files: companions,
      ...options,
    },
  ],
});

describe('validateConfig() with companion files', () => {
  beforeAll(() => {
    // The configuration loader requires a secure context, which happy-dom doesn’t report
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
  });

  test('accepts companion files with fields or field groups, without changing the config', async () => {
    const config = build([
      { name: 'validity', path: '{{slug}}/validity', fields: [{ name: 'note' }] },
      {
        name: 'details',
        path: '{{slug}}/details',
        field_groups: [{ name: 'main', fields: [{ name: 'note' }] }],
      },
    ]);

    const copy = structuredClone(config);
    const { errors } = await validateConfig(config);

    expect(errors).toEqual([]);
    expect(config).toEqual(copy);
  });

  test('locates an error in a companion file without the internal name', async () => {
    const { errors } = await validateConfig(
      build([
        {
          name: 'validity',
          label: 'Validity',
          path: '{{slug}}/validity',
          fields: [{ name: 'related', widget: 'relation', collection: 'nope' }],
        },
        { name: 'other', path: 'other', fields: [{ name: 'note' }] },
      ]),
    );

    expect(errors).toEqual([
      'config.error_locator.collection Application, config.error_locator.file Validity, ' +
        'config.error_locator.field related: config.error.relation_field_invalid_collection nope',
      'config.error_locator.collection Application, config.error_locator.file other: ' +
        'config.error.companion_path_slug_required other',
    ]);
  });

  test('reports the options companion files can’t be used with', async () => {
    const { errors } = await validateConfig(
      build([{ name: 'validity', path: '{{slug}}/validity', fields: [{ name: 'note' }] }], {
        nested: { depth: 2 },
      }),
    );

    expect(errors.some((error) => error.includes('companion_files'))).toBe(true);
  });
});
