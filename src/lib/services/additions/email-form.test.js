import { describe, expect, test, vi } from 'vitest';

import {
  countLockedOutUsers,
  getEmailProviderLabel,
  getEmailSettingsState,
  getSignInSettingsChanges,
  isSenderChanged,
} from '$lib/services/additions/email-form';

vi.mock('$lib/services/app/additions', async (importOriginal) => ({
  ...(await importOriginal()),
  getAdditionsProvider: vi.fn(() => 'github'),
}));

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

describe('isSenderChanged', () => {
  /** @type {any} */
  const status = { available: true, sender: { address: 'cms@example.com', name: 'CMS' } };

  test('compares the trimmed sender with the saved one', () => {
    expect(
      isSenderChanged({ senderAddress: ' cms@example.com ', senderName: 'CMS ' }, status),
    ).toBe(false);
    expect(isSenderChanged({ senderAddress: 'cms@example.com', senderName: '' }, status)).toBe(
      true,
    );
    expect(isSenderChanged({ senderAddress: 'other@example.com', senderName: 'CMS' }, status)).toBe(
      true,
    );
  });

  test('takes no sender, or an older release of the service, as an empty one', () => {
    expect(isSenderChanged({ senderAddress: '', senderName: '' }, undefined)).toBe(false);
    expect(
      isSenderChanged({ senderAddress: '', senderName: '' }, { ...status, sender: null }),
    ).toBe(false);
    expect(isSenderChanged({ senderAddress: 'a@example.com', senderName: '' }, undefined)).toBe(
      true,
    );
  });
});

describe('countLockedOutUsers', () => {
  /** @type {any[]} */
  const users = [
    // Only GitHub, with an email
    { sign_in_methods: ['github'], github: { login: 'mona' }, email: 'mona@example.com' },
    // Only GitHub, without an email
    { sign_in_methods: ['github'], github: { login: 'hubot' }, email: null },
    // Only a link sent by email
    { sign_in_methods: ['email'], email: 'lisa@example.com' },
    // A password
    { sign_in_methods: ['password', 'github'], github: { login: 'octocat' }, email: null },
    // Disabled
    { sign_in_methods: ['email'], email: 'old@example.com', disabled: true },
  ];

  const values = { enabled: true, emailEnabled: true, senderAddress: 'cms@example.com' };
  const signInMethods = { github: true, email: true };
  const options = { provider: 'github', sendable: true };

  test('counts no one while both methods stay on', () => {
    expect(countLockedOutUsers(values, { users, signInMethods }, options)).toEqual({
      provider: 0,
      email: 0,
    });
  });

  test('counts those who can only sign in with the Git host once it’s turned off', () => {
    // Those with an email can still get a link
    expect(
      countLockedOutUsers({ ...values, enabled: false }, { users, signInMethods }, options),
    ).toEqual({ provider: 1, email: 0 });
    // Unless email can’t be sent, or has no sender
    expect(
      countLockedOutUsers(
        { ...values, enabled: false },
        { users, signInMethods },
        { ...options, sendable: false },
      ).provider,
    ).toBe(2);
    expect(
      countLockedOutUsers(
        { ...values, enabled: false, senderAddress: ' ' },
        { users, signInMethods },
        options,
      ).provider,
    ).toBe(2);
    // Or the link is being turned off too
    expect(
      countLockedOutUsers(
        { ...values, enabled: false, emailEnabled: false },
        { users, signInMethods },
        options,
      ),
    ).toEqual({ provider: 2, email: 1 });
  });

  test('counts those who can only sign in with a link once it’s turned off', () => {
    expect(
      countLockedOutUsers({ ...values, emailEnabled: false }, { users, signInMethods }, options),
    ).toEqual({ provider: 0, email: 1 });
  });

  test('counts no one for a method that was already off', () => {
    expect(
      countLockedOutUsers(
        { ...values, enabled: false, emailEnabled: false },
        { users, signInMethods: {} },
        options,
      ),
    ).toEqual({ provider: 0, email: 0 });
  });
});

describe('getSignInSettingsChanges', () => {
  const values = {
    enabled: true,
    rules: [{ type: 'github_org', org: ' sveltia ', role: /** @type {const} */ ('editor') }],
    emailEnabled: true,
    senderAddress: 'cms@example.com',
    senderName: 'CMS',
    emailOnlyPage: false,
    emailProvider: 'platform',
    emailApiKey: '',
    signUpsAllowed: true,
  };

  /** @type {any} */
  const email = {
    available: true,
    sender: { address: 'cms@example.com', name: 'CMS' },
    provider: 'platform',
    providers: PROVIDERS,
    platform_available: true,
    api_key_set: false,
  };

  const options = { provider: 'github', cmsPage: 'https://example.com/admin/' };

  test('saves the methods, the trimmed rules and this page, but not an unedited sender', () => {
    expect(
      getSignInSettingsChanges(
        values,
        { email, signInPage: 'default', signUpPaused: undefined },
        options,
      ),
    ).toEqual({
      signInMethods: { github: true, email: true },
      signUpRules: [{ type: 'github_org', org: 'sveltia', role: 'editor' }],
      cmsPage: 'https://example.com/admin/',
      signInPage: 'default',
    });
  });

  test('saves the sender once edited, trimmed, or none once cleared', () => {
    expect(
      getSignInSettingsChanges(
        { ...values, senderAddress: ' new@example.com ', senderName: ' New ' },
        { email, signInPage: 'default', signUpPaused: undefined },
        options,
      ).emailSender,
    ).toEqual({ address: 'new@example.com', name: 'New' });
    expect(
      getSignInSettingsChanges(
        { ...values, senderAddress: ' ', senderName: 'CMS' },
        { email, signInPage: 'default', signUpPaused: undefined },
        options,
      ),
    ).toHaveProperty('emailSender', null);
  });

  test('saves the sign-in page layout, another provider and a new API key', () => {
    expect(
      getSignInSettingsChanges(
        { ...values, emailOnlyPage: true, emailProvider: 'resend', emailApiKey: ' re_1 ' },
        { email, signInPage: 'default', signUpPaused: undefined },
        options,
      ),
    ).toMatchObject({ signInPage: 'email', emailProvider: 'resend', emailApiKey: 're_1' });
  });

  test('leaves out what an older release of the service lacks', () => {
    // No sign-in page setting, nor providers
    expect(
      getSignInSettingsChanges(
        { ...values, emailProvider: 'resend', senderAddress: 'new@example.com' },
        {
          email: { available: true, sender: null },
          signInPage: undefined,
          signUpPaused: undefined,
        },
        options,
      ),
    ).toEqual({
      signInMethods: { github: true, email: true },
      signUpRules: [{ type: 'github_org', org: 'sveltia', role: 'editor' }],
      emailSender: { address: 'new@example.com', name: 'CMS' },
      cmsPage: 'https://example.com/admin/',
    });
    // No email at all
    expect(
      getSignInSettingsChanges(
        { ...values, senderAddress: 'new@example.com' },
        { email: undefined, signInPage: undefined, signUpPaused: undefined },
        options,
      ),
    ).toEqual({
      signInMethods: { github: true },
      signUpRules: [{ type: 'github_org', org: 'sveltia', role: 'editor' }],
    });
  });

  test('sends whether sign-ups are paused only once changed', () => {
    const saveContext = { provider: 'github', cmsPage: 'https://cms.example/admin/' };

    /**
     * Get the changes with the switch and the saved state given.
     * @param {boolean} signUpsAllowed Switch.
     * @param {boolean | undefined} signUpPaused Saved state.
     * @returns {boolean | undefined} What’s sent.
     */
    const getSent = (signUpsAllowed, signUpPaused) =>
      getSignInSettingsChanges(
        { ...values, signUpsAllowed },
        { email: undefined, signInPage: undefined, signUpPaused },
        saveContext,
      ).signUpPaused;

    expect(getSent(true, true)).toBe(false);
    expect(getSent(false, false)).toBe(true);
    expect(getSent(true, false)).toBeUndefined();
    expect(getSent(false, true)).toBeUndefined();
    // An older release of the service can’t pause them
    expect(getSent(false, undefined)).toBeUndefined();
  });
});
