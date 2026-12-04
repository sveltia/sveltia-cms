import { describe, expect, test } from 'vitest';

import { getEmailProviderLabel, getEmailSettingsState } from '$lib/services/additions/email-form';

const PROVIDERS = ['platform', 'resend', 'postmark'];

describe('getEmailProviderLabel', () => {
  test('names what can send email, or gives the ID of one it doesn’t know', () => {
    expect(getEmailProviderLabel('platform')).toBe('Cloudflare Email Service');
    expect(getEmailProviderLabel('resend')).toBe('Resend');
    expect(getEmailProviderLabel('postmark')).toBe('Postmark');
    expect(getEmailProviderLabel('mailgun')).toBe('mailgun');
  });
});

describe('getEmailSettingsState', () => {
  test('sends through the platform while it can', () => {
    const status = {
      available: true,
      sender: null,
      provider: 'platform',
      providers: PROVIDERS,
      platform_available: true,
      api_key_set: false,
    };

    expect(getEmailSettingsState({ status, provider: 'platform', apiKey: '' })).toEqual({
      providerChanged: false,
      apiKeyMissing: false,
      sendable: true,
      unavailableKey: '',
    });
    expect(
      getEmailSettingsState({
        status: { ...status, available: false, platform_available: false },
        provider: 'platform',
        apiKey: '',
      }),
    ).toMatchObject({
      sendable: false,
      unavailableKey: 'additions.users.sign_in.email_unavailable_providers',
    });
  });

  test('needs an API key for a provider, of its own', () => {
    const status = {
      available: true,
      sender: null,
      provider: 'resend',
      providers: PROVIDERS,
      platform_available: false,
      api_key_set: true,
    };

    // The saved one
    expect(getEmailSettingsState({ status, provider: 'resend', apiKey: '' })).toEqual({
      providerChanged: false,
      apiKeyMissing: false,
      sendable: true,
      unavailableKey: '',
    });
    // Another provider’s
    expect(getEmailSettingsState({ status, provider: 'postmark', apiKey: ' ' })).toEqual({
      providerChanged: true,
      apiKeyMissing: true,
      sendable: false,
      // Asked for next to the provider instead
      unavailableKey: '',
    });
    expect(
      getEmailSettingsState({ status, provider: 'postmark', apiKey: 'pm-1' }).apiKeyMissing,
    ).toBe(false);
    // None saved yet
    expect(
      getEmailSettingsState({
        status: { ...status, api_key_set: false },
        provider: 'resend',
        apiKey: '',
      }).apiKeyMissing,
    ).toBe(true);
  });

  test('works with an older release of the service, which only sends through the platform', () => {
    expect(
      getEmailSettingsState({
        status: { available: false, sender: null },
        provider: 'platform',
        apiKey: '',
      }),
    ).toEqual({
      providerChanged: false,
      apiKeyMissing: false,
      sendable: false,
      unavailableKey: 'additions.users.sign_in.email_unavailable',
    });
    // One that can’t send email at all
    expect(
      getEmailSettingsState({ status: undefined, provider: 'platform', apiKey: '' }).sendable,
    ).toBe(false);
  });
});
