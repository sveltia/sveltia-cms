/**
 * Get the URL of the renderer worker named with `<link rel="cms-preview-renderer">` on the admin
 * page. A module worker can only be run from the CMS’s own origin, and it’s given the content of
 * the repository, so a URL elsewhere is ignored.
 * @returns {string | undefined} Absolute URL, or `undefined` if there is no usable link.
 */
export const getRendererURL = () => {
  const href = /** @type {HTMLLinkElement | null} */ (
    document.querySelector('link[rel="cms-preview-renderer"]')
  )?.href;

  if (!href) {
    return undefined;
  }

  if (new URL(href).origin !== window.location.origin) {
    // eslint-disable-next-line no-console
    console.warn('The preview renderer has to be on the same origin as the CMS.');

    return undefined;
  }

  return href;
};
