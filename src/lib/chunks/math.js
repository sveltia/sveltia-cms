/**
 * Entry point of the `math` chunk, built separately from the main bundle and loaded on demand, as
 * only the preview of a RichText field with the `math` option needs it. See `buildChunks()` in
 * `scripts/vite/chunks.js`.
 */
import css from 'temml/dist/Temml-Local.css?inline';
import font from 'temml/dist/Temml.woff2?url&inline';

export { default as temml } from 'temml';

// The font is inlined, as its URL in the CSS would be resolved against the site, which lacks it
export const styles = css.replace(/url\([^)]*woff2[^)]*\)/, `url(${font})`);
