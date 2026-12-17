import { getThemeTokens } from '$lib/services/app/theme/tokens';
import { cmsConfig } from '$lib/services/config';
import { createRootEffect } from '$lib/services/utils/state.svelte';

/**
 * Apply the `theme` option of the CMS configuration whenever the configuration is loaded.
 *
 * The rule is in the cascade layer Sveltia UI reserves for it, which comes after the layer of its
 * own tokens, so that the theme wins over the defaults, while a style sheet on the admin page wins
 * over the theme. An adopted style sheet works with a Content Security Policy that doesn’t allow
 * inline styles, and it comes after every other style sheet in the document, so the layers have
 * always been put in order by Sveltia UI by then.
 *
 * Each value is set on its own rather than put in the code of the style sheet, so whatever it
 * holds, it can’t end the declaration and add other rules. The configuration can come from a file
 * in the repository, which may be open to more people than the admin page is.
 * @returns {() => void} Function to stop applying the theme.
 */
export const initTheme = () => {
  const styleSheet = new CSSStyleSheet();

  styleSheet.replaceSync('@layer sui.theme { :root {} }');
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, styleSheet];

  const [layerRule] = /** @type {any} */ (styleSheet.cssRules);
  const { style } = /** @type {CSSStyleRule} */ (layerRule.cssRules[0]);

  const stop = createRootEffect(() => {
    style.cssText = '';

    Object.entries(getThemeTokens(cmsConfig.current?.theme).tokens).forEach(([name, value]) => {
      style.setProperty(name, value);
    });
  });

  return () => {
    stop();
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => sheet !== styleSheet,
    );
  };
};
