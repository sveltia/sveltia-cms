import { describe, expect, test } from 'vitest';

import { getFirstKeyPath, setFirstKeyPath } from './repeated-key-paths';

describe('getFirstKeyPath()', () => {
  test('gives the first occurrence of a repeated field, or of the one it’s in', () => {
    /** @type {any} */
    const collection = { name: 'pages', index_file: { fields: [] } };

    /**
     * Get the key path to report.
     * @param {string | undefined} typedKeyPath Key path of the field.
     * @param {Record<string, any>} [context] More context.
     * @returns {string | undefined} Key path.
     */
    const get = (typedKeyPath, context = {}) =>
      getFirstKeyPath({ collection, typedKeyPath, ...context });

    expect(get('body.*<box>.kids.*<box>')).toBe('body.*<box>.kids.*<box>');

    setFirstKeyPath({ collection }, 'body.*<box>.kids.*<box>', 'body.*<box>');
    setFirstKeyPath({ collection }, 'body.*<box>.kids.*<text>', 'body.*<text>');

    expect(get('body.*<box>.kids.*<text>.sel')).toBe('body.*<text>.sel');
    expect(get('body.*<box>.kids.*<box>.kids.*<text>.sel')).toBe('body.*<text>.sel');
    expect(get('body.*<box>.kids.*<other>.sel')).toBe('body.*<box>.kids.*<other>.sel');
    expect(get('body')).toBe('body');
    expect(get(undefined)).toBeUndefined();
    // The same key path elsewhere is another field
    expect(get('body.*<box>.kids.*<box>', { isIndexFile: true })).toBe('body.*<box>.kids.*<box>');
    expect(get('body.*<box>.kids.*<box>', { collectionFile: { name: 'a' } })).toBe(
      'body.*<box>.kids.*<box>',
    );
    expect(getFirstKeyPath({ componentName: 'x', typedKeyPath: 'a.b' })).toBe('a.b');
  });

  test('takes an index file without its own fields for the collection', () => {
    [true, { name: '_index' }].forEach((indexFile) => {
      /** @type {any} */
      const collection = { name: 'pages', index_file: indexFile };

      setFirstKeyPath({ collection }, 'a.a', 'a');

      expect(getFirstKeyPath({ collection, isIndexFile: true, typedKeyPath: 'a.a.b' })).toBe('a.b');
    });
  });

  test('finds the fields of an index file once they’re moved out of the field groups', () => {
    /** @type {any} */
    const indexFile = { field_groups: [] };
    /** @type {any} */
    const context = { collection: { name: 'pages', index_file: indexFile }, isIndexFile: true };

    setFirstKeyPath(context, 'a.a', 'a');
    delete indexFile.field_groups;
    indexFile.fields = [];

    expect(getFirstKeyPath({ ...context, typedKeyPath: 'a.a.b' })).toBe('a.b');
  });
});
