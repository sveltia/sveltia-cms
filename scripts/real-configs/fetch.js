/**
 * Download the CMS configuration of real sites, and the files of their repositories that may hold
 * it, so `check.test.js` can run the configuration editor’s code on them offline.
 *
 * Usage: `pnpm real-configs:fetch <sites.json> [--limit <n>] [--refresh]`.
 *
 * The sites file is a list of objects with a `url` and a `repository`, like the showcase list of
 * the documentation site. For each site, the script loads the site’s `/admin/` page and reads its
 * `cms-config-url` links, falling back to `admin/config.yml`, as the CMS does. It downloads the
 * configuration file the site serves, then lists the files of the GitHub repository with the API,
 * and downloads those named like the configuration file, which are the ones the editor could find.
 *
 * Everything goes in `.cache/real-configs/<site>/`, which is gitignored. A site already there is
 * skipped unless `--refresh` is given, so a run can be resumed, and checks rerun offline. GitLab
 * repositories are listed as skipped. The GitHub token comes from `GITHUB_TOKEN`, or from
 * `gh auth token`; one without any scope is enough for public repositories.
 */

import { execSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { CACHE_DIR } from './shared.js';

const USER_AGENT = 'sveltia-cms-config-check';
const TIMEOUT = 20_000;
const CONCURRENCY = 6;
/**
 * How many files named like the configuration file are downloaded from a repository at most, which
 * keeps a monorepo with a file in every package from taking long.
 */
const MAX_CANDIDATE_FILES = 30;
const args = process.argv.slice(2);
const limitIndex = args.indexOf('--limit');

// The first argument that is neither an option nor the value of `--limit`
const sitesPath = args.find(
  (arg, index) => !arg.startsWith('--') && (limitIndex === -1 || index !== limitIndex + 1),
);

const limit = limitIndex === -1 ? Infinity : Number(args[limitIndex + 1]);
const refresh = args.includes('--refresh');

/**
 * Get the GitHub token.
 * @returns {string} Token.
 * @throws {Error} If there’s none.
 */
const getToken = () => {
  if (process.env.GITHUB_TOKEN) {
    return process.env.GITHUB_TOKEN;
  }

  try {
    return execSync('gh auth token', { encoding: 'utf8' }).trim();
  } catch {
    throw new Error('Set GITHUB_TOKEN, or sign in with the GitHub CLI, to list the repositories.');
  }
};

/**
 * Fetch a URL with a timeout.
 * @param {string} url URL.
 * @param {RequestInit} [init] Options.
 * @returns {Promise<Response>} Response.
 */
const fetchWithTimeout = (url, init = {}) =>
  fetch(url, {
    ...init,
    headers: { 'User-Agent': USER_AGENT, ...init.headers },
    redirect: 'follow',
    signal: AbortSignal.timeout(TIMEOUT),
  });

/**
 * Get the name a site’s cache folder has, from its URL.
 * @param {string} url Site URL.
 * @returns {string} Folder name.
 */
const getSiteKey = (url) =>
  url
    .replace(/^https?:\/\//, '')
    .replace(/[^\w.-]+/g, '_')
    .replace(/_+$/, '');

/**
 * Read the configuration file URLs from the CMS page, as the CMS does with its `cms-config-url`
 * links.
 * @param {string} html HTML of the page.
 * @param {string} pageURL URL of the page.
 * @returns {{ url: string, type: string | undefined }[]} Links, or one to `config.yml` next to the
 * page if there are none.
 */
const getConfigLinks = (html, pageURL) => {
  const links = [...html.matchAll(/<link\b[^>]*>/gi)]
    .map(([tag]) => tag)
    .filter((tag) => /\brel=["']?cms-config-url["']?/i.test(tag))
    .map((tag) => ({
      href: tag.match(/\bhref=["']([^"']+)["']/i)?.[1],
      type: tag.match(/\btype=["']([^"']+)["']/i)?.[1],
    }))
    .filter(({ href }) => href)
    .map(({ href, type }) => ({ url: new URL(/** @type {string} */ (href), pageURL).href, type }));

  return links.length ? links : [{ url: new URL('config.yml', pageURL).href, type: undefined }];
};

/**
 * Call the GitHub API.
 * @param {string} path API path.
 * @param {string} token Token.
 * @returns {Promise<any>} Response body.
 */
const callGitHub = async (path, token) => {
  const response = await fetchWithTimeout(`https://api.github.com${path}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
  });

  if (!response.ok) {
    throw new Error(`GitHub API ${path}: ${response.status}`);
  }

  return response.json();
};

/**
 * Download what the checks need for a site.
 * @param {{ url: string, repository?: string, name?: string }} site Site.
 * @param {string} token GitHub token.
 * @returns {Promise<Record<string, any>>} What was found, also saved as `site.json`.
 */
const fetchSite = async (site, token) => {
  const dir = join(CACHE_DIR, getSiteKey(site.url));
  /** @type {Record<string, any>} */
  const meta = { name: site.name, url: site.url, repository: site.repository };

  await rm(dir, { recursive: true, force: true });
  await mkdir(join(dir, 'files'), { recursive: true });

  /**
   * Save what has been found.
   * @returns {Promise<void>} Nothing.
   */
  const save = () => writeFile(join(dir, 'site.json'), `${JSON.stringify(meta, null, 2)}\n`);
  const repoMatch = site.repository?.match(/^https:\/\/github\.com\/([^/]+)\/([^/#?]+)/);

  if (!repoMatch) {
    meta.status = site.repository ? 'unsupported_repository' : 'no_repository';
    await save();

    return meta;
  }

  // The CMS page and the configuration file it serves
  try {
    // A site at a path, like `https://example.com/help`, has its CMS page under that path
    const pageURL = new URL('admin/', site.url.replace(/\/?$/, '/')).href;
    const page = await fetchWithTimeout(pageURL);

    if (!page.ok) {
      throw new Error(`${page.status}`);
    }

    meta.pageURL = page.url;
    meta.configLinks = getConfigLinks(await page.text(), page.url);
  } catch (/** @type {any} */ ex) {
    meta.status = 'no_cms_page';
    meta.error = ex.message;
    await save();

    return meta;
  }

  const [configLink] = meta.configLinks;

  try {
    const response = await fetchWithTimeout(configLink.url);

    if (!response.ok) {
      throw new Error(`${response.status}`);
    }

    meta.configURL = response.url;
    meta.configContentType = response.headers.get('content-type');
    await writeFile(join(dir, 'served.txt'), await response.text());
  } catch (/** @type {any} */ ex) {
    meta.status = 'no_config';
    meta.error = ex.message;
    await save();

    return meta;
  }

  // The repository’s files named like the configuration file
  const [, owner, repo] = repoMatch;

  try {
    const { default_branch: branch } = await callGitHub(`/repos/${owner}/${repo}`, token);

    const tree = await callGitHub(
      `/repos/${owner}/${repo}/git/trees/${encodeURIComponent(branch)}?recursive=1`,
      token,
    );

    /** @type {string[]} */
    const paths = tree.tree.filter((item) => item.type === 'blob').map((item) => item.path);
    const fileName = basename(new URL(configLink.url).pathname);
    const candidates = paths.filter((path) => basename(path) === fileName);

    meta.branch = branch;
    meta.treeTruncated = !!tree.truncated;
    meta.candidates = candidates.slice(0, MAX_CANDIDATE_FILES);
    await writeFile(join(dir, 'tree.json'), `${JSON.stringify(paths)}\n`);

    await Promise.all(
      meta.candidates.map(async (/** @type {string} */ path, /** @type {number} */ index) => {
        const url = `https://raw.githubusercontent.com/${owner}/${repo}/${encodeURIComponent(
          branch,
        )}/${path.split('/').map(encodeURIComponent).join('/')}`;

        const response = await fetchWithTimeout(url);

        if (response.ok) {
          await writeFile(join(dir, 'files', `${index}.txt`), await response.text());
        }
      }),
    );
  } catch (/** @type {any} */ ex) {
    meta.status = 'no_repository_access';
    meta.error = ex.message;
    await save();

    return meta;
  }

  meta.status = 'fetched';
  await save();

  return meta;
};

/**
 * Run the given tasks with a limited number at a time.
 * @template T
 * @param {T[]} items Items.
 * @param {(item: T) => Promise<void>} task Task.
 */
const runPool = async (items, task) => {
  const queue = [...items];

  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let item = queue.shift(); item !== undefined; item = queue.shift()) {
        // eslint-disable-next-line no-await-in-loop
        await task(item);
      }
    }),
  );
};

/**
 * Download what the checks need for every site of the list given on the command line.
 * @throws {Error} If no list is given.
 */
const main = async () => {
  if (!sitesPath) {
    throw new Error('Usage: node scripts/real-configs/fetch.js <sites.json> [--limit <n>]');
  }

  const token = getToken();
  /** @type {{ url: string, repository?: string, name?: string }[]} */
  const sites = JSON.parse(await readFile(sitesPath, 'utf8')).slice(0, limit);
  let done = 0;

  await mkdir(CACHE_DIR, { recursive: true });

  await runPool(sites, async (site) => {
    const cached = join(CACHE_DIR, getSiteKey(site.url), 'site.json');

    if (refresh || !existsSync(cached)) {
      const { status } = await fetchSite(site, token);

      // eslint-disable-next-line no-console
      console.info(`[${(done += 1)}/${sites.length}] ${status} ${site.url}`);
    } else {
      done += 1;
    }
  });
};

await main();
