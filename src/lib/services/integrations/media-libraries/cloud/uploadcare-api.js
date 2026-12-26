import { formatFileName } from '$lib/services/assets/file-name';
import { getAssetKind, isMediaKind } from '$lib/services/assets/kinds';
import {
  getPublicKey,
  LEGACY_CDN_ORIGIN,
} from '$lib/services/integrations/media-libraries/cloud/uploadcare';
import { resolveLibraryOptions } from '$lib/services/integrations/media-libraries/options';
import { splitIntoChunks } from '$lib/services/utils/array';
import { hmacSha256, toHex } from '$lib/services/utils/crypto';
import { assertResponseOK } from '$lib/services/utils/networking';
import { fetchPages } from '$lib/services/utils/paging';
import { forEachSequential } from '$lib/services/utils/scheduling';
import { encodeRFC3986, hasOrigin } from '$lib/services/utils/url';

/**
 * @import {
 * AssetKind,
 * ExternalAsset,
 * MediaLibraryFetchOptions,
 * MediaLibraryService,
 * } from '$lib/types/private';
 * @import { MediaField, UploadcareMediaLibrary } from '$lib/types/public';
 */

/**
 * @typedef {object} UploadcareResource
 * @property {string} uuid File UUID.
 * @property {string} original_filename Original file name.
 * @property {string} original_file_url Original file URL.
 * @property {number} size File size in bytes.
 * @property {string} mime_type MIME type.
 * @property {boolean} is_image Whether the file is an image.
 * @property {boolean} is_ready Whether the file is ready.
 * @property {object | null} content_info Content information with mime, image, video data.
 * @property {string} datetime_uploaded Upload timestamp.
 * @property {string | null} datetime_stored Storage timestamp.
 * @property {string | null} datetime_removed Removal timestamp.
 */

/**
 * Properties of a file read by {@link parseResults}: those of a REST API resource, or of a file
 * just uploaded, which the Upload API only returns the UUID of.
 * @typedef {Pick<UploadcareResource, 'uuid' | 'original_filename' | 'original_file_url' | 'size' |
 * 'mime_type' | 'datetime_uploaded'>} UploadcareFileInfo
 */

/**
 * @typedef {object} UploadcareListResponse
 * @property {UploadcareResource[]} results List of files.
 * @property {string | null} next Next page URL.
 * @property {number} total Total number of files.
 */

/**
 * Get the kind of an Uploadcare file. The media kinds come from the MIME type, which Uploadcare
 * detects from the content, and the other kinds from the file name, the way the other storage
 * services tell them. An SVG image is therefore an image, though Uploadcare doesn’t process it as
 * one.
 * @param {UploadcareFileInfo} file File.
 * @returns {AssetKind} Kind.
 */
const getFileKind = ({ mime_type: mimeType, original_filename: fileName }) => {
  const [type] = mimeType.split('/');

  return isMediaKind(type) ? /** @type {AssetKind} */ (type) : getAssetKind(fileName);
};

/**
 * Parse API results into ExternalAsset format.
 * @param {UploadcareFileInfo[]} results API results.
 * @param {object} [options] Additional options.
 * @param {MediaField} [options.fieldConfig] Field configuration for custom handling.
 * @returns {ExternalAsset[]} Assets.
 * @see https://decapcms.org/docs/uploadcare/#integration-settings
 * @see https://sveltiacms.app/docs/media/uploadcare
 */
export const parseResults = (results, { fieldConfig } = {}) => {
  const libOptions = resolveLibraryOptions('uploadcare', fieldConfig);

  const {
    settings: { autoFilename = false, defaultOperations = undefined } = {},
    config: { cdnBase = undefined } = {},
  } = libOptions || {};

  return results.map((result) => {
    const {
      uuid,
      original_filename: fileName,
      original_file_url: url,
      mime_type: mimeType,
      datetime_uploaded: timestamp,
      size,
    } = result;

    const baseURL = `${new URL(cdnBase ?? url).origin}/${uuid}/`;
    const isImage = mimeType.startsWith('image/');

    return {
      id: uuid,
      description: fileName,
      previewURL: `${baseURL}${isImage ? '-/preview/400x400/' : ''}`,
      // The file name is encoded, as it can contain characters like `#` or `%` that would end or
      // garble the URL path, or a space or parenthesis that would break a Markdown link
      downloadURL:
        `${baseURL}${isImage && defaultOperations ? `-${defaultOperations}` : ''}` +
        `${autoFilename ? encodeRFC3986(fileName) : ''}`,
      fileName,
      lastModified: new Date(timestamp),
      size,
      kind: getFileKind(result),
    };
  });
};

/**
 * Get the Uploadcare API keys for a request.
 * @param {MediaLibraryFetchOptions} options Options containing the secret key (apiKey).
 * @param {object} [args] Arguments.
 * @param {boolean} [args.secretKeyRequired] Whether to require the secret key.
 * @returns {{ publicKey: string, secretKey: string }} Public key and secret key.
 * @throws {Error} When the public key is not configured, or the required secret key is not
 * provided.
 */
const getKeys = ({ fieldConfig, apiKey: secretKey }, { secretKeyRequired = true } = {}) => {
  const publicKey = getPublicKey(fieldConfig);

  if (!publicKey) {
    throw new Error('Uploadcare public key is not configured');
  }

  if (secretKeyRequired && !secretKey) {
    throw new Error('Uploadcare secret key is not provided');
  }

  return { publicKey, secretKey };
};

/**
 * Origin of the REST API, the only one the secret key may be sent to.
 */
const API_ORIGIN = 'https://api.uploadcare.com';

/**
 * Get the headers for a REST API request.
 * @param {{ publicKey: string, secretKey: string }} keys Public key and secret key.
 * @returns {Record<string, string>} Headers.
 * @see https://uploadcare.com/api-refs/rest-api/v0.7.0/#section/Authentication
 */
const getRESTHeaders = ({ publicKey, secretKey }) => ({
  Accept: 'application/vnd.uploadcare-v0.7+json',
  Authorization: `Uploadcare.Simple ${publicKey}:${secretKey}`,
});

/**
 * Get the origin of the CDN the project serves its files from: a subdomain of its own, like
 * `https://demo.ucarecd.net`, or the legacy `https://ucarecdn.com`. The Upload API only returns the
 * file UUIDs, so the origin is read from the URL the REST API gives for one of the uploaded files,
 * which uses the domain the project currently serves files from.
 * @param {string} uuid UUID of an uploaded file.
 * @param {{ publicKey: string, secretKey: string }} keys Public key and secret key.
 * @returns {Promise<string>} Origin. The legacy one if the file info can’t be fetched.
 * @see https://uploadcare.com/docs/api/rest/file/info/
 * @see https://uploadcare.com/docs/delivery/cdn/
 */
const getCDNOrigin = async (uuid, keys) => {
  try {
    const response = await fetch(`https://api.uploadcare.com/files/${uuid}/`, {
      headers: getRESTHeaders(keys),
    });

    if (response.ok) {
      /** @type {UploadcareResource} */
      const { original_file_url: url } = await response.json();

      if (url) {
        return new URL(url).origin;
      }
    }
  } catch {
    // The files have been uploaded anyway, so fall back to the legacy CDN
  }

  return LEGACY_CDN_ORIGIN;
};

/**
 * Fetch files from Uploadcare API with pagination.
 * @param {MediaLibraryFetchOptions} options Options containing the secret key (apiKey) and kind.
 * @param {object} [config] Additional configuration.
 * @param {number} [config.maxPages] Maximum number of pages to fetch. Default: 10.
 * @param {(file: UploadcareResource) => boolean} [config.filter] Optional filter function.
 * @returns {Promise<ExternalAsset[]>} Assets.
 * @see https://uploadcare.com/api-refs/rest-api/v0.7.0/#tag/File/operation/filesList
 */
export const fetchFiles = async (options, { maxPages = 10, filter } = {}) => {
  const { kind, fieldConfig } = options;
  const headers = getRESTHeaders(getKeys(options, { secretKeyRequired: false }));

  const params = new URLSearchParams({
    limit: '100',
    ordering: '-datetime_uploaded',
    stored: 'true',
  });

  const allResults = await fetchPages(
    async (/** @type {string | undefined} */ nextUrl) => {
      const response = await fetch(nextUrl ?? `https://api.uploadcare.com/files/?${params}`, {
        headers,
      });

      await assertResponseOK(response, 'Failed to fetch files');

      /** @type {UploadcareListResponse} */
      const data = await response.json();
      // Apply filters: first kind filter if specified, then custom filter if provided
      let { results } = data;

      if (kind) {
        results = results.filter((file) => getFileKind(file) === kind);
      }

      if (filter) {
        results = results.filter(filter);
      }

      // The next page is requested with the secret key, so a URL from the response is only followed
      // if it points to the API itself
      const next = hasOrigin(data.next, API_ORIGIN) ? data.next : undefined;

      return { results, next };
    },
    { maxPages },
  );

  return parseResults(allResults, { fieldConfig });
};

/**
 * List files from Uploadcare.
 * @param {MediaLibraryFetchOptions} options Options containing the secret key (apiKey).
 * @returns {Promise<ExternalAsset[]>} Assets.
 */
export const list = async (options) => fetchFiles(options);

/**
 * Search files in Uploadcare. Since Uploadcare doesn’t have a built-in search API,
 * this implementation fetches files and filters them client-side by filename.
 * @param {string} query Search query.
 * @param {MediaLibraryFetchOptions} options Options containing the secret key (apiKey).
 * @returns {Promise<ExternalAsset[]>} Assets.
 */
export const search = async (query, options) => {
  const lowerQuery = query.toLowerCase();
  /**
   * Filter files by filename.
   * @param {UploadcareResource} file File to check.
   * @returns {boolean} Whether the file matches the query.
   */
  const filter = (file) => file.original_filename.toLowerCase().includes(lowerQuery);

  return fetchFiles(options, { filter });
};

/**
 * Generate a secure signature for Uploadcare upload.
 * @param {string} secretKey Secret key.
 * @param {number} expire Expiration timestamp.
 * @returns {Promise<string>} Signature.
 * @see https://uploadcare.com/docs/security/secure-uploads/
 */
export const generateSignature = async (secretKey, expire) =>
  toHex(await hmacSha256(secretKey, String(expire)));

/**
 * Build the form data of a signed upload of the given files. Each file is added under its formatted
 * name, which is also the key of the response. A file whose name is taken by an earlier file is
 * renamed, otherwise the response would have one key for both.
 * @param {File[]} files Files to upload.
 * @param {object} params Parameters.
 * @param {string} params.publicKey Public key.
 * @param {string} params.signature Upload signature.
 * @param {number} params.expire Expiration timestamp of the signature.
 * @returns {{ formData: FormData, fileMap: Map<string, File> }} Form data, and the files keyed by
 * the form field name they are uploaded under.
 * @see https://uploadcare.com/api-refs/upload-api/#tag/Upload/operation/baseUpload
 */
const buildUploadForm = (files, { publicKey, signature, expire }) => {
  const formData = new FormData();
  /** @type {Map<string, File>} */
  const fileMap = new Map();

  formData.append('UPLOADCARE_PUB_KEY', publicKey);
  formData.append('UPLOADCARE_STORE', '1');
  formData.append('signature', signature);
  formData.append('expire', String(expire));

  files.forEach((file) => {
    const fileName = formatFileName(file.name, { assetNamesInSameFolder: [...fileMap.keys()] });

    fileMap.set(fileName, file);
    formData.append(fileName, file);
  });

  return { formData, fileMap };
};

/**
 * Describe a file just uploaded the way {@link parseResults} reads it, as the Upload API only
 * returns its UUID.
 * @param {object} params Parameters.
 * @param {string} params.fileName Name the file was uploaded under.
 * @param {string} params.uuid UUID of the uploaded file.
 * @param {File} [params.file] Uploaded file.
 * @param {string} params.cdnOrigin Origin of the CDN the file is served from.
 * @param {string} params.uploadedAt Upload timestamp.
 * @returns {UploadcareFileInfo} File info.
 */
const toUploadedResource = ({ fileName, uuid, file, cdnOrigin, uploadedAt }) => ({
  uuid,
  original_filename: fileName,
  original_file_url: `${cdnOrigin}/${uuid}/${fileName}`,
  size: file?.size || 0,
  mime_type: file?.type || 'application/octet-stream',
  datetime_uploaded: uploadedAt,
});

/**
 * Upload files to Uploadcare.
 * @param {File[]} files Files to upload.
 * @param {MediaLibraryFetchOptions} options Options containing the secret key (apiKey).
 * @returns {Promise<ExternalAsset[]>} Uploaded assets.
 * @see https://uploadcare.com/api-refs/upload-api/#tag/Upload/operation/baseUpload
 * @see https://uploadcare.com/docs/security/secure-uploads/
 */
export const upload = async (files, options) => {
  if (files.length === 0) {
    return [];
  }

  const { fieldConfig } = options;
  const keys = getKeys(options);
  const { publicKey, secretKey } = keys;
  // Generate signature for secure upload (expires in 30 minutes)
  const expire = Math.floor(Date.now() / 1000) + 1800;
  const signature = await generateSignature(secretKey, expire);
  const { formData, fileMap } = buildUploadForm(files, { publicKey, signature, expire });

  const response = await fetch('https://upload.uploadcare.com/base/', {
    method: 'POST',
    body: formData,
  });

  await assertResponseOK(response, 'Failed to upload files');

  /** @type {[string, string][]} */
  const entries = Object.entries(await response.json()).filter(
    ([key]) => !key.startsWith('UPLOADCARE_'),
  );

  // The options and their `config` exist, as the public key has been read from them
  const { cdnBase } = /** @type {Record<string, any>} */ (
    /** @type {UploadcareMediaLibrary} */ (resolveLibraryOptions('uploadcare', fieldConfig)).config
  );

  // A configured CDN base is used in place of the origin, so there’s no need to look it up then
  const cdnOrigin =
    cdnBase === undefined && entries.length
      ? await getCDNOrigin(entries[0][1], keys)
      : LEGACY_CDN_ORIGIN;

  const uploadedAt = new Date().toISOString();

  // Handle both single and multiple file responses
  const uploadedFiles = entries.map(([fileName, uuid]) =>
    toUploadedResource({ fileName, uuid, file: fileMap.get(fileName), cdnOrigin, uploadedAt }),
  );

  return parseResults(uploadedFiles, { fieldConfig });
};

/**
 * Delete files from Uploadcare. The files are removed from storage in batches, as the REST API
 * accepts up to 100 UUIDs per request.
 * @param {ExternalAsset[]} assets Assets to delete. The `id` of each asset is the file UUID.
 * @param {MediaLibraryFetchOptions} options Options containing the secret key (apiKey).
 * @returns {Promise<void>}
 * @see https://uploadcare.com/api-refs/rest-api/v0.7.0/#tag/File/operation/filesDelete
 */
export const deleteFiles = async (assets, options) => {
  const headers = { ...getRESTHeaders(getKeys(options)), 'Content-Type': 'application/json' };

  const batches = splitIntoChunks(
    assets.map(({ id }) => id),
    100,
  );

  // Wait for a bit before sending the next batch
  await forEachSequential(
    batches,
    async (batch) => {
      const response = await fetch('https://api.uploadcare.com/files/storage/', {
        method: 'DELETE',
        headers,
        body: JSON.stringify(batch),
      });

      await assertResponseOK(response, 'Failed to delete files');
    },
    { delay: 50 },
  );

  return undefined;
};

/**
 * Operations of the Uploadcare service, kept in the `cloud-storage` chunk with the requests they
 * make, and called through the service in `uploadcare.js`.
 * @type {Pick<Required<MediaLibraryService>, 'list' | 'search' | 'upload' | 'delete'>}
 */
export const uploadcareOperations = { list, search, upload, delete: deleteFiles };
