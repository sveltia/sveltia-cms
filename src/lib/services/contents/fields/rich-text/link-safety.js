/**
 * Regular expression to match a decoded URL that runs a script or embeds content, or one whose
 * scheme can be hidden with a named character reference, e.g. `javascript&colon;`.
 */
const UNSAFE_URL_REGEX = /^(?:(?:javascript|vbscript|data):|[^/?#]*&[a-z][\da-z]*;)/i;

/**
 * Decode the backslash escapes and the numeric character references in a URL as it’s written in
 * Markdown, and remove the whitespace and control characters, which a browser ignores.
 * @param {string} url URL.
 * @returns {string} Decoded URL.
 */
const decodeURL = (url) =>
  url
    .replaceAll('&amp;', '&')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/&#(?:x([\da-f]+)|(\d+));?/gi, (_match, hex, decimal) =>
      String.fromCodePoint(Math.min(parseInt(hex ?? decimal, hex ? 16 : 10), 0xfffd)),
    )
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0020]/g, '');

/**
 * Regular expression to match template code, like `{% a %}`, `{{ a }}` or `{# a #}`. The time is
 * linear, as the code can’t have a brace.
 */
const TEMPLATE_CODE_REGEX = /\{(?:\{[^{}]*\}|%[^{}]*%|#[^{}]*#)\}/g;
/**
 * Regular expression to match an unsafe scheme anywhere in a decoded URL with template code.
 */
const UNSAFE_SCHEME_REGEX = /(?<![\w.-])(?:javascript|vbscript|data):/i;

/**
 * Check if the given link URL has a scheme that runs a script or embeds content, even if it’s
 * hidden with escapes, or with template code that can be rendered as nothing or as the scheme. Any
 * other scheme, like `ftp:` or that of an app, is fine, as is any other template code. This is the
 * same check as the rich text editor of Sveltia UI makes on the text links in existing content,
 * other than that for template code.
 * @param {string} url URL, as written in Markdown or in an HTML attribute.
 * @returns {boolean} Result.
 */
export const hasUnsafeScheme = (url) => {
  if (UNSAFE_URL_REGEX.test(decodeURL(url))) {
    return true;
  }

  if (!/\{[{%#]/.test(url)) {
    return false;
  }

  const codes = url.match(TEMPLATE_CODE_REGEX) ?? [];
  const rest = decodeURL(url.replace(TEMPLATE_CODE_REGEX, ''));
  const [start] = url.split(TEMPLATE_CODE_REGEX, 1);

  // The URL with each piece of code replaced with the strings in it
  const output = url.replace(TEMPLATE_CODE_REGEX, (code) =>
    (code.match(/"[^"]*"|'[^']*'/g) ?? []).map((str) => str.slice(1, -1)).join(''),
  );

  return (
    // What’s around the code can make a scheme once joined up, like `java{{ x }}script:`
    UNSAFE_URL_REGEX.test(rest) ||
    UNSAFE_SCHEME_REGEX.test(decodeURL(url)) ||
    // The strings in the code can make one, like `{{ "java" | append: "script:" }}`
    UNSAFE_SCHEME_REGEX.test(decodeURL(output)) ||
    // Unless what’s before the code tells the scheme, or that there’s none, like `app://{{ x }}`
    (!/[:/?#]/.test(decodeURL(start)) &&
      // Variables set in the URL can make a scheme in any order
      (codes.some((code) => /^\{%-?\s*(?:assign|capture|set)\b/.test(code)) ||
        // A string can be a part of one, like `{{ "java" }}script:`. The site’s own variables, like
        // `{{ site.url }}:8080`, can’t
        (codes.some((code) => /["']/.test(code)) &&
          /^[^/?#]*:/.test(rest) &&
          !/^(?:https?|ftp|mailto|sms|tel):/i.test(decodeURL(output)))))
  );
};
