import { createLicensedCredit } from '$lib/services/integrations/media-libraries/stock/credit';
import { createStockFetchers } from '$lib/services/integrations/media-libraries/stock/utils';
import { sanitizeFileName } from '$lib/services/utils/file';
import { getPlainText, isHttpURL } from '$lib/services/utils/string';

/**
 * @import { AssetMetadataLicense, ExternalAsset, MediaLibraryService } from '$lib/types/private';
 */

/**
 * @typedef {object} ImageInfo
 * @property {string} [thumburl] URL of the 1920px-wide thumbnail.
 * @property {string} [descriptionurl] File page URL.
 * @property {Record<string, { value?: string } | undefined>} [extmetadata] Metadata, whose values
 * may hold HTML.
 */

/**
 * @typedef {object} FetchResult
 * @property {number} pageid Page ID.
 * @property {string} title Page title, e.g. `File:Name.jpg`.
 * @property {number} index Position in the search results.
 * @property {ImageInfo[]} [imageinfo] Information on the file.
 */

/**
 * @typedef {object} FetchResponse
 * @property {{ pages?: FetchResult[] }} [query] Results, omitted if nothing matches.
 * @property {{ code?: string, info?: string }} [error] Error, sent with a successful HTTP status.
 */

const SERVICE_LABEL = 'Wikimedia Commons';
const ENDPOINT = 'https://commons.wikimedia.org/w/api.php';
/**
 * Filters applied to every search: raster images wider than the thumbnail that’s downloaded, under
 * a license that doesn’t impose conditions other than attribution. The license filter lets some
 * files with other licenses through, so {@link ALLOWED_LICENSE_REGEX} is what guarantees the
 * license.
 */
const SEARCH_FILTERS = 'filetype:bitmap filew:>1920 haslicense:unrestricted|attribution';
const FEATURED_FILTER = 'incategory:"Featured pictures on Wikimedia Commons"';

/**
 * Licenses that only require attribution at most: CC0, the public domain, and CC BY, including its
 * ported versions like `CC BY 3.0 de`. Anything else, like CC BY-SA, NC, ND or GFDL, is left out.
 */
const ALLOWED_LICENSE_REGEX =
  /^(?:CC0(?: 1\.0)?|Public domain|CC BY (?<version>\d\.\d)(?: (?<port>[a-z]+(?:-[a-z]+)*))?)$/;

/**
 * Query parameters of every request. The metadata is requested in the default language, English:
 * with `iiextmetadatalanguage`, the API renders the metadata of each file again, so a search can
 * take more than 10 seconds.
 * @type {Record<string, any>}
 */
const API_PARAMS = {
  action: 'query',
  format: 'json',
  formatversion: 2,
  // Allow cross-origin requests without credentials
  origin: '*',
  generator: 'search',
  // The File namespace
  gsrnamespace: 6,
  gsrlimit: 50,
  prop: 'imageinfo',
  iiprop: 'url|size|mime|extmetadata',
  iiurlwidth: 1920,
  iiextmetadatafilter: 'LicenseShortName|LicenseUrl|Artist|ImageDescription',
};

/**
 * Remove what could turn the user’s search terms into something else than words to search for: the
 * colons of search keywords, and a quotation mark that isn’t paired, which would swallow the
 * filters added after the terms.
 * @param {string} query Search query.
 * @returns {string} Search terms. Empty if the query only has punctuation or other symbols.
 */
export const getSearchTerms = (query) => {
  if (!/[\p{L}\p{N}\p{Extended_Pictographic}]/u.test(query)) {
    return '';
  }

  const terms = query.replace(/[\\:]/g, ' ');
  const pairedQuotes = terms.split('"').length % 2 === 1;

  return getPlainText(pairedQuotes ? terms : terms.replaceAll('"', ' '));
};

/**
 * Get the query parameters of a request.
 * @param {string} search Search terms or a filter.
 * @returns {Record<string, any>} Parameters.
 */
const getParams = (search) => ({ ...API_PARAMS, gsrsearch: `${search} ${SEARCH_FILTERS}` });

/**
 * Get the plain text of an HTML string, leaving out the hidden text some templates add.
 * @param {string} [html] HTML.
 * @returns {string} Text in a single line.
 */
const toPlainText = (html = '') => {
  // Parsing into a separate document doesn’t run scripts or load anything
  const { body } = new DOMParser().parseFromString(html, 'text/html');

  body
    .querySelectorAll('script, style, [style*="display:none"], [style*="display: none"]')
    .forEach((element) => element.remove());
  body.querySelectorAll('br, p, div, li, dt, dd, td, th').forEach((element) => {
    element.before(' ');
    element.after(' ');
  });

  return getPlainText(body.textContent);
};

/**
 * Get an absolute HTTP(S) URL in its normalized form, which is safe to put in HTML.
 * @param {string} [url] URL, which may be protocol-relative.
 * @returns {string | undefined} URL, or `undefined` if it’s not an HTTP(S) URL.
 */
const getHttpURL = (url) => {
  const absoluteURL = url?.startsWith('//') ? `https:${url}` : url;

  return isHttpURL(absoluteURL) ? URL.parse(/** @type {string} */ (absoluteURL))?.href : undefined;
};

/**
 * Get the license of a file, if it’s one that can be used.
 * @param {Required<ImageInfo>['extmetadata']} metadata Metadata of the file.
 * @returns {AssetMetadataLicense | undefined} License.
 */
const getLicense = (metadata) => {
  const name = metadata.LicenseShortName?.value?.trim() ?? '';
  const match = name.match(ALLOWED_LICENSE_REGEX);

  if (!match) {
    return undefined;
  }

  // The expression has named groups, so `groups` is always there
  const { version, port } = /** @type {Record<string, string | undefined>} */ (match.groups);
  let url = getHttpURL(metadata.LicenseUrl?.value);

  // A CC license has to be linked, so use the standard URL if the file doesn’t come with one
  if (!url && version) {
    url = `https://creativecommons.org/licenses/by/${version}/${port ? `${port}/` : ''}`;
  } else if (!url && name.startsWith('CC0')) {
    url = 'https://creativecommons.org/publicdomain/zero/1.0/';
  }

  return { name, url };
};

/**
 * Remove the tracking parameters from a URL.
 * @param {string} url URL.
 * @returns {string} URL without the parameters.
 */
const removeTrackingParams = (url) => {
  const cleanURL = new URL(url);

  [...cleanURL.searchParams.keys()]
    .filter((key) => key.startsWith('utm_'))
    .forEach((key) => cleanURL.searchParams.delete(key));

  return cleanURL.href;
};

/**
 * Get the name to save a file with.
 * @param {object} args Arguments.
 * @param {number} args.pageid Page ID, used if the title has nothing usable.
 * @param {string} args.name Title of the file without the extension.
 * @param {string} args.downloadURL URL of the thumbnail to download.
 * @returns {string} File name.
 */
const getFileName = ({ pageid, name, downloadURL }) => {
  // A TIFF, for example, is served as a JPEG, so the extension is taken from the thumbnail
  const extension =
    new URL(downloadURL).pathname.match(/\.([a-z\d]+)$/i)?.[1].toLowerCase() ?? 'jpg';

  // Keep the file name within the limit of file systems, even with multibyte characters
  const baseName = [...sanitizeFileName(name)].slice(0, 60).join('').trim();

  return `${baseName || `wikimedia-commons-${pageid}`}.${extension}`;
};

/**
 * Convert a single search result into the `ExternalAsset` format.
 * @param {FetchResult} result Search result.
 * @returns {ExternalAsset[]} The asset, or an empty array if the file can’t be offered.
 */
const parseResult = ({ pageid, title, imageinfo }) => {
  const { thumburl, descriptionurl, extmetadata = {} } = imageinfo?.[0] ?? {};
  const thumbnail = getHttpURL(thumburl);
  const pageURL = getHttpURL(descriptionurl);
  const license = getLicense(extmetadata);

  if (!thumbnail || !pageURL || !license) {
    return [];
  }

  const downloadURL = removeTrackingParams(thumbnail);
  const name = title.replace(/^File:/, '').replace(/\.[^.]+$/, '');

  return [
    {
      id: String(pageid),
      description: toPlainText(extmetadata.ImageDescription?.value) || name,
      // Only some thumbnail widths are served, and 500px is one of them
      previewURL: downloadURL.replace(/\/((?:[a-z\d]+-)*)1920px-(?=[^/]*$)/, '/$1500px-'),
      downloadURL,
      fileName: getFileName({ pageid, name, downloadURL }),
      kind: 'image',
      credit: createLicensedCredit({
        name: toPlainText(extmetadata.Artist?.value),
        serviceLabel: SERVICE_LABEL,
        url: pageURL,
        license,
      }),
      pageURL,
      license,
    },
  ];
};

/**
 * Parse an API response into ExternalAsset format.
 * @param {FetchResponse} response API response.
 * @returns {ExternalAsset[]} Assets.
 * @throws {Error} When the API reports an error. It’s thrown here, before the result is cached, as
 * the response comes with a successful HTTP status.
 */
export const parseResults = ({ query, error }) => {
  if (error) {
    throw new Error(`Wikimedia Commons API error: ${error.code}: ${error.info}`);
  }

  // The pages are not listed in the order of the search results
  return [...(query?.pages ?? [])].sort((a, b) => a.index - b.index).flatMap(parseResult);
};

/**
 * Fetch featured pictures, or search images. The API has a single endpoint for every request, and
 * the whole response is parsed, as it takes that to tell an error from no results.
 * @see https://www.mediawiki.org/wiki/API:Search
 * @see https://www.mediawiki.org/wiki/Help:CirrusSearch
 */
export const { list, search } = createStockFetchers({
  listURL: ENDPOINT,
  searchURL: ENDPOINT,
  /**
   * Get the query parameters to list featured pictures.
   * @returns {Record<string, any>} Parameters.
   */
  getListParams: () => getParams(FEATURED_FILTER),
  /**
   * Get the query parameters to search images. Featured pictures are listed if the query has
   * nothing to search for, as the filters alone match arbitrary images.
   * @param {string} query Search query.
   * @returns {Record<string, any>} Parameters.
   */
  getSearchParams: (query) => getParams(getSearchTerms(query) || FEATURED_FILTER),
  parseResults,
});

/**
 * @type {MediaLibraryService}
 */
export default {
  serviceType: 'stock_assets',
  serviceId: 'wikimedia_commons',
  serviceLabel: SERVICE_LABEL,
  serviceURL: 'https://commons.wikimedia.org/',
  showServiceLink: true,
  hotlinking: false,
  authType: 'none',
  list,
  search,
};
