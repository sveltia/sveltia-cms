// @vitest-environment happy-dom

import { afterEach, describe, expect, test } from 'vitest';

import { getSeedManifestURL, isDemoSite } from '$lib/services/backends/fs/demo';

const MANIFEST_URL = 'https://demo.example.com/seed/manifest.json';

/**
 * Add a `<link rel="cms-seed-url">` element to the page.
 * @param {string} href Link URL.
 */
const addSeedLink = (href) => {
  const link = document.createElement('link');

  link.rel = 'cms-seed-url';
  link.href = href;
  document.head.append(link);
};

afterEach(() => {
  document.head.replaceChildren();
});

describe('getSeedManifestURL()', () => {
  test('returns the absolute URL of the link', () => {
    addSeedLink('/seed/manifest.json');

    expect(getSeedManifestURL()).toBe(new URL('/seed/manifest.json', window.location.href).href);
  });

  test('returns undefined without a link', () => {
    expect(getSeedManifestURL()).toBeUndefined();
  });

  test('returns undefined for a link without `href`', () => {
    const link = document.createElement('link');

    link.rel = 'cms-seed-url';
    document.head.append(link);

    expect(getSeedManifestURL()).toBeUndefined();
  });
});

describe('isDemoSite()', () => {
  test('returns true for the test backend with a seed manifest', () => {
    addSeedLink(MANIFEST_URL);

    expect(isDemoSite('test-repo')).toBe(true);
  });

  test('returns false for another backend', () => {
    addSeedLink(MANIFEST_URL);

    expect(isDemoSite('github')).toBe(false);
    expect(isDemoSite(undefined)).toBe(false);
  });

  test('returns false without a seed manifest', () => {
    expect(isDemoSite('test-repo')).toBe(false);
  });
});
