// @vitest-environment happy-dom

import { describe, expect, test } from 'vitest';

import { createAssetMetadataText } from '$lib/services/assets/metadata-text';

describe('createAssetMetadataText()', () => {
  test('writes the credit and alternative text, keeping the rest of the file', () => {
    const text = JSON.stringify({
      version: 1,
      credit: 'Photo by Jane',
      source: { service: 'pexels', id: '1' },
      alt: { en: 'A cow', de: 'Eine Kuh' },
    });

    expect(
      JSON.parse(
        /** @type {string} */ (
          createAssetMetadataText({
            text,
            values: {
              credit: ' Photo by <a href="https://example.com/" onclick="x()">Joe</a><b>!</b> ',
              alt: { en: ' A brown cow ', ja: '' },
            },
          })
        ),
      ),
    ).toEqual({
      version: 1,
      credit: 'Photo by <a href="https://example.com/">Joe</a>!',
      source: { service: 'pexels', id: '1' },
      // A locale the site no longer has is kept
      alt: { en: 'A brown cow', de: 'Eine Kuh' },
    });
  });

  test('writes the description and license, or keeps them if not given', () => {
    const text = JSON.stringify({
      description: { en: 'A barn', de: 'Eine Scheune' },
      license: { name: 'Pexels License' },
    });

    expect(
      JSON.parse(
        /** @type {string} */ (
          createAssetMetadataText({
            text,
            values: {
              credit: '',
              alt: {},
              description: { en: ' A red barn ', ja: '' },
              license: {
                name: ' CC BY 4.0 ',
                url: ' https://creativecommons.org/licenses/by/4.0/ ',
              },
            },
          })
        ),
      ),
    ).toEqual({
      description: { en: 'A red barn', de: 'Eine Scheune' },
      license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    });

    // Kept if not given
    expect(
      JSON.parse(
        /** @type {string} */ (createAssetMetadataText({ text, values: { credit: '', alt: {} } })),
      ),
    ).toEqual(JSON.parse(text));

    // A link that isn’t a web page is left out, and the license once it has no name
    expect(
      JSON.parse(
        /** @type {string} */ (
          createAssetMetadataText({
            text,
            values: { credit: '', alt: {}, license: { name: 'CC0', url: 'ftp://example.com/' } },
          })
        ),
      ).license,
    ).toEqual({ name: 'CC0' });
    expect(
      JSON.parse(
        /** @type {string} */ (
          createAssetMetadataText({
            text,
            values: {
              credit: '',
              alt: {},
              license: { name: 'CC0', url: 'https://example.com/c c0' },
            },
          })
        ),
      ).license,
    ).toEqual({ name: 'CC0' });
    expect(
      createAssetMetadataText({
        text,
        values: {
          credit: '',
          alt: {},
          description: { en: '', de: '' },
          license: { name: '', url: 'https://example.com/' },
        },
      }),
    ).toBe(undefined);
  });

  test('writes the values of the custom properties, keeping the others', () => {
    const text = JSON.stringify({
      fields: { location: 'Hokkaido', caption: { en: 'A barn', de: 'Eine Scheune' }, extra: 1 },
    });

    expect(
      JSON.parse(
        /** @type {string} */ (
          createAssetMetadataText({
            text,
            values: {
              credit: '',
              alt: {},
              fields: {
                location: ' Sapporo ',
                caption: { en: '', ja: '納屋' },
                year: 2024,
                featured: false,
              },
            },
          })
        ),
      ).fields,
    ).toEqual({
      location: 'Sapporo',
      caption: { de: 'Eine Scheune', ja: '納屋' },
      extra: 1,
      year: 2024,
      featured: false,
    });

    // A file without any custom values yet
    expect(
      createAssetMetadataText({ values: { credit: '', alt: {}, fields: { year: 2024 } } }),
    ).toBe('{\n  "fields": {\n    "year": 2024\n  }\n}\n');

    // Empty values are removed, and the object once nothing is left
    expect(
      createAssetMetadataText({
        text,
        values: {
          credit: '',
          alt: {},
          fields: {
            location: '',
            caption: { en: '', de: '' },
            extra: undefined,
          },
        },
      }),
    ).toBe(undefined);
  });

  test('writes the focal point, leaves out the center, or keeps it if not given', () => {
    const text = JSON.stringify({ credit: 'A', focus: { x: 30, y: 70 } });

    /**
     * Get the focal point written with the given value.
     * @param {any} focus Focal point.
     * @returns {any} Written focal point.
     */
    const write = (focus) =>
      JSON.parse(
        /** @type {string} */ (
          createAssetMetadataText({ text, values: { credit: 'A', alt: {}, focus } })
        ),
      ).focus;

    expect(write({ x: 12.345, y: 105 })).toEqual({ x: 12.3, y: 100 });
    expect(write(undefined)).toEqual({ x: 30, y: 70 });
    // Back to the center, which is where the point is when none is set
    expect(write(null)).toBe(undefined);
    expect(write({ x: 50, y: 50 })).toBe(undefined);
  });

  test('writes the focal point alone, keeping the credit and alternative text as they are', () => {
    const data = { credit: '<b>Jane</b>', alt: { en: 'Kite' } };

    expect(
      JSON.parse(
        /** @type {string} */ (
          createAssetMetadataText({
            text: JSON.stringify(data),
            values: { focus: { x: 10, y: 20 } },
          })
        ),
      ),
    ).toEqual({ ...data, focus: { x: 10, y: 20 } });
  });

  test('writes the tags, or keeps them if not given', () => {
    const text = JSON.stringify({ credit: 'A', tags: ['barn'] });

    expect(
      JSON.parse(
        /** @type {string} */ (
          createAssetMetadataText({
            text,
            values: {
              credit: 'A',
              alt: {},
              tags: [' farm ', 'barn', 'farm', '', /** @type {any} */ (7)],
            },
          })
        ),
      ).tags,
    ).toEqual(['farm', 'barn', '7']);
    expect(
      JSON.parse(
        /** @type {string} */ (createAssetMetadataText({ text, values: { credit: 'A', alt: {} } })),
      ).tags,
    ).toEqual(['barn']);
    expect(
      JSON.parse(
        /** @type {string} */ (
          createAssetMetadataText({ text, values: { credit: 'A', alt: {}, tags: [] } })
        ),
      ),
    ).toEqual({ credit: 'A' });
  });

  test('creates a file, indented and ending with a newline', () => {
    expect(
      createAssetMetadataText({ values: { credit: 'Photo by Jane', alt: { _default: 'A cow' } } }),
    ).toBe('{\n  "credit": "Photo by Jane",\n  "alt": {\n    "_default": "A cow"\n  }\n}\n');
  });

  test('leaves out the empty values, and the file once nothing is left', () => {
    expect(
      createAssetMetadataText({
        text: JSON.stringify({ credit: 'Photo by Jane', alt: { en: 'A cow', fr: 3 } }),
        values: { credit: ' ', alt: { en: '' } },
      }),
    ).toBe(undefined);

    expect(
      createAssetMetadataText({
        text: JSON.stringify({ credit: 'Photo by Jane', source: { service: 'pexels' } }),
        values: { credit: '<script>x()</script>', alt: {} },
      }),
    ).toBe('{\n  "source": {\n    "service": "pexels"\n  }\n}\n');
  });

  test('writes a file that can’t be read anew', () => {
    ['{', '[]', 'null'].forEach((text) => {
      expect(createAssetMetadataText({ text, values: { credit: 'A', alt: {} } })).toBe(
        '{\n  "credit": "A"\n}\n',
      );
    });
  });
});
