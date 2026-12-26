import { describe, expect, test, vi } from 'vitest';

/**
 * @import { SchemaValidationError } from '$lib/types/private';
 */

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

const { locateError, reportSchemaErrors } = await import('./errors');

const config = /** @type {any} */ ({
  backend: { name: 'github', repo: 'o/r' },
  collections: [
    {
      name: 'blog',
      label: 'Blog',
      folder: 'content',
      view_filters: [{ label: 'Drafts', field: 'draft', pattern: true }],
      fields: [
        { name: 'title', widget: 'string' },
        { name: 'meta', widget: 'object', fields: [{ name: 'desc', widget: 'text' }] },
        { name: 'tags', widget: 'list', field: { name: 'tag', widget: 'string' } },
        {
          name: 'blocks',
          widget: 'list',
          types: [{ name: 'quote', widget: 'object', fields: [{ name: 'text', widget: 'text' }] }],
        },
        {
          name: 'box',
          widget: 'object',
          types: [{ name: 'wide', fields: [{ name: 'span', widget: 'number' }] }],
        },
      ],
    },
    { name: 'pages', label: 'Pages', files: [{ name: 'about', label: 'About', file: 'a.md' }] },
  ],
  singletons: [{ name: 'home', label: 'Home', file: 'h.md' }],
});

/**
 * Collect the messages the given errors produce.
 * @param {Partial<SchemaValidationError>[]} errors Validation errors.
 * @returns {{ errors: string[], warnings: string[] }} Messages, by collector.
 */
const collect = (errors) => {
  /** @type {any} */
  const collectors = { errors: new Set(), warnings: new Set() };

  reportSchemaErrors({ config, errors: /** @type {any} */ (errors), collectors });

  return { errors: [...collectors.errors], warnings: [...collectors.warnings] };
};

/**
 * Collect the error messages the given errors produce.
 * @param {Partial<SchemaValidationError>[]} errors Validation errors.
 * @returns {string[]} Messages.
 */
const report = (errors) => collect(errors).errors;

describe('config/schema/errors', () => {
  describe('locateError', () => {
    test('locates a top-level option', () => {
      expect(locateError(config, '/backend/name')).toEqual({
        context: {},
        option: ['backend', 'name'],
      });
    });

    test('locates a collection option', () => {
      const { context, option } = locateError(config, '/collections/0/create');

      expect(context.collection).toBe(config.collections[0]);
      expect(option).toEqual(['create']);
    });

    test('locates an option inside a collection’s array of objects', () => {
      const { context, option } = locateError(config, '/collections/0/view_filters/0/pattern');

      expect(context.collection).toBe(config.collections[0]);
      expect(option).toEqual(['view_filters', '0', 'pattern']);
    });

    test('locates a collection file', () => {
      const { context, option } = locateError(config, '/collections/1/files/0/file');

      expect(context.collection).toBe(config.collections[1]);
      expect(context.collectionFile).toBe(config.collections[1].files[0]);
      expect(option).toEqual(['file']);
    });

    test('locates a singleton', () => {
      const { context, option } = locateError(config, '/singletons/0/fields');

      expect(context.collection).toBeUndefined();
      expect(context.collectionFile).toBe(config.singletons[0]);
      expect(option).toEqual(['fields']);
    });

    test('locates a collection, file or field in a collection group', () => {
      const groups = /** @type {any} */ ({
        collection_groups: [
          {
            name: 'about',
            collections: [{ name: 'team', files: [{ name: 'lead', fields: [{ name: 'title' }] }] }],
            singletons: [{ name: 'site' }],
          },
        ],
      });

      const [collection] = groups.collection_groups[0].collections;
      const [singleton] = groups.collection_groups[0].singletons;
      const path = '/collection_groups/0/collections/0/files/0/fields/0/widget';
      const result = locateError(groups, path);

      expect(result.context.collection).toBe(collection);
      expect(result.context.collectionFile).toBe(collection.files[0]);
      expect(result.context.typedKeyPath).toBe('title');
      expect(result.option).toEqual(['widget']);

      const found = locateError(groups, '/collection_groups/0/singletons/0/file');

      expect(found.context.collection).toBeUndefined();
      expect(found.context.collectionFile).toBe(singleton);
      expect(found.option).toEqual(['file']);
    });

    test.each([
      '/collection_groups/0/label',
      '/collection_groups/0/collections',
      '/collection_groups/0/collections/5',
      '/collection_groups/0/other/0',
    ])('names the whole option path of a group problem at %s', (path) => {
      const groups = /** @type {any} */ ({
        collection_groups: [{ name: 'about', label: 1, collections: [], other: [{}] }],
      });

      expect(locateError(groups, path)).toEqual({
        context: {},
        option: path.split('/').slice(1),
      });
    });

    test('locates a field', () => {
      const { context, option } = locateError(config, '/collections/0/fields/0/widget');

      expect(context.typedKeyPath).toBe('title');
      expect(option).toEqual(['widget']);
    });

    test('locates an item without a name by its position', () => {
      const nameless = /** @type {any} */ ({
        collections: [
          {
            name: 'posts',
            fields: [
              { include: 'seo', label: 'SEO' },
              { name: 'cta', widget: 'object', fields: [{ include: 'link', label: 'Link' }] },
              { name: 'blocks', widget: 'list', types: [{ include: 'blocks', label: 'Blocks' }] },
              { name: 'rows', widget: 'list', field: { include: 'link' } },
            ],
          },
        ],
      });

      /**
       * Locate an error.
       * @param {string} path JSON pointer, relative to the fields.
       * @returns {[string | undefined, string[]]} Key path and option.
       */
      const locate = (path) => {
        const { context, option } = locateError(nameless, `/collections/0/fields/${path}`);

        return [context.typedKeyPath, option];
      };

      expect(locate('0/label')).toEqual([undefined, ['fields', '0', 'label']]);
      expect(locate('1/fields/0/label')).toEqual(['cta', ['fields', '0', 'label']]);
      expect(locate('2/types/0/label')).toEqual(['blocks', ['types', '0', 'label']]);
      expect(locate('3/field/include')).toEqual(['rows', ['field', 'include']]);
    });

    test('locates a sub-field of an Object field', () => {
      expect(locateError(config, '/collections/0/fields/1/fields/0/widget').context.typedKeyPath) //
        .toBe('meta.desc');
    });

    test('locates the single sub-field of a List field', () => {
      expect(locateError(config, '/collections/0/fields/2/field/widget').context.typedKeyPath) //
        .toBe('tags.*.tag');
    });

    test('locates a variable type of a List field', () => {
      expect(
        locateError(config, '/collections/0/fields/3/types/0/fields/0/label').context.typedKeyPath,
      ).toBe('blocks.*<quote>.text');
    });

    test('locates a variable type of an Object field', () => {
      expect(
        locateError(config, '/collections/0/fields/4/types/0/fields/0/label').context.typedKeyPath,
      ).toBe('box<wide>.span');
    });

    test('treats an index that isn’t an object as part of the option path', () => {
      expect(locateError(config, '/collections/0/sortable_fields/0').option) //
        .toEqual(['sortable_fields', '0']);
    });

    test('treats files outside a collection as part of the option path', () => {
      expect(locateError(config, '/files/0/name').option).toEqual(['files', '0', 'name']);
    });

    test('decodes escaped pointer segments', () => {
      expect(locateError(config, '/output/a~1b/c~0d').option).toEqual(['output', 'a/b', 'c~d']);
    });

    test('locates the root', () => {
      expect(locateError(config, '')).toEqual({ context: {}, option: [] });
    });
  });

  describe('reportSchemaErrors', () => {
    test('leaves a mistake in a condition to the parser, which reports it better', () => {
      const conditional = {
        singletons: [
          {
            name: 'home',
            file: 'h.md',
            fields: [
              { name: 'a', condition: [] },
              { name: 'b', condition: 'x' },
            ],
          },
        ],
      };

      /** @type {any} */
      const collectors = { errors: new Set(), warnings: new Set() };

      reportSchemaErrors({
        config: /** @type {any} */ (conditional),
        errors: /** @type {any} */ ([
          {
            instancePath: '/singletons/0/fields/0/condition',
            keyword: 'type',
            params: { type: 'object' },
          },
          {
            instancePath: '/singletons/0/fields/1/condition',
            keyword: 'type',
            params: { type: 'object' },
          },
        ]),
        collectors,
      });

      expect(collectors.errors.size).toBe(1);
      expect([...collectors.errors][0]).toContain('b');
    });

    test('only takes a `condition` segment for the option where a field has it', () => {
      /**
       * Collect the messages for a single violation.
       * @param {any} raw Raw configuration.
       * @param {string} instancePath JSON pointer of the violation.
       * @returns {number} Number of errors.
       */
      const count = (raw, instancePath) => {
        /** @type {any} */
        const collectors = { errors: new Set(), warnings: new Set() };

        reportSchemaErrors({
          config: raw,
          errors: /** @type {any} */ ([
            { instancePath, keyword: 'type', params: { type: 'boolean' } },
          ]),
          collectors,
        });

        return collectors.errors.size;
      };

      // Names that just happen to be `condition`
      const fieldset = [{ name: 'x', widget: 'string', required: 'yes' }];
      const keyValue = { collections: [{ fields: [{ default: { condition: [] } }] }] };

      expect(count({ fieldsets: { condition: fieldset } }, '/fieldsets/condition/0/required')).toBe(
        1,
      );
      expect(count(keyValue, '/collections/0/fields/0/default/condition')).toBe(1);

      // Conditions of fields, which the parser reports
      const field = { condition: [] };

      expect(count({ fieldsets: { x: [field] } }, '/fieldsets/x/0/condition')).toBe(0);
      expect(count({ fieldsets: { condition: [field] } }, '/fieldsets/condition/0/condition')).toBe(
        0,
      );
      expect(
        count(
          { collections: [{ fields: [{ field }] }] },
          '/collections/0/fields/0/field/condition',
        ),
      ).toBe(0);
      expect(
        count(
          { collections: [{ fields: [{ types: [{ fields: [field] }] }] }] },
          '/collections/0/fields/0/types/0/fields/0/condition/0',
        ),
      ).toBe(0);
    });

    test('warns about an option the schema doesn’t describe', () => {
      const { errors, warnings } = collect([
        {
          instancePath: '/collections/0/filter',
          keyword: 'additionalProperties',
          params: { additionalProperty: 'Regulation' },
        },
      ]);

      // Ignoring an unknown option is safe, so it must not keep anyone out of the CMS
      expect(errors).toEqual([]);
      expect(warnings).toEqual([
        'config.error_locator.collection collection=Blog: ' +
          'config.warning.schema_unknown_option option=filter.Regulation',
      ]);
    });

    test('warns about an unknown option of a field', () => {
      expect(
        collect([
          {
            instancePath: '/collections/0/fields/1/fields/0',
            keyword: 'additionalProperties',
            params: { additionalProperty: 'bogus' },
          },
        ]).warnings,
      ).toEqual([
        'config.error_locator.collection collection=Blog, ' +
          'config.error_locator.field field=meta.desc: ' +
          'config.warning.schema_unknown_option option=bogus',
      ]);
    });

    test('leaves out an option removed in Sveltia CMS 5.0', () => {
      expect(
        collect([
          {
            instancePath: '/collections/0',
            keyword: 'additionalProperties',
            params: { additionalProperty: 'yaml_quote' },
          },
          {
            instancePath: '/backend',
            keyword: 'additionalProperties',
            params: { additionalProperty: 'automatic_deployments' },
          },
        ]),
      ).toEqual({ errors: [], warnings: [] });
    });

    test('keeps a removed option found where the parser doesn’t report it', () => {
      expect(
        collect([
          {
            instancePath: '',
            keyword: 'additionalProperties',
            params: { additionalProperty: 'automatic_deployments' },
          },
        ]).warnings,
      ).toEqual(['config.warning.schema_unknown_option option=automatic_deployments']);
    });

    test('keeps an unknown option when the object has another problem deeper inside', () => {
      const { errors, warnings } = collect([
        {
          instancePath: '/collections/0/filter',
          keyword: 'additionalProperties',
          params: { additionalProperty: 'Regulation' },
        },
        {
          instancePath: '/collections/0/filter/field',
          keyword: 'type',
          params: { type: 'string' },
        },
      ]);

      expect(warnings).toEqual([
        'config.error_locator.collection collection=Blog: ' +
          'config.warning.schema_unknown_option option=filter.Regulation',
      ]);

      expect(errors).toEqual([
        'config.error_locator.collection collection=Blog: ' +
          'config.error.schema_invalid_type option=filter.field ' +
          'type=config.error.schema_value_type.string',
      ]);
    });

    test('describes a wrong value type', () => {
      expect(
        report([
          { instancePath: '/collections/0/create', keyword: 'type', params: { type: 'boolean' } },
        ]),
      ).toEqual([
        'config.error_locator.collection collection=Blog: ' +
          'config.error.schema_invalid_type option=create ' +
          'type=config.error.schema_value_type.boolean',
      ]);
    });

    test('names the fieldset an error is in, even if its name is a number', () => {
      expect(
        report([
          {
            instancePath: '/fieldsets/seo/0/label',
            keyword: 'type',
            params: { type: 'string' },
          },
          {
            instancePath: '/fieldsets/2024/0/label',
            keyword: 'type',
            params: { type: 'string' },
          },
        ]),
      ).toEqual([
        'config.error.schema_invalid_type option=fieldsets.seo[0].label ' +
          'type=config.error.schema_value_type.string',
        'config.error.schema_invalid_type option=fieldsets.2024[0].label ' +
          'type=config.error.schema_value_type.string',
      ]);
    });

    test('describes the types of a value that may take several', () => {
      expect(
        report([
          { instancePath: '/x', keyword: 'type', params: { type: 'boolean' } },
          { instancePath: '/x', keyword: 'type', params: { type: 'array' } },
        ]),
      ).toEqual([
        'config.error.schema_invalid_type option=x ' +
          'type=config.error.schema_value_type.boolean or config.error.schema_value_type.array',
      ]);
    });

    test('describes a type the schema names in an unexpected way', () => {
      expect(report([{ instancePath: '/x', keyword: 'type', params: { type: ['string'] } }])) //
        .toEqual(['config.error.schema_invalid_value option=x']);
    });

    test('describes an unaccepted value', () => {
      expect(
        report([
          {
            instancePath: '/publish_mode',
            keyword: 'enum',
            params: { allowedValues: ['', 'simple'] },
          },
        ]),
      ).toEqual(['config.error.schema_invalid_enum option=publish_mode values=`""` or `simple`']);
    });

    test('describes a value pinned to a constant', () => {
      expect(report([{ instancePath: '/x', keyword: 'const', params: { allowedValue: 'github' } }])) //
        .toEqual(['config.error.schema_invalid_const option=x value=github']);
    });

    test('describes a value pinned to an empty string', () => {
      expect(report([{ instancePath: '/x', keyword: 'const', params: { allowedValue: '' } }])) //
        .toEqual(['config.error.schema_invalid_empty_value option=x']);
    });

    test('describes an array of the wrong length', () => {
      expect(report([{ instancePath: '/x', keyword: 'minItems', params: { limit: 2 } }])) //
        .toEqual(['config.error.schema_invalid_item_count option=x count=2']);
      expect(report([{ instancePath: '/x', keyword: 'maxItems', params: { limit: 2 } }])) //
        .toEqual(['config.error.schema_invalid_item_count option=x count=2']);
    });

    test('describes a constraint it has no wording for', () => {
      expect(report([{ instancePath: '/x', keyword: 'minLength', params: { limit: 1 } }])) //
        .toEqual(['config.error.schema_invalid_value option=x']);
    });

    test('describes a missing option', () => {
      expect(
        report([
          {
            instancePath: '/collections/1/files/0',
            keyword: 'required',
            params: { missingProperty: 'fields' },
          },
        ]),
      ).toEqual([
        'config.error_locator.collection collection=Pages, config.error_locator.file file=About: ' +
          'config.error.schema_missing_option option=fields',
      ]);
    });

    test('merges the options a union offers into a single message', () => {
      expect(
        report([
          { instancePath: '', keyword: 'required', params: { missingProperty: 'collections' } },
          { instancePath: '', keyword: 'required', params: { missingProperty: 'singletons' } },
          { instancePath: '', keyword: 'anyOf', params: {} },
        ]),
      ).toEqual(['config.error.schema_missing_one_of options=`collections` or `singletons`']);
    });

    test('keeps unrelated missing options apart', () => {
      expect(
        report([
          { instancePath: '/x', keyword: 'required', params: { missingProperty: 'a' } },
          { instancePath: '/x', keyword: 'required', params: { missingProperty: 'b' } },
        ]),
      ).toEqual([
        'config.error.schema_missing_option option=x.a',
        'config.error.schema_missing_option option=x.b',
      ]);
    });

    test('reports a union that failed without any usable detail', () => {
      expect(report([{ instancePath: '/x', keyword: 'anyOf', params: {} }])) //
        .toEqual(['config.error.schema_invalid_value option=x']);
    });

    test('ignores the branch selections of a union', () => {
      expect(
        report([{ instancePath: '/x', keyword: 'if', params: { failingKeyword: 'then' } }]),
      ).toEqual([]);
    });

    test('keeps only the innermost location', () => {
      expect(
        report([
          {
            instancePath: '/collections/0',
            keyword: 'required',
            params: { missingProperty: 'files' },
          },
          { instancePath: '/collections/0/create', keyword: 'type', params: { type: 'boolean' } },
        ]),
      ).toEqual([
        'config.error_locator.collection collection=Blog: ' +
          'config.error.schema_invalid_type option=create ' +
          'type=config.error.schema_value_type.boolean',
      ]);
    });

    describe('removed i18n structure', () => {
      /**
       * Collect the error messages the given errors produce for a configuration with the given
       * i18n structure.
       * @param {string} structure Value of the `structure` option.
       * @returns {string[]} Messages.
       */
      const reportStructure = (structure) => {
        /** @type {any} */
        const collectors = { errors: new Set(), warnings: new Set() };

        reportSchemaErrors({
          config: /** @type {any} */ ({ ...config, i18n: { structure, locales: ['en'] } }),
          errors: /** @type {any} */ ([
            { instancePath: '/i18n', keyword: 'anyOf', params: {} },
            {
              instancePath: '/i18n/structure',
              keyword: 'enum',
              params: { allowedValues: ['single_file', 'multiple_files'] },
            },
          ]),
          collectors,
        });

        return [...collectors.errors];
      };

      test('leaves out the removed structure, without reporting the object holding it', () => {
        expect(reportStructure('multiple_folders_i18n_root')).toEqual([]);
      });

      test('still reports any other invalid structure', () => {
        const messages = reportStructure('bogus');

        expect(messages).toHaveLength(1);
        expect(messages[0]).toContain('structure');
      });
    });

    describe('retired stock photo provider', () => {
      /**
       * Collect the messages the given provider produces.
       * @param {any} provider Provider name.
       * @returns {{ errors: string[], warnings: string[] }} Messages, by collector.
       */
      const reportProvider = (provider) => {
        /** @type {any} */
        const collectors = { errors: new Set(), warnings: new Set() };

        reportSchemaErrors({
          config: /** @type {any} */ ({
            ...config,
            media_libraries: { stock_assets: { providers: ['pexels', provider] } },
          }),
          errors: /** @type {any} */ ([
            { instancePath: '/media_libraries/stock_assets', keyword: 'anyOf', params: {} },
            {
              instancePath: '/media_libraries/stock_assets/providers/1',
              keyword: 'enum',
              params: { allowedValues: ['pexels', 'pixabay'] },
            },
          ]),
          collectors,
        });

        return { errors: [...collectors.errors], warnings: [...collectors.warnings] };
      };

      test('is a warning, so the configuration still works', () => {
        expect(reportProvider('unsplash')).toEqual({
          errors: [],
          warnings: [
            'config.warning.retired_stock_provider name=Unsplash ' +
              'option=media_libraries.stock_assets.providers[1]',
          ],
        });
      });

      test('still rejects any other unknown provider', () => {
        const { errors, warnings } = reportProvider('bogus');

        expect(errors).toHaveLength(1);
        expect(warnings).toEqual([]);
      });
    });

    test('keeps locations that share a prefix but not a path', () => {
      const messages = report([
        {
          instancePath: '/collections/1',
          keyword: 'required',
          params: { missingProperty: 'files' },
        },
        {
          instancePath: '/collections/10',
          keyword: 'required',
          params: { missingProperty: 'files' },
        },
      ]);

      expect(messages).toHaveLength(2);
    });
  });
});
