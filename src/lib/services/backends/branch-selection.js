import { cmsConfig } from '$lib/services/config';
import { createRawState } from '$lib/services/utils/state.svelte';

/**
 * Name of the URL parameter that selects the branch, e.g. `/admin/?branch=staging`.
 */
export const BRANCH_PARAM = 'branch';

/**
 * @typedef {object} BranchSelection
 * @property {string | undefined} branch Branch the CMS works on. `undefined` means the default
 * branch of the repository, which is detected after signing in.
 * @property {boolean} overridden Whether it’s a branch other than the configured `branch`, chosen
 * with the URL parameter.
 * @property {string} [rejected] Branch the URL asked for when the `other_branches` option doesn’t
 * allow it, so the configured branch was used instead.
 */

/**
 * The branch chosen at startup. It’s updated whenever a Git backend is initialized.
 * @type {{ current: BranchSelection }}
 */
export const branchSelection = createRawState({ branch: undefined, overridden: false });

/**
 * Check whether a branch name matches a pattern, in which `*` stands for any characters including
 * slashes. The pieces between the wildcards are looked for one after another, so the time taken
 * grows with the length of the name however many wildcards the pattern has, unlike a regular
 * expression that backtracks.
 * @param {string} pattern Pattern, e.g. `release/*`.
 * @param {string} name Branch name.
 * @returns {boolean} Whether the whole name matches.
 */
const matchesPattern = (pattern, name) => {
  const [first, ...rest] = pattern.split('*');
  const last = rest.pop();

  if (last === undefined) {
    return name === pattern;
  }

  if (name.length < first.length + last.length || !name.startsWith(first) || !name.endsWith(last)) {
    return false;
  }

  const end = name.length - last.length;
  let position = first.length;

  return rest.every((piece) => {
    const index = name.indexOf(piece, position);

    position = index + piece.length;

    return index !== -1 && position <= end;
  });
};

/**
 * Get the value of the `other_branches` backend option, or `false` if branch switching is
 * unavailable: the option is off, or Open Authoring is on, because a fork’s branches follow the
 * upstream base branch.
 * @returns {boolean | string[]} Option value.
 */
export const getAllowedBranches = () => {
  const backend = /** @type {Record<string, any> | undefined} */ (cmsConfig.current?.backend);
  const branches = backend?.other_branches;

  if (backend?.open_authoring || (branches !== true && !Array.isArray(branches))) {
    return false;
  }

  return branches;
};

/**
 * Check whether users can work on a branch other than the configured one.
 * @returns {boolean} Result.
 */
export const isBranchSwitchingEnabled = () => !!getAllowedBranches();

/**
 * Longest branch name accepted from the URL. Git hosts accept up to 255 bytes.
 */
const MAX_BRANCH_LENGTH = 255;
/**
 * Prefix of the Editorial Workflow branches, which hold a draft and can’t be worked on directly.
 */
const WORKFLOW_PREFIX = 'cms/';
/**
 * Characters Git doesn’t allow in a branch name, and a name starting with a dash, which would be
 * taken for an option.
 */
// eslint-disable-next-line no-control-regex
const INVALID_BRANCH_CHAR_REGEX = /[\x00-\x20\x7F~^:?*[\\]|^-/;

/**
 * Check whether the given name is a branch name the CMS accepts from the URL: a valid Git branch
 * name, as `git check-ref-format` defines it, that isn’t too long and isn’t an Editorial Workflow
 * branch. A name from the URL goes into API paths and messages, so anything else is refused.
 * @param {string} name Branch name.
 * @returns {boolean} Result.
 * @see https://git-scm.com/docs/git-check-ref-format
 */
export const isValidBranchName = (name) =>
  name.length > 0 &&
  name.length <= MAX_BRANCH_LENGTH &&
  !name.startsWith(WORKFLOW_PREFIX) &&
  !INVALID_BRANCH_CHAR_REGEX.test(name) &&
  !name.includes('..') &&
  !name.includes('//') &&
  !name.includes('@{') &&
  name !== '@' &&
  !name.startsWith('/') &&
  !name.endsWith('/') &&
  !name.endsWith('.') &&
  name.split('/').every((segment) => !segment.startsWith('.') && !segment.endsWith('.lock'));

/**
 * Check whether the given branch can be selected. The configured branch is always allowed.
 * @param {string} branch Branch name.
 * @returns {boolean} Result.
 */
export const isBranchAllowed = (branch) => {
  const allowed = getAllowedBranches();

  if (!allowed || !isValidBranchName(branch)) {
    return false;
  }

  if (allowed === true) {
    return true;
  }

  return allowed.some((pattern) => typeof pattern === 'string' && matchesPattern(pattern, branch));
};

/**
 * Shorten a branch name from the URL for a message.
 * @param {string} name Branch name.
 * @returns {string} Name of at most 60 characters, with an ellipsis if it was cut.
 */
const truncateBranchName = (name) => (name.length > 60 ? `${name.slice(0, 59)}…` : name);

/**
 * Get the branch the URL asks for.
 * @param {string} [search] Query string. Default: the one of the current page.
 * @returns {string | undefined} Branch name, or `undefined` if the parameter is missing or empty.
 */
export const getRequestedBranch = (search = globalThis.location?.search ?? '') =>
  new URLSearchParams(search).get(BRANCH_PARAM)?.trim() || undefined;

/**
 * Whether the URL parameter is being ignored, see {@link runWithoutBranchSelection}.
 */
let suppressed = false;

/**
 * Run a function with the `branch` URL parameter ignored. The local backend uses the Git backend
 * only for the repository’s details, while the files are whatever branch is checked out on disk.
 * @template T
 * @param {() => T} fn Function to run.
 * @returns {T} What the function returns.
 */
export const runWithoutBranchSelection = (fn) => {
  suppressed = true;

  try {
    return fn();
  } finally {
    suppressed = false;
  }
};

/**
 * Decide which branch the CMS works on: the one the `branch` URL parameter asks for if the
 * `other_branches` option allows it, or else the configured `branch`. The result is recorded in
 * {@link branchSelection}.
 * @param {string | undefined} configured Value of the `branch` backend option.
 * @returns {string | undefined} Branch name, or `undefined` for the default branch.
 */
export const selectBranch = (configured) => {
  const requested = suppressed ? undefined : getRequestedBranch();

  if (!requested || requested === configured) {
    branchSelection.current = { branch: configured, overridden: false };

    return configured;
  }

  if (isBranchAllowed(requested)) {
    branchSelection.current = { branch: requested, overridden: true };

    return requested;
  }

  branchSelection.current = {
    branch: configured,
    overridden: false,
    // The name comes from the URL and is shown to the user, so only the start of it is kept
    ...(isBranchSwitchingEnabled() && { rejected: truncateBranchName(requested) }),
  };

  return configured;
};

/**
 * Check whether the CMS works on a branch other than the configured one.
 * @returns {boolean} Result.
 */
export const isBranchOverridden = () => branchSelection.current.overridden;

/**
 * Get the URL of the CMS page for another branch. The configured branch needs no parameter.
 * @param {string | undefined} branch Branch name, or `undefined` for the default branch.
 * @param {string | undefined} configured Value of the `branch` backend option.
 * @returns {string} URL with the `branch` parameter set or removed, and the hash dropped, as the
 * route may not exist on the other branch.
 */
export const getBranchURL = (branch, configured) => {
  const url = new URL(globalThis.location.href);

  url.hash = '';

  if (!branch || branch === configured) {
    url.searchParams.delete(BRANCH_PARAM);
  } else {
    url.searchParams.set(BRANCH_PARAM, branch);
  }

  return url.href;
};

/**
 * Get the value of the `branch` backend option.
 * @returns {string | undefined} Branch name, or `undefined` when the default branch is used.
 */
export const getConfiguredBranch = () => {
  const backend = /** @type {Record<string, any> | undefined} */ (cmsConfig.current?.backend);

  return typeof backend?.branch === 'string' ? backend.branch : undefined;
};
