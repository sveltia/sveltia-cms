import {
  normalizeGraphQLBaseURL,
  normalizeRestBaseURL,
} from '$lib/services/backends/git/github/api';
import { getTokenPageURL, signIn, signOut } from '$lib/services/backends/git/github/auth';
import { fetchBranches } from '$lib/services/backends/git/github/branches';
import {
  commitChanges,
  fetchFileCommits,
  fetchLastCommit,
} from '$lib/services/backends/git/github/commits';
import {
  BACKEND_LABEL,
  BACKEND_NAME,
  DEFAULT_API_ROOT,
  DEFAULT_AUTH_PATH,
  DEFAULT_AUTH_ROOT,
} from '$lib/services/backends/git/github/constants';
import {
  fetchBranchHeadSHA,
  fetchDeployments,
  triggerDeployment,
} from '$lib/services/backends/git/github/deployment';
import {
  fetchBlob,
  fetchDirSHA,
  fetchFilePaths,
  fetchFiles,
  fetchFilesAtCommit,
  fetchFileText,
} from '$lib/services/backends/git/github/files';
import {
  fetchDefaultBranchName,
  getBaseURLs,
  repository,
} from '$lib/services/backends/git/github/repository';
import { checkStatus, STATUS_DASHBOARD_URL } from '$lib/services/backends/git/github/status';
import { initGitBackend } from '$lib/services/backends/git/shared/init';
import { toRepositoryPath } from '$lib/services/backends/git/shared/repository';
import { cmsConfig } from '$lib/services/config';
import { getLazyWorkflowService } from '$lib/services/workflow/backend';

/**
 * Path of the Sveltia CMS Additions endpoint whose `/authorize` part is replaced with `/token` to
 * make the token URL.
 */
const ADDITIONS_AUTH_PATH = 'v1/auth/authorize';

/**
 * @import { BackendService, RepositoryInfo } from '$lib/types/private';
 */

/**
 * Initialize the GitHub backend.
 * @returns {RepositoryInfo | undefined} Repository info, or nothing when the configured backend is
 * not GitHub.
 */
export const init = () => {
  const { backend } = cmsConfig.current ?? {};

  if (backend?.name !== BACKEND_NAME) {
    return undefined;
  }

  const {
    repo: projectPath,
    branch,
    base_url: authRoot = DEFAULT_AUTH_ROOT,
    auth_endpoint: authPath = DEFAULT_AUTH_PATH,
    app_id: clientId = '',
    // GitHub Enterprise Server: https://HOSTNAME/api/v3
    api_root: restApiRoot = DEFAULT_API_ROOT,
    // GitHub Enterprise Server: https://HOSTNAME/api/graphql
    graphql_api_root: graphqlApiRoot = restApiRoot,
    include_credentials: includeCredentials = false,
    // Open Authoring on a public repository only needs `public_repo`, which is a narrower grant to
    // ask a contributor for than full `repo` access. A list can add `workflow`, which keeps a fork
    // in sync when the repository’s GitHub Actions workflow files change
    auth_scope: authScope = 'repo',
    auth_type: authType,
  } = backend;

  const { owner, repo } = toRepositoryPath(/** @type {string} */ (projectPath));

  initGitBackend(repository, {
    service: BACKEND_NAME,
    label: BACKEND_LABEL,
    owner,
    repo,
    branch,
    restApiRoot,
    defaultApiRoot: DEFAULT_API_ROOT,
    getTokenPageURL,
    getBaseURLs,
    authRoot,
    // Sveltia CMS Additions exchanges the session token for a GitHub token at `/v1/auth/token`,
    // which the usual refresh on a 401 response calls
    authPath: authType === 'additions' ? ADDITIONS_AUTH_PATH : authPath,
    tokenPath: authType === 'additions' ? '/token' : '/access_token',
    api: {
      clientId,
      authScope: [authScope, 'user'].flat().join(','),
      restBaseURL: normalizeRestBaseURL(restApiRoot),
      graphqlBaseURL: normalizeGraphQLBaseURL(graphqlApiRoot),
      includeCredentials,
      detectsPopupClose: true,
    },
    queryVars: { owner, repo, branch },
  });

  return repository;
};

/**
 * @type {BackendService}
 */
export default {
  isGit: true,
  name: BACKEND_NAME,
  label: BACKEND_LABEL,
  repository,
  statusDashboardURL: STATUS_DASHBOARD_URL,
  checkStatus,
  init,
  signIn,
  signOut,
  fetchFiles,
  fetchLastCommit,
  fetchBlob,
  fetchFilePaths,
  fetchFileText,
  fetchDirSHA,
  commitChanges,
  fetchFileCommits,
  fetchFilesAtCommit,
  triggerDeployment,
  fetchBranchHeadSHA,
  fetchBranches,
  fetchDefaultBranchName,
  fetchDeployments,
  workflow: getLazyWorkflowService('githubWorkflow'),
};
