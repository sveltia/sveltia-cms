/**
 * Regular expression matching the title at the end of the target of a Markdown image or link, with
 * the space before it.
 */
const TITLE_REGEX = /[ \t](?:"(?:[^"\\]|\\[^])*"|'(?:[^'\\]|\\[^])*'|\((?:[^()\\]|\\[^])*\))$/;

/**
 * Check if the given target has a destination that’s read as text, because it has a space and isn’t
 * in angle brackets.
 * @param {string} target Destination, which can be followed by a title.
 * @returns {boolean} Result.
 */
const isText = (target) => {
  // A quoted value with nothing before it is a destination, not a title
  const destination = target.trim().replace(TITLE_REGEX, '').trim();

  // eslint-disable-next-line no-control-regex
  return !/^<[^<>]*>$/.test(destination) && /[\u0000-\u0020\u007f]/.test(destination);
};

/**
 * Escape what’s between the parentheses of a Markdown image or link read as text, where a brace or
 * a `<` would start an expression or a tag.
 * @param {string} target Destination, which can be followed by a title.
 * @returns {string} Target.
 */
const escapeTarget = (target) => {
  const title = target.trimStart().match(TITLE_REGEX)?.[0] ?? '';
  const destination = target.slice(0, target.length - title.length);
  // A `<` opening a destination in angle brackets is part of it
  const unsafe = /^<[^<>]*>$/.test(destination.trim()) ? /[{}]/g : /[{}<]/g;

  return [
    destination.replace(unsafe, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`),
    title.replace(/\\[^]|[{}<]/g, (match) => (match[1] ? match : `\\${match}`)),
  ].join('');
};

/**
 * Convert the Markdown or HTML a built-in image component is written as to MDX. An `<img>` tag has
 * to be closed with a slash, and a brace or a `<` in the alt text of a Markdown image would start
 * an expression or a tag, as would one after a destination that isn’t valid. The escapes are
 * removed when the image is read; see `unescapeTitle()`. In an HTML attribute, these characters are
 * only text. A caption is HTML, so it’s left as is.
 * @param {string} image Markdown or HTML of the image.
 * @returns {string} MDX.
 */
export const convertImageToMdx = (image) => {
  if (image.startsWith('<')) {
    return image.replace(/<img((?:\s+[\w-]+="[^"]*")*)\s*\/?>/g, '<img$1 />');
  }

  // Neither the alt text, a title nor a destination written by the component contains `](`
  const [head, ...rest] = image.split('](');
  const targets = rest.map((target) => target.slice(0, -1));

  return [
    head.replace(/(?<=!\[)[^]*$/, (alt) =>
      alt.replace(/\\[^]|[{}]|<(?!\s)/g, (match) => (match[1] ? match : `\\${match}`)),
    ),
    // An image read as text can also keep the link around it from being one
    ...targets.map((target, index) =>
      isText(target) || (index && isText(targets[0])) ? `${escapeTarget(target)})` : `${target})`,
    ),
  ].join('](');
};
