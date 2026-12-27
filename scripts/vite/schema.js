import { exec } from 'child_process';
import { existsSync } from 'fs';
import { appendFile, mkdir, readFile, rm, writeFile } from 'fs/promises';
import { resolve } from 'path';
import { promisify } from 'util';

import { isObject } from '@sveltia/utils/object';
import { createGenerator } from 'ts-json-schema-generator';

import {
  ASSET_COLLECTION_FOLDER_KEY_PREFIX,
  STANDARD_FOLDER_KEYS,
} from '../../src/lib/services/assets/folder-keys.js';
// eslint-disable-next-line import-x/no-useless-path-segments
import { BUILTIN_FIELD_TYPES } from '../../src/lib/services/contents/fields/index.js';

import {
  allowFieldGroups,
  allowFieldsetIncludes,
  fixDeclarationImports,
  parseEmittedFiles,
  stripEmittedFiles,
} from './declarations.js';
import { virtualModule } from './utils.js';

/**
 * Path to the generated main type declaration file.
 */
const MAIN_TYPE_PATH = 'package/main.d.ts';
/**
 * Path to the generated public type declaration file.
 */
const PUBLIC_TYPE_PATH = 'package/types/public.d.ts';
/**
 * Path to the generated JSON schema for the CMS configuration.
 */
const SCHEMA_PATH = 'package/schema/sveltia-cms.json';
/**
 * Paths of the type declarations the compiler writes, removed before each build so that the files
 * of modules that no longer exist aren’t published.
 */
const TYPE_PATHS = [MAIN_TYPE_PATH, 'package/services', 'package/types'];

/**
 * Generate TypeScript type declaration files from JSDoc comments. This produces `main.d.ts` and
 * `types/public.d.ts`.
 * @throws {Error} If the compiler fails, rather than leave the files of an earlier build behind, or
 * doesn’t list `main.d.ts` among the files it wrote, which would leave its imports unfixed.
 * @see https://www.typescriptlang.org/docs/handbook/declaration-files/dts-from-js.html
 */
export const generateTypes = async () => {
  const command =
    'tsc src/lib/main.js --allowJs --declaration --emitDeclarationOnly --listEmittedFiles ' +
    '--outDir package';

  /** @type {string[]} */
  let emittedFiles;

  await Promise.all(TYPE_PATHS.map((path) => rm(path, { recursive: true, force: true })));

  try {
    const { stdout } = await promisify(exec)(command);

    emittedFiles = parseEmittedFiles(stdout);
  } catch (/** @type {any} */ ex) {
    // The compiler reports its errors on the standard output, along with the files it wrote
    throw new Error(
      `Failed to generate the type declarations:\n${stripEmittedFiles(ex.stdout ?? '') || ex.message}`,
    );
  }

  if (!emittedFiles.includes(resolve(MAIN_TYPE_PATH))) {
    throw new Error(`The compiler didn’t list ${MAIN_TYPE_PATH} among the files it wrote`);
  }

  // Re-export all types from `types/public.d.ts` in `main.d.ts` for better DX
  await appendFile(MAIN_TYPE_PATH, "export type * from './types/public.js';\n");
  // Make the relative imports resolvable under the `node16` and `nodenext` module resolution
  await fixDeclarationImports(emittedFiles);

  const publicType = allowFieldGroups(
    allowFieldsetIncludes(await readFile(PUBLIC_TYPE_PATH, 'utf-8')),
  );

  // Replace `DEPRECATED:` with proper `@deprecated` tag. This is needed because JSDoc comments
  // cannot have the `@deprecated` tag for each property in a typedef.
  await writeFile(PUBLIC_TYPE_PATH, publicType.replaceAll('DEPRECATED:', '@deprecated'));
};

/**
 * Schema keywords that document the configuration for an editor but have no effect on validation.
 */
const SCHEMA_ANNOTATIONS = [
  'title',
  'description',
  'markdownDescription',
  'deprecated',
  'deprecationMessage',
];

/**
 * Keywords whose value maps names to nested schemas. A key there is a configuration option name,
 * not a schema keyword, and `description` happens to be one of those options, so the keys are kept.
 */
const SCHEMA_MAPS = ['properties', 'definitions'];
/**
 * Keywords whose value is data rather than a nested schema, so it’s copied over untouched.
 */
const SCHEMA_VALUES = ['const', 'enum', 'required'];

/**
 * Remove the documentation from a schema, leaving only what affects validation.
 * @param {any} node Schema node.
 * @returns {any} Node without annotations.
 */
const stripSchemaAnnotations = (node) => {
  if (Array.isArray(node)) {
    return node.map(stripSchemaAnnotations);
  }

  if (!isObject(node)) {
    return node;
  }

  return Object.fromEntries(
    Object.entries(/** @type {Record<string, any>} */ (node))
      .filter(([key]) => !SCHEMA_ANNOTATIONS.includes(key))
      .map(([key, value]) => {
        if (SCHEMA_VALUES.includes(key)) {
          return [key, value];
        }

        if (SCHEMA_MAPS.includes(key) && isObject(value)) {
          return [
            key,
            Object.fromEntries(
              Object.entries(/** @type {Record<string, any>} */ (value)).map(([name, nested]) => [
                name,
                stripSchemaAnnotations(nested),
              ]),
            ),
          ];
        }

        return [key, stripSchemaAnnotations(value)];
      }),
  );
};

/**
 * Generate JSON schema for the Sveltia CMS configuration from TypeScript types. This schema is used
 * to validate the `config.yml` file within VS Code and other tools that support JSON schema
 * validation. The type declarations have to be generated first, see {@link generateTypes}.
 * @see https://github.com/vega/ts-json-schema-generator
 * @see https://www.schemastore.org/netlify.json - Legacy Netlify CMS config schema
 * @see https://unpkg.com/@sveltia/cms/schema/sveltia-cms.json - Our published schema
 */
export const generateSchema = async () => {
  const config = {
    path: PUBLIC_TYPE_PATH,
    type: 'CmsConfig',
    // `markdownDescription` is a VS Code schema extension
    // https://code.visualstudio.com/docs/languages/json#_json-schemas-and-settings
    markdownDescription: true,
  };

  // The generator keeps the compiler program alive until it’s disposed of
  const generator = createGenerator(config);
  /** @type {any} */
  let schema;

  try {
    schema = {
      ...generator.createSchema(config.type),
      title: 'Sveltia CMS Configuration',
      description: 'Sveltia CMS configuration file',
    };
  } finally {
    generator.dispose();
  }

  // Allow having the `$schema` property at the top of the config file
  // https://json-schema.org/understanding-json-schema/keywords
  schema.definitions.CmsConfig.properties.$schema = { type: 'string', format: 'uri' };

  // Allow any top-level property starting with `x-`, like in OpenAPI and Compose files, or `_`. The
  // CMS doesn’t use them, so they can hold YAML anchors and the like
  schema.definitions.CmsConfig.patternProperties = { '^(?:x-|_)': {} };

  // Require at least one of `collections`, `singletons` or `collection_groups`
  schema.definitions.CmsConfig.anyOf = [
    { required: ['collections'] },
    { required: ['singletons'] },
    { required: ['collection_groups'] },
  ];

  // Require either `fields` or `field_groups` where the groups can replace the fields, which the
  // types can only make optional. Having both is reported by the configuration parser. The rule is
  // wrapped in `allOf`, as an `anyOf` would make the object a union, whose branches are told apart
  // by what they require, e.g. a file collection by `files`
  ['EntryCollection', 'CollectionFile', 'CompanionFile'].forEach((name) => {
    schema.definitions[name].allOf = [
      { anyOf: [{ required: ['fields'] }, { required: ['field_groups'] }] },
    ];
  });

  // Require a Relation field to name its target, with either `collection` or `collections`, which
  // the type can only make optional. Having both is reported by the configuration parser
  schema.definitions.RelationField.allOf = [
    { anyOf: [{ required: ['collection'] }, { required: ['collections'] }] },
  ];

  // Disallow built-in field type names for custom fields. TypeScript can’t express this constraint:
  // `Exclude<string, …>` is still `string`.
  Object.assign(schema.definitions.CustomField.properties.widget, {
    minLength: 1,
    not: { enum: BUILTIN_FIELD_TYPES },
  });

  // Limit the folder names of the `folders` media library option for editors. The generator turns
  // the union of the standard names and the `assets:${string}` template literal into a plain
  // string. The bundled schema leaves the names to the configuration parser, see `bundleSchema()`.
  Object.assign(schema.definitions.DefaultMediaLibraryFolder, {
    anyOf: [
      { enum: STANDARD_FOLDER_KEYS },
      { pattern: `^${ASSET_COLLECTION_FOLDER_KEY_PREFIX}.+$` },
    ],
  });

  const schemaString = JSON.stringify(schema)
    // Remove unnecessary escaped line breaks in `markdownDescription` originally present in JSDoc,
    // leaving a literal `\n` written in the description alone: it’s encoded as an escaped backslash
    // followed by `n`, which would otherwise lose the `n` and leave a bad escape sequence behind
    .replace(/(?<!\\)((?:\\\\)*)\\n/g, '$1 ')
    // Use the proper boolean `deprecated` property instead of a string and append a separate
    // message property. `deprecationMessage` is a VS Code schema extension
    .replace(/"deprecated":"(.+?)"/g, '"deprecated":true,"deprecationMessage":"$1"');

  await mkdir('package/schema', { recursive: true });
  await writeFile(SCHEMA_PATH, schemaString);
};

/**
 * Bundle the configuration schema with the app, stripped of the documentation that only an editor
 * needs. Validation then costs nothing at runtime beyond the few kilobytes the schema compresses
 * to, and it works offline and under a content security policy that blocks the CDN.
 * @returns {import('vite').Plugin} Vite plugin.
 */
export const bundleSchema = () =>
  virtualModule({
    name: 'bundle-schema',
    id: 'virtual:config-schema',
    // eslint-disable-next-line jsdoc/require-jsdoc
    load: async () => {
      // A build writes the schema in `buildStart`, before any module is loaded. The dev server
      // doesn’t, to keep startup quick, so it reuses whatever the last build left behind — and
      // exports nothing at all if there was none, which turns validation off.
      if (!existsSync(SCHEMA_PATH)) {
        return 'export default null;';
      }

      const schema = stripSchemaAnnotations(JSON.parse(await readFile(SCHEMA_PATH, 'utf-8')));

      // A wrong folder name would fail both alternatives, which the validator can only report as
      // two vague errors. The configuration parser reports it as one warning naming the accepted
      // names instead, and also checks that an asset collection folder names an existing one.
      delete schema.definitions.DefaultMediaLibraryFolder?.anyOf;
      // Likewise, the configuration parser reports a Relation field without a collection by name
      delete schema.definitions.RelationField?.allOf;

      return `export default ${JSON.stringify(schema)};`;
    },
  });
