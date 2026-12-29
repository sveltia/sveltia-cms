import { afterEach, describe, expect, test } from 'vitest';

import { customFieldTypeRegistry } from '$lib/services/api/registries';

import { getCustomFieldSchemaSignature } from './custom-field-signature';

/**
 * Register a field type with the given schema.
 * @param {string} name Field type name.
 * @param {any} [schema] Field schema.
 */
const register = (name, schema) => {
  customFieldTypeRegistry.set(name, {
    /**
     * Stand-in control component.
     * @returns {undefined} Nothing.
     */
    control: () => undefined,
    schema,
  });
};

describe('getCustomFieldSchemaSignature()', () => {
  afterEach(() => {
    customFieldTypeRegistry.clear();
  });

  test('lists the field types registered with a schema, each followed by its schema', () => {
    const schema = { properties: { max: { type: 'integer' } } };

    register('plain');
    register('rating', schema);

    expect(getCustomFieldSchemaSignature()).toEqual(['rating', schema]);
    expect(getCustomFieldSchemaSignature()[1]).toBe(schema);
  });
});
