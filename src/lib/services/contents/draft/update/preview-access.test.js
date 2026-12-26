// @vitest-environment happy-dom
// @ts-nocheck
import { afterEach, beforeAll, describe, expect, it } from 'vitest';

import { user } from '$lib/services/user/account.svelte';
import {
  banner,
  initPreviewTestConfig,
  makeDraft,
  makeRealDraft,
  slides,
  values,
} from '$lib/test/preview-writes';

import { getPreviewWriteRefusal } from './preview-access';

/**
 * Get why a write would be refused.
 * @param {string} keyPath Key path.
 * @param {any} [value] Value.
 * @param {object} [options] Options.
 * @param {string} [options.locale] Locale.
 * @param {any} [options.draft] Draft.
 * @returns {string | undefined} Reason.
 */
const refusal = (keyPath, value = 'new', { locale = 'en', draft = makeDraft() } = {}) =>
  getPreviewWriteRefusal({ draft, locale, keyPath, value });

describe('getPreviewWriteRefusal()', () => {
  beforeAll(() => initPreviewTestConfig());

  afterEach(() => {
    user.account = undefined;
  });

  it('refuses without a draft, a locale or for a read-only entry', () => {
    expect(refusal('title', 'a', { draft: null })).toBe('no entry is being edited');
    expect(
      refusal('title', 'a', {
        draft: makeDraft({ originalEntry: { workflow: { status: 'pending_deletion' } } }),
      }),
    ).toBe('the entry is pending deletion');
    expect(
      refusal('title', 'a', {
        draft: makeDraft({ collection: { name: 'posts', readonly: true } }),
      }),
    ).toBe('the entry is read-only');
    expect(refusal('title', 'a', { draft: makeDraft({ restorePending: true }) })).toBe(
      'the entry is read-only',
    );
    user.account = { role: 'viewer' };
    expect(refusal('title')).toBe('the entry is read-only');
    user.account = undefined;
    expect(refusal('title', 'a', { locale: 'de' })).toBe('the locale isn’t enabled');
    expect(
      refusal('title', 'a', {
        locale: 'fr',
        draft: makeDraft({ currentLocales: { en: true, fr: false } }),
      }),
    ).toBe('the locale isn’t enabled');
  });

  it.each([
    '__proto__',
    'constructor',
    'prototype',
    'toString',
    'hero.__proto__',
    'hero.constructor.prototype',
    '',
    'items..title',
    'body:c1:src',
    'items.*.title',
    'blocks.0<text>.content',
  ])('refuses the invalid key path “%s”', (keyPath) => {
    expect(refusal(keyPath, 'x')).toBe('the key path is invalid');
  });

  it('refuses a key path that isn’t a string', () => {
    expect(refusal(1)).toBe('the key path is invalid');
    expect(refusal(Object.create(null))).toBe('the key path is invalid');
  });

  it('refuses unknown fields and missing list items', () => {
    expect(refusal('nope')).toBe('there is no such field');
    expect(refusal('meta.a')).toBe('there is no such field');
    expect(refusal('items.5.title')).toBe('the list item doesn’t exist');
    expect(refusal('options.3')).toBe('the list item doesn’t exist');
    expect(refusal('blocks.3.content')).toBe('there is no such field');
    expect(refusal('items.0.title')).toBeUndefined();
    expect(refusal('options.0', 'b')).toBeUndefined();
    expect(refusal('fixed.0', 'x')).toBeUndefined();
    expect(refusal('blocks.0.content')).toBeUndefined();
  });

  it('refuses fields the Edit Pane doesn’t let the user change', () => {
    expect(refusal('locked')).toBe('the field is read-only');
    expect(refusal('uid')).toBe('the field is read-only');
    expect(refusal('editable_uid')).toBeUndefined();
    expect(refusal('secret')).toBe('the field is hidden');
    expect(refusal('total')).toBe('the field is computed');
    expect(refusal('updated')).toBe('the value is set automatically on save');
    expect(refusal('number', 2)).toBe('the value is set automatically on save');
  });

  it('refuses a subfield of a read-only field', () => {
    expect(refusal('hero.code')).toBe('the field is read-only');
    expect(refusal('frozen.title')).toBe('the field is read-only');
    expect(refusal('frozen', { title: 'x' })).toBe('the field is read-only');
    expect(refusal('hero.title')).toBeUndefined();
  });

  it('refuses a value duplicated into, or not shown in, another locale', () => {
    expect(refusal('date', 'x', { locale: 'fr' })).toBe(
      'the value is duplicated from the default locale',
    );
    expect(refusal('mirrored.title', 'x', { locale: 'fr' })).toBe(
      'the value is duplicated from the default locale',
    );
    expect(refusal('mirrored.caption', 'x', { locale: 'fr' })).toBeUndefined();
    expect(refusal('untranslated', 'x', { locale: 'fr' })).toBe(
      'the field isn’t shown in this locale',
    );
    expect(refusal('untranslated', 'x')).toBeUndefined();
  });

  it('refuses a field hidden by its condition', () => {
    expect(refusal('extra')).toBe('the field is hidden by its condition or field group');

    const draft = makeDraft();

    draft.currentValues.en.toggle = true;
    expect(refusal('extra', 'x', { draft })).toBeUndefined();
  });

  it('refuses a subfield of an object that hasn’t been added', () => {
    const draft = makeDraft({ currentValues: { en: { hero: null } } });

    expect(refusal('hero.title', 'x', { draft })).toBe('the object hasn’t been added');
    expect(refusal('hero', { title: 'x' }, { draft })).toBeUndefined();
  });

  it('refuses to change the shared keys of a KeyValue field in another locale', () => {
    const options = { locale: 'fr' };

    expect(refusal('meta', { a: '2' }, options)).toBeUndefined();

    [{ a: '1', b: '2' }, {}, null].forEach((value) => {
      expect(refusal('meta', value, options)).toBe('the keys are shared between locales');
    });
  });

  it('refuses to overwrite the translations of a duplicated object', () => {
    expect(refusal('mirrored', { title: 'x', caption: 'cap' })).toBe(
      'it would overwrite translations',
    );
    expect(refusal('mirrored.title', 'x')).toBeUndefined();

    const draft = makeDraft({ currentValues: { en: { ...values } } });

    expect(refusal('mirrored', { title: 'x', caption: 'cap' }, { draft })).toBeUndefined();
  });

  it('looks for localized subfields in single-field and typed containers', () => {
    expect(refusal('single', ['x'])).toBe('it would overwrite translations');
    expect(refusal('typed', { type: 'a', content: 'x' })).toBe('it would overwrite translations');
  });

  describe('with the value proxies of a real draft', () => {
    it('refuses to change which items a list paired between locales has', () => {
      const draft = makeRealDraft(banner);
      const reason = 'the list items are paired between locales';

      [[slides[1], slides[0]], [slides[0]], [...slides, { title: 'C' }], []].forEach((value) => {
        expect(refusal('banner.slides', value, { draft })).toBe(reason);
        expect(refusal('banner', { title: 'Hi', slides: value }, { draft })).toBe(reason);
      });

      expect(refusal('banner', { title: 'Hi', slides }, { draft })).toBeUndefined();
      expect(refusal('banner.slides', [{ title: 'Z' }, slides[1]], { draft })).toBeUndefined();
    });

    it('refuses to change which items a duplicated list within an object has', () => {
      const photos = [
        { image: '1', caption: 'A' },
        { image: '2', caption: 'B' },
      ];

      const draft = makeRealDraft({
        en: {
          'gallery.title': 'G',
          'gallery.photos.0.image': '1',
          'gallery.photos.0.caption': 'A',
          'gallery.photos.1.image': '2',
          'gallery.photos.1.caption': 'B',
          'gallery.labels.0': 'x',
        },
        fr: {
          'gallery.title': 'G fr',
          'gallery.photos.0.image': '1',
          'gallery.photos.0.caption': 'A fr',
          'gallery.photos.1.image': '2',
          'gallery.photos.1.caption': 'B fr',
          'gallery.labels.0': 'x',
        },
      });

      [[photos[1], photos[0]], [photos[1]]].forEach((value) => {
        expect(refusal('gallery', { title: 'G', photos: value, labels: ['x'] }, { draft })).toBe(
          'the list items are paired between locales',
        );
      });

      // All the items can be removed at once, as from the list itself
      expect(refusal('gallery.photos', null, { draft })).toBeUndefined();
    });
  });
});
