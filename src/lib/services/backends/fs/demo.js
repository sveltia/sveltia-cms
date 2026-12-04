/**
 * Selector of the `<link>` element pointing to the seed manifest, a JSON file listing the files to
 * be copied to an empty test repository, e.g.
 * `<link rel="cms-seed-url" href="/seed/manifest.json">`. The files are fetched from paths relative
 * to the manifest.
 */
const SEED_LINK_SELECTOR = 'link[rel="cms-seed-url"]';

/**
 * Get the URL of the seed manifest from the `<link rel="cms-seed-url">` element on the page.
 * @returns {string | undefined} Absolute URL, or `undefined` if there is no such link.
 */
export const getSeedManifestURL = () =>
  /** @type {HTMLLinkElement | null} */ (document.querySelector(SEED_LINK_SELECTOR))?.href ||
  undefined;

/**
 * Check if the CMS runs as a demo: the test backend is used with a seed manifest, so the user
 * starts with sample content rather than an empty repository. The sign-in page asks before the test
 * backend is loaded from the `fs` chunk, so this is kept apart from the seeding itself.
 * @param {string | undefined} backendName Name of the configured backend.
 * @returns {boolean} Whether the CMS runs as a demo.
 */
export const isDemoSite = (backendName) => backendName === 'test-repo' && !!getSeedManifestURL();
