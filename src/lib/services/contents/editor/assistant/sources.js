/**
 * Sources of an answer the AI Assistant has written after searching the web.
 */

/**
 * @import { WebSearchResult } from '$lib/types/private';
 */

/**
 * Web page an answer is based on.
 * @typedef {object} AssistantSource
 * @property {string} url URL of the page.
 * @property {string} title Title of the page, which can be empty.
 */

/**
 * Check whether a URL appears in a text, without being the start of a longer one. A trailing slash
 * makes no difference.
 * @param {string} text Text.
 * @param {string} url URL.
 * @returns {boolean} Result.
 */
const isCited = (text, url) => {
  const base = url.replace(/\/+$/, '');

  return text
    .split(base)
    .slice(1)
    .some((rest) => !/^\/?(?:[\w%#?&=+~/-]|[.:]\w)/.test(rest));
};

/**
 * Get the sources to keep with an answer: the pages found whose URL the answer mentions, or all of
 * them if it mentions none. Only the URL and title are kept.
 * @param {WebSearchResult[]} results Results of all the searches made while answering.
 * @param {string} answer Answer.
 * @returns {AssistantSource[]} Sources, one for each URL.
 */
export const getSources = (results, answer) => {
  /** @type {Map<string, AssistantSource>} */
  const byURL = new Map();

  results.forEach(({ url, title }) => {
    if (!byURL.has(url)) {
      byURL.set(url, { url, title });
    }
  });

  const sources = [...byURL.values()];
  const cited = sources.filter(({ url }) => isCited(answer, url));

  return cited.length ? cited : sources;
};
