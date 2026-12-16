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
