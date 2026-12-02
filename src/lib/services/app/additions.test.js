import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  getAdditions,
  getAdditionsProvider,
  getAdditionsProviderLabel,
  getAdditionsRuleType,
  getAdditionsURL,
  getCmsPageURL,
  getEmailLinkRedirectURL,
  isAdditionsEnabled,
  loadAdditions,
  requireAdditions,
  takeEmailLinkCode,
} from '$lib/services/app/additions';
import { loadChunk } from '$lib/services/app/dependencies';
import { cmsConfig } from '$lib/services/config';

vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));
vi.mock('$lib/services/app/dependencies', () => ({
  loadChunk: vi.fn(async () => ({ startSession: vi.fn() })),
}));

describe('isAdditionsEnabled', () => {
  beforeEach(() => {
    cmsConfig.current = undefined;
  });

  test('is true for the GitHub backend with `auth_type: additions`', () => {
    cmsConfig.current = /** @type {any} */ ({
      backend: { name: 'github', repo: 'owner/repo', auth_type: 'additions' },
    });

    expect(isAdditionsEnabled()).toBe(true);
  });

  test('is true for the GitLab, Gitea and Forgejo backends with `auth_type: additions`', () => {
    ['gitlab', 'gitea', 'forgejo'].forEach((name) => {
      expect(
        isAdditionsEnabled(/** @type {any} */ ({ backend: { name, auth_type: 'additions' } })),
      ).toBe(true);
    });
  });

  test('is false for another authentication type or backend, or without a configuration', () => {
    expect(isAdditionsEnabled()).toBe(false);
    expect(isAdditionsEnabled(/** @type {any} */ ({ backend: { name: 'github' } }))).toBe(false);
    expect(
      isAdditionsEnabled(
        /** @type {any} */ ({ backend: { name: 'test-repo', auth_type: 'additions' } }),
      ),
    ).toBe(false);
  });
});

describe('getAdditionsProvider', () => {
  test('is the name of the configured backend', () => {
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'forgejo' } });
    expect(getAdditionsProvider()).toBe('forgejo');
  });
});

describe('getAdditionsProviderLabel', () => {
  test('names the Git host as messages name it', () => {
    ['github', 'gitlab', 'gitea', 'forgejo', 'test-repo'].forEach((name, index) => {
      cmsConfig.current = /** @type {any} */ ({ backend: { name } });
      expect(getAdditionsProviderLabel()).toBe(
        ['GitHub', 'GitLab', 'Gitea', 'Forgejo', 'Git'][index],
      );
    });
  });
});

describe('getAdditionsRuleType', () => {
  test('names a GitLab group’s rules, and an organization’s on the other hosts', () => {
    ['github', 'gitlab', 'gitea', 'forgejo'].forEach((name, index) => {
      cmsConfig.current = /** @type {any} */ ({ backend: { name } });
      expect(getAdditionsRuleType()).toBe(
        ['github_org', 'gitlab_group', 'gitea_org', 'forgejo_org'][index],
      );
    });
  });
});

describe('getAdditionsURL', () => {
  test('returns `base_url` without trailing slashes', () => {
    cmsConfig.current = /** @type {any} */ ({
      backend: { name: 'github', auth_type: 'additions', base_url: 'https://additions.example//' },
    });

    expect(getAdditionsURL()).toBe('https://additions.example');
  });
});

describe('sign-in links sent by email', () => {
  /**
   * Stub the window at a URL.
   * @param {string} href URL.
   * @returns {{ replaceState: import('vitest').Mock }} History.
   */
  const stubWindow = (href) => {
    const history = { state: { from: 'test' }, replaceState: vi.fn() };

    vi.stubGlobal('window', { location: new URL(href), history });

    return history;
  };

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('lead back to this page, marked as a link sent by email', () => {
    stubWindow('https://cms.example/admin/?foo=bar#/collections/posts');

    expect(getEmailLinkRedirectURL()).toBe('https://cms.example/admin/?sign_in=email');
    // The page the service lets them lead to
    expect(getCmsPageURL()).toBe('https://cms.example/admin/');
  });

  test('take the code from the URL, and remove it at once', () => {
    const history = stubWindow(
      'https://cms.example/admin/?sign_in=email&foo=bar&code=code-1&state=state-1#/',
    );

    expect(takeEmailLinkCode()).toEqual({ code: 'code-1', state: 'state-1' });
    expect(history.replaceState).toHaveBeenCalledWith(
      { from: 'test' },
      '',
      new URL('https://cms.example/admin/?foo=bar#/'),
    );
  });

  test('take an empty code from a link that got cut off', () => {
    stubWindow('https://cms.example/admin/?sign_in=email');

    expect(takeEmailLinkCode()).toEqual({ code: '', state: '' });
  });

  test('leave any other page alone', () => {
    const history = stubWindow('https://cms.example/admin/?code=code-1&state=state-1');

    expect(takeEmailLinkCode()).toBeUndefined();
    expect(history.replaceState).not.toHaveBeenCalled();
  });
});

describe('loadAdditions / getAdditions', () => {
  test('loads the chunk once, with Sveltia CMS Additions only', async () => {
    cmsConfig.current = undefined;
    await expect(loadAdditions()).resolves.toBeUndefined();
    expect(loadChunk).not.toHaveBeenCalled();
    expect(getAdditions()).toBeUndefined();
    // Where the chunk must be there, its absence is a bug
    expect(() => requireAdditions()).toThrow('The additions chunk is not loaded yet.');

    cmsConfig.current = /** @type {any} */ ({
      backend: { name: 'github', repo: 'owner/repo', auth_type: 'additions' },
    });

    const chunk = await loadAdditions();

    expect(loadChunk).toHaveBeenCalledWith('additions');
    expect(chunk).toHaveProperty('startSession');
    expect(getAdditions()).toBe(chunk);
    expect(requireAdditions()).toBe(chunk);

    await expect(loadAdditions()).resolves.toBe(chunk);
    expect(loadChunk).toHaveBeenCalledOnce();

    // Not once the configuration no longer has it
    cmsConfig.current = undefined;
    expect(getAdditions()).toBeUndefined();
  });
});
