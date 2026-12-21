import { backend } from '$lib/services/backends';
import { lockedBranch } from '$lib/services/backends/branch-access';
import { isBranchOverridden } from '$lib/services/backends/branch-selection';
import { getPublicRawConfig } from '$lib/services/config/init';
import { configSource } from '$lib/services/config/source';
import { user } from '$lib/services/user/account.svelte';
import { openAuthoring } from '$lib/services/workflow/open-authoring';

/**
 * Reason the configuration can’t be edited, which is shown to the user: `manual_config` when a
 * configuration object is given with `CMS.init()`, `multiple_files` when it’s loaded from several
 * files, `private_config` when part of it is in a private configuration file, `no_file_access` when
 * the backend can’t read a file, `other_branch` when the CMS works on a branch other than the
 * configured one, whose configuration the site doesn’t serve, and `read_only` when the user can’t
 * write to the repository.
 * @typedef {'manual_config' | 'multiple_files' | 'private_config' | 'no_file_access'
 * | 'other_branch' | 'read_only'} ConfigEditBlocker
 */

/**
 * Check whether the signed-in user can write to the configured branch: they can push to it, they
 * don’t contribute through a fork with Open Authoring, whose changes only reach the branch once a
 * maintainer merges them, and with Sveltia CMS Additions, they’re an admin, as the configuration is
 * the admins’ business.
 * @returns {boolean} Result.
 */
const canWrite = () => {
  const role = user.account?.role;

  return (
    !lockedBranch.current && !openAuthoring.current && (role === undefined || role === 'admin')
  );
};

/**
 * Tell why the configuration can’t be edited, if it can’t. The editor can only write the
 * configuration back when it entirely comes from a single file, which it then has to find in the
 * repository, see `locateConfigFile()`.
 * @returns {ConfigEditBlocker | undefined} Reason, or `undefined` if nothing prevents editing.
 */
export const getConfigEditBlocker = () => {
  if (configSource.manual) {
    return 'manual_config';
  }

  if (configSource.files.length !== 1) {
    return 'multiple_files';
  }

  if (typeof getPublicRawConfig()?.backend?.private_config === 'string') {
    return 'private_config';
  }

  if (!backend.current?.fetchFileText) {
    return 'no_file_access';
  }

  if (isBranchOverridden()) {
    return 'other_branch';
  }

  if (!canWrite()) {
    return 'read_only';
  }

  return undefined;
};
