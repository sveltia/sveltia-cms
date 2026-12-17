// @vitest-environment happy-dom

import { describe, expect, test, vi } from 'vitest';

import { parseThemeConfig } from '$lib/services/config/parser/theme';
import { addMessage } from '$lib/services/config/parser/utils/validator';

vi.mock('$lib/services/config/parser/utils/validator');

/** @type {any} */
const collectors = { errors: new Set(), warnings: new Set() };

describe('parseThemeConfig', () => {
  test('says nothing about a valid theme, or none', () => {
    parseThemeConfig(/** @type {any} */ ({}), collectors);
    parseThemeConfig(
      /** @type {any} */ ({ theme: { colors: { accent: '#7c3aed' }, border_radius: 8 } }),
      collectors,
    );
    expect(addMessage).not.toHaveBeenCalled();
  });

  test('warns about each invalid option', () => {
    /** @type {any} */
    const cmsConfig = { theme: { colors: { accent: 'purplish' }, border_radius: -1 } };

    parseThemeConfig(cmsConfig, collectors);
    expect(addMessage).toHaveBeenCalledTimes(2);
    expect(addMessage).toHaveBeenNthCalledWith(1, {
      type: 'warning',
      strKey: 'invalid_theme_option',
      values: { option: 'theme.colors.accent', value: 'purplish' },
      context: { cmsConfig },
      collectors,
    });
    expect(addMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ values: { option: 'theme.border_radius', value: '-1' } }),
    );
  });
});
