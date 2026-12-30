import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import path from 'path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  getRichTextCheckModules,
  importRichTextCheck,
  loadRichTextCheckChunk,
  shareRichTextCheckModules,
} from './rich-text-check.js';

const { checkFile, entryFile, ownFiles, sharedModules, sharedModulesKey } =
  getRichTextCheckModules();

/**
 * Call a hook of a plugin.
 * @param {any} plugin Plugin.
 * @param {string} name Hook name.
 * @param {any[]} args Arguments.
 * @returns {any} Result.
 */
const callHook = (plugin, name, ...args) =>
  plugin[name].call(
    {
      /**
       * Fail the build.
       * @param {string} message Message.
       * @throws {Error} Always.
       */
      error: (message) => {
        throw new Error(message);
      },
    },
    ...args,
  );

describe('getRichTextCheckModules()', () => {
  it('has the chunk bundle the modules of the check only', () => {
    expect(ownFiles).toContain(entryFile);
    expect(ownFiles).not.toContain(checkFile);
    expect([...ownFiles].every((file) => path.dirname(file) === path.dirname(entryFile))).toBe(
      true,
    );
    expect(sharedModules.length).toBeGreaterThan(0);
    expect(sharedModules.every(({ id, names }) => !ownFiles.has(id) && names.length)).toBe(true);
  });

  describe('with other modules', () => {
    let dir = '';

    beforeEach(() => {
      dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'rich-text-check-')));

      const checkDir = path.join(dir, 'components/text-editor/conversion/active-content');

      mkdirSync(checkDir, { recursive: true });
      writeFileSync(
        path.join(checkDir, 'parsers.js'),
        "import 'a';\nimport { b } from './b.js';\nimport { d, c } from '../c.js';\n",
      );
      writeFileSync(path.join(checkDir, 'b.js'), "import { e } from '../c.js';\n");
    });

    afterEach(() => {
      rmSync(dir, { recursive: true });
    });

    it('lists the names of the shared exports in a fixed order', () => {
      const file = path.join(dir, 'components/text-editor/conversion/c.js');

      writeFileSync(file, 'export const c = 1, d = 2, e = 3;\n');
      expect(getRichTextCheckModules(dir).sharedModules).toEqual([
        { id: file, names: ['c', 'd', 'e'] },
      ]);
    });

    it('fails if a shared export can be reassigned', () => {
      writeFileSync(
        path.join(dir, 'components/text-editor/conversion/c.js'),
        'export const c = 1, d = 2;\nexport let e = 3;\n',
      );
      expect(() => getRichTextCheckModules(dir)).toThrow('can be reassigned');
    });
  });
});

describe('loadRichTextCheckChunk()', () => {
  const plugin = loadRichTextCheckChunk();

  it('has Sveltia UI load the chunk and shares the modules', () => {
    const { code } = callHook(plugin, 'transform', readFileSync(checkFile, 'utf-8'), checkFile);

    expect(code).toContain('await richTextCheckChunk.load()');
    expect(code).not.toContain("await import('./parsers.js')");
    expect(code).toContain(`globalThis["${sharedModulesKey}"] = [[`);
  });

  it('leaves the other modules alone', () => {
    expect(callHook(plugin, 'transform', '', entryFile)).toBeNull();
  });

  it('fails if Sveltia UI loads the parsers in another way', () => {
    expect(() => callHook(plugin, 'transform', '', checkFile)).toThrow('no longer loads');
  });

  it('fails if the parsers are in the main bundle', () => {
    const asset = { type: 'asset' };

    expect(() =>
      callHook(plugin, 'generateBundle', {}, { asset, a: { type: 'chunk', moduleIds: ['a'] } }),
    ).not.toThrow();
    expect(() =>
      callHook(plugin, 'generateBundle', {}, { a: { type: 'chunk', moduleIds: [entryFile] } }),
    ).toThrow('The main bundle imports');
  });
});

describe('importRichTextCheck()', () => {
  it('has the loader import the parsers of Sveltia UI', () => {
    const plugin = importRichTextCheck();
    const code = callHook(plugin, 'load', path.resolve('src/lib/services/app/rich-text-check.js'));

    expect(code).toContain(`import(${JSON.stringify(entryFile)})`);
    expect(callHook(plugin, 'load', entryFile)).toBeNull();
  });
});

describe('shareRichTextCheckModules()', () => {
  const plugin = shareRichTextCheckModules();

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('takes a shared module from the main bundle by the position of its exports', async () => {
    const [{ id, names }] = sharedModules;
    const importer = [...ownFiles].find((file) => readFileSync(file, 'utf-8').includes(names[0]));
    const source = path.relative(path.dirname(entryFile), id).split(path.sep).join('/');
    const code = callHook(plugin, 'load', callHook(plugin, 'resolveId', source, importer));
    const url = `data:text/javascript,${encodeURIComponent(code)}`;

    // A chunk of another release
    await expect(import(/* @vite-ignore */ url)).rejects.toThrow('another version of the CMS');

    vi.stubGlobal(sharedModulesKey, [names.map((name) => `value of ${name}`)]);

    const module = await import(/* @vite-ignore */ `${url}//`);

    expect(module[names[0]]).toBe(`value of ${names[0]}`);
  });

  it('leaves anything else to the build', () => {
    expect(callHook(plugin, 'resolveId', './inventory.js', entryFile)).toBe(
      path.join(path.dirname(entryFile), 'inventory.js'),
    );
    expect(callHook(plugin, 'resolveId', 'mdast-util-gfm', entryFile)).toBeNull();
    expect(callHook(plugin, 'resolveId', './a.js', '/b.js')).toBeNull();
    expect(callHook(plugin, 'resolveId', entryFile, undefined)).toBeNull();
    expect(callHook(plugin, 'load', entryFile)).toBeNull();
  });
});
