// cspell:words quasis

/**
 * Split the English strings, `en-US.yaml`, between the main bundle and the chunks, so the main
 * bundle doesn’t carry the ones only a chunk needs. It’s done for the builds only: the development
 * server and the tests use the whole file. The split is worked out from the source: a key stays in
 * the main bundle unless a module bundled into a chunk refers to it and no module of the main
 * bundle does. A chunk registers its strings when it’s loaded, by importing
 * `en-US.yaml?chunk=<name>`, which the build checks, see {@link assertStringPlan}. The messages of
 * configuration errors and warnings are only needed if there are any, so they’re in the
 * `config-messages` chunk, except the ones shown when the configuration can’t be loaded.
 */

import { readFileSync } from 'fs';
import path from 'path';

import { isObject } from '@sveltia/utils/object';
import { parseAst } from 'vite';
import { parse as parseYAML } from 'yaml';

import { APP_CHUNKS, getAppChunkModules, getChunkEntry } from './app-chunks.js';
import { getModuleCode, isCodeFile } from './chunk-modules.js';

/**
 * @typedef {object} References
 * @property {Set<string>} literals String literals of a module, some of which are message keys.
 * @property {RegExp[]} patterns Patterns of the keys built with a template literal.
 * @property {{ key: string, topLevel: boolean }[]} calls Literal keys given to `_()`, and whether
 * the call runs as the module is evaluated.
 * @property {string[]} unreadable Template literals given to `_()` whose key can’t be told at all.
 */

/**
 * @typedef {object} StringPlan
 * @property {Set<string>} main Keys of the strings in the main bundle.
 * @property {Map<string, Set<string>>} chunks Keys of the strings each chunk registers.
 */

/**
 * Path of the English strings.
 */
export const DEFAULT_STRINGS_FILE = 'src/lib/locales/en-US.yaml';

/**
 * Chunk of the messages of configuration errors and warnings, see
 * `src/lib/services/config/messages.js`.
 */
const CONFIG_MESSAGES_CHUNK = 'config-messages';

/**
 * Keys of the messages made while a configuration is checked, which are only needed if it has
 * errors or warnings.
 */
const CONFIG_MESSAGE_KEY_REGEX =
  /^config\.(?:error|warning|error_locator|compatibility_link|migration_link)(?:\.|$)/;

/**
 * Modules whose configuration messages are loaded before they’re needed: the parser’s, and the
 * JSON schema’s, except `root-dir.js`, which runs after the configuration has been checked.
 */
const CONFIG_MESSAGE_SOURCE_REGEX =
  /src[\\/]lib[\\/]services[\\/]config[\\/](?:parser[\\/](?!root-dir\.js$)|schema[\\/])/;

/**
 * Whether a key is that of a message made while a configuration is checked.
 * @param {string} key Key.
 * @returns {boolean} Result.
 */
const isConfigMessageKey = (key) => CONFIG_MESSAGE_KEY_REGEX.test(key);

/**
 * Flatten nested messages into the dot-separated keys the i18n library uses.
 * @param {Record<string, unknown>} messages Nested messages.
 * @param {string} [prefix] Prefix of the keys, used when called recursively.
 * @returns {string[]} Keys.
 */
export const getMessageKeys = (messages, prefix = '') =>
  Object.entries(messages).flatMap(([name, value]) =>
    isObject(value)
      ? getMessageKeys(/** @type {Record<string, unknown>} */ (value), `${prefix}${name}.`)
      : [`${prefix}${name}`],
  );

/**
 * Keep only the messages with the given keys.
 * @param {Record<string, unknown>} messages Nested messages.
 * @param {Set<string>} keys Keys to keep.
 * @param {string} [prefix] Prefix of the keys, used when called recursively.
 * @returns {Record<string, unknown>} Nested messages.
 */
export const pickMessages = (messages, keys, prefix = '') =>
  Object.fromEntries(
    Object.entries(messages).flatMap(([name, value]) => {
      const key = `${prefix}${name}`;

      if (!isObject(value)) {
        return keys.has(key) ? [[name, value]] : [];
      }

      const picked = pickMessages(/** @type {Record<string, unknown>} */ (value), keys, `${key}.`);

      return Object.keys(picked).length ? [[name, picked]] : [];
    }),
  );

/**
 * Get the pattern of the keys a template literal can build. An expression may stand for any part of
 * a key, dots included, so no key it could build is missed.
 * @param {string[]} quasis Static parts of the template.
 * @returns {RegExp} Pattern.
 */
const getTemplatePattern = (quasis) =>
  new RegExp(`^${quasis.map((quasi) => quasi.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`);

/**
 * Get the nodes that can be the key given to `_()`: the argument itself, or the branches it picks
 * from, e.g. `_(blocked ? 'a' : 'b')` or `_(labels[type] ?? 'c')`.
 * @param {any} node First argument.
 * @returns {any[]} Nodes.
 */
const getKeyNodes = (node) => {
  if (node?.type === 'ConditionalExpression') {
    return [...getKeyNodes(node.consequent), ...getKeyNodes(node.alternate)];
  }

  if (node?.type === 'LogicalExpression') {
    return [...getKeyNodes(node.left), ...getKeyNodes(node.right)];
  }

  return node ? [node] : [];
};

/**
 * Get the message keys a module refers to.
 * @param {string} code JavaScript code.
 * @returns {References} References.
 */
export const getReferences = (code) => {
  /** @type {References} */
  const references = { literals: new Set(), patterns: [], calls: [], unreadable: [] };
  /** @type {Set<unknown>} */
  const keyNodes = new Set();

  /**
   * Walk a node and its descendants.
   * @param {any} node Node, or an array or other value found in one.
   * @param {boolean} inFunction Whether the node is in a function.
   */
  const walk = (node, inFunction) => {
    if (Array.isArray(node)) {
      node.forEach((child) => walk(child, inFunction));

      return;
    }

    if (!node || typeof node !== 'object') {
      return;
    }

    if (node.type === 'CallExpression' && node.callee.name === '_') {
      getKeyNodes(node.arguments[0]).forEach((keyNode) => {
        keyNodes.add(keyNode);

        if (keyNode.type === 'Literal' && typeof keyNode.value === 'string') {
          references.calls.push({ key: keyNode.value, topLevel: !inFunction });
        }
      });
    }

    if (node.type === 'Literal' && typeof node.value === 'string') {
      references.literals.add(node.value);
    }

    if (node.type === 'TemplateLiteral') {
      const quasis = node.quasis.map((/** @type {any} */ quasi) => quasi.value.cooked ?? '');

      // Outside `_()`, only a template starting with a section is taken for a key
      if (keyNodes.has(node) || /^[a-z_]+\./.test(quasis[0])) {
        if (/[a-z]/i.test(quasis.join(''))) {
          references.patterns.push(getTemplatePattern(quasis));
        } else if (quasis.some((/** @type {string} */ quasi) => quasi.includes('.'))) {
          references.unreadable.push(quasis.join('…'));
        }
      }
    }

    const nextInFunction = inFunction || /Function|ClassBody/.test(node.type ?? '');

    Object.values(node).forEach((child) => walk(child, nextInFunction));
  };

  walk(parseAst(code), false);

  return references;
};

/**
 * Whether a key is among those a list of references can stand for: a literal that is the key, a
 * section of it or a prefix it’s concatenated from, or a matching template.
 * @param {string} key Message key.
 * @param {Pick<References, 'literals' | 'patterns'>} references References.
 * @returns {boolean} Result.
 */
export const isReferenced = (key, { literals, patterns }) =>
  literals.has(key) ||
  [...key.matchAll(/[._]/g)].some(({ index }) => {
    const prefix = key.slice(0, index);

    // A literal with a dot is a section, or a prefix ending with the separator
    return (
      (prefix.includes('.') && key[index] === '.' && literals.has(prefix)) ||
      (literals.has(key.slice(0, index + 1)) && key.slice(0, index + 1).includes('.'))
    );
  }) ||
  patterns.some((pattern) => pattern.test(key));

/**
 * Merge the references of several modules.
 * @param {References[]} list References.
 * @returns {Pick<References, 'literals' | 'patterns'>} References.
 */
const mergeReferences = (list) => ({
  literals: new Set(list.flatMap(({ literals }) => [...literals])),
  patterns: list.flatMap(({ patterns }) => patterns),
});

/**
 * Split the message keys between the main bundle and the chunks. A key without a section, or one
 * no module refers to, stays in the main bundle.
 * @param {object} args Arguments.
 * @param {string[]} args.keys All the keys.
 * @param {[string, References][]} args.mainModules Paths and references of the main bundle’s
 * modules.
 * @param {Record<string, [string, References][]>} args.chunkModules Those of each chunk.
 * @returns {StringPlan} Plan.
 */
export const planStrings = ({ keys, mainModules, chunkModules }) => {
  const parserModules = mainModules.filter(([file]) => CONFIG_MESSAGE_SOURCE_REGEX.test(file));
  const otherModules = mainModules.filter(([file]) => !CONFIG_MESSAGE_SOURCE_REGEX.test(file));
  const parserRefs = mergeReferences(parserModules.map(([, references]) => references));
  const otherRefs = mergeReferences(otherModules.map(([, references]) => references));

  const needed = new Set(
    keys.filter(
      (key) =>
        !key.includes('.') ||
        isReferenced(key, otherRefs) ||
        (!isConfigMessageKey(key) && isReferenced(key, parserRefs)),
    ),
  );

  const chunks = new Map(
    Object.entries(chunkModules).map(([name, modules]) => {
      const refs = mergeReferences(modules.map(([, references]) => references));

      // The configuration messages the schema checks are loaded with the rest of them
      const ownRefs = mergeReferences(
        modules
          .filter(([file]) => !CONFIG_MESSAGE_SOURCE_REGEX.test(file))
          .map(([, references]) => references),
      );

      return [
        name,
        new Set(
          keys.filter(
            (key) =>
              !needed.has(key) && isReferenced(key, isConfigMessageKey(key) ? ownRefs : refs),
          ),
        ),
      ];
    }),
  );

  const configMessages = keys.filter((key) => isConfigMessageKey(key) && !needed.has(key));

  chunks.set(
    CONFIG_MESSAGES_CHUNK,
    new Set([...(chunks.get(CONFIG_MESSAGES_CHUNK) ?? []), ...configMessages]),
  );

  const moved = new Set([...chunks.values()].flatMap((set) => [...set]));
  const main = new Set(keys.filter((key) => !moved.has(key)));

  return { main, chunks };
};

/**
 * Make sure no module can show a raw key: every literal key given to `_()` exists, and is in the
 * main bundle or the chunk of the module; no module of a chunk translates anything as it’s
 * evaluated, before the chunk has registered its strings; every chunk with strings registers them;
 * and no key is built in a way the split can’t follow.
 * @param {object} args Arguments.
 * @param {string[]} args.keys All the keys.
 * @param {StringPlan} args.plan Plan.
 * @param {[string, References][]} args.mainModules Paths and references of the main bundle’s
 * modules.
 * @param {Record<string, [string, References][]>} args.chunkModules Those of each chunk.
 * @param {Record<string, References>} args.entries References of the chunk entries.
 * @throws {Error} With every problem found.
 */
export const assertStringPlan = ({ keys, plan, mainModules, chunkModules, entries }) => {
  const allKeys = new Set(keys);
  /** @type {Set<string>} */
  const problems = new Set();

  /**
   * Check the modules of one bundle.
   * @param {[string, References][]} modules Paths and references of the modules.
   * @param {string} [chunkName] Chunk name, or `undefined` for the main bundle.
   */
  const check = (modules, chunkName) => {
    const own = chunkName ? plan.chunks.get(chunkName) : undefined;

    modules.forEach(([file, { calls, unreadable }]) => {
      const name = path.relative(process.cwd(), file);

      unreadable.forEach((template) => {
        problems.add(`${name} builds a key the split can’t follow: \`${template}\``);
      });

      calls
        // Sveltia UI has its own strings
        .filter(({ key }) => !key.startsWith('_sui.') && !key.endsWith('.') && !key.endsWith('_'))
        .forEach(({ key, topLevel }) => {
          if (!allKeys.has(key)) {
            problems.add(`${name} uses ${key}, which is not in the English strings`);
          } else if (chunkName && topLevel && !plan.main.has(key)) {
            problems.add(`${name} translates ${key} before the strings are registered`);
          } else if (
            !plan.main.has(key) &&
            !own?.has(key) &&
            !(isConfigMessageKey(key) && CONFIG_MESSAGE_SOURCE_REGEX.test(file))
          ) {
            problems.add(`${name} uses ${key}, which ${chunkName ?? 'the main bundle'} lacks`);
          }
        });
    });
  };

  check(mainModules);
  Object.entries(chunkModules).forEach(([chunkName, modules]) => check(modules, chunkName));

  plan.chunks.forEach((chunkKeys, chunkName) => {
    const query = `?chunk=${chunkName}`;
    const literals = [...(entries[chunkName]?.literals ?? [])];

    if (chunkKeys.size && !literals.some((literal) => literal.endsWith(query))) {
      problems.add(
        `The ${chunkName} chunk has strings but its entry doesn’t import \`en-US.yaml${query}\``,
      );
    }
  });

  if (problems.size) {
    throw new Error(`The English strings can’t be split:\n${[...problems].join('\n')}`);
  }
};

/**
 * The splits, each worked out on first use and kept by the analysis of the modules it was made
 * from, so a new analysis, see `resetAppChunkModules()`, leads to a new split.
 * @type {WeakMap<import('./chunk-modules.js').ChunkModules, StringPlan>}
 */
const stringPlans = new WeakMap();

/**
 * Get the split of the English strings for the builds.
 * @returns {StringPlan} Plan.
 * @throws {Error} If a module could show a raw key, see {@link assertStringPlan}.
 */
export const getStringPlan = () => {
  const appChunkModules = getAppChunkModules();
  const cachedPlan = stringPlans.get(appChunkModules);

  if (cachedPlan) {
    return cachedPlan;
  }

  const { mainFiles, chunkFiles } = appChunkModules;
  /** @type {Map<string, References>} */
  const cache = new Map();

  /**
   * Get the paths and references of the source modules among the given files.
   * @param {Set<string> | undefined} files Absolute paths.
   * @returns {[string, References][]} Paths and references.
   */
  const read = (files) =>
    [...(files ?? [])].filter(isCodeFile).map((file) => {
      const references = cache.get(file) ?? getReferences(getModuleCode(file));

      cache.set(file, references);

      return [file, references];
    });

  const keys = getMessageKeys(parseYAML(readFileSync(DEFAULT_STRINGS_FILE, 'utf-8')));
  const mainModules = read(mainFiles);

  const chunkModules = Object.fromEntries(
    APP_CHUNKS.map((name) => [name, read(chunkFiles.get(path.resolve(getChunkEntry(name))))]),
  );

  const entries = Object.fromEntries(
    APP_CHUNKS.map((name) => [name, getReferences(readFileSync(getChunkEntry(name), 'utf-8'))]),
  );

  const plan = planStrings({ keys, mainModules, chunkModules });

  assertStringPlan({ keys, plan, mainModules, chunkModules, entries });
  stringPlans.set(appChunkModules, plan);

  return plan;
};
