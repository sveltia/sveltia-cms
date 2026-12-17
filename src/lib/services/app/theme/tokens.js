import { isObject } from '@sveltia/utils/object';

/**
 * @import { ThemeColorPair, ThemeOptions } from '$lib/types/public';
 */

/**
 * Theme option whose value can’t be used.
 * @typedef {object} InvalidThemeOption
 * @property {string} option Path of the option, e.g. `theme.colors.accent`.
 * @property {string} value Configured value.
 */

/**
 * CSS keywords that are valid for any property.
 */
const CSS_WIDE_KEYWORDS = ['inherit', 'initial', 'unset', 'revert', 'revert-layer'];
/**
 * CSS functions that are replaced with another value, including custom functions like `--brand()`.
 * The browser keeps a value with such a function as it’s written rather than parsing it.
 */
const SUBSTITUTION_FUNCTION_REGEX = /(?:--[^\s()]*|\b(?:var|env|attr|if|inherit))\(/;

/**
 * Name of the CSS variable holding the background color of the app. It’s only set if the color is
 * configured. See `app-theme.svelte` for the styles using it.
 */
export const BACKGROUND_COLOR_TOKEN = '--cms-background-color';

/**
 * Design tokens of Sveltia UI, or a variable of our own, set with each color option.
 * @type {Record<keyof NonNullable<ThemeOptions['colors']>, string>}
 */
const COLOR_TOKENS = {
  accent: '--sui-color-accent',
  neutral: '--sui-color-neutral',
  background: BACKGROUND_COLOR_TOKEN,
};

/**
 * Design tokens of Sveltia UI set with each font option, along with the fonts to fall back to while
 * the custom font is being loaded, or if it isn’t available.
 * @type {Record<keyof NonNullable<ThemeOptions['fonts']>, { token: string, fallback: string }>}
 */
const FONT_TOKENS = {
  body: {
    token: '--sui-font-family-body',
    fallback: '"Source Sans 3", system-ui, sans-serif',
  },
  heading: {
    token: '--sui-font-family-heading',
    fallback: 'var(--sui-font-family-body)',
  },
  monospace: {
    token: '--sui-font-family-monospace',
    fallback: '"Noto Sans Mono", ui-monospace, monospace',
  },
};

/**
 * Check if a CSS value depends on something other than itself, so that it can’t be told what it
 * stands for.
 * @param {string} value Configured value.
 * @returns {boolean} Result. It’s also `true` for a value with an escape, which could hide any of
 * the functions and keywords.
 */
const isIndirectValue = (value) => {
  const normalized = value.trim().toLowerCase();

  return (
    CSS_WIDE_KEYWORDS.includes(normalized) ||
    normalized.includes('currentcolor') ||
    normalized.includes('\\') ||
    SUBSTITUTION_FUNCTION_REGEX.test(normalized)
  );
};

/**
 * Let the browser parse a CSS value. The result may still be the value as it’s written if it has a
 * function the browser only resolves later, so it must not be put in the code of a style sheet.
 * @param {'color' | 'fontFamily'} property Property the value is for.
 * @param {string} value Configured value.
 * @returns {string | undefined} Parsed value, or `undefined` if it isn’t valid.
 */
const parseValue = (property, value) => {
  if (isIndirectValue(value)) {
    return undefined;
  }

  const { style } = document.createElement('span');

  style[property] = value;

  return style[property] || undefined;
};

/**
 * Parse a color, which can be different in the light and dark themes.
 * @param {unknown} color Configured color.
 * @returns {ThemeColorPair | undefined} CSS color for each theme, or `undefined` if the color isn’t
 * set or valid.
 */
export const parseColor = (color) => {
  const { light, dark } = isObject(color)
    ? /** @type {Record<string, unknown>} */ (color)
    : { light: color, dark: color };

  const [lightColor, darkColor] = [light, dark].map((value) =>
    typeof value === 'string' ? parseValue('color', value) : undefined,
  );

  return lightColor && darkColor ? { light: lightColor, dark: darkColor } : undefined;
};

/**
 * Get the design tokens of Sveltia UI to override for the given theme. The other tokens, such as
 * the color of the text on the accent color, are derived from them in the style sheet of the
 * library, which keeps the contrast whatever the colors are.
 * @param {ThemeOptions | undefined} theme The `theme` option of the CMS configuration. A value of
 * another type is ignored, as it’s reported against the JSON schema.
 * @returns {{ tokens: Record<string, string>, invalid: InvalidThemeOption[] }} Values keyed by
 * token name, and the options left out because their value isn’t valid.
 */
export const getThemeTokens = (theme) => {
  const { colors, fonts, border_radius: borderRadius } = isObject(theme) ? theme : {};
  /** @type {Record<string, string>} */
  const tokens = {};
  /** @type {InvalidThemeOption[]} */
  const invalid = [];

  /**
   * Set a token, or report the option if there is no valid value.
   * @param {string} token Token name.
   * @param {string | undefined} value Parsed value.
   * @param {string} option Path of the option under `theme`.
   * @param {unknown} rawValue Configured value.
   */
  const setToken = (token, value, option, rawValue) => {
    if (value) {
      tokens[token] = value;
    } else {
      invalid.push({
        option: `theme.${option}`,
        value: String(rawValue),
      });
    }
  };

  Object.entries(COLOR_TOKENS).forEach(([key, token]) => {
    const color = colors?.[/** @type {keyof typeof COLOR_TOKENS} */ (key)];

    if ((typeof color === 'string' && color) || isObject(color)) {
      const { light, dark } = parseColor(color) ?? {};

      setToken(
        token,
        light === dark ? light : `light-dark(${light}, ${dark})`,
        `colors.${key}`,
        typeof color === 'string' ? color : `${color.light}, ${color.dark}`,
      );
    }
  });

  Object.entries(FONT_TOKENS).forEach(([key, { token, fallback }]) => {
    const font = fonts?.[/** @type {keyof typeof FONT_TOKENS} */ (key)];

    if (typeof font === 'string' && font) {
      const family = parseValue('fontFamily', font);

      setToken(token, family && `${family}, ${fallback}`, `fonts.${key}`, font);
    }
  });

  if (typeof borderRadius === 'number') {
    setToken(
      '--sui-border-radius-md',
      Number.isFinite(borderRadius) && borderRadius >= 0 ? `${borderRadius}px` : undefined,
      'border_radius',
      borderRadius,
    );
  }

  return { tokens, invalid };
};
