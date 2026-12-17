// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest';

import { getThemeTokens } from '$lib/services/app/theme/tokens';

describe('getThemeTokens', () => {
  test('returns nothing without a theme', () => {
    expect(getThemeTokens(undefined)).toEqual({ tokens: {}, invalid: [] });
    expect(getThemeTokens({})).toEqual({ tokens: {}, invalid: [] });
    expect(getThemeTokens({ colors: {}, fonts: {} })).toEqual({ tokens: {}, invalid: [] });
  });

  test.each([
    null,
    'dark',
    { colors: null, fonts: null, border_radius: null },
    { colors: { accent: null, neutral: 1 }, fonts: { body: ['Inter'] }, border_radius: '8px' },
    { colors: { accent: '' }, fonts: { body: '' } },
  ])('leaves a value of another type to the schema: %o', (theme) => {
    expect(getThemeTokens(/** @type {any} */ (theme))).toEqual({ tokens: {}, invalid: [] });
  });

  test('takes a color for both themes', () => {
    expect(getThemeTokens({ colors: { accent: '#7c3aed', neutral: 'rgb(120 113 108)' } })).toEqual({
      tokens: { '--sui-color-accent': '#7c3aed', '--sui-color-neutral': 'rgb(120 113 108)' },
      invalid: [],
    });
  });

  test('takes the background color', () => {
    expect(getThemeTokens({ colors: { background: '#1e1b4b' } })).toEqual({
      tokens: { '--cms-background-color': '#1e1b4b' },
      invalid: [],
    });
  });

  test('takes a color for each theme', () => {
    expect(getThemeTokens({ colors: { accent: { light: '#7c3aed', dark: '#a78bfa' } } })).toEqual({
      tokens: { '--sui-color-accent': 'light-dark(#7c3aed, #a78bfa)' },
      invalid: [],
    });
  });

  test.each([
    'purplish',
    '#12345',
    'red; } body { display: none',
    'var(--brand)',
    'v\\61r(--brand)',
    '--brand("',
    'color-mix(in srgb, red, currentcolor)',
    'inherit',
  ])('leaves out the invalid color `%s`', (accent) => {
    expect(getThemeTokens({ colors: { accent, neutral: 'gray' } })).toEqual({
      tokens: { '--sui-color-neutral': 'gray' },
      invalid: [{ option: 'theme.colors.accent', value: accent }],
    });
  });

  test('leaves out a pair of colors if one is invalid', () => {
    expect(getThemeTokens({ colors: { accent: { light: 'red', dark: 'nope' } } })).toEqual({
      tokens: {},
      invalid: [{ option: 'theme.colors.accent', value: 'red, nope' }],
    });
    expect(
      getThemeTokens({ colors: { accent: { light: 'nope', dark: 'red' } } }).invalid,
    ).toHaveLength(1);
    expect(
      getThemeTokens({ colors: { accent: /** @type {any} */ ({ light: 'red' }) } }).invalid,
    ).toHaveLength(1);
  });

  test('adds the fonts to fall back to', () => {
    expect(
      getThemeTokens({ fonts: { body: 'Inter', heading: 'Georgia, serif', monospace: 'Menlo' } }),
    ).toEqual({
      tokens: {
        '--sui-font-family-body': 'Inter, "Source Sans 3", system-ui, sans-serif',
        '--sui-font-family-heading': 'Georgia, serif, var(--sui-font-family-body)',
        '--sui-font-family-monospace': 'Menlo, "Noto Sans Mono", ui-monospace, monospace',
      },
      invalid: [],
    });
  });

  test('leaves out an indirect font', () => {
    expect(getThemeTokens({ fonts: { body: 'var(--font)' } })).toEqual({
      tokens: {},
      invalid: [{ option: 'theme.fonts.body', value: 'var(--font)' }],
    });
  });

  test('takes a radius in pixels, including zero', () => {
    expect(getThemeTokens({ border_radius: 8 }).tokens).toEqual({
      '--sui-border-radius-md': '8px',
    });
    expect(getThemeTokens({ border_radius: 0 }).tokens).toEqual({
      '--sui-border-radius-md': '0px',
    });
  });

  test.each([-1, NaN, Infinity])('leaves out the invalid radius `%s`', (radius) => {
    expect(getThemeTokens({ border_radius: radius })).toEqual({
      tokens: {},
      invalid: [{ option: 'theme.border_radius', value: String(radius) }],
    });
  });
});
