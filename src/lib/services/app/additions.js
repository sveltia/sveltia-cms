import { createLazyModule } from '$lib/services/api/lazy-module';
import { loadChunk } from '$lib/services/app/dependencies';
import { cmsConfig } from '$lib/services/config';
import { trimTrailingSlashes } from '$lib/services/utils/url';

/**
 * @import { InternalCmsConfig } from '$lib/types/private';
 * @import { ForgejoBackend, GiteaBackend, GitHubBackend, GitLabBackend } from '$lib/types/public';
 */

/**
 * A backend that can work with Sveltia CMS Additions.
 * @typedef {GitHubBackend | GitLabBackend | GiteaBackend | ForgejoBackend} AdditionsBackend
 */

/**
 * The `additions` chunk: the UI and services of Sveltia CMS Additions.
 * @typedef {typeof import('$lib/chunks/additions.js')} AdditionsChunk
 */

/**
 * Backends Sveltia CMS Additions can hand out tokens for.
 */
const ADDITIONS_BACKEND_NAMES = ['github', 'gitlab', 'gitea', 'forgejo'];

/**
 * Check whether the CMS works with Sveltia CMS Additions, which replaces signing in with the Git
 * host with its own accounts and hands out tokens for the repository. It’s turned on with
 * `auth_type: additions` on the GitHub, GitLab, Gitea or Forgejo backend.
 * @param {InternalCmsConfig | undefined} [config] CMS configuration. Default: the current one.
 * @returns {boolean} Result.
 * @see https://github.com/sveltia/sveltia-cms/issues/918
 */
export const isAdditionsEnabled = (config = cmsConfig.current) => {
  const backend = /** @type {AdditionsBackend | undefined} */ (config?.backend);

  return (
    !!backend && ADDITIONS_BACKEND_NAMES.includes(backend.name) && backend.auth_type === 'additions'
  );
};

/**
 * Get the ID of the Git provider Sveltia CMS Additions hands out tokens for, which is the name of
 * the configured backend, e.g. `github` or `gitea`.
 * @returns {string} Provider ID.
 */
export const getAdditionsProvider = () =>
  /** @type {InternalCmsConfig} */ (cmsConfig.current).backend.name;

/**
 * Get the type of the sign-up rules for the Git host Sveltia CMS Additions hands out tokens for,
 * which the service ignores for another host: a GitLab group’s, or an organization’s elsewhere.
 * @returns {string} Type, e.g. `github_org` or `gitlab_group`.
 */
export const getAdditionsRuleType = () => {
  const provider = getAdditionsProvider();

  return provider === 'gitlab' ? 'gitlab_group' : `${provider}_org`;
};

/**
 * Names of the Git hosts Sveltia CMS Additions hands out tokens for, as its messages name them. The
 * `gitea` backend’s own label names Forgejo too, which reads oddly in a message about one instance.
 * @type {Record<string, string>}
 */
const PROVIDER_LABELS = { github: 'GitHub', gitlab: 'GitLab', gitea: 'Gitea', forgejo: 'Forgejo' };

/**
 * Get the name of the Git host Sveltia CMS Additions hands out tokens for, for messages, e.g.
 * `Gitea`.
 * @returns {string} Name.
 */
export const getAdditionsProviderLabel = () => PROVIDER_LABELS[getAdditionsProvider()] ?? 'Git';

/**
 * Get the base URL of the Sveltia CMS Additions service, which is the backend’s `base_url`.
 * @returns {string} URL without a trailing slash.
 */
export const getAdditionsURL = () =>
  trimTrailingSlashes(
    /** @type {string} */ (
      /** @type {AdditionsBackend} */ (/** @type {InternalCmsConfig} */ (cmsConfig.current).backend)
        .base_url
    ),
  );

/**
 * Query parameter that marks the page a sign-in link sent by email leads to, and its value. The
 * service adds the one-time `code` and the `state` to the link.
 */
export const EMAIL_LINK_PARAM = ['sign_in', 'email'];

/**
 * Get the URL of this CMS page, without the query or the fragment. The service only lets a sign-in
 * link sent by email lead to a CMS page an admin has saved the sign-in settings from.
 * @returns {string} URL.
 */
export const getCmsPageURL = () => {
  const { origin, pathname } = window.location;

  return `${origin}${pathname}`;
};

/**
 * Get the URL of this page that a sign-in link sent by email leads back to.
 * @returns {string} URL.
 */
export const getEmailLinkRedirectURL = () => {
  const [key, value] = EMAIL_LINK_PARAM;

  return `${getCmsPageURL()}?${key}=${value}`;
};

/**
 * Take the code of a sign-in link sent by email from the URL of this page, if it’s the page such a
 * link led to. The code and the marker are removed from the URL and its history entry at once, so
 * reloading the page, or copying its URL, doesn’t reuse them.
 * @returns {{ code: string, state: string } | undefined} Code and state, which may be empty in a
 * link that got cut off, or `undefined` if the page wasn’t opened with a link.
 */
export const takeEmailLinkCode = () => {
  const url = new URL(window.location.href);
  const { searchParams } = url;
  const [key, value] = EMAIL_LINK_PARAM;

  if (searchParams.get(key) !== value) {
    return undefined;
  }

  const code = searchParams.get('code') ?? '';
  const state = searchParams.get('state') ?? '';

  [key, 'code', 'state'].forEach((name) => searchParams.delete(name));
  window.history.replaceState(window.history.state, '', url);

  return { code, state };
};

/**
 * Loader of the `additions` chunk, which holds everything Sveltia CMS Additions needs, so a site
 * without it never downloads it.
 */
const additionsChunk = createLazyModule({
  /**
   * Fetch the chunk.
   * @returns {Promise<AdditionsChunk>} Chunk.
   */
  loader: () => loadChunk('additions'),
  notLoadedMessage: 'The additions chunk is not loaded yet.',
});

/**
 * Load the `additions` chunk if the CMS works with Sveltia CMS Additions. It’s loaded along with
 * the backend, so it’s there before the sign-in page offers anything, and the rest of the app can
 * use it with {@link getAdditions} once the user is signed in.
 * @returns {Promise<AdditionsChunk | undefined>} Chunk, or `undefined` without Sveltia CMS
 * Additions.
 * @throws {Error} If the chunk can’t be loaded.
 */
export const loadAdditions = async () => (isAdditionsEnabled() ? additionsChunk.load() : undefined);

/**
 * Get the `additions` chunk, if the CMS works with Sveltia CMS Additions and the chunk has been
 * loaded. Reading this in a reaction, e.g. a `$derived`, runs it again once the chunk is loaded.
 * @returns {AdditionsChunk | undefined} Chunk.
 */
export const getAdditions = () =>
  additionsChunk.loaded.current && isAdditionsEnabled() ? additionsChunk.get() : undefined;

/**
 * Get the `additions` chunk where it must have been loaded: in a feature only offered with Sveltia
 * CMS Additions, whose chunk is loaded along with the backend, before the user can sign in.
 * @returns {AdditionsChunk} Chunk.
 * @throws {Error} If it hasn’t been loaded, which would be a bug.
 */
export const requireAdditions = () => additionsChunk.get();
