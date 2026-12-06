import { getAssetKind } from '$lib/services/assets/kinds';
import { buildContainerUrl } from '$lib/services/integrations/media-libraries/cloud/azure-blob-storage';
import { getRelativeKey } from '$lib/services/integrations/media-libraries/cloud/shared/keys';
import { createObjectStorageOperations } from '$lib/services/integrations/media-libraries/cloud/shared/object-storage';
import { parseXml, toArray } from '$lib/services/integrations/media-libraries/cloud/shared/xml';
import { getBaseName } from '$lib/services/utils/file';
import { assertResponseOK } from '$lib/services/utils/networking';
import { encodePathSegments, trimTrailingSlashes } from '$lib/services/utils/url';

/**
 * @import { ExternalAsset } from '$lib/types/private';
 * @import { AzureMediaLibrary } from '$lib/types/public';
 * @import {
 * ObjectStorageProvider,
 * } from '$lib/services/integrations/media-libraries/cloud/shared/object-storage';
 * @import {
 * ObjectStorageOperations,
 * } from '$lib/services/integrations/media-libraries/cloud/shared/service';
 */

/**
 * A blob entry in the `List Blobs` response.
 * @typedef {object} AzureBlob
 * @property {string} Name Blob name, including any virtual directory within the container.
 * @property {Record<string, string>} [Properties] Blob properties, such as `Last-Modified`,
 * `Content-Length` and `Content-Type`.
 */

/**
 * Number of blobs to request per `List Blobs` call. The service caps the value at 5000.
 */
const MAX_RESULTS = 1000;

/**
 * Build a request URL with the SAS token appended. The token is used as given, rather than parsed
 * and re-serialized, because the percent-encoding of its `sig` parameter must be preserved exactly
 * for the signature to remain valid.
 * @param {object} params Parameters.
 * @param {string} params.url Base URL without a query string.
 * @param {string} params.token SAS token, with or without the leading `?`.
 * @param {URLSearchParams} [params.searchParams] Additional query parameters.
 * @returns {string} Authorized URL.
 */
export const buildRequestUrl = ({ url, token, searchParams }) => {
  const query = [searchParams?.toString(), token.trim().replace(/^[?&]/, '')]
    .filter(Boolean)
    .join('&');

  return `${url}?${query}`;
};

/**
 * Build the Blob service URL of a blob, with the SAS token appended.
 * @param {AzureMediaLibrary} config Azure Blob Storage configuration.
 * @param {string} key Blob name.
 * @param {string} token SAS token.
 * @returns {string} Authorized blob URL.
 */
const buildBlobRequestUrl = (config, key, token) =>
  buildRequestUrl({ url: `${buildContainerUrl(config)}/${encodePathSegments(key)}`, token });

/**
 * Write a block blob with a `PUT` request, creating it or overwriting any existing blob with the
 * same name.
 * @param {object} params Parameters.
 * @param {AzureMediaLibrary} params.config Azure Blob Storage configuration.
 * @param {string} params.key Blob name.
 * @param {string} params.token SAS token.
 * @param {Record<string, string>} params.headers Headers other than the blob type.
 * @param {File} [params.body] Blob content.
 * @param {string} params.errorMessage Message of the error thrown when the request fails.
 * @returns {Promise<Response>} Response.
 * @see https://learn.microsoft.com/en-us/rest/api/storageservices/put-blob
 */
const putBlockBlob = async ({ config, key, token, headers, body, errorMessage }) => {
  const response = await fetch(buildBlobRequestUrl(config, key, token), {
    method: 'PUT',
    // The `x-ms-version` header is omitted on purpose: with a SAS, the token’s `sv` parameter
    // determines the service version, and each extra header must be allowed by a CORS rule
    headers: { 'x-ms-blob-type': 'BlockBlob', ...headers },
    body,
  });

  await assertResponseOK(response, errorMessage);

  return response;
};

/**
 * Parse blobs returned by the Blob service into the `ExternalAsset` format.
 * @param {AzureBlob[]} blobs Blobs.
 * @param {AzureMediaLibrary} config Azure Blob Storage configuration.
 * @param {string} token SAS token.
 * @returns {ExternalAsset[]} Assets.
 */
export const parseBlobResults = (blobs, config, token) => {
  const { public_url: publicUrl } = config;
  const containerUrl = buildContainerUrl(config);

  return blobs.map(({ Name: key, Properties: properties = {} }) => {
    const fileName = getBaseName(key) || key;
    const displayKey = getRelativeKey(config, key);
    const encodedKey = encodePathSegments(key);
    const blobUrl = `${containerUrl}/${encodedKey}`;
    // Assets are hotlinked, so the URL stored in entries must not contain the SAS token, which
    // expires. A private container therefore requires the `public_url` option; the token is only
    // added to the preview URL, which is used within the CMS
    const downloadURL = publicUrl ? `${trimTrailingSlashes(publicUrl)}/${encodedKey}` : blobUrl;
    const lastModified = properties['Last-Modified'];
    const size = properties['Content-Length'];

    return {
      id: key,
      description: displayKey,
      previewURL: publicUrl ? downloadURL : buildRequestUrl({ url: blobUrl, token }),
      downloadURL,
      fileName,
      ...(lastModified && { lastModified: new Date(lastModified) }),
      ...(size && { size: Number(size) }),
      kind: getAssetKind(key),
    };
  });
};

/**
 * Fetch a page of the blobs under the given prefix from the container. A name ending with a slash
 * is a directory placeholder — one the CMS created for an empty folder, or one a hierarchical
 * namespace account returns — rather than a file.
 * @param {object} params Parameters.
 * @param {AzureMediaLibrary} params.config Azure Blob Storage configuration.
 * @param {string} params.credential SAS token.
 * @param {string} params.prefix Blob name prefix.
 * @param {string} [params.cursor] Continuation marker of the page.
 * @param {string} [params.delimiter] Delimiter to group the names with, leaving out the blobs in
 * virtual directories, which are returned as blob prefixes instead.
 * @returns {Promise<{ items: AzureBlob[], cursor?: string }>} Blobs and the continuation marker of
 * the next page, if any.
 * @see https://learn.microsoft.com/en-us/rest/api/storageservices/list-blobs
 */
const listBlobPage = async ({ config, credential: token, prefix, cursor: marker, delimiter }) => {
  const searchParams = new URLSearchParams({
    restype: 'container',
    comp: 'list',
    maxresults: String(MAX_RESULTS),
    ...(prefix && { prefix }),
    ...(delimiter && { delimiter }),
    ...(marker && { marker }),
  });

  const url = buildContainerUrl(config);
  const response = await fetch(buildRequestUrl({ url, token, searchParams }));

  await assertResponseOK(response, 'Failed to list blobs');

  /** @type {any} */
  const data = parseXml(await response.text());

  return { items: toArray(data.Blobs?.Blob), cursor: data.NextMarker || undefined };
};

/**
 * Upload a single file to the configured container as a block blob under the given name,
 * overwriting any existing blob with the same name.
 * @param {object} params Parameters.
 * @param {string} params.key Blob name.
 * @param {File} params.file File to upload.
 * @param {AzureMediaLibrary} params.config Azure Blob Storage configuration.
 * @param {string} params.credential SAS token.
 * @returns {Promise<AzureBlob>} Uploaded blob.
 * @see https://learn.microsoft.com/en-us/rest/api/storageservices/put-blob
 */
const putBlob = async ({ key, file, config, credential: token }) => {
  await putBlockBlob({
    config,
    key,
    token,
    headers: { 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
    errorMessage: `Failed to upload file ${file.name}`,
  });

  return {
    Name: key,
    Properties: {
      'Last-Modified': new Date().toUTCString(),
      'Content-Length': String(file.size),
      'Content-Type': file.type,
    },
  };
};

/**
 * Delete a single blob from the configured container. The account’s CORS rules must allow the
 * `DELETE` method, in addition to the `GET` and `PUT` methods needed for listing and uploading;
 * otherwise the browser blocks the request at the preflight stage.
 * @param {object} params Parameters.
 * @param {string} params.key Blob name.
 * @param {AzureMediaLibrary} params.config Azure Blob Storage configuration.
 * @param {string} params.credential SAS token.
 * @param {boolean} [params.allowNotFound] Whether a blob that doesn’t exist counts as deleted.
 * @returns {Promise<void>}
 * @see https://learn.microsoft.com/en-us/rest/api/storageservices/delete-blob
 */
const deleteBlob = async ({ key, config, credential: token, allowNotFound = false }) => {
  const response = await fetch(buildBlobRequestUrl(config, key, token), { method: 'DELETE' });

  await assertResponseOK(response, `Failed to delete blob ${key}`, { allowNotFound });
};

/**
 * Copy a blob in the configured container to another name with the synchronous `Put Blob From
 * URL` operation. The account’s CORS rules must allow the `x-ms-copy-source` header, in addition
 * to `x-ms-blob-type`; otherwise the browser blocks the request at the preflight stage.
 * @param {object} params Parameters.
 * @param {ExternalAsset} params.asset Asset to copy. Its `id` is the blob name.
 * @param {string} params.key New blob name.
 * @param {AzureMediaLibrary} params.config Azure Blob Storage configuration.
 * @param {string} params.credential SAS token.
 * @returns {Promise<AzureBlob>} Copied blob.
 * @see https://learn.microsoft.com/en-us/rest/api/storageservices/put-blob-from-url
 */
const copyBlob = async ({ asset, key: newKey, config, credential: token }) => {
  const { id: key, size } = asset;

  const response = await putBlockBlob({
    config,
    key: newKey,
    token,
    // The source must be readable by the service, so the SAS token is appended
    headers: { 'x-ms-copy-source': buildBlobRequestUrl(config, key, token) },
    errorMessage: `Failed to copy blob ${key}`,
  });

  // With a SAS token issued for a service version older than 2020-04-08, the request is handled as
  // an asynchronous `Copy Blob` operation instead. Never remove the source while the copy is still
  // pending, otherwise the copy fails and the file is lost
  if (response.headers.get('x-ms-copy-status') === 'pending') {
    throw new Error(`Failed to copy blob ${key}: the copy operation is still pending`);
  }

  // The copy is a new blob, modified just now rather than when the source was
  return {
    Name: newKey,
    Properties: {
      'Last-Modified': new Date().toUTCString(),
      ...(size && { 'Content-Length': String(size) }),
    },
  };
};

/**
 * Put a zero-byte placeholder blob at the given folder name, the way Azure Storage Explorer creates
 * a virtual directory.
 * @param {object} params Parameters.
 * @param {string} params.key Folder blob name, ending with a slash.
 * @param {AzureMediaLibrary} params.config Azure Blob Storage configuration.
 * @param {string} params.credential SAS token.
 * @returns {Promise<void>}
 */
const putFolderBlob = async ({ key, config, credential: token }) => {
  await putBlockBlob({
    config,
    key,
    token,
    headers: { 'Content-Type': 'application/x-directory' },
    errorMessage: `Failed to create folder ${key}`,
  });
};

/**
 * Blob service calls for the operations shared with the other object storage services.
 * @type {ObjectStorageProvider<AzureBlob, AzureMediaLibrary>}
 */
const provider = {
  credentialName: 'Azure Blob Storage SAS token',
  listPage: listBlobPage,
  /**
   * Get the name of a blob.
   * @param {AzureBlob} blob Blob.
   * @returns {string} Blob name.
   */
  getKey: ({ Name }) => Name,
  parseResults: parseBlobResults,
  putObject: putBlob,
  copyObject: copyBlob,
  deleteObject: deleteBlob,
  putFolderObject: putFolderBlob,
};

/**
 * Operations of the Azure Blob Storage service, kept in the `cloud-storage` chunk with the requests
 * they make, and called through the service in `azure-blob-storage.js`.
 * @type {ObjectStorageOperations<AzureMediaLibrary>}
 */
export const azureBlobStorageOperations = createObjectStorageOperations(provider);
