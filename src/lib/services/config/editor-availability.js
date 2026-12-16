import { locateConfigFile } from '$lib/services/config/locator';
import { configSource, getSingleConfigFileSource } from '$lib/services/config/source';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * @import { BackendService } from '$lib/types/private';
 */

/**
 * Whether the configuration comes from a file in the local repository, so the CMS Configuration
 * section is offered with the local backend. Set by {@link checkLocalConfigFile}.
 */
export const hasLocalConfigFile = createRawState(false);

/**
 * Check whether the configuration comes from a file in the local repository. A configuration may
 * also be generated, e.g. by a framework integration, and served from a URL or passed to
 * `CMS.init()`, in which case there is nothing for the configuration editor to edit.
 *
 * A file that only looks like the configuration file but holds something else, e.g. a `config.yml`
 * of the site generator, doesn’t count, unless it has been used as such before: the development
 * server may be yet to serve a change. A configuration that comes from several files, or partly
 * from `CMS.init()`, is taken as it is, as the section explains why it can’t be edited.
 * @param {BackendService} service Backend the user has signed in to.
 * @returns {Promise<boolean>} Result.
 */
const findLocalConfigFile = async ({ name, fetchFileText }) => {
  if (name !== 'local' || !fetchFileText || !configSource.files.length) {
    return false;
  }

  const source = getSingleConfigFileSource();

  if (!source) {
    return true;
  }

  const file = await locateConfigFile({ source, fetchFileText });

  return !!file && (file.matched || !!file.remembered);
};

/**
 * Update {@link hasLocalConfigFile} for the backend the user has signed in to. With any other
 * backend than the local one, nothing is read.
 * @param {BackendService} service Backend.
 * @param {object} [options] Options.
 * @param {() => boolean} [options.isStale] Function telling whether the user has signed out in the
 * meantime, which discards the result.
 */
export const checkLocalConfigFile = async (service, { isStale = () => false } = {}) => {
  const found = await findLocalConfigFile(service);

  if (!isStale()) {
    hasLocalConfigFile.current = found;
  }
};
