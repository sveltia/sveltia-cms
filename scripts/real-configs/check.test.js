/**
 * Run the configuration editor’s code on the configurations of real sites, downloaded with
 * `fetch.js`, and report how it fares: whether it finds the file in the repository, whether the
 * file can be edited, whether the configuration has errors, and whether saving it unchanged would
 * keep it as it is.
 *
 * Usage: `pnpm real-configs:check`.
 *
 * It writes `report.json` and `report.md` to `.cache/real-configs/`. It never fails on what it
 * finds, only on a crash of its own, so the report always covers every site.
 */

import { existsSync } from 'node:fs';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import equal from 'fast-deep-equal';
import { expect, test } from 'vitest';

import { serializeConfig } from '$lib/services/config/editor/format';
import { locateConfigFile } from '$lib/services/config/editor/locator';
import { cloneConfig, prepareConfigFile } from '$lib/services/config/editor/session';
import { validateConfig } from '$lib/services/config/editor/validate';
import { getConfigFileType, parseConfigText } from '$lib/services/config/loader';
import { tomlLibrary } from '$lib/services/contents/file/toml';

import { CACHE_DIR } from './shared.js';

/**
 * @import { ConfigFileSource } from '$lib/services/config/source';
 */

/**
 * Check one site.
 * @param {string} dir Cache folder of the site.
 * @returns {Promise<Record<string, any>>} Result.
 */
const checkSite = async (dir) => {
  const meta = JSON.parse(await readFile(join(dir, 'site.json'), 'utf8'));
  /** @type {Record<string, any>} */
  const result = { name: meta.name, url: meta.url, repository: meta.repository };

  if (meta.status !== 'fetched') {
    return { ...result, outcome: `skipped:${meta.status}`, error: meta.error };
  }

  if (meta.configLinks.length > 1) {
    return { ...result, outcome: 'blocked:multiple_files' };
  }

  const [link] = meta.configLinks;
  const text = await readFile(join(dir, 'served.txt'), 'utf8');

  /** @type {ConfigFileSource} */
  const source = {
    url: meta.configURL,
    // The type the CMS records for the configuration editor
    type: getConfigFileType(new URL(link.url), link.type, text),
    text,
  };

  // A page served in place of a missing file, as the site likely gives its configuration to
  // `CMS.init()` instead
  if (/^\s*</.test(source.text)) {
    return { ...result, outcome: 'skipped:html_served' };
  }

  /** @type {Record<string, any>} */
  let served;

  try {
    served = /** @type {Record<string, any>} */ (parseConfigText(source.text, source.type));
  } catch {
    return { ...result, outcome: 'served_unparsable' };
  }

  if (typeof served.backend?.private_config === 'string') {
    return { ...result, outcome: 'blocked:private_config' };
  }

  // The editor reads files relative to the root directory, like the backend does
  const rootDir = typeof served.backend?.root_dir === 'string' ? served.backend.root_dir : '';
  /** @type {Map<string, string>} */
  const files = new Map();

  await Promise.all(
    meta.candidates.map(async (/** @type {string} */ path, /** @type {number} */ index) => {
      const file = join(dir, 'files', `${index}.txt`);

      if (existsSync(file)) {
        files.set(path, await readFile(file, 'utf8'));
      }
    }),
  );

  /**
   * Read a file of the repository, as the backend would.
   * @param {string} path Path relative to the root directory.
   * @returns {Promise<string | undefined>} Content, or `undefined` if there’s no such file.
   */
  const fetchFileText = async (path) => files.get(rootDir ? `${rootDir}/${path}` : path);
  const file = await locateConfigFile({ source, fetchFileText });

  if (!file) {
    /** @type {string[]} */
    const tree = JSON.parse(await readFile(join(dir, 'tree.json'), 'utf8'));
    const fileName = new URL(source.url).pathname.split('/').pop();

    // A file built by a script, like Astro’s `src/pages/admin/config.yml.ts`, can’t be edited
    const generator = tree.find(
      (path) => /\.[cm]?[jt]s$/.test(path) && path.includes(`${fileName}.`),
    );

    return {
      ...result,
      outcome: generator ? 'not_found:generated' : 'not_found',
      candidates: meta.candidates,
      generator,
      rootDir,
    };
  }

  Object.assign(result, { path: file.path, matched: file.matched });

  const session = await prepareConfigFile(source, file);

  if (session.status !== 'ready') {
    return { ...result, outcome: `blocked:${session.status}` };
  }

  const { config, hasComments } = session;
  const { errors, warnings } = validateConfig(cloneConfig(config));
  // Saving the configuration unchanged, which the editor does in the format of the file
  /** @type {string | undefined} */
  let savedText;
  /** @type {string | undefined} */
  let roundTripError;

  try {
    savedText = serializeConfig(cloneConfig(config), {
      type: source.type,
      originalText: file.text,
    });

    if (!equal(parseConfigText(savedText, source.type), config)) {
      roundTripError = 'changed';
    }
  } catch (/** @type {any} */ ex) {
    roundTripError = ex.message;
  }

  return {
    ...result,
    outcome: roundTripError ? 'round_trip_failed' : 'ok',
    type: source.type,
    hasComments,
    rewritten: savedText !== undefined && savedText !== file.text,
    roundTripError,
    errors,
    warnings,
  };
};

/**
 * Count the values.
 * @param {string[]} values Values.
 * @returns {[string, number][]} Values and their counts, the most frequent first.
 */
const count = (values) =>
  Object.entries(
    values.reduce(
      (/** @type {Record<string, number>} */ counts, value) => ({
        ...counts,
        [value]: (counts[value] ?? 0) + 1,
      }),
      {},
    ),
  ).sort(([, a], [, b]) => b - a);

/**
 * Turn the results into a Markdown report.
 * @param {Record<string, any>[]} results Results.
 * @returns {string} Report.
 */
const toMarkdown = (results) => {
  const checked = results.filter(({ outcome }) => !outcome.startsWith('skipped:'));

  const ready = results.filter(
    ({ outcome }) => outcome === 'ok' || outcome === 'round_trip_failed',
  );

  const withErrors = ready.filter(({ errors }) => errors.length);

  /** @type {string[]} */
  const lines = [
    '# Configuration editor on real sites',
    '',
    `${results.length} sites, ${checked.length} checked, ${ready.length} editable.`,
    '',
    '## Outcomes',
    '',
    ...count(results.map(({ outcome }) => outcome)).map(([key, n]) => `- ${key}: ${n}`),
    '',
    '## Editable files',
    '',
    `- Found as served: ${ready.filter(({ matched }) => matched).length}`,
    `- Differing from the served file: ${ready.filter(({ matched }) => !matched).length}`,
    `- With comments, lost on save: ${ready.filter(({ hasComments }) => hasComments).length}`,
    `- Rewritten by an unchanged save: ${ready.filter(({ rewritten }) => rewritten).length}`,
    `- With validation errors: ${withErrors.length}`,
    '',
    '## Round-trip failures',
    '',
    ...results
      .filter(({ outcome }) => outcome === 'round_trip_failed')
      .map(({ url, path, roundTripError }) => `- ${url} \`${path}\`: ${roundTripError}`),
    '',
    '## Validation errors, most frequent first',
    '',
    ...count(withErrors.flatMap(({ errors }) => errors)).map(
      ([message, n]) => `- ${n} × ${message.replaceAll('\n', ' ')}`,
    ),
    '',
    '## Not found',
    '',
    ...results
      .filter(({ outcome }) => outcome.startsWith('not_found'))
      .map(
        ({ url, candidates, generator, rootDir }) =>
          `- ${url}${rootDir ? ` (root_dir: ${rootDir})` : ''}: ${
            generator
              ? `generated by ${generator}`
              : candidates.join(', ') || 'no file of that name'
          }`,
      ),
    '',
  ];

  return lines.join('\n');
};

test('the configuration editor on real sites', { timeout: 600_000 }, async () => {
  await tomlLibrary.load();

  const dirs = existsSync(CACHE_DIR)
    ? (await readdir(CACHE_DIR, { withFileTypes: true }))
        .filter(
          (entry) => entry.isDirectory() && existsSync(join(CACHE_DIR, entry.name, 'site.json')),
        )
        .map((entry) => join(CACHE_DIR, entry.name))
    : [];

  /** @type {Record<string, any>[]} */
  const results = [];

  // eslint-disable-next-line no-restricted-syntax
  for (const dir of dirs) {
    try {
      // eslint-disable-next-line no-await-in-loop
      results.push(await checkSite(dir));
    } catch (/** @type {any} */ ex) {
      results.push({ url: dir, outcome: 'crashed', error: ex.stack ?? ex.message });
    }
  }

  await writeFile(join(CACHE_DIR, 'report.json'), `${JSON.stringify(results, null, 2)}\n`);
  await writeFile(join(CACHE_DIR, 'report.md'), toMarkdown(results));

  // eslint-disable-next-line no-console
  console.info(`Checked ${results.length} sites. See ${CACHE_DIR}/report.md`);

  expect(results.filter(({ outcome }) => outcome === 'crashed')).toEqual([]);
});
