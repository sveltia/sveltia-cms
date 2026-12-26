import { _ } from '@sveltia/i18n';

import { backend } from '$lib/services/backends';
import { ensureVerifiedSession } from '$lib/services/backends/offline-session';
import { serializeConfig } from '$lib/services/config/editor/format';
import { validateConfig } from '$lib/services/config/editor/validate';
import { rememberConfigFilePath } from '$lib/services/config/locator';
import { storePendingConfig } from '$lib/services/config/pending';

/**
 * @import { LocatedConfigFile } from '$lib/services/config/locator';
 * @import { ConfigFileSource } from '$lib/services/config/source';
 * @import { CommitResults, FileChange } from '$lib/types/private';
 */

/**
 * Error thrown when the configuration file has changed in the repository since it was read, so
 * saving would overwrite someone else’s change.
 */
export class ConfigFileConflictError extends Error {
  /**
   * Create an error.
   */
  constructor() {
    super('The configuration file has changed since it was read.');
    this.name = 'ConfigFileConflictError';
  }
}

/**
 * Save a configuration edited with the configuration editor to its file in the repository, with a
 * commit of its own on the configured branch. With a Git backend, the site keeps serving the
 * earlier version until the change is deployed, so the new one is kept in the browser and used in
 * the meantime, see `getPendingConfig()`. With the local backend, the site serves the file the CMS
 * has just written. Either way, the CMS has to be reloaded for the change to take effect, which is
 * left to the caller.
 * @param {object} args Arguments.
 * @param {ConfigFileSource} args.source The configuration file the site serves.
 * @param {string} args.path File path, relative to the project’s root directory.
 * @param {string} args.baseText File content the change was made to, as read from the repository.
 * @param {string} args.text New file content.
 * @param {FileChange[]} [args.changes] Other files to commit along with the configuration, e.g. the
 * content updated for renamed fields. They go first, so if the backend has to split a large save
 * into several commits, the configuration is changed last and saving again can finish the job.
 * @returns {Promise<CommitResults>} Commit results.
 * @throws {ConfigFileConflictError} When the file has changed in the repository in the meantime.
 * @throws {Error} When the file can’t be read or saved.
 */
export const saveConfigFile = async ({ source, path, baseText, text, changes = [] }) => {
  await ensureVerifiedSession();

  const service = /** @type {import('$lib/types/private').BackendService} */ (backend.current);

  if ((await service.fetchFileText?.(path)) !== baseText) {
    throw new ConfigFileConflictError();
  }

  const commit = await service.commitChanges([...changes, { action: 'update', path, data: text }], {
    commitType: 'updateConfig',
  });

  await rememberConfigFilePath(source.url, path);

  if (service.isGit) {
    await storePendingConfig({ url: source.url, baseText: source.text, repoText: baseText, text });
  }

  return commit;
};

/**
 * Check an edited configuration before it’s saved, and tell what to do next: nothing if it has
 * errors, ask the user first if its file has comments, which are lost when it’s written anew, or
 * save it right away.
 * @param {object} args Arguments.
 * @param {Record<string, any>} args.config Edited configuration.
 * @param {boolean} args.hasComments Whether the file has comments.
 * @returns {Promise<{ errors: string[], next: 'none' | 'confirm' | 'save' }>} Errors found in the
 * configuration, and what to do next. Warnings are left to the CMS, which logs them once the saved
 * configuration is loaded, as the page is reloaded right after saving.
 */
export const checkConfigBeforeSave = async ({ config, hasComments }) => {
  const { errors } = await validateConfig(config);
  /** @type {'none' | 'confirm' | 'save'} */
  let next = 'save';

  if (errors.length) {
    next = 'none';
  } else if (hasComments) {
    next = 'confirm';
  }

  return { errors, next };
};

/**
 * Write an edited configuration to its file in the repository, in the format of the file. See
 * {@link saveConfigFile}.
 * @param {object} args Arguments.
 * @param {ConfigFileSource} args.source The configuration file the site serves.
 * @param {LocatedConfigFile} args.file The file in the repository, as read.
 * @param {Record<string, any>} args.config Edited configuration.
 * @param {FileChange[]} [args.changes] Other files to commit along with it.
 * @returns {Promise<CommitResults>} Commit results.
 * @throws {ConfigFileConflictError} When the file has changed in the repository in the meantime.
 * @throws {Error} When the file can’t be read or saved.
 */
export const saveConfig = async ({ source, file, config, changes }) =>
  saveConfigFile({
    source,
    path: file.path,
    baseText: file.text,
    text: serializeConfig(config, { type: source.type, originalText: file.text }),
    changes,
  });

/**
 * Get the message to show when the configuration can’t be saved.
 * @param {unknown} error Error thrown by {@link saveConfig}.
 * @returns {string} Message.
 */
export const getSaveErrorMessage = (error) =>
  _(
    error instanceof ConfigFileConflictError
      ? 'config_editor.conflict'
      : 'config_editor.save_failed',
  );
