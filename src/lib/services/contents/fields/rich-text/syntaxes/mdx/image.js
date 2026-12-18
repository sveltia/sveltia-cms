/**
 * Convert the Markdown or HTML a built-in image component is written as to MDX. An `<img>` tag has
 * to be closed with a slash, and a brace or a `<` in the alt text of a Markdown image would start
 * an expression or a tag. The escapes are removed when the image is read; see `unescapeTitle()`. In
 * an HTML attribute, these characters are only text. A caption is HTML, so it’s left as is.
 * @param {string} image Markdown or HTML of the image.
 * @returns {string} MDX.
 */
export const convertImageToMdx = (image) =>
  image.startsWith('<')
    ? image.replace(/<img((?:\s+[\w-]+="[^"]*")*)\s*\/?>/g, '<img$1 />')
    : image.replace(/(?<=!\[)(?:[^\\\]]|\\[^])*(?=\])/, (alt) =>
        alt.replace(/\\[^]|[{}]|<(?!\s)/g, (match) => (match[1] ? match : `\\${match}`)),
      );
