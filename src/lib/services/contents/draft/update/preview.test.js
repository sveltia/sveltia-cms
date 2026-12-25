// @vitest-environment happy-dom
// @ts-nocheck
/* eslint-disable no-console -- the warnings are asserted */
import { Map as ImmutableMap } from 'immutable';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { revertChanges } from '$lib/services/contents/draft/update/revert';
import {
  banner,
  initPreviewTestConfig,
  makeDraft,
  makeRealDraft,
  slides,
  values,
} from '$lib/test/preview-writes';

import { writePreviewValue } from './preview';
import { getSeenValue } from './preview-access';

describe('writePreviewValue()', () => {
  beforeAll(() => initPreviewTestConfig());

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('refuses a circular value with a readable warning', () => {
    const cyclic = {};

    cyclic.self = cyclic;

    const draft = makeDraft();

    expect(writePreviewValue({ draft, locale: 'en', keyPath: 'hero', value: cyclic })).toBe(false);
    expect(console.warn).toHaveBeenCalledWith(
      'A custom preview couldn’t change “hero”: the value is circular.',
    );
    expect(draft.currentValues.en).toEqual(values);
  });

  it('writes a value, including Immutable ones, in the given locale only', () => {
    const draft = makeDraft();
    const value = ImmutableMap({ title: 'New', code: 'c' });

    expect(writePreviewValue({ draft, locale: 'fr', keyPath: 'body', value: 'B' })).toBe(true);
    expect(draft.currentValues.fr.body).toBe('B');
    expect(draft.currentValues.en.body).toBe('Text');
    expect(writePreviewValue({ draft, locale: 'en', keyPath: 'hero', value })).toBe(true);
    expect(draft.currentValues.en['hero.title']).toBe('New');
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('writes a duplicated or synced value to every locale', () => {
    const draft = makeDraft();

    expect(writePreviewValue({ draft, locale: 'en', keyPath: 'date', value: 'D' })).toBe(true);
    expect(draft.currentValues.fr.date).toBe('D');
    expect(writePreviewValue({ draft, locale: 'fr', keyPath: 'shared', value: 'S' })).toBe(true);
    expect(draft.currentValues.en.shared).toBe('S');
  });

  it('logs a warning and changes nothing when refusing', () => {
    const draft = makeDraft();

    expect(writePreviewValue({ draft, locale: 'en', keyPath: 'locked', value: 'y' })).toBe(false);
    expect(draft.currentValues.en.locked).toBe('x');
    expect(console.warn).toHaveBeenCalledWith(
      'A custom preview couldn’t change “locked”: the field is read-only.',
    );
  });

  it('refuses to write to another entry opened in the meantime', () => {
    const draft = makeDraft({ id: 'second' });
    const args = { draft, locale: 'en', keyPath: 'title', value: 'y' };

    expect(writePreviewValue({ ...args, draftId: 'first' })).toBe(false);
    expect(draft.currentValues.en).toEqual(values);
    expect(console.warn).toHaveBeenCalledWith(
      'A custom preview couldn’t change “title”: the entry is no longer open.',
    );
    expect(writePreviewValue({ ...args, draftId: 'second' })).toBe(true);
    expect(writePreviewValue({ ...args, draft: null, draftId: 'first' })).toBe(false);
    expect(console.warn).toHaveBeenLastCalledWith(
      'A custom preview couldn’t change “title”: no entry is being edited.',
    );
  });

  it('never throws', () => {
    const value = {
      /**
       * Throw something that isn’t an `Error`.
       * @throws {string} Always.
       */
      get a() {
        // eslint-disable-next-line no-throw-literal
        throw 'broken';
      },
    };

    expect(writePreviewValue({ draft: makeDraft(), locale: 'en', keyPath: 'title', value })).toBe(
      false,
    );
    expect(console.warn).toHaveBeenLastCalledWith(
      'A custom preview couldn’t change “title”: broken.',
    );
  });

  it.each(['__proto__', 'hero.__proto__', 'hero.constructor.prototype'])(
    'changes nothing for the invalid key path “%s”',
    (keyPath) => {
      const draft = makeDraft();

      expect(writePreviewValue({ draft, locale: 'en', keyPath, value: 'x' })).toBe(false);
      expect(Object.prototype.x).toBeUndefined();
      expect(draft.currentValues.en).toEqual(values);
    },
  );

  it('refuses a key path that isn’t a string', () => {
    const keyPath = /** @type {any} */ (Object.create(null));

    expect(writePreviewValue({ draft: makeDraft(), locale: 'en', keyPath, value: 'x' })).toBe(
      false,
    );
    expect(console.warn).toHaveBeenCalledWith(
      'A custom preview couldn’t change “object”: the key path is invalid.',
    );
  });

  it('writes a list with UUID items in another order', () => {
    const draft = makeDraft({
      currentValues: {
        en: {
          'cards.0.title': 'A',
          'cards.0.uid': 'u1',
          'cards.1.title': 'B',
          'cards.1.uid': 'u2',
        },
      },
    });

    const value = [
      { title: 'B', uid: 'u2' },
      { title: 'A', uid: 'u1' },
    ];

    expect(writePreviewValue({ draft, locale: 'en', keyPath: 'cards', value })).toBe(true);
    expect(draft.currentValues.en['cards.0.uid']).toBe('u2');
    expect(draft.currentValues.en['cards.1.uid']).toBe('u1');
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('writes a list with an item replaced in place, without checking or filling in values', () => {
    const draft = makeDraft();
    const value = [{ title: 'C' }, { title: 'B', id: '2' }];

    expect(writePreviewValue({ draft, locale: 'en', keyPath: 'items', value })).toBe(true);
    expect(draft.currentValues.en['items.0.title']).toBe('C');
    expect(draft.currentValues.en).not.toHaveProperty(['items.0.id']);
    expect(draft.currentValues.en['items.1.id']).toBe('2');
  });

  it('writes a value under a shared key with a dot in another locale', () => {
    const draft = makeDraft();

    writePreviewValue({ draft, locale: 'en', keyPath: 'meta', value: { 'example.com': 'x' } });

    const value = { 'example.com': 'y' };

    expect(writePreviewValue({ draft, locale: 'fr', keyPath: 'meta', value })).toBe(true);
    expect(Object.values(draft.currentValues.fr)).toContain('y');
    expect(Object.values(draft.currentValues.en)).toContain('x');
  });

  it('copies the shared keys changed in the default locale to the other locales', () => {
    const draft = makeDraft();
    const value = { a: '2', b: '3' };

    expect(writePreviewValue({ draft, locale: 'en', keyPath: 'meta', value })).toBe(true);
    expect(draft.currentValues.en).toMatchObject({ 'meta.a': '2', 'meta.b': '3' });
    expect(draft.currentValues.fr).toMatchObject({ 'meta.a': '1', 'meta.b': '' });
  });

  it('writes a field without the `i18n` option', () => {
    const draft = makeDraft();

    expect(writePreviewValue({ draft, locale: 'en', keyPath: 'untranslated', value: 'z' })).toBe(
      true,
    );
    expect(draft.currentValues.fr.untranslated).toBe('u');
  });

  describe('with the value proxies of a real draft', () => {
    it('copies the values shared between locales within an object', () => {
      const draft = makeRealDraft(banner);

      const value = {
        title: 'New',
        image: '/b.jpg',
        labels: { a: '1', b: '2' },
        slides: [{ title: 'A', image: '/3.jpg' }, slides[1]],
      };

      expect(writePreviewValue({ draft, locale: 'en', keyPath: 'banner', value })).toBe(true);
      expect(draft.currentValues.en).toMatchObject({
        'banner.title': 'New',
        'banner.image': '/b.jpg',
      });
      expect(draft.currentValues.fr).toMatchObject({
        'banner.title': 'Hi fr',
        'banner.image': '/b.jpg',
        'banner.labels.a': 'un',
        'banner.labels.b': '',
        'banner.slides.0.title': 'A fr',
        'banner.slides.0.image': '/3.jpg',
        'banner.slides.1.image': '/2.jpg',
      });
      // The synced value has been left out
      expect(draft.currentValues.en).not.toHaveProperty(['banner.color']);
      expect(draft.currentValues.fr).not.toHaveProperty(['banner.color']);
    });

    it('copies a synced value from another locale', () => {
      const draft = makeRealDraft(banner);

      const value = {
        title: 'Hi fr',
        image: '/a.jpg',
        color: 'blue',
        labels: { a: 'un' },
        slides: [
          { title: 'A fr', image: '/1.jpg' },
          { title: 'B fr', image: '/2.jpg' },
        ],
      };

      expect(writePreviewValue({ draft, locale: 'fr', keyPath: 'banner', value })).toBe(true);
      expect(draft.currentValues.en).toMatchObject({
        'banner.title': 'Hi',
        'banner.color': 'blue',
      });
    });

    it('changes the items of a duplicated list without translatable subfields within an object', () => {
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

      const value = {
        title: 'G',
        photos: [{ image: '3', caption: 'A' }, photos[1]],
        labels: ['y', 'x'],
      };

      expect(writePreviewValue({ draft, locale: 'en', keyPath: 'gallery', value })).toBe(true);
      expect(draft.currentValues.fr).toMatchObject({
        'gallery.title': 'G fr',
        'gallery.photos.0.image': '3',
        'gallery.photos.0.caption': 'A fr',
        'gallery.labels.0': 'y',
        'gallery.labels.1': 'x',
      });
    });

    it('localizes the values copied to the other locales', () => {
      const draft = makeRealDraft({
        en: { author: 'en/a', 'editors.0': 'en/a' },
        fr: { author: 'fr/a', 'editors.0': 'fr/a' },
      });

      writePreviewValue({ draft, locale: 'en', keyPath: 'author', value: 'en/b' });
      expect(draft.currentValues.en.author).toBe('en/b');
      expect(draft.currentValues.fr.author).toBe('fr/b');

      writePreviewValue({ draft, locale: 'fr', keyPath: 'author', value: 'fr/c' });
      expect(draft.currentValues.en.author).toBe('en/c');
      expect(draft.currentValues.fr.author).toBe('fr/c');

      writePreviewValue({ draft, locale: 'en', keyPath: 'editors', value: ['en/b', 'en/a'] });
      expect(draft.currentValues.en).toMatchObject({ 'editors.0': 'en/b', 'editors.1': 'en/a' });
      expect(draft.currentValues.fr).toMatchObject({ 'editors.0': 'fr/b', 'editors.1': 'fr/a' });
    });

    it('copies the pairs of a duplicated KeyValue field as they are', () => {
      const draft = makeRealDraft({ en: { 'links.a': '1' }, fr: { 'links.a': '1' } });

      writePreviewValue({ draft, locale: 'en', keyPath: 'links', value: { b: '2' } });
      expect(draft.currentValues.fr['links.b']).toBe('2');
      expect(draft.currentValues.fr).not.toHaveProperty(['links.a']);
    });

    it('updates the locales that follow the default locale', () => {
      const draft = makeRealDraft({ en: { subtitle: 'x' }, fr: { subtitle: 'x' } });

      writePreviewValue({ draft, locale: 'en', keyPath: 'subtitle', value: 'y' });
      expect(draft.currentValues.fr.subtitle).toBe('y');

      // A locale with its own value is left alone
      writePreviewValue({ draft, locale: 'fr', keyPath: 'subtitle', value: 'z' });
      writePreviewValue({ draft, locale: 'en', keyPath: 'subtitle', value: 'w' });
      expect(draft.currentValues.en.subtitle).toBe('w');
      expect(draft.currentValues.fr.subtitle).toBe('z');
    });

    it('keeps the KeyValue values in the other locales when list items are changed', () => {
      const en = { 'rows.0.title': 'A', 'rows.0.specs.k': '1' };
      const fr = { 'rows.0.title': 'A fr', 'rows.0.specs.k': 'un' };
      const row = { title: 'A', specs: { k: '1' } };

      [[], [{ title: 'New', specs: { z: '9' } }, row]].forEach((value) => {
        const draft = makeRealDraft({ en, fr });

        expect(writePreviewValue({ draft, locale: 'en', keyPath: 'rows', value })).toBe(true);
        expect({ ...draft.currentValues.fr }).toEqual(fr);
      });

      // Nor are the items changed earlier touched by a write elsewhere
      const draft = makeRealDraft({ en: { 'hero.title': 'H' }, fr });

      writePreviewValue({ draft, locale: 'en', keyPath: 'hero', value: { title: 'New' } });
      expect({ ...draft.currentValues.fr }).toEqual(fr);
    });

    it('copies the shared keys changed within a list item edited in place', () => {
      const draft = makeRealDraft({
        en: { 'rows.0.title': 'A', 'rows.0.specs.k': '1' },
        fr: { 'rows.0.title': 'A fr', 'rows.0.specs.k': 'un' },
      });

      const value = [{ title: 'A', specs: { k: '1', z: '9' } }];

      expect(writePreviewValue({ draft, locale: 'en', keyPath: 'rows', value })).toBe(true);
      expect(draft.currentValues.fr).toMatchObject({
        'rows.0.specs.k': 'un',
        'rows.0.specs.z': '',
      });
    });

    it('keeps a shared value in a locale with another variable type', () => {
      const photo = {
        'section.type': 'photo',
        'section.caption': 'C',
        'section.image': '/1.jpg',
      };

      const draft = makeRealDraft({ en: photo, fr: photo });
      const args = { draft, locale: 'en', keyPath: 'section' };

      writePreviewValue({ ...args, value: { type: 'plain', text: 'T' } });
      expect({ ...draft.currentValues.fr }).toEqual(photo);

      // The value is shared again once the types are the same, whatever the order of the keys
      writePreviewValue({ ...args, value: { image: '/2.jpg', caption: 'D', type: 'photo' } });
      expect({ ...draft.currentValues.fr }).toEqual({ ...photo, 'section.image': '/2.jpg' });
    });

    it('writes a nested object that isn’t in the configuration', () => {
      const draft = makeRealDraft({ en: { 'hero.title': 'H' }, fr: { 'hero.title': 'H fr' } });
      const value = { title: 'H', more: { type: 'x' } };

      expect(writePreviewValue({ draft, locale: 'en', keyPath: 'hero', value })).toBe(true);
      expect(draft.currentValues.en['hero.more.type']).toBe('x');
      expect({ ...draft.currentValues.fr }).toEqual({ 'hero.title': 'H fr' });
    });

    it('removes an object in the given locale only', () => {
      const draft = makeRealDraft(banner);

      expect(writePreviewValue({ draft, locale: 'en', keyPath: 'banner', value: null })).toBe(true);
      expect({ ...draft.currentValues.en }).toEqual({ banner: null });
      expect({ ...draft.currentValues.fr }).toEqual(banner.fr);
    });

    it('lets a change be reverted to the right item after a list is reordered', () => {
      const draft = makeRealDraft({
        en: { 'items.0.title': 'A', 'items.0.id': '1', 'items.1.title': 'B', 'items.1.id': '2' },
        fr: {},
      });

      const value = [
        { title: 'B', id: '2' },
        { title: 'A', id: '1' },
      ];

      expect(writePreviewValue({ draft, locale: 'en', keyPath: 'items', value })).toBe(true);
      expect(
        writePreviewValue({ draft, locale: 'en', keyPath: 'items.0.title', value: 'B2' }),
      ).toBe(true);
      revertChanges({ draft, locale: 'en', keyPath: 'items.0.title' });
      expect(draft.currentValues.en['items.0.title']).toBe('B');
      expect(draft.currentValues.en['items.1.title']).toBe('A');
    });
  });

  describe('with optional fields left unset', () => {
    beforeAll(() => initPreviewTestConfig({ output: { unset_optional_fields: true } }));

    it('keeps an item with nothing set once the list has been reordered', () => {
      const draft = makeRealDraft({ en: { 'items.0': {}, 'items.1.title': 'B' }, fr: {} });
      const value = [{ title: 'B' }, {}];

      expect(writePreviewValue({ draft, locale: 'en', keyPath: 'items', value })).toBe(true);
      expect(getSeenValue(draft, 'en', 'items')).toEqual(value);
    });
  });
});
