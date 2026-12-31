import { sanitizeToBody } from '$lib/services/utils/sanitize';

/**
 * Sanitization options for DOMPurify to allow `blob` URLs for images, which are commonly used for
 * local previews of uploaded images. Also allow `iframe` tags with strict sandboxing for embedded
 * media previews.
 *
 * The preview is rendered in the app’s own document, so content written by other users must not be
 * able to restyle or cover the app, e.g. with a fake sign-in form asking for an access token. A
 * `<style>` element would apply to the whole app, and form controls could collect and send data, so
 * they’re removed, except the disabled check boxes of a task list, which {@link filterInputs}
 * enforces. Inline styles are kept, because the syntax highlighting relies on them, but filtered by
 * {@link filterInlineStyle}.
 *
 * A `<template>` element is never displayed, and its content isn’t reached by the passes that
 * follow DOMPurify in {@link sanitizeRichTextHTML}, so it’s removed as well.
 * @see https://github.com/cure53/DOMPurify/issues/549
 * @see https://github.com/cure53/DOMPurify#control-permitted-attribute-values.
 * @see https://github.com/cure53/DOMPurify/wiki/Default-TAGs-ATTRIBUTEs-allow-list-&-blocklist
 */
export const SANITIZE_OPTIONS = {
  ALLOWED_URI_REGEXP: /^(?:(?:(?:f|ht)tps?|mailto|tel|blob):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  ADD_TAGS: ['iframe'],
  ADD_ATTR: ['allow', 'allowfullscreen', 'referrerpolicy', 'sandbox'],
  FORBID_TAGS: ['style', 'form', 'button', 'textarea', 'select', 'option', 'template'],
};

/**
 * Attributes the check box of a task list item can keep in the preview.
 */
const ALLOWED_CHECKBOX_ATTRIBUTES = ['type', 'checked', 'disabled'];

/**
 * Remove every `<input>` element but a check box, which a task list item has, e.g. `- [x] Done` in
 * Markdown is rendered as `<li><input checked="" disabled="" type="checkbox"> Done</li>`. A check
 * box is disabled, and loses any attribute other than {@link ALLOWED_CHECKBOX_ATTRIBUTES}, like
 * `name`, `form` or `autofocus`, so it can’t send data, join a form in the app or take the focus.
 * @param {HTMLElement} body Sanitized content.
 */
const filterInputs = (body) => {
  body.querySelectorAll('input').forEach((input) => {
    if (input.getAttribute('type')?.trim().toLowerCase() !== 'checkbox') {
      input.remove();

      return;
    }

    [...input.attributes].forEach(({ name }) => {
      if (!ALLOWED_CHECKBOX_ATTRIBUTES.includes(name)) {
        input.removeAttribute(name);
      }
    });

    input.setAttribute('type', 'checkbox');
    input.disabled = true;
  });
};

/**
 * CSS properties an element can keep in its inline style in the preview. These cover the output of
 * the Shiki syntax highlighter (colors and font styles) and the sizing and alignment commonly used
 * in content, e.g. `<img style="width: 50%">`. Anything else is dropped, including `position`,
 * `inset`, `transform`, `z-index` and `background-image`, which could move content over the app or
 * load a remote resource. The browser expands a shorthand like `background` into its individual
 * properties when parsing the style, so only the harmless part of a shorthand is kept.
 * `text-decoration` is also listed for a DOM implementation that doesn’t expand it; it can’t load
 * anything either way. Likewise, `text-align` is a shorthand for `text-align-all` and
 * `text-align-last` in CSS Text Level 4, which jsdom implements but browsers don’t yet, so all
 * three are listed.
 */
const ALLOWED_STYLE_PROPERTIES = [
  'color',
  'background-color',
  'font-style',
  'font-weight',
  'text-decoration',
  'text-decoration-line',
  'text-decoration-style',
  'text-decoration-color',
  'text-decoration-thickness',
  'text-align',
  'text-align-all',
  'text-align-last',
  'width',
  'height',
  'max-width',
  'max-height',
  // The focal point of an image
  'object-position',
];

/**
 * Remove any CSS property that’s not in {@link ALLOWED_STYLE_PROPERTIES} from the inline style of
 * the given element, and remove the `style` attribute altogether if nothing is left.
 * @param {HTMLElement} element Element with a `style` attribute.
 */
const filterInlineStyle = (element) => {
  const { style } = element;

  Array.from(style)
    .filter((name) => !ALLOWED_STYLE_PROPERTIES.includes(name))
    .forEach((name) => {
      style.removeProperty(name);
    });

  if (!style.length) {
    element.removeAttribute('style');
  }
};

/**
 * Sandbox tokens an embedded iframe can keep in the preview. Any other token supplied in the
 * content is dropped, including `allow-top-navigation`, which would let the embed take over the
 * CMS tab, and `allow-popups-to-escape-sandbox`, `allow-modals` and `allow-downloads`. It’s an
 * allowlist, so a token added to browsers in the future is dropped until it’s been reviewed.
 * `allow-same-origin` isn’t on it either: only the embed players in {@link SAME_ORIGIN_EMBEDS}
 * get that token.
 * @see https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe#sandbox
 */
const ALLOWED_SANDBOX_TOKENS = [
  'allow-forms',
  'allow-orientation-lock',
  'allow-pointer-lock',
  'allow-popups',
  'allow-presentation',
  'allow-scripts',
  'allow-storage-access-by-user-activation',
];

/**
 * Embed players that can keep the `allow-same-origin` sandbox token in the preview, as a list of
 * origins and the path prefix their embed URLs start with. These players need storage, which a
 * frame with an opaque origin doesn’t have. Any other iframe runs in a unique opaque origin: the
 * sandbox flags apply to every page the frame loads, not only its initial `src`, so with
 * `allow-same-origin` an embed could navigate itself, a popup or a nested frame to a page served
 * from the CMS origin that would then have access to the app, including the stored Git host token.
 * The paths keep the hosts’ other pages, such as YouTube’s `/redirect`, out of the list.
 */
const SAME_ORIGIN_EMBEDS = [
  { origins: ['https://www.youtube.com', 'https://youtube.com'], path: '/embed/' },
  {
    origins: ['https://www.youtube-nocookie.com', 'https://youtube-nocookie.com'],
    path: '/embed/',
  },
  { origins: ['https://player.vimeo.com'], path: '/video/' },
];

/**
 * Check if the given URL is the embed player of a host that can keep the `allow-same-origin`
 * sandbox token. The URL is normalized by the `URL` constructor, so a path like
 * `/embed/../redirect` doesn’t match.
 * @param {URL} url Iframe URL.
 * @returns {boolean} Result.
 */
const isSameOriginEmbed = (url) =>
  SAME_ORIGIN_EMBEDS.some(
    ({ origins, path }) => origins.includes(url.origin) && url.pathname.startsWith(path),
  );

/**
 * Permissions Policy features an embedded iframe can be granted in the preview with the `allow`
 * attribute. These cover the embed codes of common media services such as YouTube and Vimeo. Other
 * features, like `camera`, `microphone` and `geolocation`, are dropped, because the permission
 * prompt would name the CMS origin, and a permission the user has already granted to the CMS would
 * pass to the embed without a prompt.
 * @see https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Permissions-Policy
 */
const ALLOWED_PERMISSIONS_POLICY_FEATURES = [
  'accelerometer',
  'autoplay',
  'clipboard-write',
  'encrypted-media',
  'fullscreen',
  'gyroscope',
  'picture-in-picture',
  'web-share',
];

/**
 * Filter the `allow` attribute of an iframe, keeping only the directives for the features in
 * {@link ALLOWED_PERMISSIONS_POLICY_FEATURES}. A directive can have an allowlist of origins after
 * the feature name, e.g. `autoplay 'self' https://example.com`, which is kept as is.
 * @param {HTMLIFrameElement} iframe The iframe element to update.
 */
const filterPermissionsPolicy = (iframe) => {
  const allow = iframe.getAttribute('allow');

  if (allow === null) {
    return;
  }

  const directives = allow
    .split(';')
    .map((directive) => directive.trim())
    .filter((directive) =>
      ALLOWED_PERMISSIONS_POLICY_FEATURES.includes(directive.split(/\s+/)[0].toLowerCase()),
    );

  if (directives.length) {
    iframe.setAttribute('allow', directives.join('; '));
  } else {
    iframe.removeAttribute('allow');
  }
};

/**
 * Validate and secure an iframe element.
 * @param {HTMLIFrameElement} iframe The iframe element to validate.
 * @returns {boolean} `true` if the iframe is safe and should be kept, `false` if it should be
 * removed.
 */
const validateIframe = (iframe) => {
  const src = iframe.getAttribute('src')?.trim() || '';

  // Require HTTPS (blocks dangerous schemes, relative paths, and HTTP)
  if (!src.startsWith('https://')) {
    return false;
  }

  /** @type {URL} */
  let url;

  try {
    url = new URL(src);
  } catch {
    // Invalid URL
    return false;
  }

  // Get current origin (handle cases where window might not be fully initialized)
  const currentOrigin =
    typeof window !== 'undefined' && window.location ? window.location.origin : '';

  // Block same-origin iframes to prevent parent window access
  if (currentOrigin && url.origin === currentOrigin) {
    return false;
  }

  // Enforce a restrictive sandbox. Scripts are allowed for embed functionality, but only the embed
  // players in `SAME_ORIGIN_EMBEDS` keep their own origin: blocking a same-origin `src` above isn’t
  // enough, because the frame can navigate to the CMS origin later, so any other iframe gets an
  // opaque origin even if the content asks for `allow-same-origin`. Sandbox tokens are ASCII
  // case-insensitive, so they’re compared in lowercase.
  const currentSandbox = iframe.getAttribute('sandbox') || '';

  const sandboxTokens = new Set(
    currentSandbox
      .toLowerCase()
      .split(/\s+/)
      .filter((token) => ALLOWED_SANDBOX_TOKENS.includes(token)),
  );

  sandboxTokens.add('allow-scripts');

  if (isSameOriginEmbed(url)) {
    sandboxTokens.add('allow-same-origin');
  }

  // Set the enforced sandbox attribute
  iframe.setAttribute('sandbox', Array.from(sandboxTokens).join(' '));
  filterPermissionsPolicy(iframe);

  return true;
};

/**
 * Namespace of MathML elements, any of which is a link in Firefox and WebKit if it has an `href`.
 */
const MATHML_NAMESPACE = 'http://www.w3.org/1998/Math/MathML';

/**
 * Make every link open in a new tab without access to the CMS window. The preview is rendered in
 * the app’s own document, so a link written by another user would otherwise replace the CMS, losing
 * unsaved work and possibly showing a look-alike sign-in page. This is done after DOMPurify, which
 * drops any `target` in the content, so an author can’t pick another one.
 *
 * MathML elements lose their `href` instead, because Firefox and WebKit ignore `target` on them,
 * so a click on one would still replace the CMS.
 * @param {HTMLElement} body Sanitized content.
 */
const openLinksSafely = (body) => {
  body.querySelectorAll('*').forEach((element) => {
    if (element.namespaceURI === MATHML_NAMESPACE) {
      element.removeAttribute('href');
      element.removeAttribute('xlink:href');
    }
  });

  // An SVG link can have an `xlink:href` attribute instead of `href`
  body.querySelectorAll('a, area').forEach((link) => {
    if (link.hasAttribute('href') || link.hasAttribute('xlink:href')) {
      link.setAttribute('target', '_blank');
      link.setAttribute('rel', 'noopener noreferrer');
    }
  });
};

/**
 * Sanitize HTML with DOMPurify and enforce iframe security policies. This wrapper function handles
 * post-processing of iframes to ensure they are secure.
 * @param {string} html The HTML string to sanitize.
 * @param {object} [options] Additional DOMPurify options.
 * @param {object} [settings] Other settings.
 * @param {boolean} [settings.openLinksInNewTab] Whether to apply {@link openLinksSafely}. Only turn
 * it off for output that’s saved as content rather than just displayed.
 * @returns {string} The sanitized HTML string with secure iframes.
 */
export const sanitizeRichTextHTML = (html, options = {}, { openLinksInNewTab = true } = {}) => {
  // First pass: sanitize with DOMPurify, returning a DOM element
  const body = sanitizeToBody(html, { ...SANITIZE_OPTIONS, ...options });

  if (!body) {
    return '';
  }

  /* v8 ignore next 3 -- a `<frameset>` takes the place of the body, but only in a real browser */
  if (!body) {
    return '';
  }

  // Second pass: validate and secure all iframes
  const iframes = Array.from(body.querySelectorAll('iframe'));

  iframes.forEach((iframe) => {
    if (!validateIframe(iframe)) {
      iframe.remove();
    }
  });

  // Third pass: keep only the disabled check boxes of task lists
  filterInputs(body);

  // Fourth pass: remove any CSS that could move content outside the preview
  body.querySelectorAll('[style]').forEach((element) => {
    filterInlineStyle(/** @type {HTMLElement} */ (element));
  });

  // Fifth pass: keep links from navigating away from the CMS
  if (openLinksInNewTab) {
    openLinksSafely(body);
  }

  // Return the body’s HTML
  return body.innerHTML;
};
