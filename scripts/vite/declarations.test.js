import { mkdir, mkdtemp, readFile, rm, writeFile } from 'fs/promises';
import { tmpdir } from 'os';
import { join, resolve } from 'path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  addImportExtensions,
  allowFieldGroups,
  allowFieldsetIncludes,
  fixDeclarationImports,
  parseEmittedFiles,
  stripEmittedFiles,
} from './declarations.js';

/**
 * Root of the fake package. The files only need to be listed for `addImportExtensions()`, while
 * `fixDeclarationImports()` reads them.
 */
const ROOT = resolve('/package');

/**
 * Declaration files the compiler wrote.
 */
const EMITTED_FILES = new Set(
  [
    'main.d.ts',
    'services/api/index.d.ts',
    'services/api/methods/init.d.ts',
    'services/api/methods/index.d.ts',
    'types/public.d.ts',
  ].map((path) => join(ROOT, path)),
);

describe('parseEmittedFiles()', () => {
  it('gets the absolute paths of the emitted files from the compiler output', () => {
    expect(
      parseEmittedFiles('TSFILE: /package/main.d.ts\r\nTSFILE: package/types/public.d.ts\n'),
    ).toEqual([resolve('/package/main.d.ts'), resolve('package/types/public.d.ts')]);
  });

  it('returns an empty list if nothing was emitted', () => {
    expect(parseEmittedFiles('src/lib/main.js(1,1): error TS1000: Oops.\n')).toEqual([]);
  });
});

describe('stripEmittedFiles()', () => {
  it('leaves only the compiler messages', () => {
    expect(
      stripEmittedFiles(
        'a.js(1,1): error TS1: A.\r\nTSFILE: /package/main.d.ts\r\nb.js(1,1): error TS2: B.\n',
      ),
    ).toBe('a.js(1,1): error TS1: A.\r\nb.js(1,1): error TS2: B.');
  });
});

describe('addImportExtensions()', () => {
  it('adds `.js` to a module file and `/index.js` to a directory (#1227)', () => {
    const source = [
      'export * from "./services/api";',
      "import CMS from './services/api/';",
      "export type * from './types/public';",
    ].join('\n');

    expect(addImportExtensions(source, ROOT, EMITTED_FILES)).toBe(
      [
        'export * from "./services/api/index.js";',
        "import CMS from './services/api/index.js';",
        "export type * from './types/public.js';",
      ].join('\n'),
    );
  });

  it('resolves parent directories, `import()` types and side-effect imports', () => {
    const dirPath = join(ROOT, 'services/api/methods');

    const source = [
      "import type { CmsConfig } from '../../../types/public';",
      "type A = import('../../../types/public').CmsConfig;",
      "import { init } from './init';",
      "import './init';",
      "export * from '.';",
      "import CMS from '..';",
    ].join('\n');

    expect(addImportExtensions(source, dirPath, EMITTED_FILES)).toBe(
      [
        "import type { CmsConfig } from '../../../types/public.js';",
        "type A = import('../../../types/public.js').CmsConfig;",
        "import { init } from './init.js';",
        "import './init.js';",
        "export * from './index.js';",
        "import CMS from '../index.js';",
      ].join('\n'),
    );
  });

  it('leaves package imports, specifiers with an extension and unknown paths alone', () => {
    const source = [
      "import type { ReactElement } from 'react';",
      "import { init } from './init.js';",
      "import { x } from './missing';",
    ].join('\n');

    expect(addImportExtensions(source, join(ROOT, 'services/api/methods'), EMITTED_FILES)).toBe(
      source,
    );
  });

  it('ignores files the compiler didn’t write, such as those of an earlier build', () => {
    const source = "import { init } from './methods/init';";

    expect(addImportExtensions(source, join(ROOT, 'services/api'), new Set())).toBe(source);
  });
});

describe('fixDeclarationImports()', () => {
  /** @type {string} */
  let root;

  beforeAll(async () => {
    root = await mkdtemp(join(tmpdir(), 'sveltia-declarations-'));
    await mkdir(join(root, 'services/api'), { recursive: true });
  });

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  it('rewrites the given files', async () => {
    const mainPath = join(root, 'main.d.ts');
    const apiPath = join(root, 'services/api/index.d.ts');

    await writeFile(mainPath, "export * from './services/api';\n");
    await writeFile(apiPath, "import type { ReactElement } from 'react';\n");
    await fixDeclarationImports([mainPath, apiPath]);

    expect(await readFile(mainPath, 'utf-8')).toBe("export * from './services/api/index.js';\n");
    expect(await readFile(apiPath, 'utf-8')).toBe("import type { ReactElement } from 'react';\n");
  });
});

describe('allowFieldsetIncludes()', () => {
  it('adds the include to the types of the list items', () => {
    expect(
      allowFieldsetIncludes(
        'export type FieldListItem = Field;\n' +
          'export type VariableFieldTypeListItem = VariableFieldType;\n' +
          'export type Fields = FieldListItem[];\n',
      ),
    ).toBe(
      'export type FieldListItem = Field | FieldsetInclude;\n' +
        'export type VariableFieldTypeListItem = VariableFieldType | FieldsetInclude;\n' +
        'export type Fields = FieldListItem[];\n',
    );
  });

  it('puts back the alias the compiler leaves out of an optional list', () => {
    expect(
      allowFieldsetIncludes(
        'export type FieldListItem = Field;\n' +
          'export type VariableFieldTypeListItem = VariableFieldType;\n' +
          'export type Component = { fields: Field[]; };\n' +
          'export type IndexFile = { fields?: Field[] | undefined; };\n',
      ),
    ).toBe(
      'export type FieldListItem = Field | FieldsetInclude;\n' +
        'export type VariableFieldTypeListItem = VariableFieldType | FieldsetInclude;\n' +
        'export type Component = { fields: Field[]; };\n' +
        'export type IndexFile = { fields?: FieldListItem[] | undefined; };\n',
    );
  });

  it('throws if a type isn’t found', () => {
    expect(() => allowFieldsetIncludes('export type FieldListItem = Field;\n')).toThrow(
      'The `VariableFieldTypeListItem` type wasn’t found in the public type declarations',
    );
  });
});

describe('allowFieldGroups()', () => {
  /**
   * Declarations of the types holding fields.
   * @param {string} entryFields `fields` option of an entry collection.
   * @returns {string} Declarations.
   */
  const getDeclarations = (entryFields) =>
    '\nexport type ListField = {\n    fields: FieldListItem[];\n};\n' +
    '\nexport type CollectionFile = {\n    name: string;\n    fields: FieldListItem[];\n};\n' +
    '\nexport type CompanionFile = {\n    path: string;\n    fields: FieldListItem[];\n};\n' +
    '\nexport type EditorComponentDefinition = {\n    id: string;\n    fields: Field[];\n};\n' +
    `\nexport type EntryCollectionProps = {\n    folder?: string;\n    ${entryFields}\n};\n`;

  it('makes the `fields` option optional where field groups can be given', () => {
    expect(allowFieldGroups(getDeclarations('fields: FieldListItem[];'))).toBe(
      '\nexport type ListField = {\n    fields: FieldListItem[];\n};\n' +
        '\nexport type CollectionFile = {\n    name: string;\n' +
        '    fields?: FieldListItem[] | undefined;\n};\n' +
        '\nexport type CompanionFile = {\n    path: string;\n' +
        '    fields?: FieldListItem[] | undefined;\n};\n' +
        '\nexport type EditorComponentDefinition = {\n    id: string;\n' +
        '    fields?: Field[] | undefined;\n};\n' +
        '\nexport type EntryCollectionProps = {\n    folder?: string;\n' +
        '    fields?: FieldListItem[] | undefined;\n};\n',
    );
  });

  it('throws if the option isn’t found in a type', () => {
    expect(() => allowFieldGroups(getDeclarations('files: CollectionFile[];'))).toThrow(
      'The `fields` option of `EntryCollectionProps` wasn’t found in the public types',
    );
  });
});
