import { describe, expect, test } from 'vitest';

import { decodeMagicLinkData, encodeMagicLinkData, pickMagicLinkPrefs } from './magic-link';

describe('encodeMagicLinkData', () => {
  test('encodes text outside Latin-1, which `btoa()` throws on', () => {
    const data = {
      token: 'abc',
      prefs: { deployHookURL: 'https://例え.jp/フック?q=🚀', password: 'pässwörd€' },
    };

    const encoded = encodeMagicLinkData(data);

    expect(() => btoa(JSON.stringify(data))).toThrow();
    expect(decodeMagicLinkData(encoded)).toEqual(data);
  });

  test('uses the URL-safe alphabet without padding', () => {
    // The standard alphabet has `+` and `/`, and the router trims a trailing slash
    const encoded = encodeMagicLinkData('?>?');

    expect(btoa(JSON.stringify('?>?'))).toMatch(/[+/=]/);
    expect(encoded).toMatch(/^[\w-]+$/);
    expect(decodeMagicLinkData(encoded)).toBe('?>?');
  });
});

describe('decodeMagicLinkData', () => {
  test('decodes a link made with `btoa()` by an earlier version', () => {
    const data = { token: 'abc', prefs: { theme: 'dark', note: '?>?~' } };
    const encoded = btoa(JSON.stringify(data));

    expect(encoded).toMatch(/[+/=]/);
    expect(decodeMagicLinkData(encoded)).toEqual(data);
  });

  test('reads Latin-1 text of a link made with `btoa()` as `atob()` does', () => {
    const data = { token: 'abc', prefs: { password: 'café\u0080' } };

    expect(decodeMagicLinkData(btoa(JSON.stringify(data)))).toEqual(data);
  });

  test('throws on invalid data', () => {
    expect(() => decodeMagicLinkData('!!!')).toThrow();
    expect(() => decodeMagicLinkData(btoa('invalid json'))).toThrow();
  });
});

describe('pickMagicLinkPrefs', () => {
  test('keeps every preference a link carries', () => {
    const prefs = {
      apiKeys: { deepl: 'key' },
      aiProviders: [{ vendor: 'customendpoint', name: 'Local', models: [{ id: 'model' }] }],
      logins: { cloud: 'user password' },
      theme: 'dark',
      locale: 'ja',
      useDraftBackup: false,
      closeOnSave: false,
      closeWithEscape: false,
      underlineLinks: false,
      devModeEnabled: true,
      deployHookURL: 'https://example.com/hook',
      deployHookAuthHeader: 'Bearer token',
      defaultTranslationService: 'anthropic',
      defaultTranslationModel: 'model',
      defaultVisionService: 'openai',
      defaultVisionModel: 'model',
      defaultSeoService: 'google',
      defaultSeoModel: 'model',
      defaultAssistantService: 'mistral',
      defaultAssistantModel: 'model',
      assistantWebSearch: true,
      defaultImageService: 'openai',
      defaultImageModel: 'model',
      localGitCommits: true,
    };

    expect(pickMagicLinkPrefs(prefs)).toEqual(prefs);
  });

  test('drops unknown keys, inherited ones and the bookkeeping about a link', () => {
    expect(
      pickMagicLinkPrefs({
        ...JSON.parse('{"__proto__": {"theme": "dark"}}'),
        unknown: 'value',
        magicLinkAccount: { backendName: 'github', id: 1, login: 'alice' },
        magicLinkPrefKeys: ['aiProviders'],
      }),
    ).toEqual({});
  });

  test.each([
    ['apiKeys', 'key'],
    ['apiKeys', { deepl: 1 }],
    ['logins', ['user password']],
    ['aiProviders', {}],
    ['aiProviders', [null]],
    ['aiProviders', [{ vendor: 1, models: [] }]],
    ['aiProviders', [{ vendor: 'anthropic' }]],
    ['aiProviders', [{ vendor: 'anthropic', models: [null] }]],
    ['aiProviders', [{ vendor: 'anthropic', models: [{ id: 1 }] }]],
    ['closeOnSave', 'false'],
    ['theme', null],
  ])('drops %s with the value %j', (key, value) => {
    expect(pickMagicLinkPrefs({ [key]: value })).toEqual({});
  });
});
