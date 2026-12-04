import { createLazyMethods } from '$lib/services/api/lazy-module';
import { createChunkModule } from '$lib/services/app/chunks';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 */

/**
 * @typedef {typeof import('$lib/chunks/cloud-storage')} CloudStorageOperations
 */

/**
 * Operations of an object storage service, see `createObjectStorageOperations()`.
 */
const OBJECT_STORAGE_OPERATION_NAMES = [
  'list',
  'browse',
  'listFolder',
  'search',
  'upload',
  'delete',
  'rename',
  'replace',
  'move',
  'createFolder',
  'deleteFolder',
];

/**
 * Loader of the `cloud-storage` chunk, which holds the requests the cloud storage services make.
 * Few sites use one, so the services only describe themselves in the main bundle, and fetch the
 * chunk the first time one of their operations is called, e.g. when the Select Assets dialog lists
 * the files.
 * @type {LazyModule<CloudStorageOperations>}
 */
const cloudStorageOperations = createChunkModule('cloud-storage');

/**
 * Get the operations of a cloud storage service, which load the `cloud-storage` chunk before
 * calling their counterparts there, with the same arguments.
 * @param {keyof CloudStorageOperations} service Name of the service’s operations in the chunk.
 * @param {string[]} [names] Names of the operations. Defaults to those of an object storage
 * service.
 * @returns {any} Operations, keyed by name, typed by the caller as the service expects them.
 */
export const getLazyOperations = (service, names = OBJECT_STORAGE_OPERATION_NAMES) =>
  createLazyMethods(cloudStorageOperations, (module) => module[service], names);
