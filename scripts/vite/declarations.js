import { readFile, writeFile } from 'fs/promises';
import { dirname, join, resolve } from 'path';

/**
 * Line the TypeScript compiler prints for each file it writes with `--listEmittedFiles`.
 */
const EMITTED_FILE_REGEX = /^TSFILE: (.+?)\r?$/gm;

/**
 * Relative module specifier in an `import`/`export … from` clause, a side-effect `import` or an
 * `import()` type, written by the compiler as it appears in the source, with either quote.
 */
const RELATIVE_SPECIFIER_REGEX =
  /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(['"])(\.{1,2}(?:\/[^'"]*)?)\2/g;

/**
 * Get the files the TypeScript compiler wrote from its output.
 * @param {string} stdout Standard output of `tsc --listEmittedFiles`.
 * @returns {string[]} Absolute paths of the files.
 */
export const parseEmittedFiles = (stdout) =>
  [...stdout.matchAll(EMITTED_FILE_REGEX)].map(([, path]) => resolve(path.trim()));

/**
 * Remove the list of emitted files from the TypeScript compiler’s output, leaving its messages.
 * @param {string} stdout Standard output of `tsc --listEmittedFiles`.
 * @returns {string} Messages.
 */
export const stripEmittedFiles = (stdout) => stdout.replace(/^TSFILE: [^\n]*(?:\n|$)/gm, '').trim();

/**
 * Add the file extension to the relative module specifiers in a generated declaration file. The
 * package is an ES module, so TypeScript resolves its declarations in ESM mode under the `node16`
 * and `nodenext` module resolution, where a relative import needs the full path: `./services/api`
 * has to be `./services/api/index.js`, or nothing it exports can be imported (#1227). `tsc` copies
 * the specifiers from the source, which leaves the extension out.
 * @param {string} source Content of the declaration file.
 * @param {string} dirPath Absolute path of the directory the file is in.
 * @param {Set<string>} emittedFiles Absolute paths of the declaration files the compiler wrote,
 * used to tell a module file from a directory with an index file. Files on disk aren’t checked, as
 * those left by an earlier build may no longer be part of the package.
 * @returns {string} Updated content.
 */
export const addImportExtensions = (source, dirPath, emittedFiles) =>
  source.replace(RELATIVE_SPECIFIER_REGEX, (match, prefix, quote, specifier) => {
    if (/\.[cm]?js$/.test(specifier)) {
      return match;
    }

    const path = specifier.replace(/\/$/, '');

    if (!/^\.{1,2}$/.test(path) && emittedFiles.has(join(dirPath, `${path}.d.ts`))) {
      return `${prefix}${quote}${path}.js${quote}`;
    }

    if (emittedFiles.has(join(dirPath, path, 'index.d.ts'))) {
      return `${prefix}${quote}${path}/index.js${quote}`;
    }

    return match;
  });

/**
 * Add the file extension to the relative module specifiers in the declaration files the compiler
 * wrote.
 * @param {string[]} filePaths Absolute paths of the files.
 * @see {@link addImportExtensions}
 */
export const fixDeclarationImports = async (filePaths) => {
  const emittedFiles = new Set(filePaths);

  await Promise.all(
    filePaths.map(async (filePath) => {
      const source = await readFile(filePath, 'utf-8');
      const updated = addImportExtensions(source, dirname(filePath), emittedFiles);

      if (updated !== source) {
        await writeFile(filePath, updated);
      }
    }),
  );
};

/**
 * Types of the list items that can be replaced by a fieldset include, and what each stands for in
 * the app, where the includes have been replaced.
 */
const LIST_ITEM_TYPES = {
  FieldListItem: 'Field',
  VariableFieldTypeListItem: 'VariableFieldType',
};

/**
 * Allow a fieldset include in the lists of fields and variable types of the public types, which the
 * JSON schema is generated from as well. The compiler writes an optional list without the alias of
 * its items, e.g. `Field[]` for `FieldListItem[]`, so the alias is put back.
 * @param {string} declarations Public type declarations.
 * @returns {string} Updated declarations.
 * @throws {Error} If one of the types isn’t found, as includes would be rejected then.
 */
export const allowFieldsetIncludes = (declarations) =>
  Object.entries(LIST_ITEM_TYPES).reduce((result, [name, type]) => {
    const declaration = `export type ${name} = ${type};`;

    if (!result.includes(declaration)) {
      throw new Error(`The \`${name}\` type wasn’t found in the public type declarations`);
    }

    return result
      .replace(declaration, `export type ${name} = ${type} | FieldsetInclude;`)
      .replaceAll(`?: ${type}[] | undefined;`, `?: ${name}[] | undefined;`);
  }, declarations);

/**
 * Types whose `fields` option can be replaced by the `field_groups` option.
 */
const FIELD_GROUP_HOLDER_TYPES = [
  'CollectionFile',
  'CompanionFile',
  'EditorComponentDefinition',
  'EntryCollectionProps',
];

/**
 * Make the `fields` option optional in the public types where the `field_groups` option can be
 * given instead. The app’s own types keep it required, as the groups are turned into a list of
 * fields before the configuration is parsed. The JSON schema requires one of the two instead, see
 * `generateSchema()`.
 * @param {string} declarations Public type declarations.
 * @returns {string} Updated declarations.
 * @throws {Error} If one of the types, or its `fields` option, isn’t found, as configurations with
 * field groups would be rejected then.
 */
export const allowFieldGroups = (declarations) =>
  FIELD_GROUP_HOLDER_TYPES.reduce((result, name) => {
    // The option within the type’s own block, which ends with a closing brace at the line start
    const regex = new RegExp(
      `(\\nexport type ${name} = \\{\\n(?:(?!\\n\\};)[\\s\\S])*?` +
        // Editor components don’t take fieldset includes
        '\\n    fields): (FieldListItem|Field)\\[\\];',
    );

    if (!regex.test(result)) {
      throw new Error(`The \`fields\` option of \`${name}\` wasn’t found in the public types`);
    }

    return result.replace(regex, '$1?: $2[] | undefined;');
  }, declarations);
