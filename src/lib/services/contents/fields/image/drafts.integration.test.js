// @vitest-environment happy-dom

import { beforeAll, describe, expect, test } from 'vitest';

import { cmsConfigErrors } from '$lib/services/config';
import { getCollection } from '$lib/services/contents/collection';
import { buildDraft } from '$lib/services/contents/draft/create';
import { serializeContent } from '$lib/services/contents/draft/save/serialize';
import { initTestConfig } from '$lib/test/config';

import { addImageProperties, fillImageProperties, removeImageProperties } from './fill';

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

/**
 * Image with metadata, and one without, selected after it.
 * @type {Record<string, any>}
 */
const IMAGES = {
  '/a.jpg': {
    metadata: { alt: { en: 'Dome', fr: 'Dôme' }, focus: { x: 1, y: 2 } },
    dimensions: { width: 40, height: 30 },
  },
  '/b.jpg': {
    previousMetadata: { alt: { en: 'Dome', fr: 'Dôme' } },
    dimensions: { width: 20, height: 10 },
  },
};

const EMPTY = { src: '', alt: '', width: null, focus: null };
const A_EN = { src: '/a.jpg', alt: 'Dome', width: 40, focus: { x: 1, y: 2 } };
const A_FR = { ...A_EN, alt: 'Dôme' };
const B = { src: '/b.jpg', alt: '', width: 20, focus: null };

/**
 * Load a configuration with an Image field named `cover`, and create a draft.
 * @param {Record<string, any>} options Field options.
 * @param {Record<string, Record<string, any>>} [contents] Content of an existing entry in each
 * locale.
 * @returns {Promise<{
 * pick: (locale: string, src: string) => void,
 * remove: (locale: string) => void,
 * getCovers: () => Record<string, any>,
 * }>} Functions to select and remove an image, and to get what would be saved in each locale.
 */
const createEntry = async (options, contents) => {
  await initTestConfig({
    i18n: { structure: 'multiple_files', locales: ['en', 'fr'], default_locale: 'en' },
    collections: [
      {
        name: 'posts',
        folder: 'posts',
        i18n: true,
        fields: /** @type {any[]} */ ([
          { name: 'title', i18n: true },
          { name: 'cover', widget: 'image', fields: ['src', 'alt', 'width', 'focus'], ...options },
        ]),
      },
    ],
  });
  expect(cmsConfigErrors.current).toEqual([]);

  const collection = /** @type {any} */ (getCollection('posts'));

  const originalEntry = contents && {
    id: 'a',
    slug: 'a',
    subPath: 'a',
    locales: Object.fromEntries(
      Object.entries(contents).map(([locale, content]) => [
        locale,
        { slug: 'a', path: `posts/a.${locale}.md`, content: { title: 'A', ...content } },
      ]),
    ),
  };

  /** @type {EntryDraft} */
  const draft = buildDraft({ collection, originalEntry });

  /**
   * Get where the source is held.
   * @param {string} locale Locale.
   * @returns {any} Target.
   */
  const getTarget = (locale) => ({
    draft,
    locale,
    valueStoreKey: 'currentValues',
    keyPath: 'cover.src',
    fieldConfig: collection.fields[1].fields[0],
  });

  return {
    // eslint-disable-next-line jsdoc/require-jsdoc
    pick: (locale, src) => {
      addImageProperties(getTarget(locale));
      draft.currentValues[locale]['cover.src'] = src;
      fillImageProperties(getTarget(locale), IMAGES[src]);
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    remove: (locale) => {
      removeImageProperties(getTarget(locale));
    },
    // eslint-disable-next-line jsdoc/require-jsdoc
    getCovers: () =>
      Object.fromEntries(
        Object.keys(draft.currentValues).map((locale) => [
          locale,
          serializeContent({
            draft,
            locale,
            valueMap: JSON.parse(JSON.stringify(draft.currentValues[locale])),
          }).cover,
        ]),
      ),
  };
};

describe('image properties in an entry draft', () => {
  beforeAll(() => {
    // The configuration is only loaded in a secure context
    Object.defineProperty(window, 'isSecureContext', { value: true });
  });

  test.each(['duplicate', 'sync', 'duplicate_if_empty'])(
    'shares an image between the locales with `i18n: %s`',
    async (i18n) => {
      const { pick, remove, getCovers } = await createEntry({ i18n, required: false });

      expect(getCovers()).toEqual({ en: null, fr: null });
      pick('en', '/a.jpg');
      expect(getCovers()).toEqual({ en: A_EN, fr: A_FR });
      pick('en', '/b.jpg');
      expect(getCovers()).toEqual({ en: B, fr: B });
      remove('en');
      expect(getCovers()).toEqual({ en: null, fr: null });
    },
  );

  test('keeps the images of the locales apart with `i18n: true`', async () => {
    const { pick, remove, getCovers } = await createEntry({ i18n: true, required: false });

    pick('en', '/b.jpg');
    expect(getCovers()).toEqual({ en: B, fr: null });
    pick('fr', '/a.jpg');
    expect(getCovers()).toEqual({ en: B, fr: A_FR });
    remove('en');
    expect(getCovers()).toEqual({ en: null, fr: A_FR });
  });

  test('keeps another image of a locale with `i18n: duplicate_if_empty`', async () => {
    const { pick, remove, getCovers } = await createEntry({ i18n: 'duplicate_if_empty' });

    pick('fr', '/a.jpg');
    pick('en', '/b.jpg');
    expect(getCovers()).toEqual({ en: B, fr: A_FR });
    remove('en');
    expect(getCovers()).toEqual({ en: null, fr: A_FR });
  });

  test('fills in a missing image with `i18n: duplicate_if_empty` when loading', async () => {
    const { getCovers } = await createEntry(
      { i18n: 'duplicate_if_empty' },
      { en: { 'cover.src': '/a.jpg', 'cover.alt': 'Dome', 'cover.width': 40 }, fr: {} },
    );

    expect(getCovers().fr).toEqual({ ...EMPTY, src: '/a.jpg', width: 40 });
  });

  test('saves only the text in the other locales if the image isn’t localized', async () => {
    const { pick, remove, getCovers } = await createEntry({
      i18n: true,
      required: false,
      fields: [{ name: 'src', i18n: false }, 'alt'],
    });

    pick('en', '/a.jpg');
    expect(getCovers()).toEqual({ en: { src: '/a.jpg', alt: 'Dome' }, fr: { alt: '' } });
    remove('en');
    expect(getCovers()).toEqual({ en: null, fr: null });
  });
});
