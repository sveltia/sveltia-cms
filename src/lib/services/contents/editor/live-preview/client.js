import { fileCacheRevision } from '$lib/services/backends/file-cache-revision';
import { allEntries } from '$lib/services/contents';
import { listRepositoryFiles } from '$lib/services/contents/editor/live-preview/file-listing';
import {
  getFileListState,
  getRepositoryFileList,
  getSavedEntryFiles,
  readRepositoryAssets,
  readRepositoryFiles,
} from '$lib/services/contents/editor/live-preview/saved-files';
import { createRendererClient } from '$lib/services/contents/editor/live-preview/worker-client';

/**
 * Renderer clients, keyed by worker URL, so a worker is started once and reused for all entries.
 * @type {Map<string, ReturnType<typeof createRendererClient>>}
 */
const clients = new Map();

/**
 * Get the client of the renderer worker at the given URL.
 * @param {string} url Worker URL.
 * @returns {ReturnType<typeof createRendererClient>} Client.
 */
export const getRendererClient = (url) => {
  let client = clients.get(url);

  if (!client) {
    client = createRendererClient({
      url,
      getSavedFiles: getSavedEntryFiles,
      /**
       * Get what the saved files are read from.
       * @returns {unknown[]} Values replaced when the files can have changed.
       */
      getSavedState: () => [allEntries.current, fileCacheRevision.current],
      getFileList: getRepositoryFileList,
      getFileListState,
      listFiles: listRepositoryFiles,
      readFiles: readRepositoryFiles,
      readAssets: readRepositoryAssets,
    });
    clients.set(url, client);
  }

  return client;
};
