import { stripSlashes } from '@sveltia/utils/string';

import {
  changeSet,
  getRequestedChangeSetId,
  selectBranch,
} from '$lib/services/backends/branch-selection';
import { apiConfig, graphqlVars } from '$lib/services/backends/git/shared/api';
import { initRepositoryInfo } from '$lib/services/backends/git/shared/repository';
import { getChangeSetBranchName } from '$lib/services/workflow/branch';

/**
 * @import { ApiEndpointConfig, RepositoryInfo } from '$lib/types/private';
 */

/**
 * Initialize a Git backend with the values read from the CMS configuration: fill in the repository
 * info, build the OAuth authorization and token URLs, and set up the API endpoint configuration.
 * Reading the configuration is left to each backend, since the defaults and the way the repository
 * path is parsed vary between services.
 * @param {RepositoryInfo} repository Repository info placeholder to be updated in place.
 * @param {Parameters<typeof initRepositoryInfo>[1] & {
 * authRoot: string, authPath: string, tokenPath: string,
 * api: Omit<ApiEndpointConfig, 'authURL' | 'tokenURL'>,
 * queryVars?: Record<string, any>
 * }} args Arguments for {@link initRepositoryInfo}, plus the following. `authRoot` and
 * `authPath` are the `base_url` and `auth_endpoint` backend options, which are joined into the
 * authorization URL. `tokenPath` is the path that replaces `/authorize` in the authorization URL to
 * make the token URL, e.g. `/access_token`. `api` is the rest of the API endpoint configuration.
 * `queryVars` are the variables every GraphQL query of the service takes, e.g. the repository
 * owner and name, which are applied to a query that names them; a `branch` among them is replaced
 * by the branch the CMS works on. The `branch` argument is the one the `branch` backend option
 * gives, which the `branch` URL parameter can override: see {@link selectBranch}. The `changes` URL
 * parameter opens a change set, whose branch is then worked on instead.
 * @returns {RepositoryInfo} The updated repository info.
 */
export const initGitBackend = (
  repository,
  { authRoot, authPath, tokenPath, api, queryVars = {}, ...args },
) => {
  const authURL = `${stripSlashes(authRoot)}/${stripSlashes(authPath)}`;
  const branch = selectBranch(args.branch);
  const id = getRequestedChangeSetId();

  changeSet.current = id ? { id, branch: getChangeSetBranchName(id) } : undefined;

  // The CMS reads and commits to the branch of a change set, whose pull request goes to the branch
  // it would otherwise work on
  const workingBranch = changeSet.current?.branch ?? branch;

  initRepositoryInfo(repository, { ...args, branch: workingBranch });
  repository.baseBranch = changeSet.current ? branch : undefined;

  Object.assign(
    apiConfig,
    /** @type {ApiEndpointConfig} */ ({
      ...api,
      authURL,
      tokenURL: authURL.replace('/authorize', tokenPath),
    }),
  );

  Object.assign(
    graphqlVars,
    'branch' in queryVars ? { ...queryVars, branch: workingBranch } : queryVars,
  );

  return repository;
};
