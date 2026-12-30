/**
 * Entry point of the `cloud-storage` chunk, built separately from the main bundle and loaded on
 * demand, as only a site with a cloud storage service configured as a media library needs it: the
 * requests the S3-compatible services, Azure Blob Storage and Uploadcare make. The services
 * themselves, which tell whether they’re configured, stay in the main bundle, see
 * `getLazyOperations()`. The modules it shares with the rest of the app come from the main bundle,
 * see `shareMainModules()` in `scripts/vite/chunks.js`.
 */
import strings from '$lib/locales/en-US.yaml?chunk=cloud-storage';
import { registerChunkStrings } from '$lib/services/app/chunk-strings';

export { azureBlobStorageOperations as azureBlobStorage } from '$lib/services/integrations/media-libraries/cloud/azure-blob-storage-api';
export { s3Operations as s3 } from '$lib/services/integrations/media-libraries/cloud/s3/core';
export { uploadcareOperations as uploadcare } from '$lib/services/integrations/media-libraries/cloud/uploadcare-api';

registerChunkStrings(strings);
