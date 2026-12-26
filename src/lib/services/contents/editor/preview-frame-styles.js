/**
 * Styles that show which element Click-to-Highlight would select. Of the elements marked with
 * `data-key-path` under the pointer, only the innermost one, which a click picks, gets a
 * translucent tint of the CMS accent color, faded in and out over 200ms, except on a touch screen,
 * where the hover state sticks after a tap; a focused one gets a focus ring. Wrapped in `:where()`
 * so that any rule of the preview styles or template overrides them, including the transition.
 */
export const PREVIEW_FRAME_HINT_STYLES = [
  ':where([data-key-path]) {',
  '  transition: background-color 200ms;',
  '}',
  '@media (hover: hover) {',
  '  :where([data-key-path]:hover:not(:has([data-key-path]:hover))) {',
  '    background-color: hsl(210 80% 50% / 6%);',
  '  }',
  '}',
  ':where([data-key-path]:focus-visible) {',
  '  outline: 2px solid hsl(210 80% 40%); outline-offset: 2px;',
  '}',
].join('\n');

/**
 * Name of the cascade layer holding the styles of the built-in field previews that any rule of the
 * site overrides. It’s the first layer in the frame, so the layers of the site also win over it.
 */
const PREVIEW_FRAME_LAYER = 'cms-field-previews';

/**
 * Sveltia UI color tokens used by the built-in field previews, redefined for the frame. The values
 * of the app can’t be used, because they follow the theme of the CMS, while the background in the
 * frame is up to the site. These follow the text color of the site instead, so they stand out on
 * whatever background the site’s text is readable on. The two text colors keep a contrast of about
 * 4.5:1 or higher with text as light as `#333` on white. `currentColor` is resolved on each element
 * using the token.
 * @type {Record<string, string>}
 */
const PREVIEW_FRAME_COLOR_TOKENS = Object.fromEntries(
  Object.entries({
    '--sui-color-text-secondary': 75,
    '--sui-color-text-tertiary': 70,
    '--sui-color-background-tertiary': 8,
    '--sui-color-background-code': 5,
    '--sui-color-border': 28,
    '--sui-color-border-secondary': 20,
  }).map(([name, percentage]) => [
    name,
    `color-mix(in srgb, currentColor ${percentage}%, transparent)`,
  ]),
);

/**
 * Other Sveltia UI tokens used by the built-in field previews. These don’t depend on whether the
 * theme is light or dark, so the values of the app are used, including any set with the `theme`
 * option of the CMS configuration.
 */
const PREVIEW_FRAME_SHARED_TOKENS = [
  '--sui-control-md-border-radius',
  '--sui-font-family-monospace',
  '--sui-font-size-3xl',
  '--sui-font-size-sm',
  '--sui-font-weight-bold',
  '--sui-font-weight-normal',
  '--sui-line-height-normal',
];

/**
 * Styles the built-in field previews get from outside their components in the app: the
 * `.entry-preview` wrapper and the base styles of Sveltia UI, neither of which is in the frame.
 * Only the markup of our own is styled here. The content, like the body of a post, is left to the
 * site.
 */
const PREVIEW_FRAME_FIELD_STYLES = [
  '[data-field-type] > h4:first-child {',
  '  color: var(--sui-color-text-secondary); font-size: var(--sui-font-size-sm);',
  '}',
  "[data-field-type='keyvalue'] table {",
  '  border-collapse: collapse;',
  '}',
  "[data-field-type='keyvalue'] :is(th, td) {",
  '  border: 1px solid var(--sui-color-border); padding: 8px;',
  '}',
  ":is([data-field-type='code'], [data-field-type='map']) pre {",
  '  border-radius: var(--sui-control-md-border-radius); padding: 8px;',
  '  background-color: var(--sui-color-background-code);',
  '}',
].join('\n');

/**
 * Get the style sheet that makes the built-in field previews look right in the frame.
 * @returns {string} CSS code, safe to put in a `<style>` element.
 */
export const getPreviewFrameFieldStyles = () => {
  const appStyles = window.getComputedStyle(document.documentElement);

  const tokens = [
    ...Object.entries(PREVIEW_FRAME_COLOR_TOKENS),
    ...PREVIEW_FRAME_SHARED_TOKENS.map((name) => [name, appStyles.getPropertyValue(name).trim()]),
  ]
    .filter(([, value]) => value)
    // A font name in the `theme` option can be any string, so don’t let it close the element
    .map(([name, value]) => `  ${name}: ${value.replaceAll('<', '\\3c ')};`)
    .join('\n');

  return `@layer ${PREVIEW_FRAME_LAYER} {\n:root {\n${tokens}\n}\n${PREVIEW_FRAME_FIELD_STYLES}\n}`;
};

/**
 * Lower the priority of the declarations using a Sveltia UI token in the styles of a component. The
 * other declarations, such as those for the layout, are kept as they are.
 * @param {string} css CSS code of a component.
 * @returns {string} CSS code with the given declarations only in the cascade layer.
 */
export const lowerTokenStyles = (css) => {
  // The comments are only there in development. One with a colon could be taken for a declaration
  const styles = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const otherStyles = styles.replace(/[\w-]+\s*:[^;{}]*var\(\s*--sui-[^;{}]*(?:;|(?=\}))/g, '');

  return otherStyles === styles
    ? css
    : `@layer ${PREVIEW_FRAME_LAYER} {\n${styles}\n}\n${otherStyles}`;
};

/**
 * Let the site’s style sheets win over the look of the built-in field previews. Svelte adds the
 * styles of a component to the end of the frame’s `<head>` once the component is first rendered,
 * and their selectors have a class, so they would otherwise override simple rules like `p {}`.
 * Mutations are reported before the next paint, so the original styles are never seen. The observer
 * goes away with the document.
 * @param {Document} frameDocument Document in the frame, before anything is mounted.
 */
export const observeComponentStyles = (frameDocument) => {
  const observer = new MutationObserver((mutations) => {
    mutations
      .flatMap(({ addedNodes }) => [...addedNodes])
      .forEach((node) => {
        // Added by Svelte, which only looks for the ID later. The elements belong to another
        // window, so `instanceof` can’t be used
        if (node.nodeName === 'STYLE' && /** @type {Element} */ (node).id.startsWith('svelte-')) {
          node.textContent = lowerTokenStyles(/** @type {string} */ (node.textContent));
        }
      });
  });

  observer.observe(frameDocument.head, { childList: true });
};
