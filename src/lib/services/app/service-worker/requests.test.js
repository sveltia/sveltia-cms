import { describe, expect, test } from 'vitest';

import {
  getCacheKey,
  isCacheableRequest,
  isImmutable,
  isOutdated,
} from '$lib/services/app/service-worker/requests';

const SCOPE = 'https://example.com/admin/';
const CONFIG_URL = `${SCOPE}config.yml`;

describe('getCacheKey()', () => {
  const mode = 'cors';

  test('leaves out the hash and the timestamp', () => {
    expect(getCacheKey({ url: `${CONFIG_URL}?_=1797500000000#/a`, mode })).toBe(CONFIG_URL);
    expect(getCacheKey({ url: `${CONFIG_URL}?v=2&_=1797500000000`, mode })).toBe(
      `${CONFIG_URL}?v=2`,
    );
    expect(getCacheKey({ url: `${CONFIG_URL}?_=abc`, mode })).toBe(`${CONFIG_URL}?_=abc`);
  });

  test('never includes a sign-in code', () => {
    expect(getCacheKey({ url: `${SCOPE}?code=abc&state=xyz#/`, mode: 'navigate' })).toBe(SCOPE);
  });
});

describe('isCacheableRequest()', () => {
  /**
   * Check a request.
   * @param {string} url URL.
   * @param {Record<string, any>} [props] Other properties.
   * @returns {boolean} Result.
   */
  const check = (url, { headers = {}, ...props } = {}) =>
    isCacheableRequest(
      /** @type {any} */ ({
        url,
        method: 'GET',
        mode: 'cors',
        destination: '',
        headers: new Headers(headers),
        ...props,
      }),
      SCOPE,
    );

  test('keeps the parts of the app', () => {
    expect(check(SCOPE, { mode: 'navigate' })).toBe(true);
    expect(check(`${CONFIG_URL}?_=1797500000000`)).toBe(true);
    expect(check('https://example.com/preview.css', { destination: 'style' })).toBe(true);
    expect(check('https://cdn.example/custom.js', { destination: 'script' })).toBe(true);
    expect(check('https://unpkg.com/@sveltia/cms@5.0.0/locales/ja.json')).toBe(true);
  });

  test('leaves anything else to the browser', () => {
    expect(check('https://example.com/blog/', { mode: 'navigate' })).toBe(false);
    expect(check('https://example.com/photo.jpg', { destination: 'image' })).toBe(false);
    expect(check('https://api.github.com/user')).toBe(false);
    expect(check('http://unpkg.com/@sveltia/cms@5.0.0/dist/sveltia-cms.js')).toBe(false);
    expect(check('https://unpkg.com/@sveltia/cms/package.json')).toBe(false);
    expect(check('blob:https://example.com/1', { destination: 'script' })).toBe(false);
  });

  test('never keeps a response to a request with credentials, or a part of one', () => {
    const url = 'https://unpkg.com/a@1.0.0/a.js';

    expect(check(url)).toBe(true);
    expect(check(url, { headers: { Authorization: 'token abc' } })).toBe(false);
    expect(check(url, { headers: { Range: 'bytes=0-1' } })).toBe(false);
    expect(check(url, { method: 'POST' })).toBe(false);
  });
});

describe('isImmutable()', () => {
  test('is true for a file with an exact version on a CDN', () => {
    expect(isImmutable('https://unpkg.com/@sveltia/cms@5.0.0/dist/sveltia-cms.js')).toBe(true);
    expect(isImmutable('https://unpkg.com/a%401.0.0-beta.1/a.js')).toBe(true);
    expect(isImmutable('https://unpkg.com/@sveltia/cms@^5/dist/sveltia-cms.js')).toBe(false);
    expect(isImmutable('https://unpkg.com/@sveltia/cms/dist/sveltia-cms.js')).toBe(false);
    expect(isImmutable('https://example.com/a@1.0.0/a.js')).toBe(false);
  });
});

describe('isOutdated()', () => {
  test('is true for a file of another release of the CMS', () => {
    const path = 'dist/chunks/map.js';

    expect(isOutdated(`https://unpkg.com/@sveltia/cms@4.9.9/${path}`, '5.0.0')).toBe(true);
    expect(isOutdated(`https://unpkg.com/@sveltia/cms@5.0.0/${path}`, '5.0.0')).toBe(false);
    // A range serves whatever release matches
    expect(isOutdated(`https://unpkg.com/@sveltia/cms@^4/${path}`, '5.0.0')).toBe(false);
    expect(isOutdated('https://unpkg.com/leaflet@1.9.4/dist/leaflet.js', '5.0.0')).toBe(false);
  });
});
