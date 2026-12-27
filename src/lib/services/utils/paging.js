import { sleep } from '@sveltia/utils/misc';

/**
 * Fetch results page by page, following the cursor each page returns, until a page has no next
 * cursor or the given number of pages is reached. Wait for a bit between pages to avoid hitting the
 * API rate limit, unless told otherwise.
 * @template T Result type.
 * @template C Cursor type, such as a continuation token, a URL or a page number.
 * @param {(cursor: C | undefined) => Promise<{ results: T[], next?: C | null }>} fetchPage
 * Function to fetch a page of results, given the cursor returned by the previous page, which is
 * `undefined` for the first page. The returned `next` cursor is empty on the last page.
 * @param {object} [options] Options.
 * @param {number} [options.maxPages] Maximum number of pages to fetch. Default: 10.
 * @param {number} [options.delay] Milliseconds to wait between pages, or `0` not to wait.
 * Default: 50.
 * @returns {Promise<{ results: T[], complete: boolean }>} Results of all the fetched pages, and
 * whether they are all of them: `false` if the reading stopped at the maximum number of pages while
 * another page followed.
 */
export const readPages = async (fetchPage, { maxPages = 10, delay = 50 } = {}) => {
  /** @type {T[]} */
  const results = [];
  /** @type {C | undefined} */
  let cursor;

  for (let page = 1; page <= maxPages; page += 1) {
    // eslint-disable-next-line no-await-in-loop
    const { results: pageResults, next } = await fetchPage(cursor);

    results.push(...pageResults);

    if (!next) {
      return { results, complete: true };
    }

    cursor = next;

    // Wait for a bit before requesting the next page
    if (delay && page < maxPages) {
      // eslint-disable-next-line no-await-in-loop
      await sleep(delay);
    }
  }

  return { results, complete: false };
};

/**
 * Fetch results page by page: see {@link readPages}.
 * @template T Result type.
 * @template C Cursor type, such as a continuation token, a URL or a page number.
 * @param {(cursor: C | undefined) => Promise<{ results: T[], next?: C | null }>} fetchPage
 * Function to fetch a page of results.
 * @param {object} [options] Options.
 * @param {number} [options.maxPages] Maximum number of pages to fetch. Default: 10.
 * @param {number} [options.delay] Milliseconds to wait between pages. Default: 50.
 * @returns {Promise<T[]>} Results of all the fetched pages.
 */
export const fetchPages = async (fetchPage, options) =>
  (await readPages(fetchPage, options)).results;

/**
 * Fetch the pages of a GraphQL connection from the last one back to the first, without waiting
 * between them. If there are more than can be read, it’s the oldest results that are left out.
 * @template T Result type.
 * @param {(cursor: string | undefined) => Promise<{ nodes: T[], pageInfo?: { hasPreviousPage:
 * boolean, startCursor?: string | null } }>} fetchPage Function to fetch the page before a cursor.
 * @param {object} [options] Options.
 * @param {number} [options.maxPages] Maximum number of pages to fetch. Default: 10.
 * @returns {Promise<T[]>} Results of all the fetched pages, in the order of the connection.
 */
export const fetchPagesBackward = async (fetchPage, { maxPages } = {}) => {
  const pages = await fetchPages(
    async (/** @type {string | undefined} */ cursor) => {
      const { nodes, pageInfo } = await fetchPage(cursor);

      return { results: [nodes], next: pageInfo?.hasPreviousPage ? pageInfo.startCursor : null };
    },
    { maxPages, delay: 0 },
  );

  return pages.reverse().flat();
};

/**
 * Get all the nodes of a GraphQL connection whose last page has been fetched, reading the earlier
 * pages if there are any: see {@link fetchPagesBackward}.
 * @template T Result type.
 * @param {{ nodes?: T[], pageInfo?: { hasPreviousPage: boolean, startCursor?: string | null } } |
 * null | undefined} connection Last page.
 * @param {(cursor: string) => Promise<{ nodes: T[], pageInfo?: { hasPreviousPage: boolean,
 * startCursor?: string | null } }>} fetchPage Function to fetch the page before a cursor.
 * @returns {Promise<T[]>} Nodes, in the order of the connection.
 */
export const completeConnection = async (connection, fetchPage) => {
  const { nodes = [], pageInfo } = connection ?? {};

  if (!pageInfo?.hasPreviousPage) {
    return nodes;
  }

  const earlier = await fetchPagesBackward((cursor) =>
    fetchPage(cursor ?? /** @type {string} */ (pageInfo.startCursor)),
  );

  return [...earlier, ...nodes];
};

/**
 * Fetch results by page number, starting at 1, until a page comes back with fewer results than the
 * page size, which marks it as the last one: see {@link readPages}. This suits a REST API that
 * pages a list without saying how many pages there are.
 * @template T Result type.
 * @param {(page: number) => Promise<T[]>} fetchPage Function to fetch the results of a page.
 * @param {object} options Options.
 * @param {number} options.pageSize Number of results a full page holds.
 * @param {number} [options.maxPages] Maximum number of pages to fetch. Default: 10.
 * @param {number} [options.delay] Milliseconds to wait between pages. Default: 50.
 * @returns {Promise<{ results: T[], complete: boolean }>} Results of all the fetched pages, and
 * whether they are all of them.
 */
export const readNumberedPages = (fetchPage, { pageSize, ...options }) =>
  readPages(async (/** @type {number | undefined} */ page = 1) => {
    const results = await fetchPage(page);

    return { results, next: results.length < pageSize ? undefined : page + 1 };
  }, options);
