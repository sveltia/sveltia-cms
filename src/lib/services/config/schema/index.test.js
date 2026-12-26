import { describe, expect, test, vi } from 'vitest';

import { prepareSchema } from '$lib/services/config/schema/transform';
import { compileSchema } from '$lib/services/config/schema/validator';

import { validateConfigSchema } from '.';

vi.mock('$lib/services/config/schema/validator', async (importOriginal) => {
  const original = /** @type {typeof import('$lib/services/config/schema/validator')} */ (
    await importOriginal()
  );

  return { ...original, compileSchema: vi.fn(original.compileSchema) };
});
vi.mock('@sveltia/i18n', () => ({
  /**
   * Mock translation function that spells out the message key and the values it was given.
   * @param {string} key Message key.
   * @param {any} [options] Options.
   * @returns {string} Message.
   */
  _: (key, options) =>
    [key, ...Object.entries(options?.values ?? {}).map(([k, v]) => `${k}=${v}`)].join(' '),
  locale: { current: 'en-US' },
}));

/**
 * Adapt a published schema into the pair of variants the validator uses, the way the loader does.
 * @param {Record<string, any>} publishedSchema Schema to adapt.
 * @returns {any} Schemas.
 */
const prepare = (publishedSchema) => ({
  strict: prepareSchema(publishedSchema),
  lenient: prepareSchema(publishedSchema, { allowUnknownProperties: true }),
});

const schemas = prepare({
  type: 'object',
  additionalProperties: false,
  properties: { media_folder: { type: 'string' } },
  required: ['media_folder'],
});

/**
 * Validate the given configuration and collect the messages.
 * @param {any} config Configuration.
 * @param {any} [schemasToUse] Schemas to validate against.
 * @returns {{ errors: string[], warnings: string[] }} Messages, by collector.
 */
const collect = (config, schemasToUse = schemas) => {
  /** @type {any} */
  const collectors = { errors: new Set(), warnings: new Set() };

  validateConfigSchema({ config, schemas: schemasToUse, collectors });

  return { errors: [...collectors.errors], warnings: [...collectors.warnings] };
};

/**
 * Validate the given configuration and collect the errors.
 * @param {any} config Configuration.
 * @param {any} [schemasToUse] Schemas to validate against.
 * @returns {string[]} Errors.
 */
const validate = (config, schemasToUse = schemas) => collect(config, schemasToUse).errors;

describe('config/schema/index', () => {
  describe('validateConfigSchema', () => {
    test('accepts a valid configuration', () => {
      expect(validate({ media_folder: 'static' })).toEqual([]);
    });

    test('accepts unknown options', () => {
      expect(validate({ media_folder: 'static', local_backend: true })).toEqual([]);
    });

    test('reports a violation', () => {
      expect(validate({ media_folder: 42 })).toEqual([
        'config.error.schema_invalid_type option=media_folder ' +
          'type=config.error.schema_value_type.string',
      ]);
    });

    test('skips validation without a schema', () => {
      /** @type {any} */
      const collectors = { errors: new Set(), warnings: new Set() };

      const status = validateConfigSchema({
        config: /** @type {any} */ ({ media_folder: 42 }),
        schemas: undefined,
        collectors,
      });

      expect(status).toBe('failed');
      expect([...collectors.errors]).toEqual([]);
    });

    test('tells that the configuration has been checked, with or without violations', () => {
      const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });
      const config = /** @type {any} */ ({ media_folder: 'static' });

      expect(validateConfigSchema({ config, schemas, collectors })).toBe('checked');
      config.media_folder = 42;
      expect(validateConfigSchema({ config, schemas, collectors })).toBe('checked');
    });

    test('tells that the configuration couldn’t be checked', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });
      const config = /** @type {any} */ ({});

      vi.mocked(compileSchema).mockImplementationOnce(() => {
        throw new Error('Broken schema');
      });

      expect(
        validateConfigSchema({ config, schemas: prepare({ type: 'object' }), collectors }),
      ).toBe('failed');
      expect(warn).toHaveBeenCalledOnce();
      warn.mockRestore();
    });

    test('tells that the schema of a custom field type was left out', async () => {
      const { customFieldTypeRegistry } = await import('$lib/services/api/registries');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const collectors = /** @type {any} */ ({ errors: new Set(), warnings: new Set() });

      customFieldTypeRegistry.set('broken', {
        /**
         * Stand-in control component.
         * @returns {undefined} Nothing.
         */
        control: () => undefined,
        schema: /** @type {any} */ ({ type: 'nope' }),
      });

      const fieldSchemas = prepare({
        type: 'object',
        definitions: { CustomField: { type: 'object' } },
      });

      const config = /** @type {any} */ ({ media_folder: 'static' });

      // The second call takes the validator from the cache
      expect(validateConfigSchema({ config, schemas: fieldSchemas, collectors })).toBe(
        'incomplete',
      );
      expect(validateConfigSchema({ config, schemas: fieldSchemas, collectors })).toBe(
        'incomplete',
      );

      // With a violation as well
      const invalid = /** @type {any} */ ([]);

      expect(validateConfigSchema({ config: invalid, schemas: fieldSchemas, collectors })).toBe(
        'incomplete',
      );

      customFieldTypeRegistry.clear();
      warn.mockRestore();
    });

    test('validates a custom field type against its registered schema', async () => {
      const { customFieldTypeRegistry } = await import('$lib/services/api/registries');

      customFieldTypeRegistry.set('rating', {
        /**
         * Stand-in control component.
         * @returns {undefined} Nothing.
         */
        control: () => undefined,
        schema: { properties: { max: { type: 'integer' } } },
      });

      const fieldSchemas = prepare({
        type: 'object',
        properties: { custom: { $ref: '#/definitions/CustomField' } },
        definitions: {
          CustomField: {
            type: 'object',
            additionalProperties: false,
            properties: { name: { type: 'string' }, widget: { type: 'string' } },
          },
        },
      });

      expect(validate({ custom: { name: 'a', widget: 'rating', max: 5 } }, fieldSchemas)).toEqual(
        [],
      );

      expect(
        validate({ custom: { name: 'a', widget: 'rating', max: 'five' } }, fieldSchemas),
      ).toEqual([
        'config.error.schema_invalid_type option=custom.max ' +
          'type=config.error.schema_value_type.integer',
      ]);

      // Another field type is unaffected by the registration
      expect(
        validate({ custom: { name: 'a', widget: 'other', max: 'five' } }, fieldSchemas),
      ).toEqual([]);

      customFieldTypeRegistry.clear();
    });

    test('compiles a schema once, and again once a field type is registered', async () => {
      const { customFieldTypeRegistry } = await import('$lib/services/api/registries');
      const cachedSchemas = prepare({ type: 'object', properties: { a: { type: 'string' } } });

      /**
       * Count the compilations of the strict schema.
       * @returns {number} Count.
       */
      const countCompilations = () =>
        vi.mocked(compileSchema).mock.calls.filter(([schema]) => schema === cachedSchemas.strict)
          .length;

      /**
       * Register a field type with a schema.
       * @param {string} name Field type name.
       * @param {any} schema Field schema.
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

      expect(validate({ a: 'x' }, cachedSchemas)).toEqual([]);
      expect(validate({ a: 1 }, cachedSchemas)).toHaveLength(1);
      expect(countCompilations()).toBe(1);

      // The schema has no `CustomField` definition, so it’s used as it is, but compiled again
      register('rating', { properties: { max: { type: 'integer' } } });
      validate({ a: 'x' }, cachedSchemas);
      expect(countCompilations()).toBe(2);

      // Same count of field types, another schema
      register('rating', { properties: { max: { type: 'number' } } });
      validate({ a: 'x' }, cachedSchemas);
      expect(countCompilations()).toBe(3);

      // A field type without a schema changes nothing
      register('plain', undefined);
      validate({ a: 'x' }, cachedSchemas);
      expect(countCompilations()).toBe(3);

      customFieldTypeRegistry.clear();
    });

    test('accepts a regular expression object where a pattern is expected', () => {
      const patternSchemas = prepare({
        type: 'object',
        properties: {
          fields: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                pattern: {
                  type: 'array',
                  items: [
                    { anyOf: [{ type: 'string' }, { type: 'string', format: 'regex' }] },
                    { type: 'string' },
                  ],
                },
              },
            },
          },
        },
      });

      // A configuration file can only hold a pattern as a string
      expect(
        validate({ fields: [{ pattern: ['^\\d{4}$', 'Four digits'] }] }, patternSchemas),
      ).toEqual([]);

      // While the JS API also accepts a `RegExp` object
      expect(
        validate({ fields: [{ pattern: [/^\d{4}$/, 'Four digits'] }] }, patternSchemas),
      ).toEqual([]);

      // Anything else is still a violation
      expect(validate({ fields: [{ pattern: [42, 'Four digits'] }] }, patternSchemas)).toEqual([
        'config.error.schema_invalid_type option=fields[0].pattern[0] ' +
          'type=config.error.schema_value_type.string',
      ]);
    });

    describe('a union of a primitive and an object', () => {
      // Modelled on the collection `index_file` option, which is a boolean or a set of options.
      // Such a union can’t be reduced to a single branch, so every branch is validated and an
      // unknown property in the object one used to leave the primitive branch as the only match.
      const unionSchemas = prepare({
        type: 'object',
        additionalProperties: false,
        properties: { index_file: { anyOf: [{ type: 'boolean' }, { $ref: '#/definitions/I' }] } },
        definitions: {
          I: {
            type: 'object',
            additionalProperties: false,
            properties: {
              name: { type: 'string' },
              editor: {
                type: 'object',
                additionalProperties: false,
                properties: { preview: { type: 'boolean' } },
              },
              fields: {
                type: 'array',
                items: {
                  type: 'object',
                  additionalProperties: false,
                  properties: { name: { type: 'string' }, widget: { type: 'string' } },
                },
              },
            },
          },
        },
      });

      test('accepts the object branch', () => {
        expect(
          collect({ index_file: { name: '_index', fields: [{ name: 'title' }] } }, unionSchemas),
        ).toEqual({ errors: [], warnings: [] });
      });

      test('warns about an unknown option instead of rejecting the branch', () => {
        expect(collect({ index_file: { name: '_index', i18n: true } }, unionSchemas)).toEqual({
          errors: [],
          warnings: ['config.warning.schema_unknown_option option=index_file.i18n'],
        });
      });

      test('warns about an unknown option nested in the branch', () => {
        expect(collect({ index_file: { editor: { previewz: false } } }, unionSchemas)).toEqual({
          errors: [],
          warnings: ['config.warning.schema_unknown_option option=index_file.editor.previewz'],
        });
      });

      test('warns about an unknown option of an item within the branch', () => {
        expect(
          collect({ index_file: { fields: [{ name: 'title', bogus: 1 }] } }, unionSchemas),
        ).toEqual({
          errors: [],
          warnings: ['config.warning.schema_unknown_option option=index_file.fields[0].bogus'],
        });
      });

      test('still reports a violation within the branch', () => {
        expect(collect({ index_file: { name: 42 } }, unionSchemas)).toEqual({
          errors: [
            'config.error.schema_invalid_type option=index_file.name ' +
              'type=config.error.schema_value_type.string',
          ],
          warnings: [],
        });
      });

      test('reports a violation and an unknown option together', () => {
        expect(collect({ index_file: { name: 42, i18n: true } }, unionSchemas)).toEqual({
          errors: [
            'config.error.schema_invalid_type option=index_file.name ' +
              'type=config.error.schema_value_type.string',
          ],
          warnings: ['config.warning.schema_unknown_option option=index_file.i18n'],
        });
      });

      test('still reports a value that matches no branch', () => {
        expect(collect({ index_file: '_index' }, unionSchemas)).toEqual({
          errors: [
            'config.error.schema_invalid_type option=index_file ' +
              'type=config.error.schema_value_type.boolean or config.error.schema_value_type.object',
          ],
          warnings: [],
        });
      });
    });

    describe('a union of collections requiring one of two options', () => {
      // Like the real schema, where an entry collection or a collection file requires `fields` or
      // `field_groups`. The rule is wrapped in `allOf`, so the entry collection isn’t taken for a
      // union of its own, and is still told apart from the file collection, which requires `files`
      const collectionSchemas = prepare({
        type: 'object',
        properties: {
          collections: {
            type: 'array',
            items: { anyOf: [{ $ref: '#/definitions/E' }, { $ref: '#/definitions/F' }] },
          },
        },
        definitions: {
          E: {
            type: 'object',
            additionalProperties: false,
            properties: {
              name: { type: 'string' },
              folder: { type: 'string' },
              fields: { type: 'array' },
              field_groups: { type: 'array' },
            },
            required: ['name'],
            allOf: [{ anyOf: [{ required: ['fields'] }, { required: ['field_groups'] }] }],
          },
          F: {
            type: 'object',
            additionalProperties: false,
            properties: { name: { type: 'string' }, files: { type: 'array' } },
            required: ['name', 'files'],
          },
        },
      });

      test('accepts either option', () => {
        expect(
          collect(
            {
              collections: [
                { name: 'posts', folder: 'posts', fields: [] },
                { name: 'news', folder: 'news', field_groups: [] },
                { name: 'pages', files: [] },
              ],
            },
            collectionSchemas,
          ),
        ).toEqual({ errors: [], warnings: [] });
      });

      test('reports the lack of both options as one message', () => {
        expect(
          collect({ collections: [{ name: 'posts', folder: 'posts' }] }, collectionSchemas),
        ).toEqual({
          errors: [
            'config.error_locator.collection collection=posts: ' +
              'config.error.schema_missing_one_of options=`fields` or `field_groups`',
          ],
          warnings: [],
        });
      });
    });

    describe('with the public part of a configuration', () => {
      // Like the real schema, which requires one of `collections` and `singletons`
      const contentSchemas = prepare({
        type: 'object',
        additionalProperties: false,
        properties: {
          backend: { type: 'object' },
          collections: { type: 'array' },
          singletons: { type: 'array' },
          collection_groups: { type: 'array' },
        },
        required: ['backend'],
        anyOf: [
          { required: ['collections'] },
          { required: ['singletons'] },
          { required: ['collection_groups'] },
        ],
      });

      /**
       * Validate the given configuration as the public part of one, and collect the messages.
       * @param {any} config Configuration.
       * @returns {{ errors: string[], warnings: string[] }} Messages, by collector.
       */
      const collectPartial = (config) => {
        /** @type {any} */
        const collectors = { errors: new Set(), warnings: new Set() };

        validateConfigSchema({ config, schemas: contentSchemas, collectors, partial: true });

        return { errors: [...collectors.errors], warnings: [...collectors.warnings] };
      };

      test('requires the collections or singletons of a whole configuration', () => {
        expect(validate({ backend: {} }, contentSchemas)).not.toEqual([]);
      });

      test('accepts collection groups alone in a whole configuration', () => {
        expect(validate({ backend: {}, collection_groups: [] }, contentSchemas)).toEqual([]);
      });

      test('doesn’t require the collections or singletons', () => {
        expect(collectPartial({ backend: {} })).toEqual({ errors: [], warnings: [] });
      });

      test('still requires the backend', () => {
        expect(collectPartial({}).errors).toEqual([
          'config.error.schema_missing_option option=backend',
        ]);
      });

      test('still reports the other violations, and unknown options', () => {
        expect(collectPartial({ backend: 1, local_backend: true })).toEqual({
          errors: [
            'config.error.schema_invalid_type option=backend ' +
              'type=config.error.schema_value_type.object',
          ],
          warnings: ['config.warning.schema_unknown_option option=local_backend'],
        });
      });
    });

    test('skips validation when the schema cannot be used', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);

      // A reference that goes nowhere is rejected by the validator
      expect(validate({}, prepare({ $ref: '#/definitions/Missing' }))).toEqual([]);
      expect(warn).toHaveBeenCalled();

      warn.mockRestore();
    });
  });
});
