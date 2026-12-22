import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getAdditionsURL, isAdditionsEnabled } from '$lib/services/app/additions';

import { getAPIOrigin } from './api-origin';

const mockAPIConfig = vi.hoisted(() => ({ restBaseURL: '' }));

vi.mock('$lib/services/app/additions', () => ({
  isAdditionsEnabled: vi.fn(() => false),
  getAdditionsURL: vi.fn(() => 'https://additions.example.com/base'),
}));

vi.mock('$lib/services/backends/git/shared/api', () => ({ apiConfig: mockAPIConfig }));

describe('getAPIOrigin', () => {
  beforeEach(() => {
    mockAPIConfig.restBaseURL = '';
    vi.mocked(isAdditionsEnabled).mockReturnValue(false);
    vi.mocked(getAdditionsURL).mockReturnValue('https://additions.example.com/base');
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns the origin of the REST API base URL', () => {
    mockAPIConfig.restBaseURL = 'https://ghe.example.com:8443/api/v3';

    expect(getAPIOrigin()).toBe('https://ghe.example.com:8443');
  });

  it('resolves a relative base URL against the current page', () => {
    vi.stubGlobal('location', { href: 'https://example.com/admin/' });
    mockAPIConfig.restBaseURL = '/api/v3';

    expect(getAPIOrigin()).toBe('https://example.com');
  });

  it('returns nothing if the API is not configured', () => {
    expect(getAPIOrigin()).toBeUndefined();
  });

  it('returns the origin of Sveltia CMS Additions when it’s enabled', () => {
    mockAPIConfig.restBaseURL = 'https://api.github.com';
    vi.mocked(isAdditionsEnabled).mockReturnValue(true);

    expect(getAPIOrigin()).toBe('https://additions.example.com');
  });
});
