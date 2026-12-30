import { createHash } from 'crypto';
import { existsSync, readFileSync, statSync } from 'fs';
import path from 'path';

import { compile, compileModule, parse as parseSvelte } from 'svelte/compiler';
import { parseAst } from 'vite';

import svelteConfig from '../../svelte.config.js';

/**
 * @typedef {object} SharedModule
 * @property {string} id Absolute path of a source module, or the specifier of a package module.
 * @property {string[]} names Names of the exports the chunks import from it, `default` included.
 */

/**
 * @typedef {object} ChunkModules
 * @property {Set<string>} mainFiles Absolute paths of the source modules the main bundle reaches
 * from its entry.
 * @property {Set<string>} ownFiles Absolute paths of the modules bundled into the chunks, the
 * entries included.
 * @property {Map<string, Set<string>>} chunkFiles Absolute paths of the modules bundled into each
 * chunk, keyed by the path of its entry. A module more than one chunk uses is listed for each.
 * @property {SharedModule[]} sharedModules Modules the chunks import from the main bundle, in a
 * fixed order: the main bundle shares each with the export names in the same order, so a chunk can
 * take them by their positions.
 * @property {string} layoutId Hash of the modules and names in {@link sharedModules}, which tells a
 * chunk built along with another main bundle, e.g. an earlier release cached by the browser, from
 * one that takes the exports from the positions this one shares them at.
 */

/**
 * Root of the source modules, which the `$lib` alias points to.
 */
const LIB_DIR = path.resolve('src/lib');
/**
 * Suffixes tried in turn to resolve a source module specifier, as with the `resolve.extensions`
 * option of the build.
 */
const RESOLVE_SUFFIXES = ['', '.js', '.svelte', '/index.js'];

/**
 * Types of the syntax tree nodes that import a module: static imports, re-exports and dynamic
 * imports.
 */
const IMPORT_NODE_TYPES = new Set([
  'ImportDeclaration',
  'ExportNamedDeclaration',
  'ExportAllDeclaration',
  'ImportExpression',
]);

/**
 * Whether the given specifier points to a source module rather than a package.
 * @param {string} specifier Module specifier.
 * @returns {boolean} Result.
 */
const isSourceSpecifier = (specifier) => specifier.startsWith('$lib/') || specifier.startsWith('.');

/**
 * Whether the given specifier is one of the packages the chunks bundle themselves, or a module
 * inside one of them.
 * @param {string} specifier Module specifier, e.g. `diff` or `diff/lib/index.js`.
 * @param {string[]} bundledPackages Names of the packages.
 * @returns {boolean} Result.
 */
export const isBundledPackage = (specifier, bundledPackages) =>
  bundledPackages.some((name) => specifier === name || specifier.startsWith(`${name}/`));

/**
 * Make sure a module the main bundle keeps doesn’t import a package the chunks bundle themselves,
 * which would put a copy of the package in the main bundle as well.
 * @param {string} file Absolute path of the module.
 * @param {string[]} specifiers Specifiers the module imports.
 * @param {string[]} bundledPackages Names of the packages.
 * @throws {Error} If the module imports one of them.
 */
const assertNoBundledPackages = (file, specifiers, bundledPackages) => {
  const specifier = specifiers.find((s) => isBundledPackage(s, bundledPackages));

  if (specifier) {
    throw new Error(
      `${file} is in the main bundle but imports ${specifier}, which the chunks bundle ` +
        'themselves. Move the import to a module the chunks own, or stop bundling the package.',
    );
  }
};

/**
 * Resolve a source module specifier to the absolute path of the file.
 * @param {string} specifier Module specifier, e.g. `$lib/services/config` or `./user.js`. A query,
 * e.g. `?chunk=additions` on a locale file, is kept on the path, as the build resolves it the same
 * way.
 * @param {string} importer Absolute path of the importing module.
 * @returns {string | undefined} File path, or `undefined` if no file matches.
 */
const resolveSourceModule = (specifier, importer) => {
  const [pathname, query] = specifier.split('?');

  const base = pathname.startsWith('$lib/')
    ? path.join(LIB_DIR, pathname.slice('$lib/'.length))
    : path.resolve(path.dirname(importer), pathname);

  const file = RESOLVE_SUFFIXES.map((suffix) => `${base}${suffix}`).find(
    (candidate) => existsSync(candidate) && statSync(candidate).isFile(),
  );

  return file && query !== undefined ? `${file}?${query}` : file;
};

/**
 * Whether the given module is a data file, e.g. a locale or JSON file, which has no imports and is
 * bundled into each chunk that imports it, as a copy can’t hold state.
 * @param {string} file Absolute path of the module, possibly with a query.
 * @returns {boolean} Result.
 */
const isDataFile = (file) => /\.(?:ya?ml|json)(?:\?|$)/.test(file);

/**
 * Whether the given module is JavaScript or a Svelte component, whose imports can be read, rather
 * than a data file or an asset imported with a query, such as `?raw`.
 * @param {string} file Absolute path of the module, possibly with a query.
 * @returns {boolean} Result.
 */
export const isCodeFile = (file) => /\.(?:js|svelte)$/.test(file);

/**
 * Get the JavaScript code of a module as the build sees it: a Svelte component or a module that
 * uses runes is compiled first, with the options the build compiles it with, as the compiled code
 * imports the Svelte runtime as well.
 * @param {string} file Absolute path of the module.
 * @returns {string} Code.
 */
export const getModuleCode = (file) => {
  const source = readFileSync(file, 'utf-8');
  const options = { filename: file, generate: /** @type {const} */ ('client'), dev: false };

  if (file.endsWith('.svelte')) {
    return compile(source, { ...svelteConfig.compilerOptions, ...options, css: 'injected' }).js
      .code;
  }

  if (file.endsWith('.svelte.js')) {
    return compileModule(source, options).js.code;
  }

  return source;
};

/**
 * Get the names of the members of a namespace that a module reads, e.g. `state` and `get` for
 * `$.state(0)` and `$.get(count)`, which is how compiled Svelte code uses its runtime.
 * @param {import('estree').Node} ast Program.
 * @param {string} namespace Local name of the namespace, e.g. `$`.
 * @returns {string[]} Names.
 * @throws {Error} If the namespace is used other than by reading a named member, e.g. passed on.
 */
const getNamespaceMembers = (ast, namespace) => {
  /** @type {Set<string>} */
  const names = new Set();

  /**
   * Walk a node and its descendants.
   * @param {any} node Node.
   * @param {any} [parent] Parent node.
   * @throws {Error} If the namespace is used other than by reading a named member.
   */
  const walk = (node, parent) => {
    if (!node || typeof node.type !== 'string') {
      return;
    }

    if (node.type === 'Identifier' && node.name === namespace) {
      if (
        parent?.type === 'MemberExpression' &&
        parent.object === node &&
        !parent.computed &&
        parent.property.type === 'Identifier'
      ) {
        names.add(parent.property.name);
      } else if (parent?.type !== 'ImportNamespaceSpecifier') {
        throw new Error(`The ${namespace} namespace is used other than by reading a member`);
      }
    }

    Object.values(node).forEach((value) => {
      (Array.isArray(value) ? value : [value]).forEach((child) => {
        if (child && typeof child === 'object' && child !== parent) {
          walk(child, node);
        }
      });
    });
  };

  walk(ast);

  return [...names];
};

/**
 * Get the static imports and re-exports of a JavaScript module, along with the names it takes.
 * @param {string} file Absolute path of the module.
 * @returns {{ specifier: string, names: string[] }[]} Imports.
 * @throws {Error} If the module imports or re-exports a whole namespace, whose names can’t be told
 * without parsing the imported module too.
 */
export const getImports = (file) => {
  const ast = parseAst(getModuleCode(file));

  return ast.body.flatMap((node) => {
    if (node.type === 'ImportDeclaration') {
      const specifier = /** @type {string} */ (node.source.value);

      return [
        {
          specifier,
          names: node.specifiers.flatMap((spec) => {
            if (spec.type === 'ImportNamespaceSpecifier') {
              // Compiled Svelte code takes its runtime as a namespace, whose members can be told
              // from how it’s used; a namespace of a source module would need parsing that too
              if (isSourceSpecifier(specifier)) {
                throw new Error(`Namespace import of ${specifier} in ${file}`);
              }

              return getNamespaceMembers(ast, spec.local.name);
            }

            return spec.type === 'ImportDefaultSpecifier'
              ? 'default'
              : /** @type {string} */ (
                  'name' in spec.imported ? spec.imported.name : spec.imported.value
                );
          }),
        },
      ];
    }

    if (node.type === 'ExportNamedDeclaration' && node.source) {
      return [
        {
          specifier: /** @type {string} */ (node.source.value),
          names: node.specifiers.map(
            (spec) =>
              /** @type {string} */ ('name' in spec.local ? spec.local.name : spec.local.value),
          ),
        },
      ];
    }

    if (node.type === 'ExportAllDeclaration') {
      throw new Error(`Namespace re-export of ${node.source.value} in ${file}`);
    }

    return [];
  });
};

/**
 * Collect the specifiers of the modules imported anywhere in a syntax tree, with a string literal.
 * @param {unknown} node Node, or an array or other value found in one.
 * @param {string[]} [specifiers] Specifiers collected so far.
 * @returns {string[]} Specifiers.
 */
const collectImportSpecifiers = (node, specifiers = []) => {
  if (Array.isArray(node)) {
    node.forEach((child) => collectImportSpecifiers(child, specifiers));
  } else if (node && typeof node === 'object') {
    const { type, source } = /** @type {{ type?: string, source?: { value?: unknown } }} */ (node);

    if (type && IMPORT_NODE_TYPES.has(type) && typeof source?.value === 'string') {
      specifiers.push(source.value);
    }

    Object.values(node).forEach((child) => collectImportSpecifiers(child, specifiers));
  }

  return specifiers;
};

/**
 * Get the specifiers of the static and dynamic imports and re-exports of a module or a Svelte
 * component, which is parsed with the Svelte compiler, as it can’t be parsed as JavaScript. The
 * comments are left out of the syntax tree, so a JSDoc `@import` tag or `{import('…')}` type, which
 * only imports types, isn’t counted.
 * @param {string} file Absolute path of the module.
 * @returns {string[]} Specifiers.
 */
const getImportSpecifiers = (file) => {
  const source = readFileSync(file, 'utf-8');

  return collectImportSpecifiers(
    file.endsWith('.svelte') ? parseSvelte(source, { modern: true }) : parseAst(source),
  );
};

/**
 * Get the names a declaration binds, including those in a destructuring pattern.
 * @param {import('estree').Pattern} pattern Declared pattern, e.g. `a` or `{ a, b: [c] }`.
 * @returns {string[]} Names.
 */
const getBoundNames = (pattern) => {
  switch (pattern.type) {
    case 'Identifier':
      return [pattern.name];
    case 'ObjectPattern':
      return pattern.properties.flatMap((property) =>
        getBoundNames(property.type === 'RestElement' ? property : property.value),
      );
    case 'ArrayPattern':
      return pattern.elements.flatMap((element) => (element ? getBoundNames(element) : []));
    case 'RestElement':
      return getBoundNames(pattern.argument);
    case 'AssignmentPattern':
      return getBoundNames(pattern.left);
    default:
      return [];
  }
};

/**
 * Make sure a module the main bundle shares with the chunks doesn’t export any of the given names
 * as a top-level `let` or `var`. The main bundle shares the value each export has when it starts,
 * so a chunk would never see a later assignment, unlike an import of the module itself.
 * @param {string} file Absolute path of the module.
 * @param {string[]} names Names of the exports the chunks import.
 * @throws {Error} If one of them is a variable that can be reassigned.
 */
export const assertConstantExports = (file, names) => {
  if (!file.endsWith('.js')) {
    return;
  }

  /** @type {Set<string>} */
  const variables = new Set();
  /** @type {Map<string, string>} */
  const locals = new Map();

  parseAst(readFileSync(file, 'utf-8')).body.forEach((node) => {
    const declaration = node.type === 'ExportNamedDeclaration' ? node.declaration : node;

    if (declaration?.type === 'VariableDeclaration') {
      declaration.declarations
        .flatMap(({ id }) => getBoundNames(id))
        .forEach((name) => {
          if (declaration.kind !== 'const') {
            variables.add(name);
          }

          if (node.type === 'ExportNamedDeclaration') {
            locals.set(name, name);
          }
        });
    }

    if (node.type === 'ExportNamedDeclaration' && !node.source) {
      node.specifiers.forEach(({ local, exported }) => {
        if ('name' in local && 'name' in exported) {
          locals.set(exported.name, local.name);
        }
      });
    }
  });

  names.forEach((name) => {
    if (variables.has(/** @type {string} */ (locals.get(name)))) {
      throw new Error(`${name}, exported by ${file} and imported by a chunk, can be reassigned`);
    }
  });
};

/**
 * Get the source modules the main bundle reaches from its entry, following static and dynamic
 * imports and re-exports. The chunk entries aren’t reached: they’re loaded with `loadChunk()`, and
 * the development server and the npm build import them with `import.meta.glob()`, which isn’t
 * followed. A chunk never owns one of these modules, so there is no second copy of one.
 * @param {string} mainEntry Absolute path of the main entry.
 * @param {string[]} bundledPackages Names of the packages the chunks bundle themselves, which these
 * modules mustn’t import.
 * @returns {Set<string>} Absolute paths.
 * @throws {Error} If a module imports one of the bundled packages.
 */
const getReachableModules = (mainEntry, bundledPackages) => {
  const files = new Set([mainEntry]);

  // A `Set` is visited in the order of insertion, including what’s added while it’s visited
  files.forEach((file) => {
    if (!isCodeFile(file)) {
      return;
    }

    const specifiers = getImportSpecifiers(file);

    assertNoBundledPackages(file, specifiers, bundledPackages);

    specifiers.filter(isSourceSpecifier).forEach((specifier) => {
      const resolved = resolveSourceModule(specifier, file);

      if (resolved) {
        files.add(resolved);
      }
    });
  });

  return files;
};

/**
 * Tell which modules the chunks built from the given entries bundle themselves and which they take
 * from the main bundle. A chunk owns every source module it imports that the main bundle doesn’t
 * reach from its entry; a module the main bundle reaches is shared by it, along with every package,
 * except the packages listed to be bundled into the chunks. A module several chunks own is put in a
 * file of its own by the chunk build, which the chunks import, so there is only one copy of it.
 * @param {object} args Arguments.
 * @param {string[]} args.entries Paths of the chunk entries, e.g. `src/lib/chunks/gitlab.js`.
 * @param {string} [args.mainEntry] Path of the entry of the main bundle.
 * @param {string[]} [args.bundledPackages] Names of the packages the chunks bundle themselves,
 * which the main bundle mustn’t import.
 * @returns {ChunkModules} Modules.
 * @throws {Error} If a module can’t be resolved or analyzed, the main bundle imports one of the
 * bundled packages, or it can’t share one of the exports a chunk imports, see
 * {@link assertConstantExports}.
 */
export const getChunkModules = ({
  entries,
  mainEntry = path.join(LIB_DIR, 'main.js'),
  bundledPackages = [],
}) => {
  const entryFiles = entries.map((entry) => path.resolve(entry));
  const mainFiles = getReachableModules(path.resolve(mainEntry), bundledPackages);
  /** @type {Map<string, Set<string>>} */
  const sharedNames = new Map();
  /** @type {Map<string, string[]>} */
  const ownImports = new Map();
  const ownFiles = new Set(entryFiles);

  // A `Set` is visited in the order of insertion, including what’s added while it’s visited
  ownFiles.forEach((file) => {
    if (!isCodeFile(file)) {
      return;
    }

    /** @type {string[]} */
    const owned = [];

    ownImports.set(file, owned);

    getImports(file).forEach(({ specifier, names }) => {
      // Left to the chunk build to bundle
      if (isBundledPackage(specifier, bundledPackages)) {
        return;
      }

      const id = isSourceSpecifier(specifier) ? resolveSourceModule(specifier, file) : specifier;

      if (!id) {
        throw new Error(`Cannot resolve ${specifier} in ${file}`);
      }

      // A data file is bundled wherever it’s imported, under its own query, e.g. the part of a
      // locale file a chunk needs
      if (isDataFile(id) || (path.isAbsolute(id) && !mainFiles.has(id))) {
        ownFiles.add(id);
        owned.push(id);

        return;
      }

      const set = sharedNames.get(id) ?? new Set();

      names.forEach((name) => set.add(name));
      sharedNames.set(id, set);
    });
  });

  const chunkFiles = new Map(
    entryFiles.map((entry) => {
      const files = new Set([entry]);

      files.forEach((file) => ownImports.get(file)?.forEach((id) => files.add(id)));

      return [entry, files];
    }),
  );

  const sharedModules = [...sharedNames.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([id, names]) => ({ id, names: [...names].sort() }));

  sharedModules.forEach(({ id, names }) => {
    if (path.isAbsolute(id)) {
      assertConstantExports(id, names);
    }
  });

  const layoutId = createHash('sha256')
    .update(
      JSON.stringify(
        sharedModules.map(({ id, names }) => [
          path.isAbsolute(id) ? path.relative(LIB_DIR, id) : id,
          names,
        ]),
      ),
    )
    .digest('hex')
    .slice(0, 12);

  return { mainFiles, ownFiles, chunkFiles, sharedModules, layoutId };
};
