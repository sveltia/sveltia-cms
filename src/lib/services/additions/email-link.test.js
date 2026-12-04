import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchAdditions } from '$lib/services/additions/api';
import {
  EMAIL_LINK_TTL,
  isEmailCodeComplete,
  listenForEmailLink,
  redeemEmailCode,
  redeemEmailLink,
  requestEmailLink,
} from '$lib/services/additions/email-link';
import { getAdditionsURL } from '$lib/services/app/additions';

/** Local storage key of the links. */
const STORAGE_KEY = 'sveltia-cms.email-links';
/** What the mocked local storage holds. */
const storage = vi.hoisted(() => new Map());

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => key) }));
vi.mock('@sveltia/utils/storage', () => ({
  LocalStorage: {
    get: vi.fn(async (key) => structuredClone(storage.get(key))),
    set: vi.fn(async (key, value) => {
      storage.set(key, structuredClone(value));
    }),
  },
}));
vi.mock('$lib/services/additions/api', () => ({
  CLIENT_ID: 'sveltia-cms',
  fetchAdditions: vi.fn(),
  getErrorMessage: vi.fn((code) => `message-of-${code || 'unexpected'}`),
}));
vi.mock('$lib/services/app/additions', () => ({
  getAdditionsURL: vi.fn(() => 'https://additions.example'),
  getEmailLinkRedirectURL: vi.fn(() => 'https://cms.example/admin/?sign_in=email'),
}));
vi.mock('$lib/services/backends/git/shared/auth', () => {
  let count = 0;

  return {
    createAuthSecrets: vi.fn(async () => {
      count += 1;

      return {
        csrfToken: `state-${count}`,
        codeVerifier: `verifier-${count}`,
        codeChallenge: `challenge-${count}`,
      };
    }),
  };
});

/**
 * Get the links kept in this browser.
 * @returns {any[]} Links.
 */
const getStoredLinks = () => storage.get(STORAGE_KEY) ?? [];
/**
 * Get the states of the links kept in this browser.
 * @returns {string[]} States.
 */
const getStoredStates = () => getStoredLinks().map((link) => link.state);

/**
 * Get the PKCE verifiers of the links kept in this browser.
 * @returns {Record<string, string>} Verifiers by state.
 */
const getVerifiers = () =>
  Object.fromEntries(getStoredLinks().map((link) => [link.state, link.codeVerifier]));

/**
 * Wait for the messages posted on a `BroadcastChannel` to be delivered.
 * @returns {Promise<void>}
 */
const waitForMessages = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 20);
  });

beforeEach(() => {
  storage.clear();
  vi.mocked(fetchAdditions).mockResolvedValue({ accepted: true });
});

afterEach(() => {
  vi.useRealTimers();
});

describe('requestEmailLink', () => {
  test('asks for a link with a PKCE challenge, and keeps the verifier in this browser', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });

    const state = await requestEmailLink('ada@example.com');

    expect(fetchAdditions).toHaveBeenCalledWith('/v1/auth/email-link', {
      method: 'POST',
      body: {
        login: 'ada@example.com',
        client_id: 'sveltia-cms',
        redirect_uri: 'https://cms.example/admin/?sign_in=email',
        state,
        code_challenge: expect.stringMatching(/^challenge-/),
        code_challenge_method: 'S256',
      },
    });
    expect(getStoredLinks()).toEqual([
      {
        state,
        codeVerifier: expect.stringMatching(/^verifier-/),
        redirectURL: 'https://cms.example/admin/?sign_in=email',
        serviceURL: 'https://additions.example',
        expiresAt: 1_000_000 + EMAIL_LINK_TTL,
      },
    ]);
  });

  test('keeps the last few links, e.g. after asking again', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });
    storage.set(STORAGE_KEY, [
      { state: 'expired', expiresAt: 1_000_000 },
      { state: 'broken' },
      null,
    ]);

    const states = [];

    for (let index = 0; index < 6; index += 1) {
      // eslint-disable-next-line no-await-in-loop
      states.push(await requestEmailLink('ada'));
    }

    expect(getStoredLinks().map(({ state }) => state)).toEqual(states.slice(1));
  });

  test('ignores whatever else the storage holds', async () => {
    storage.set(STORAGE_KEY, { state: 'not-a-list' });

    const state = await requestEmailLink('ada');

    expect(getStoredLinks().map((link) => link.state)).toEqual([state]);
  });

  test('keeps the verifier before asking, and nothing when the service refuses', async () => {
    const earlier = await requestEmailLink('ada');
    const error = new Error('Too many attempts');

    vi.mocked(fetchAdditions).mockImplementationOnce(async () => {
      // Already there while the request is in flight
      expect(getStoredLinks()).toHaveLength(2);
      throw error;
    });

    await expect(requestEmailLink('ada')).rejects.toBe(error);
    expect(getStoredLinks().map((link) => link.state)).toEqual([earlier]);
  });
});

describe('redeemEmailLink', () => {
  test('exchanges the code for a session, once, and tells the tab that asked', async () => {
    const state = await requestEmailLink('ada');
    const other = await requestEmailLink('ada');
    const onSignIn = vi.fn();
    const stop = listenForEmailLink(state, onSignIn);

    vi.mocked(fetchAdditions).mockResolvedValueOnce({
      access_token: 'ghs_token',
      refresh_token: 'session-1',
    });

    await expect(redeemEmailLink({ code: 'code-1', state })).resolves.toBe('session-1');
    expect(fetchAdditions).toHaveBeenLastCalledWith('/v1/auth/token', {
      method: 'POST',
      body: {
        grant_type: 'authorization_code',
        client_id: 'sveltia-cms',
        code: 'code-1',
        code_verifier: expect.stringMatching(/^verifier-/),
        redirect_uri: 'https://cms.example/admin/?sign_in=email',
      },
    });
    // The other link still works
    expect(getStoredLinks().map((link) => link.state)).toEqual([other]);

    await waitForMessages();
    expect(onSignIn).toHaveBeenCalledWith('session-1');
    stop();

    // Used already
    await expect(redeemEmailLink({ code: 'code-1', state })).rejects.toMatchObject({
      cause: { message: 'additions.email_link.other_browser' },
    });
  });

  test('refuses a link asked for in another browser, or for another service', async () => {
    await expect(redeemEmailLink({ code: 'code-1', state: 'unknown' })).rejects.toMatchObject({
      cause: { message: 'additions.email_link.other_browser' },
    });

    const state = await requestEmailLink('ada');

    // Cut off before the code
    await expect(redeemEmailLink({ code: '', state })).rejects.toMatchObject({
      cause: { message: 'additions.email_link.other_browser' },
    });

    const moved = await requestEmailLink('ada');

    vi.mocked(getAdditionsURL).mockReturnValueOnce('https://other.example');
    await expect(redeemEmailLink({ code: 'code-1', state: moved })).rejects.toMatchObject({
      cause: { message: 'additions.email_link.other_browser' },
    });
    expect(fetchAdditions).not.toHaveBeenCalledWith('/v1/auth/token', expect.anything());
  });

  test('says a link from this browser has expired, and forgets the expired ones', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });

    const state = await requestEmailLink('ada');

    vi.setSystemTime(1_000_000 + EMAIL_LINK_TTL);

    const current = await requestEmailLink('ada');

    await expect(redeemEmailLink({ code: 'code-1', state })).rejects.toMatchObject({
      cause: { message: 'message-of-invalid_grant' },
    });
    expect(getStoredLinks().map((link) => link.state)).toEqual([current]);
    expect(fetchAdditions).not.toHaveBeenCalledWith('/v1/auth/token', expect.anything());
  });

  test('forgets the link when the service refuses the code', async () => {
    const state = await requestEmailLink('ada');
    const error = new Error('The code is invalid or has expired.');

    vi.mocked(fetchAdditions).mockRejectedValueOnce(error);

    await expect(redeemEmailLink({ code: 'code-1', state })).rejects.toBe(error);
    expect(getStoredLinks()).toEqual([]);
  });

  test('keeps the link when the service can’t be reached, so it can be opened again', async () => {
    const state = await requestEmailLink('ada');
    const error = new Error('Unreachable', { cause: { unreachable: true } });

    vi.mocked(fetchAdditions).mockRejectedValueOnce(error);
    await expect(redeemEmailLink({ code: 'code-1', state })).rejects.toBe(error);
    expect(getStoredLinks().map((link) => link.state)).toEqual([state]);

    vi.mocked(fetchAdditions).mockResolvedValueOnce({ refresh_token: 'session-1' });
    await expect(redeemEmailLink({ code: 'code-1', state })).resolves.toBe('session-1');
  });

  test('refuses a response without a session', async () => {
    const state = await requestEmailLink('ada');

    vi.mocked(fetchAdditions).mockResolvedValueOnce({ access_token: 'ghs_token' });

    await expect(redeemEmailLink({ code: 'code-1', state })).rejects.toMatchObject({
      cause: { message: 'message-of-unexpected' },
    });
  });
});

describe('isEmailCodeComplete', () => {
  test('takes 8 digits, with the hyphen or spaces', () => {
    expect(isEmailCodeComplete('1234-5678')).toBe(true);
    expect(isEmailCodeComplete(' 1234 5678 ')).toBe(true);
    expect(isEmailCodeComplete('12345678')).toBe(true);
    // As a Japanese input method may type it
    expect(isEmailCodeComplete('\uff11\uff12\uff13\uff14\uff0d\uff15\uff16\uff17\uff18')).toBe(
      true,
    );
    expect(isEmailCodeComplete('1234-567')).toBe(false);
    expect(isEmailCodeComplete('1234-56789')).toBe(false);
    expect(isEmailCodeComplete('abcd-5678')).toBe(false);
    expect(isEmailCodeComplete('')).toBe(false);
  });
});

describe('redeemEmailCode', () => {
  /**
   * Create an error the service answers a token request with.
   * @param {string} code Error code.
   * @returns {Error} Error.
   */
  const createServiceError = (code) =>
    new Error(code, { cause: { status: 400, code, message: `message-of-${code}` } });

  test('exchanges the code for a session with the verifier of the last link', async () => {
    const first = await requestEmailLink('ada');
    const last = await requestEmailLink('ada');
    const verifiers = getVerifiers();

    vi.mocked(fetchAdditions).mockResolvedValueOnce({ refresh_token: 'session-1' });

    await expect(redeemEmailCode([first, last], ' 1234-5678 ')).resolves.toBe('session-1');
    expect(fetchAdditions).toHaveBeenLastCalledWith('/v1/auth/token', {
      method: 'POST',
      body: {
        grant_type: 'email_code',
        client_id: 'sveltia-cms',
        email_code: '12345678',
        code_verifier: verifiers[last],
        redirect_uri: 'https://cms.example/admin/?sign_in=email',
      },
    });
    // The link it worked for is used up, and the other one still works
    expect(getStoredStates()).toEqual([first]);
  });

  test('tries the earlier links when the code is wrong for the last one', async () => {
    const first = await requestEmailLink('ada');
    const second = await requestEmailLink('ada');
    const verifiers = getVerifiers();

    vi.mocked(fetchAdditions)
      .mockRejectedValueOnce(createServiceError('invalid_email_code'))
      .mockResolvedValueOnce({ refresh_token: 'session-1' });

    await expect(redeemEmailCode([first, second], '12345678')).resolves.toBe('session-1');
    expect(
      vi
        .mocked(fetchAdditions)
        .mock.calls.slice(-2)
        .map(([, options]) => options?.body?.code_verifier),
    ).toEqual([verifiers[second], verifiers[first]]);
    expect(getStoredStates()).toEqual([second]);
  });

  test('says the code is wrong when no link takes it, and keeps the links', async () => {
    const first = await requestEmailLink('ada');
    const second = await requestEmailLink('ada');
    const wrong = createServiceError('invalid_email_code');

    vi.mocked(fetchAdditions)
      .mockRejectedValueOnce(createServiceError('invalid_grant'))
      .mockRejectedValueOnce(wrong);

    await expect(redeemEmailCode([first, second], '12345678')).rejects.toBe(wrong);
    // The one that no longer works is gone
    expect(getStoredStates()).toEqual([first]);
  });

  test('says the code no longer works when no link is left to try it with', async () => {
    vi.useFakeTimers({ now: 1_000_000, toFake: ['Date'] });

    const expired = await requestEmailLink('ada');

    vi.setSystemTime(1_000_000 + EMAIL_LINK_TTL);

    const used = await requestEmailLink('ada');

    vi.mocked(getAdditionsURL).mockReturnValueOnce('https://other.example');

    const moved = await requestEmailLink('ada');
    const verifiers = getVerifiers();

    vi.mocked(fetchAdditions).mockRejectedValueOnce(createServiceError('invalid_grant'));

    // Only the one asked for from this service before it expired is tried
    await expect(
      redeemEmailCode([used, expired, moved, 'unknown'], '12345678'),
    ).rejects.toMatchObject({ cause: { message: 'additions.email_link.code_expired' } });
    expect(vi.mocked(fetchAdditions).mock.calls.at(-1)?.[1]?.body?.code_verifier).toBe(
      verifiers[used],
    );
    expect(getStoredStates()).toEqual([expired, moved]);
  });

  test('sends full-width digits as ASCII ones', async () => {
    const state = await requestEmailLink('ada');

    vi.mocked(fetchAdditions).mockResolvedValueOnce({ refresh_token: 'session-1' });

    await expect(
      redeemEmailCode([state], '\uff11\uff12\uff13\uff14\u3000\uff15\uff16\uff17\uff18'),
    ).resolves.toBe('session-1');
    expect(vi.mocked(fetchAdditions).mock.calls.at(-1)?.[1]?.body?.email_code).toBe('12345678');
  });

  test('stops at an error other than the code’s, keeping the link', async () => {
    const state = await requestEmailLink('ada');
    const error = new Error('Unreachable', { cause: { unreachable: true } });

    vi.mocked(fetchAdditions).mockRejectedValueOnce(error);

    await expect(redeemEmailCode([state], '12345678')).rejects.toBe(error);
    expect(getStoredStates()).toEqual([state]);
  });

  test('refuses a response without a session', async () => {
    const state = await requestEmailLink('ada');

    vi.mocked(fetchAdditions).mockResolvedValueOnce({});

    await expect(redeemEmailCode([state], '12345678')).rejects.toMatchObject({
      cause: { message: 'message-of-unexpected' },
    });
  });
});

describe('listenForEmailLink', () => {
  test('passes on a session sent over the flow’s channel only, once', async () => {
    const onSignIn = vi.fn();

    listenForEmailLink('state-a', onSignIn);

    const channel = new BroadcastChannel('sveltia-cms.email-link.state-a');
    const otherChannel = new BroadcastChannel('sveltia-cms.email-link.state-b');

    otherChannel.postMessage('session-b');
    channel.postMessage({ token: 'not-a-string' });
    channel.postMessage('');
    channel.postMessage('session-a');
    await waitForMessages();
    channel.postMessage('session-c');
    await waitForMessages();

    expect(onSignIn.mock.calls).toEqual([['session-a']]);
    channel.close();
    otherChannel.close();
  });

  test('stops listening', async () => {
    const onSignIn = vi.fn();
    const stop = listenForEmailLink('state-c', onSignIn);

    stop();

    const channel = new BroadcastChannel('sveltia-cms.email-link.state-c');

    channel.postMessage('session-c');
    await waitForMessages();
    channel.close();

    expect(onSignIn).not.toHaveBeenCalled();
  });
});
