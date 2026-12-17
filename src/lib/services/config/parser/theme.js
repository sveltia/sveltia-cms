import { getThemeTokens } from '$lib/services/app/theme/tokens';
import { addMessage } from '$lib/services/config/parser/utils/validator';

/**
 * @import { ConfigParserCollectors } from '$lib/types/private';
 * @import { CmsConfig } from '$lib/types/public';
 */

/**
 * Parse and validate the `theme` option. An invalid color or font only gets a warning, and the
 * default is used instead: a mistake in the appearance shouldn’t keep the users out of the CMS. The
 * type of each option is checked against the JSON schema.
 * @param {CmsConfig} cmsConfig Raw CMS configuration.
 * @param {ConfigParserCollectors} collectors Collectors.
 */
export const parseThemeConfig = (cmsConfig, collectors) => {
  getThemeTokens(cmsConfig.theme).invalid.forEach(({ option, value }) => {
    addMessage({
      type: 'warning',
      strKey: 'invalid_theme_option',
      values: { option, value },
      context: { cmsConfig },
      collectors,
    });
  });
};
