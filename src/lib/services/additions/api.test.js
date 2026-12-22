import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchAdditions, getErrorMessage, isGitHubURL } from '$lib/services/additions/api';
import { getAdditionsProviderLabel, getAdditionsURL } from '$lib/services/app/additions';
import { NetworkError } from '$lib/services/utils/networking';

vi.mock('@sveltia/i18n', () => ({
  _: vi.fn((key, options) => (options ? `${key} ${JSON.stringify(options.values)}` : key)),
}));
vi.mock('$lib/services/app/additions', () => ({
  getAdditionsURL: vi.fn(() => 'https://additions.example'),
  getAdditionsProviderLabel: vi.fn(() => 'Git'),
}));

const fetchMock = vi.fn();

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.mocked(getAdditionsProviderLabel).mockReturnValue('Git');
});

describe('getErrorMessage', () => {
  test('localizes known error codes and falls back for the rest', () => {
    expect(getErrorMessage('invalid_credentials')).toBe('additions.error.invalid_credentials');
    // The reason the service gives is part of the message, which needs one
    expect(getErrorMessage('invalid_credentials_input', 'Bad.')).toBe(
      'additions.error.invalid_credentials_input {"detail":"Bad."}',
    );
    expect(getErrorMessage('invalid_credentials_input')).toBe('additions.error.unexpected');
    expect(getErrorMessage('invalid_credentials_input', 'Must start with `https://`.')).toBe(
      'additions.error.invalid_credentials_input {"detail":"Must start with https://."}',
    );
    expect(getErrorMessage('something_else')).toBe('additions.error.unexpected');
    expect(getErrorMessage(undefined)).toBe('additions.error.unexpected');
  });

  test('names the Git host in the provider-neutral messages', () => {
    vi.mocked(getAdditionsProviderLabel).mockReturnValue('GitLab');
    expect(getErrorMessage('provider_error')).toBe(
      'additions.error.provider_error {"provider":"GitLab"}',
    );
    expect(getErrorMessage('provider_sign_in_unavailable')).toBe(
      'additions.error.provider_sign_in_unavailable {"provider":"GitLab"}',
    );
    expect(getErrorMessage('provider_not_set_up')).toBe(
      'additions.error.provider_not_set_up {"provider":"GitLab"}',
    );
    // GitHub’s own codes name it already
    expect(getErrorMessage('github_error')).toBe('additions.error.github_error');
  });

  test('localizes the connection errors, and names the Git host the service isn’t set up for', () => {
    expect(getErrorMessage('invalid_bot_credentials')).toBe(
      'additions.error.invalid_bot_credentials',
    );
    expect(getErrorMessage('tokens_pending')).toBe('additions.error.tokens_pending');

    vi.mocked(getAdditionsProviderLabel).mockReturnValue('Forgejo');
    expect(getErrorMessage('not_set_up')).toBe(
      'additions.error.provider_not_set_up {"provider":"Forgejo"}',
    );
  });

  test('localizes the errors of the admin secret, the data key, comments and large requests', () => {
    ['admin_secret_weak', 'data_key_changed', 'too_many_comments', 'body_too_large'].forEach(
      (code) => {
        expect(getErrorMessage(code)).toBe(`additions.error.${code}`);
      },
    );

    vi.mocked(getAdditionsProviderLabel).mockReturnValue('GitHub');
    expect(getErrorMessage('provider_access_required')).toBe(
      'additions.error.provider_access_required {"provider":"GitHub"}',
    );
  });

  test('falls back to a generic name for the Git host', () => {
    expect(getErrorMessage('invalid_provider_login')).toBe(
      'additions.error.invalid_provider_login {"provider":"Git"}',
    );
  });
});

describe('fetchAdditions', () => {
  test('sends JSON with the session token and returns the parsed response', async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true }));

    await expect(
      fetchAdditions('/v1/auth/password', { method: 'POST', body: { a: 1 }, token: 'session' }),
    ).resolves.toEqual({ ok: true });

    const [url, init] = fetchMock.mock.calls[0];

    expect(url).toBe('https://additions.example/v1/auth/password');
    expect(init).toMatchObject({ method: 'POST', body: '{"a":1}' });
    expect(Object.fromEntries(init.headers)).toEqual({
      accept: 'application/json',
      'content-type': 'application/json',
      authorization: 'Bearer session',
    });
  });

  test('sends a plain GET request by default', async () => {
    fetchMock.mockResolvedValue(Response.json({}));

    await fetchAdditions('/version');

    const [, init] = fetchMock.mock.calls[0];

    expect(init).toMatchObject({ method: 'GET' });
    expect(init.body).toBeUndefined();
    expect(Object.fromEntries(init.headers)).toEqual({ accept: 'application/json' });
  });

  test('sends a request without side effects again after a transient error', async () => {
    vi.useFakeTimers();
    fetchMock
      .mockResolvedValueOnce(new Response('Bad gateway', { status: 502 }))
      .mockResolvedValueOnce(Response.json({ version: '1.0.0' }));

    try {
      const promise = fetchAdditions('/version');

      await vi.runAllTimersAsync();
      await expect(promise).resolves.toEqual({ version: '1.0.0' });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  test('never sends the session token over an insecure connection', async () => {
    vi.mocked(getAdditionsURL).mockReturnValueOnce('http://additions.example');

    const error = await fetchAdditions('/v1/auth/session', { token: 'session' }).catch((ex) => ex);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(error.cause.message).toBe('additions.error.insecure_connection');
    expect(error.cause.error.message).toMatch(/insecure connection/);
  });

  test('throws an error with the status, code and localized message', async () => {
    fetchMock.mockResolvedValue(
      Response.json({ error: { code: 'user_disabled', message: 'Disabled.' } }, { status: 403 }),
    );

    const error = await fetchAdditions('/v1/auth/sign-in').catch((ex) => ex);

    expect(error.message).toBe('Disabled.');
    expect(error.cause).toEqual({
      status: 403,
      code: 'user_disabled',
      message: 'additions.error.user_disabled',
    });
  });

  test('shows the reason the service gives for refusing the credentials', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { error: { code: 'invalid_credentials_input', message: '“x” is not a service ID.' } },
        { status: 400 },
      ),
    );

    const error = await fetchAdditions('/v1/settings/credentials', { method: 'PUT' }).catch(
      (ex) => ex,
    );

    expect(error.cause).toEqual({
      status: 400,
      code: 'invalid_credentials_input',
      message: 'additions.error.invalid_credentials_input {"detail":"“x” is not a service ID."}',
    });
  });

  test('doesn’t take credentials an older service refuses for a failed sign-in', async () => {
    // Sveltia CMS Additions 1.3 and earlier use the code of a failed sign-in for both
    fetchMock
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: 'invalid_credentials', message: '“x” is not a service ID.' } },
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: 'invalid_credentials', message: 'Wrong.' } },
          { status: 401 },
        ),
      );

    const refused = await fetchAdditions('/v1/settings/credentials', { method: 'PUT' }).catch(
      (ex) => ex,
    );

    expect(refused.cause).toMatchObject({
      code: 'invalid_credentials_input',
      message: 'additions.error.invalid_credentials_input {"detail":"“x” is not a service ID."}',
    });

    const signIn = await fetchAdditions('/v1/auth/password', { method: 'POST' }).catch((ex) => ex);

    expect(signIn.cause).toMatchObject({
      code: 'invalid_credentials',
      message: 'additions.error.invalid_credentials',
    });
  });

  test('ignores a reason that isn’t text', async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { error: { code: 'invalid_credentials_input', message: { text: 'x' } } },
        { status: 400 },
      ),
    );

    const error = await fetchAdditions('/v1/settings/credentials', { method: 'PUT' }).catch(
      (ex) => ex,
    );

    expect(error.message).toBe('Request failed with 400');
    expect(error.cause.message).toBe('additions.error.unexpected');
  });

  test('throws a generic error for a response that isn’t JSON', async () => {
    fetchMock.mockResolvedValue(new Response('Bad gateway', { status: 502 }));

    // Not sent again, as it has side effects
    const error = await fetchAdditions('/v1/auth/sign-out', { method: 'POST' }).catch((ex) => ex);

    expect(fetchMock).toHaveBeenCalledOnce();

    expect(error.message).toBe('Request failed with 502');
    expect(error.cause).toMatchObject({ status: 502, message: 'additions.error.unexpected' });
  });

  test('throws a localized error when the service can’t be reached', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await fetchAdditions('/version').catch((ex) => ex);

    expect(error.cause).toMatchObject({
      message: 'additions.error.unreachable',
      unreachable: true,
    });
    expect(error).toBeInstanceOf(NetworkError);
  });
});

describe('isGitHubURL', () => {
  test('accepts only pages on github.com', () => {
    expect(isGitHubURL('https://github.com/settings/apps/my-app')).toBe(true);
    expect(isGitHubURL('https://github.com/organizations/acme/settings/apps/new?state=x')).toBe(
      true,
    );
    expect(isGitHubURL('http://github.com/settings/apps')).toBe(false);
    expect(isGitHubURL('https://github.com.evil.example/')).toBe(false);
    // eslint-disable-next-line no-script-url
    expect(isGitHubURL('javascript:alert(1)')).toBe(false);
    expect(isGitHubURL('/settings/apps')).toBe(false);
    expect(isGitHubURL(undefined)).toBe(false);
  });
});
