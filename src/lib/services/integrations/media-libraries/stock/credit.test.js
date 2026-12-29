import { sanitize } from 'isomorphic-dompurify';
import { describe, expect, test } from 'vitest';

import {
  createLicensedCredit,
  createLinkedCredit,
  removeStockCredits,
} from '$lib/services/integrations/media-libraries/stock/credit';
import { LINK_SANITIZE_OPTIONS } from '$lib/services/utils/string';

// The name can be anything, including what a credit starts with
const NAME = 'Photo by <Studio> & Co';

const LINKED_CREDIT = createLinkedCredit({
  name: NAME,
  serviceLabel: 'Pexels',
  url: 'https://www.pexels.com/photo/a-1/?a=1&b="2"',
});

// Inserted while Unsplash was supported
const ATTRIBUTED_CREDIT =
  'Photo by <a href="https://unsplash.com/@studio?a=1&amp;b=2">&lt;Studio&gt; &amp; Co</a> on ' +
  '<a href="https://unsplash.com/?a=1&amp;b=2">Unsplash</a>';

describe('createLinkedCredit()', () => {
  test('links the whole credit to the photo page, escaping the values', () => {
    expect(LINKED_CREDIT).toBe(
      '<a href="https://www.pexels.com/photo/a-1/?a=1&amp;b=&quot;2&quot;">' +
        'Photo by Photo by &lt;Studio&gt; &amp; Co on Pexels</a>',
    );
  });
});

const LICENSED_CREDIT = createLicensedCredit({
  name: '<Studio> & Co',
  serviceLabel: 'Wikimedia Commons',
  url: 'https://commons.wikimedia.org/wiki/File:A.jpg?a=1&b=2',
  license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/?a="1"' },
});

const PUBLIC_DOMAIN_CREDIT = createLicensedCredit({
  name: '',
  serviceLabel: 'Wikimedia Commons',
  url: 'https://commons.wikimedia.org/wiki/File:B.jpg',
  license: { name: 'Public domain' },
});

describe('createLicensedCredit()', () => {
  test('links the photo page and the license, escaping the values', () => {
    expect(LICENSED_CREDIT).toBe(
      'Photo by &lt;Studio&gt; &amp; Co via ' +
        '<a href="https://commons.wikimedia.org/wiki/File:A.jpg?a=1&amp;b=2">Wikimedia Commons</a>, ' +
        '<a href="https://creativecommons.org/licenses/by/4.0/?a=&quot;1&quot;">CC BY 4.0</a>',
    );
  });

  test('leaves a license without a URL unlinked, and names an unknown author', () => {
    expect(PUBLIC_DOMAIN_CREDIT).toBe(
      'Photo by an unknown author via ' +
        '<a href="https://commons.wikimedia.org/wiki/File:B.jpg">Wikimedia Commons</a>, ' +
        'Public domain',
    );
  });

  test('doesn’t repeat `Photo by` in the name', () => {
    ['Photo by Jane', 'photograph by: Jane', 'PHOTO BY Jane'].forEach((name) => {
      expect(
        createLicensedCredit({
          name,
          serviceLabel: 'X',
          url: 'https://x.test/',
          license: { name: 'Public domain' },
        }),
      ).toMatch(/^Photo by Jane via /);
    });
    expect(
      createLicensedCredit({
        name: 'Jane (Photo by Jo)',
        serviceLabel: 'X',
        url: 'https://x.test/',
        license: { name: 'Public domain' },
      }),
    ).toMatch(/^Photo by Jane \(photo by Jo\) via /);
  });
});

test('leaves no MDX expression in a name', () => {
  const name = '{process.env.TOKEN}';
  const url = 'https://example.com/';
  const serviceLabel = 'X';

  [
    createLinkedCredit({ name, serviceLabel, url }),
    createLicensedCredit({ name, serviceLabel, url, license: { name: 'Public domain' } }),
  ].forEach((credit) => {
    expect(credit).toContain('(process.env.TOKEN)');
    expect(credit).not.toMatch(/[{}]/);
  });
});

describe('removeStockCredits()', () => {
  test('matches a credit as created, or as sanitized', () => {
    [LINKED_CREDIT, ATTRIBUTED_CREDIT].forEach((credit) => {
      [credit, sanitize(credit, LINK_SANITIZE_OPTIONS)].forEach((variant) => {
        expect(removeStockCredits(`A cow.  ${variant}  Taken 2024. ${variant}`)).toBe(
          'A cow. Taken 2024.',
        );
      });
    });
  });

  test('matches licensed credits one by one, keeping the text around them', () => {
    [LICENSED_CREDIT, PUBLIC_DOMAIN_CREDIT].forEach((credit) => {
      [credit, sanitize(credit, LINK_SANITIZE_OPTIONS)].forEach((variant) => {
        expect(removeStockCredits(`Photo by me. ${variant} is nice. ${variant}`)).toBe(
          'Photo by me. is nice.',
        );
      });
    });
    expect(removeStockCredits(`${LICENSED_CREDIT} ${PUBLIC_DOMAIN_CREDIT}`)).toBe('');
  });

  test('stays fast on text with many partial credits', () => {
    const text = 'Photo by '.repeat(20000);
    const start = performance.now();

    expect(removeStockCredits(text)).toBe(text.trim());
    expect(performance.now() - start).toBeLessThan(1000);
  });

  test('leaves any other text alone', () => {
    [
      'Photo by me via <a href="/x">my blog</a>.',
      'Photo by me.',
      'Photo by me on a hill.',
      'See <a href="/x">the gallery</a> on <b>Monday</b>.',
      '<a href="/x">My photos</a>',
    ].forEach((text) => {
      expect(removeStockCredits(text)).toBe(text);
    });
  });
});

describe('video credits', () => {
  const linked = createLinkedCredit({
    name: 'Jane',
    serviceLabel: 'Pexels',
    url: 'https://example.com/v',
    medium: 'Video',
  });

  const licensed = createLicensedCredit({
    name: 'Video by: Photo by Video by Bob',
    serviceLabel: 'Wikimedia Commons',
    url: 'https://example.com/w',
    license: { name: 'Public domain', url: undefined },
    medium: 'Video',
  });

  test('says Video instead of Photo', () => {
    expect(linked).toBe('<a href="https://example.com/v">Video by Jane on Pexels</a>');
    expect(licensed).toBe(
      'Video by photo by video by Bob via <a href="https://example.com/w">Wikimedia Commons</a>, ' +
        'Public domain',
    );
  });

  test('removes video credits', () => {
    expect(removeStockCredits(`Before ${linked} after`)).toBe('Before after');
    expect(removeStockCredits(`Before ${licensed} after`)).toBe('Before after');
    expect(removeStockCredits(`Video by me ${licensed}`)).toBe('Video by me');
  });
});
