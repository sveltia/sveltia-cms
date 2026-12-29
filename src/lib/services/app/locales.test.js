import { describe, expect, it } from 'vitest';

import {
  APP_LOCALES,
  getOfferForPickedLocale,
  getOfferForSiteLocale,
  resolveSiteLocale,
} from './locales';

describe('resolveSiteLocale', () => {
  it.each([
    ['en', 'en-US'],
    ['es', 'es-ES'],
    ['pt', 'pt-BR'],
    ['nb_no', 'nb-NO'],
    ['zh_Hans', 'zh-CN'],
    ['zh_Hant', 'zh-TW'],
    ['gr', 'el'],
    ['ua', 'uk'],
    ['UA', 'uk'],
  ])('maps the Netlify/Decap code %s to %s', (value, expected) => {
    expect(resolveSiteLocale(value)).toBe(expected);
  });

  it.each(
    'cs da de ca fr fa hu it ja nl pl ro ru sv tr uk vi ko hr bg he sk ar'
      .split(' ')
      .map((code) => [code]),
  )('keeps %s', (code) => {
    expect(APP_LOCALES).toContain(code);
    expect(resolveSiteLocale(code)).toBe(code);
  });

  it('accepts a language tag', () => {
    expect(resolveSiteLocale('pt-PT')).toBe('pt-PT');
    expect(resolveSiteLocale('en_gb')).toBe('en-GB');
    expect(resolveSiteLocale('fa-IR')).toBe('fa');
  });

  it.each([['lt'], ['mk'], ['nn_no'], ['sr_Cyrl'], ['sl'], ['th'], ['constructor'], ['not a tag']])(
    'returns nothing for the unsupported %s',
    (value) => {
      expect(resolveSiteLocale(value)).toBeUndefined();
    },
  );

  it.each([[undefined], [null], [''], [1], [['fr']], [{}]])('returns nothing for %o', (value) => {
    expect(resolveSiteLocale(value)).toBeUndefined();
  });
});

describe('getOfferForPickedLocale', () => {
  const availableLocales = ['en-US', 'en-GB', 'ja', 'zh-CN', 'zh-TW'];

  it.each([
    ['ja-JP', 'en-US', 'ja'],
    ['en-GB', 'en-US', 'en-GB'],
    ['ja', 'en-US', 'ja'],
    ['zh-HK', 'en-US', 'zh-CN'],
    ['en-AU', 'en-US', ''],
    ['de-DE', 'en-US', ''],
    ['ja', 'ja', ''],
    ['ja-JP', 'ja', ''],
    ['en-US', 'en-US', ''],
    ['th-TH', 'en-US', ''],
  ])('offers for the browser’s %s over the picked %s: “%s”', (browser, picked, expected) => {
    expect(
      getOfferForPickedLocale({
        browserLanguage: browser,
        pickedLocale: picked,
        availableLocales,
      }),
    ).toBe(expected);
  });
});

describe('getOfferForSiteLocale', () => {
  it.each([
    ['ja', 'fa', 'ja'],
    ['zh-TW', 'zh-CN', 'zh-TW'],
    ['en-GB', 'en-US', ''],
    ['ja', 'ja', ''],
    ['ja', undefined, ''],
    [undefined, 'ja', ''],
  ])('offers for the browser’s %s over the site’s %s: “%s”', (browser, site, expected) => {
    expect(getOfferForSiteLocale({ navigatorLocale: browser, siteLocale: site })).toBe(expected);
  });
});
