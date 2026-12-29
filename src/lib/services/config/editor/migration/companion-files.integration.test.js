// @vitest-environment happy-dom
/**
 * Renaming, removing and filling the values of a companion file’s fields updates the companion
 * files, never the main file, even for a field of the same name.
 */
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createFileList } from '$lib/services/backends/process';
import { cmsConfigErrors } from '$lib/services/config';
import { cloneConfig } from '$lib/services/config/editor/session';
import { _resetEntriesByCollectionCache } from '$lib/services/contents/collection/entries';
import { prepareEntries } from '$lib/services/contents/file/process';
import { initTestConfig, setEntries } from '$lib/test/config';

import { getContentChanges } from './changes';
import { markOrigins } from './origins';
import { planMigration } from './plan';
import { updateFieldReferences } from './references';

const COLLECTION = {
  name: 'application',
  label: 'Application',
  folder: 'content/application',
  path: '{{slug}}/index',
  summary: '{{title}}',
  fields: [
    { name: 'title', widget: 'string' },
    { name: 'note', widget: 'string', required: false },
  ],
  companion_files: [
    {
      name: 'validity',
      label: 'Validity',
      path: '{{slug}}/validity',
      extension: 'yaml',
      fields: [
        {
          name: 'title',
          widget: 'string',
          required: false,
          condition: { field: 'note', empty: false },
        },
        { name: 'note', widget: 'string', required: false },
      ],
    },
  ],
};

const FILES = vi.hoisted(() => ({
  'content/application/alpha/index.md': '---\ntitle: Alpha\nnote: main\n---\n',
  'content/application/alpha/validity.yaml': 'title: Alpha validity\nnote: companion\n',
}));

vi.mock('$lib/services/contents/resave', async (importOriginal) => ({
  ...(await importOriginal()),
  /**
   * Read a file from the fixtures.
   * @param {keyof typeof FILES} path File path.
   * @returns {Promise<string>} Text.
   */
  readFileText: async (path) => FILES[path],
}));

/**
 * Edit the configuration and plan the update of the content.
 * @param {(config: any) => void} edit Edit.
 * @returns {Promise<any>} Result.
 */
const plan = async (edit) => {
  const original = markOrigins({ collections: [cloneConfig(COLLECTION)] });
  const edited = cloneConfig(original);

  edit(edited.collections[0]);

  const { config, references } = updateFieldReferences({ original, config: edited });
  const changes = getContentChanges({ original, config });
  const result = await planMigration(changes);

  return {
    references,
    ...result,
    fieldChanges: changes,
    files: Object.fromEntries(result.changes.map(({ path, data }) => [path, data])),
  };
};

describe('migrating companion files', () => {
  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig({ collections: [/** @type {any} */ (cloneConfig(COLLECTION))] });
    expect(cmsConfigErrors.current).toEqual([]);

    const { entryFiles } = createFileList(
      Object.entries(FILES).map(([path, text]) => ({
        path,
        name: /** @type {string} */ (path.split('/').pop()),
        sha: path,
        size: text.length,
      })),
    );

    const { entries } = await prepareEntries(
      entryFiles.map((file) => ({
        ...file,
        text: FILES[/** @type {keyof typeof FILES} */ (file.path)],
      })),
    );

    setEntries(entries);
    _resetEntriesByCollectionCache();
  });

  test('renames a field in the companion file alone, along with what refers to it', async () => {
    const { files, references, collections } = await plan((collection) => {
      collection.companion_files[0].fields[1].name = 'remark';
    });

    expect(files).toEqual({
      'content/application/alpha/validity.yaml': 'title: Alpha validity\nremark: companion\n',
    });
    expect(references).toEqual([
      {
        option: 'collections.application.companion_files.validity.fields.title.condition.field',
        from: 'note',
        to: 'remark',
      },
    ]);
    // Counted as the parent collection, without the internal name
    expect(collections).toEqual([{ name: 'application', label: 'Application', count: 1 }]);
  });

  test('renames a field in the main file alone', async () => {
    const { files, references } = await plan((collection) => {
      collection.fields[0].name = 'heading';
    });

    expect(Object.keys(files)).toEqual(['content/application/alpha/index.md']);
    expect(files['content/application/alpha/index.md']).toContain('heading: Alpha');
    expect(references).toEqual([
      { option: 'collections.application.summary', from: '{{title}}', to: '{{heading}}' },
      { option: 'collections.application.identifier_field', from: 'title', to: 'heading' },
    ]);
  });

  test('removes the values of a companion field, and fills in a new one', async () => {
    const { files, fieldChanges } = await plan((collection) => {
      const [companion] = collection.companion_files;

      companion.fields.splice(1, 1);
      companion.fields.push({ name: 'status', widget: 'string', default: 'active' });
    });

    expect(fieldChanges.map((/** @type {any} */ { type }) => type)).toEqual(['remove', 'fill']);
    expect(files).toEqual({
      'content/application/alpha/validity.yaml': 'title: Alpha validity\nstatus: active\n',
    });
  });

  test('follows a companion file that is renamed along with its field', async () => {
    const { files } = await plan((collection) => {
      const [companion] = collection.companion_files;

      companion.name = 'validation';
      companion.fields[1].name = 'remark';
    });

    expect(Object.keys(files)).toEqual(['content/application/alpha/validity.yaml']);
  });
});
