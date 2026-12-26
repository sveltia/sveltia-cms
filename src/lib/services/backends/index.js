import { loadAdditions } from '$lib/services/app/additions';
import { createChunkModule } from '$lib/services/app/chunks';
import { branchSelection, changeSet } from '$lib/services/backends/branch-selection';
import { gitBackendServices, loadGitBackendService } from '$lib/services/backends/git/services';
import { cmsConfig } from '$lib/services/config';
import { createDerivedState, createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { LazyModule } from '$lib/services/api/lazy-module';
 * @import { BackendService, LocalGitStatus } from '$lib/types/private';
 * @import { BackendName } from '$lib/types/public';
 */

/**
 * @typedef {typeof import('$lib/chunks/fs')} FileSystemBackends
 */

/**
 * List of the supported backend services that aren’t Git hosting services: the local backend and
 * the test backend, which work with files in the browser. Few users need them, so they’re kept in
 * the `fs` chunk, and each is `undefined` until it’s loaded with {@link loadBackendService}.
 * @type {Record<string, BackendService | undefined>}
 */
const fileSystemBackendServices = {
  local: undefined,
  'test-repo': undefined,
};

/**
 * Loader of the `fs` chunk holding the {@link fileSystemBackendServices}.
 * @type {LazyModule<FileSystemBackends>}
 */
const fileSystemBackends = createChunkModule('fs');

/**
 * Load the backend services that work with files in the browser, adding them to
 * {@link fileSystemBackendServices}.
 * @throws {Error} If the chunk can’t be loaded.
 */
const loadFileSystemBackendServices = async () => {
  const { local, test } = await fileSystemBackends.load();

  fileSystemBackendServices.local = local;
  fileSystemBackendServices['test-repo'] = test;
};

/**
 * Start loading the local and test backends in the background. The local backend’s sign-in opens a
 * folder picker, which the browser only allows shortly after the click, so the sign-in page loads
 * the backend as soon as it offers the option, rather than leaving the click to wait for the chunk.
 */
export const preloadFileSystemBackends = () => {
  fileSystemBackends.preload();
};

/**
 * Check whether the changes saved with the local backend can be committed to the local Git
 * repository. Only called while the local backend is in use, so the chunk is already loaded.
 * @returns {Promise<LocalGitStatus | undefined>} Status, or `undefined` if the user hasn’t signed
 * in with the local backend.
 */
export const checkLocalGitStatus = async () =>
  (await fileSystemBackends.load()).checkLocalGitStatus();

/**
 * Get a backend service that has been loaded. A backend service kept in a chunk is only there once
 * it’s been loaded with {@link loadBackendService}.
 * @param {string} name Backend name.
 * @returns {BackendService | undefined} Service.
 * @see https://decapcms.org/docs/backends-overview/
 * @see https://sveltiacms.app/docs/backends
 */
const getBackendService = (name) => fileSystemBackendServices[name] ?? gitBackendServices[name];

/**
 * List of backend services that are implemented in Netlify/Decap CMS but are not supported in
 * Sveltia CMS for performance and/or deprecation reasons.
 * @type {Record<string, { label: string, deprecated?: boolean }>}
 * @see https://sveltiacms.app/docs/migration/netlify-decap-cms#compatibility
 */
export const unsupportedBackends = {
  azure: { label: 'Azure DevOps' },
  bitbucket: { label: 'Bitbucket' },
  'git-gateway': { label: 'Git Gateway', deprecated: true },
};

/**
 * List of valid backend service names. This is used to validate the backend name in the site
 * configuration. Note that the `local` backend is not included here, as it’s a special case that
 * requires a Git backend service to be configured.
 * @type {BackendName[]}
 */
export const validBackendNames = /** @type {BackendName[]} */ ([
  ...Object.keys(gitBackendServices),
  'test-repo',
]);

/**
 * Currently selected backend service name. Use {@link selectBackend} to change it, so that the new
 * service is initialized.
 * @type {{ current: string | undefined }}
 */
export const backendName = createRawState();

/**
 * Currently selected backend service.
 */
export const backend = createDerivedState(() =>
  backendName.current ? getBackendService(backendName.current) : undefined,
);

/**
 * Get a backend service, loading it first if it’s kept in a chunk. The local backend wraps the
 * configured Git backend, so that one is loaded along with it, and so is the `additions` chunk
 * when the CMS works with Sveltia CMS Additions.
 * @param {string} name Backend name.
 * @returns {Promise<BackendService | undefined>} Service, or `undefined` if there’s no backend with
 * the name.
 * @throws {Error} If the service can’t be loaded.
 */
export const loadBackendService = async (name) => {
  const remoteName = name === 'local' ? cmsConfig.current?.backend.name : undefined;
  const isFileSystemBackend = Object.hasOwn(fileSystemBackendServices, name);

  // The chunks don’t depend on one another, so they’re loaded in parallel rather than one after
  // another. Sveltia CMS Additions takes over the sign-in, so it comes with the backend
  const results = await Promise.allSettled([
    loadAdditions(),
    remoteName ? loadGitBackendService(remoteName) : undefined,
    isFileSystemBackend ? loadFileSystemBackendServices() : loadGitBackendService(name),
  ]);

  // Report the failure of the first chunk in the above order, as when they were loaded in series
  const failure = results.find((result) => result.status === 'rejected');

  if (failure) {
    throw failure.reason;
  }

  return isFileSystemBackend
    ? fileSystemBackendServices[name]
    : /** @type {PromiseFulfilledResult<BackendService | undefined>} */ (results[2]).value;
};

/**
 * Select the backend service with the given name, loading it if needed and initializing it if it’s
 * not the current one.
 * @param {string | undefined} name Backend name, or `undefined` to deselect the current backend.
 * @returns {Promise<BackendService | undefined>} Selected backend service, if any.
 * @throws {Error} If the service can’t be loaded.
 */
export const selectBackend = async (name) => {
  const service = name ? await loadBackendService(name) : undefined;

  if (service && service !== backend.current) {
    // Forget the branch of the previous backend, which a backend that doesn’t read the URL, such as
    // the test one, would otherwise inherit after the user signs out
    branchSelection.current = { branch: undefined, overridden: false };
    changeSet.current = undefined;
    service.init();
  }

  backendName.current = name;

  return service;
};
