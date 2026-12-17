import { BACKGROUND_COLOR_TOKEN, getThemeTokens, parseColor } from '$lib/services/app/theme/tokens';
import { cmsConfig } from '$lib/services/config';
import { prefs } from '$lib/services/user/prefs.svelte';
import { createDerivedState, createRootEffect } from '$lib/services/utils/state.svelte';

/**
 * Colors for the `<meta name="theme-color">` elements, which browsers use for the title bar of the
 * installed app or the area around the page. There is one, or one for each appearance of the system
 * if the background has a different color in the light and dark themes and the user hasn’t picked
 * one of them.
 * @type {{ current: { content: string, media?: string }[] }}
 */
export const metaThemeColors = createDerivedState(() => {
  const color = parseColor(cmsConfig.current?.theme?.colors?.background);

  if (!color) {
    return [];
  }

  const { light, dark } = color;
  const { theme } = prefs;

  if (light === dark || theme === 'light') {
    return [{ content: light }];
  }

  if (theme === 'dark') {
    return [{ content: dark }];
  }

  return [
    { content: light, media: '(prefers-color-scheme: light)' },
    { content: dark, media: '(prefers-color-scheme: dark)' },
  ];
});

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
    const { tokens } = getThemeTokens(cmsConfig.current?.theme);

    style.cssText = '';

    Object.entries(tokens).forEach(([name, value]) => {
      style.setProperty(name, value);
    });

    // CSS can’t tell if a variable is set, so let the styles of the background know with an
    // attribute
    document.documentElement.toggleAttribute(
      'data-custom-background',
      BACKGROUND_COLOR_TOKEN in tokens,
    );
  });

  return () => {
    stop();
    document.documentElement.removeAttribute('data-custom-background');
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter(
      (sheet) => sheet !== styleSheet,
    );
  };
};
