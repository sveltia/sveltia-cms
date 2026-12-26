import { isObject } from '@sveltia/utils/object';

import { customFieldTypeRegistry } from '$lib/services/api/registries';

/**
 * Get the field types registered with a schema, and their schemas, which tell whether what has been
 * validated against a schema extended with them is still up to date. It’s kept out of the schema
 * directory, as the main bundle needs it without loading the `config-schema` chunk.
 * @returns {any[]} Field type names, each followed by its schema.
 */
export const getCustomFieldSchemaSignature = () =>
  [...customFieldTypeRegistry].flatMap(([name, { schema }]) =>
    isObject(schema) ? [name, schema] : [],
  );
