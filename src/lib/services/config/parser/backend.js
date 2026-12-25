import { _ } from '@sveltia/i18n';
import { isObject } from '@sveltia/utils/object';

import { COMPATIBILITY_URL } from '$lib/services/api/compatibility';
import { DOCS_BASE_URL } from '$lib/services/app';
import { unsupportedBackends, validBackendNames } from '$lib/services/backends';
import {
  FORGEJO_BACKEND_NAME,
  isGiteaBackendName,
} from '$lib/services/backends/git/gitea/constants';
import { gitBackendServices } from '$lib/services/backends/git/services';
import { normalizeRootDir } from '$lib/services/backends/root-dir';
import { REMOVED_BACKEND_OPTIONS } from '$lib/services/config/parser/removed';
import {
  addMessage,
  checkRegex,
  checkUnsupportedOptions,
} from '$lib/services/config/parser/utils/validator';
import { parsePrivateConfigPath } from '$lib/services/config/private-path';
import { isHttpURL, makeLink } from '$lib/services/utils/string';
import {
  getPublishMode,
  isWorkflowConfigured,
  isWorkflowMode,
} from '$lib/services/workflow/config';

/**
 * @import { CmsConfig, GitBackend } from '$lib/types/public';
 * @import { ConfigParserCollectors, UnsupportedOption } from '$lib/types/private';
 */

/**
 * Unsupported options for Relation fields.
 * @type {UnsupportedOption[]}
 */
const UNSUPPORTED_OPTIONS = [
  // Sveltia CMS always uses GraphQL for Git backends, so this option is not applicable.
  { type: 'warning', prop: 'use_graphql', strKey: 'unsupported_ignored_option' },
];

const UNSUPPORTED_BACKEND_SUGGESTION_URL = `${DOCS_BASE_URL}/backends#supported-backends`;
const ADDITIONS_DOC_URL = `${DOCS_BASE_URL}/additions`;
const AUTH_DOC_URL = `${DOCS_BASE_URL}/backends/BACKEND_NAME#authentication`;
/**
 * Backend names whose documentation page has a different slug.
 * @type {Record<string, string>}
 */
const BACKEND_DOC_SLUGS = { gitea: 'gitea-forgejo', forgejo: 'gitea-forgejo' };
const OPEN_AUTHORING_DOC_URL = `${DOCS_BASE_URL}/workflows/open`;
/**
 * Backend options that hold the URL of an API or authentication server and have to be absolute. A
 * relative or scheme-less URL would either make the backend throw while it’s being set up, leaving
 * the user unable to sign in without any explanation, or send the requests to the CMS origin.
 */
const URL_OPTIONS = ['api_root', 'graphql_api_root', 'base_url'];
/**
 * Regular expression matching a path segment Git doesn’t allow in a branch name: one starting with
 * a dot or ending with `.lock`, or one containing a control character, a space, any of `~^:?*[\`
 * or `@{`.
 * @see https://git-scm.com/docs/git-check-ref-format
 */
// eslint-disable-next-line no-control-regex
const INVALID_BRANCH_SEGMENT_REGEX = /^\.|\.lock$|[\x00-\x20\x7f~^:?*[\\]|@\{/;

/**
 * Check whether the given directory path can be part of a Git branch name.
 * @param {string} path Normalized directory path.
 * @returns {boolean} Result.
 */
const isValidBranchPath = (path) =>
  path.split('/').every((segment) => !INVALID_BRANCH_SEGMENT_REGEX.test(segment));

/**
 * Report a backend that isn’t supported, with a link to the compatibility notes and a suggestion.
 * @param {string} name Backend name.
 * @param {Set<string>} errors Error messages.
 */
const reportUnsupportedBackend = (name, errors) => {
  const _backend = unsupportedBackends[name];
  const type = _backend ? (_backend.deprecated ? 'deprecated' : 'known') : 'custom';
  const label = _backend?.label;

  const message = makeLink(
    _(`config.error.unsupported_${type}_backend`, { values: { name: label } }),
    COMPATIBILITY_URL,
  );

  const suggestion = makeLink(
    _('config.error.unsupported_backend_suggestion'),
    UNSUPPORTED_BACKEND_SUGGESTION_URL,
  );

  // Sveltia CMS Additions replaces Git Gateway’s user management on top of the GitHub backend
  const alternative =
    name === 'git-gateway'
      ? ` ${makeLink(_('config.error.git_gateway_alternative'), ADDITIONS_DOC_URL)}`
      : '';

  errors.add(`${message} ${suggestion}${alternative}`);
};

/**
 * Check the `root_dir` backend option.
 * @param {CmsConfig} cmsConfig Raw CMS configuration.
 * @param {unknown} rootDir Root directory.
 * @param {Set<string>} errors Error messages.
 */
const checkRootDir = (cmsConfig, rootDir, errors) => {
  if (typeof rootDir !== 'string') {
    return;
  }

  // The CMS can’t see anything outside the repository, so a root directory that climbs out of it
  // could only ever lead to a confusing error later
  if (rootDir.split('/').includes('..')) {
    errors.add(_('config.error.invalid_root_dir'));
  } else if (isWorkflowConfigured(cmsConfig) && !isValidBranchPath(normalizeRootDir(rootDir))) {
    // Editorial Workflow names its branches after the directory, which Git would refuse
    errors.add(_('config.error.invalid_root_dir_branch'));
  }
};

/**
 * Check the `private_config` backend option.
 * @param {unknown} path Path to the private configuration file.
 * @param {Set<string>} errors Error messages.
 */
const checkPrivateConfig = (path, errors) => {
  // A value of another type is reported against the JSON schema
  if (typeof path === 'string' && !parsePrivateConfigPath(path)) {
    errors.add(_('config.error.invalid_private_config'));
  }
};

/**
 * Check the repository options of a Git backend.
 * @param {GitBackend} backend Backend configuration.
 * @param {Set<string>} errors Error messages.
 */
const checkRepository = ({ name, repo, api_root: apiRoot }, errors) => {
  if (repo === undefined) {
    errors.add(_('config.error.missing_repository'));
  } else if (typeof repo !== 'string' || !/^[^/:]+(?:\/[^/:]+)+$/.test(repo)) {
    // A configured but malformed repository is a separate problem from a missing one, and
    // reporting both for the same option only reads as noise
    errors.add(_('config.error.invalid_repository'));
  }

  // The Forgejo backend has no default instance: unlike the Gitea backend, which falls back to
  // Gitea.com, it derives the instance URL from the API root, as Decap CMS does
  if (name === FORGEJO_BACKEND_NAME && apiRoot === undefined) {
    errors.add(_('config.error.missing_api_root'));
  }
};

/**
 * Check the authentication options of a Git backend.
 * @param {GitBackend} backend Backend configuration.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
const checkAuthOptions = (backend, { errors, warnings }) => {
  const {
    name,
    auth_methods: authMethods,
    // @ts-ignore GitLab/Gitea/Forgejo only
    app_id: appId,
    // @ts-ignore GitHub only
    auth_scope: authScope,
  } = backend;

  // Read as any string, as the check is for values a backend doesn’t take, like `pkce` for GitHub
  const authType = /** @type {string | undefined} */ (
    /** @type {Record<string, any>} */ (backend).auth_type
  );

  const allowTokenAuth = !authMethods || authMethods.includes('token');
  const authDocURL = AUTH_DOC_URL.replace('BACKEND_NAME', BACKEND_DOC_SLUGS[name] ?? name);

  if (Array.isArray(authMethods) && !authMethods.length) {
    errors.add(_('config.error.no_auth_methods'));
  }

  // A list of scopes can add `workflow`, which is no use on its own: without a repository scope
  // the CMS can’t write to the repository or a fork of it. The schema only checks each scope
  if (
    name === 'github' &&
    Array.isArray(authScope) &&
    !authScope.some((scope) => scope === 'repo' || scope === 'public_repo')
  ) {
    errors.add(_('config.error.auth_scope_no_repo'));
  }

  if (authType === 'implicit') {
    errors.add(makeLink(_('config.error.oauth_implicit_flow'), authDocURL));
  }

  if (name === 'github' && authType === 'pkce') {
    errors.add(makeLink(_('config.error.github_pkce_unsupported'), authDocURL));
  }

  if (name === 'gitlab' && authType === 'pkce' && !appId) {
    errors.add(_('config.error.oauth_no_app_id'));
  }

  // Sveltia CMS Additions has no default location: each site deploys its own
  if (
    (name === 'github' || name === 'gitlab' || isGiteaBackendName(name)) &&
    authType === 'additions' &&
    // @ts-ignore GitHub, Gitea and Forgejo only
    !(typeof backend.base_url === 'string' && URL.canParse(backend.base_url))
  ) {
    errors.add(_('config.error.additions_no_base_url'));
  }

  // Gitea requires an app ID for OAuth authentication, but also supports token-based sign-in,
  // which doesn’t require one. If no app ID is configured and token auth is allowed (the
  // default), we issue a warning and disable the OAuth Sign In button in the UI — users can still
  // sign in with a token. If token auth is explicitly disabled as well, we issue an error because
  // there is no working sign-in method available.
  // @see https://github.com/sveltia/sveltia-cms/issues/721
  // Sveltia CMS Additions signs people in instead, so no OAuth application is needed
  if (isGiteaBackendName(name) && !appId && authType !== 'additions') {
    if (allowTokenAuth) {
      warnings.add(_('config.warning.oauth_no_app_id'));
    } else {
      errors.add(_('config.error.oauth_no_app_id'));
    }
  }
};

/**
 * Check the Open Authoring option of a Git backend.
 * @param {CmsConfig} cmsConfig Raw CMS configuration.
 * @param {GitBackend} backend Backend configuration.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @param {object} options Options.
 * @param {boolean} options.partial Whether the configuration is the public part of one whose rest
 * is in a private configuration file, which may hold the publish mode.
 */
const checkOpenAuthoringOptions = (cmsConfig, backend, { errors, warnings }, { partial }) => {
  // @ts-ignore GitHub only
  const { name, open_authoring: openAuthoring, auth_scope: authScope } = backend;

  if (!openAuthoring) {
    return;
  }

  // Open Authoring turns each change into a pull request from the contributor’s fork, so it only
  // makes sense on top of Editorial Workflow or Preview Workflow. The site-level option is what
  // counts here: a collection can opt out with its own `publish_mode`, but that only affects
  // maintainers, who write to the configured repository; a contributor’s fork always goes through
  // pull requests
  if (!partial && !isWorkflowMode(getPublishMode({ cmsConfig }))) {
    errors.add(makeLink(_('config.error.open_authoring_no_workflow'), OPEN_AUTHORING_DOC_URL));
  }

  // The default scope grants access to every repository the contributor owns, including their
  // private ones. That’s a lot to ask of someone who just wants to fix a typo, and a public
  // repository doesn’t need it. The visibility of the repository isn’t known until someone signs
  // in, so this can’t be decided automatically. GitLab has no equivalent option: its single `api`
  // scope covers everything the CMS does. Gitea/Forgejo scopes are already limited to what the CMS
  // uses
  if (name === 'github' && authScope === undefined) {
    // Warnings are logged to the console for whoever set the CMS up, so this is plain English with
    // a plain URL rather than a localized string with a link in it
    warnings.add(
      'The `open_authoring` option is enabled without `auth_scope`, so contributors are ' +
        'asked for access to all their repositories, including private ones. Set ' +
        '`auth_scope: public_repo` if your repository is public, or `auth_scope: repo` to ' +
        `confirm the broader scope is needed. ${OPEN_AUTHORING_DOC_URL}`,
    );
  }
};

/**
 * Check the options of a Git backend.
 * @param {CmsConfig} cmsConfig Raw CMS configuration.
 * @param {GitBackend} backend Backend configuration.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @param {object} options Options.
 * @param {boolean} options.partial Whether the configuration is the public part of one whose rest
 * is in a private configuration file.
 */
const checkGitBackendConfig = (cmsConfig, backend, collectors, { partial }) => {
  checkAuthOptions(backend, collectors);
  checkRepository(backend, collectors.errors);
  checkOpenAuthoringOptions(cmsConfig, backend, collectors, { partial });

  URL_OPTIONS.forEach((option) => {
    const url = /** @type {Record<string, any>} */ (backend)[option];

    // A value of another type is reported against the JSON schema
    if (typeof url === 'string' && !isHttpURL(url)) {
      addMessage({
        strKey: 'invalid_url_option',
        values: { option, url },
        context: { cmsConfig },
        collectors,
      });
    }
  });

  checkRegex({
    option: 'preview_url_formatter.pattern',
    pattern: backend.preview_url_formatter?.pattern,
    context: { cmsConfig },
    collectors,
  });

  checkUnsupportedOptions({
    UNSUPPORTED_OPTIONS,
    config: backend,
    context: { cmsConfig },
    collectors,
  });
};

/**
 * Parse and validate the backend configuration from the site config.
 * @param {CmsConfig} cmsConfig Raw CMS configuration.
 * @param {ConfigParserCollectors} collectors Collectors.
 * @param {object} [options] Options.
 * @param {boolean} [options.partial] Whether the configuration is the public part of one whose rest
 * is in a private configuration file. The options that depend on the rest, like the publish mode
 * Open Authoring requires, are checked once the files are merged.
 * @throws {Error} If there is an error in the backend config.
 */
export const parseBackendConfig = (cmsConfig, collectors, { partial = false } = {}) => {
  const { backend } = cmsConfig;
  const { errors } = collectors;

  if (!isObject(backend)) {
    errors.add(_('config.error.missing_backend'));

    return;
  }

  const { name } = backend;

  if (!name) {
    errors.add(_('config.error.missing_backend_name'));

    return;
  }

  if (!validBackendNames.includes(name)) {
    reportUnsupportedBackend(name, errors);

    return;
  }

  checkRootDir(cmsConfig, backend.root_dir, errors);
  checkPrivateConfig(backend.private_config, errors);

  checkUnsupportedOptions({
    UNSUPPORTED_OPTIONS: REMOVED_BACKEND_OPTIONS,
    config: backend,
    context: { cmsConfig },
    collectors,
  });

  if (name in gitBackendServices) {
    checkGitBackendConfig(cmsConfig, /** @type {GitBackend} */ (backend), collectors, { partial });
  }
};
