import { backend } from '$lib/services/backends';
import { ensureVerifiedSession } from '$lib/services/backends/offline-session';
import { checkForRemoteChanges, suspendChecksWhile } from '$lib/services/backends/refresh';
import { getCommitAuthor, updateCache } from '$lib/services/backends/save';
import { isSamePlan, planMigration } from '$lib/services/config/editor/migration/plan';
import { rememberSentFiles } from '$lib/services/config/editor/migration/sent-files';
import { saveConfig } from '$lib/services/config/editor/save';

/**
 * @import { LocatedConfigFile } from '$lib/services/config/locator';
 * @import { ConfigFileSource } from '$lib/services/config/source';
 * @import {
 * CommitResults,
 * ContentFieldChange,
 * FileChange,
 * MigrationPlan,
 * } from '$lib/types/private';
 */

/**
 * Error thrown when the content has changed since the user has been shown what would be updated, so
 * they have to confirm again.
 */
export class ContentChangedError extends Error {
  /**
   * Create an error.
   * @param {MigrationPlan} plan What would be updated now.
   */
  constructor(plan) {
    super('The content has changed since it was checked.');
    this.name = 'ContentChangedError';
    this.plan = plan;
  }
}

/**
 * Get the content changes of a plan, leaving out the configuration file, which can be a content
 * file as well, e.g. of a singleton. It’s written with the edited configuration, so it mustn’t be
 * written a second time.
 * @param {MigrationPlan} plan Plan.
 * @param {string} configPath Path of the configuration file.
 * @returns {FileChange[]} Changes.
 */
export const getContentFileChanges = ({ changes }, configPath) =>
  changes.filter(({ path }) => path !== configPath);

/**
 * Save an edited configuration and update the content files to match, in a single commit.
 * @param {object} args Arguments.
 * @param {ConfigFileSource} args.source The configuration file the site serves.
 * @param {LocatedConfigFile} args.file The configuration file in the repository, as read.
 * @param {Record<string, any>} args.config Edited configuration.
 * @param {ContentFieldChange[]} args.changes Changes to the content the user has chosen.
 * @param {MigrationPlan} args.plan What the user has been shown would be updated.
 * @throws {ContentChangedError} When the content has changed, so something else would be updated.
 * @throws {Error} When the repository can’t be checked, the configuration file has changed in it in
 * the meantime, or the files can’t be saved.
 */
export const saveMigration = async ({ source, file, config, changes, plan }) => {
  // Nothing is committed on the word of a cached user, or on top of data that may be out of date
  await ensureVerifiedSession();
  // Unlike other saves, the files are rewritten as a whole, so this throws rather than going ahead
  // with content that may be out of date. A backend without commits, like the local one, is skipped
  await checkForRemoteChanges();

  await suspendChecksWhile(async () => {
    const latestPlan = await planMigration(changes);

    if (!isSamePlan(plan, latestPlan)) {
      throw new ContentChangedError(latestPlan);
    }

    const contentChanges = getContentFileChanges(latestPlan, file.path);
    /** @type {CommitResults} */
    let commit;

    try {
      commit = await saveConfig({ source, file, config, changes: contentChanges });
    } catch (ex) {
      // Some of the files may have landed already, if the save has been split into several commits
      rememberSentFiles(contentChanges);

      throw ex;
    }

    // Only Git backends keep a file cache. The commit has landed, so a failure isn’t an error: a
    // file missing from the cache is fetched again on the next load
    if (backend.current?.isGit) {
      try {
        await updateCache({
          changes: contentChanges,
          commit: { ...commit, author: getCommitAuthor() },
        });
      } catch (ex) {
        // eslint-disable-next-line no-console
        console.error('Failed to update the file cache.', ex);
      }
    }
  });
};
