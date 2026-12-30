// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { getDraftValues, isDraftModified } from '$lib/services/contents/draft';
import { adaptBackup } from '$lib/services/contents/draft/backup/adapt';
import { restoreBackup } from '$lib/services/contents/draft/backup/restore';
import { buildDraft } from '$lib/services/contents/draft/create';
import { createDuplicateDraftState } from '$lib/services/contents/draft/create/duplicate';
import { updateListField } from '$lib/services/contents/draft/update/list';
import { removeObjectFields } from '$lib/services/contents/draft/update/object';
import {
  canResetEntry,
  canResetField,
  resetEntry,
  resetField,
} from '$lib/services/contents/draft/update/reset';
import { revertChanges } from '$lib/services/contents/draft/update/revert';
import { validateEntry } from '$lib/services/contents/draft/validate';
import { getInvalidFields } from '$lib/services/contents/draft/validate/messages';
import { restoreRevision } from '$lib/services/contents/entry/revisions/restore';
import { getSnapshot } from '$lib/services/utils/state.svelte';
import { initTestConfig } from '$lib/test/config';

import {
  clearHeldValues,
  getHeldKeyPaths,
  getHeldValue,
  getRemovedHeldValues,
  hasHeldValues,
  restoreHeldValues,
  setHeldValue,
} from './held-values';

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

const HELD = '<script>a()</script>';
const HELD_MESSAGE = expect.stringMatching(/change/);
const body = { name: 'body', widget: 'richtext', required: false, i18n: true };

/** @type {any} */
const config = {
  i18n: { structure: 'multiple_files', locales: ['en', 'fr'], default_locale: 'en' },
  collections: [
    {
      name: 'posts',
      folder: 'content/posts',
      i18n: true,
      fields: [
        { name: 'title', widget: 'string', i18n: true },
        body,
        { ...body, name: 'hidden', condition: { field: 'title', value: 'Other' } },
        { name: 'meta', widget: 'object', required: false, i18n: true, fields: [body] },
        { name: 'items', widget: 'list', required: false, i18n: true, fields: [body] },
      ],
    },
  ],
};

const content = {
  title: 'Title',
  body: 'a',
  'items.0.body': 'same',
  'items.1.body': 'same',
  'items.2.body': 'other',
};

/**
 * Create a draft of an existing entry in two locales.
 * @returns {EntryDraft} Draft.
 */
const createDraft = () =>
  buildDraft({
    collection: /** @type {any} */ (getCollection('posts')),
    originalEntry: /** @type {any} */ ({
      id: 'e',
      slug: 'e',
      subPath: 'e',
      locales: {
        en: { slug: 'e', path: 'content/posts/e.en.md', content: { ...content } },
        fr: { slug: 'e', path: 'content/posts/e.fr.md', content: { ...content } },
      },
    }),
  });

describe('Held values', () => {
  /** @type {EntryDraft} */
  let draft;

  beforeEach(async () => {
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });
    await initTestConfig(config);
    draft = createDraft();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  /**
   * Hold back text in a field.
   * @param {string} [keyPath] Key path.
   * @param {string} [locale] Locale.
   * @param {string} [value] Text.
   */
  const hold = (keyPath = 'body', locale = 'en', value = HELD) => {
    setHeldValue({ draft, locale, keyPath, value });
  };

  test('are set, found and cleared by key path', () => {
    expect(getHeldValue(undefined, 'en', 'body')).toBeUndefined();
    expect(getHeldKeyPaths(undefined, 'en')).toEqual([]);

    hold();
    hold('body:c1:text');
    hold('body2');
    hold('items.0.body');
    expect(getHeldValue(draft, 'en', 'body')).toBe(HELD);
    expect(getHeldKeyPaths(draft, 'en', 'body')).toEqual(['body', 'body:c1:text']);
    expect(getHeldKeyPaths(draft, 'en', 'items')).toEqual(['items.0.body']);

    clearHeldValues(draft, 'en', 'body');
    expect(getHeldKeyPaths(draft, 'en')).toEqual(['body2', 'items.0.body']);
    clearHeldValues(draft, 'en');
    expect(hasHeldValues(draft)).toBe(false);
  });

  test('work in a draft made without them', () => {
    delete draft.heldValues;
    expect(isDraftModified(draft)).toBe(false);
    hold();
    expect(getHeldValue(draft, 'en', 'body')).toBe(HELD);
  });

  test('count as a change, unless the locale is turned off', () => {
    expect(isDraftModified(draft)).toBe(false);
    hold('body', 'fr');
    expect(isDraftModified(draft)).toBe(true);
    draft.originalLocales.fr = false;
    draft.currentLocales.fr = false;
    expect(hasHeldValues(draft)).toBe(false);
  });

  test.each([true, false])('block the save (enforceRequired: %s)', async (enforceRequired) => {
    expect(await validateEntry({ draft, enforceRequired })).toBe(true);
    hold('items.1.body');
    expect(await validateEntry({ draft, enforceRequired })).toBe(false);
    expect(draft.validities.en['items.1.body']).toMatchObject({ valid: false, changeHeld: true });
    expect(draft.validities.en.body.valid).toBe(true);
    expect(draft.validationMessages.en['items.1.body']).toEqual([HELD_MESSAGE]);
  });

  test('don’t block the save in a locale that’s turned off', async () => {
    hold('body', 'fr');
    draft.currentLocales.fr = false;
    expect(await validateEntry({ draft })).toBe(true);
  });

  test('are found in a field without a value', async () => {
    delete draft.currentValues.en.body;
    hold();
    expect(await validateEntry({ draft })).toBe(false);
    expect(getInvalidFields({ draft, locale: 'en' })).toEqual([
      { keyPath: 'body', label: 'body', messages: [HELD_MESSAGE] },
    ]);
  });

  test.each(['body:c1:text:c2:text', 'body:c1:text'])(
    'block the save in a field that can’t be found: %s',
    async (keyPath) => {
      hold(keyPath);
      expect(await validateEntry({ draft, enforceRequired: false })).toBe(false);
      expect(draft.validationMessages.en[keyPath]).toEqual([HELD_MESSAGE]);
      expect(getInvalidFields({ draft, locale: 'en' })).toMatchObject([{ keyPath }]);

      clearHeldValues(draft, 'en');
      expect(draft.validities.en[keyPath].valid).toBe(true);
      expect(await validateEntry({ draft })).toBe(true);
    },
  );

  test('don’t block the save in a field that isn’t shown', async () => {
    hold('hidden');
    expect(await validateEntry({ draft })).toBe(true);
    draft.currentValues.en.title = 'Other';
    expect(await validateEntry({ draft })).toBe(false);
  });

  test('update the error as they’re set and cleared', async () => {
    hold();
    expect(draft.validities.en.body).toBeUndefined();
    await validateEntry({ draft });
    draft.validationMessages.en.body.push('Other');

    setHeldValue({ draft, locale: 'en', keyPath: 'body', value: undefined });
    expect(draft.validities.en.body).toMatchObject({ valid: true, changeHeld: false });
    expect(draft.validationMessages.en.body).toEqual(['Other']);

    hold();
    hold('body', 'en', `${HELD} b`);
    expect(draft.validities.en.body).toMatchObject({ valid: false, changeHeld: true });
    expect(draft.validationMessages.en.body).toEqual([HELD_MESSAGE, 'Other']);
  });

  test('are dropped once the value is replaced or deleted, but not if it’s the same', () => {
    hold();
    draft.currentValues.en.body = 'a';
    expect(getHeldValue(draft, 'en', 'body')).toBe(HELD);
    draft.currentValues.en.body = 'b';
    expect(getHeldValue(draft, 'en', 'body')).toBeUndefined();

    hold('items.2.body');
    delete draft.currentValues.en['items.2.body'];
    expect(hasHeldValues(draft)).toBe(false);

    // Including those of a component, once it’s removed
    draft.extraValues.en['body:c1:text'] = 'a';
    hold('body:c1:text');
    draft.extraValues.en['body:c1:text'] = 'a';
    expect(hasHeldValues(draft)).toBe(true);
    draft.extraValues.en['body:c1:text'] = 'b';
    expect(hasHeldValues(draft)).toBe(false);
    hold('body:c1:text');
    delete draft.extraValues.en['body:c1:text'];
    expect(hasHeldValues(draft)).toBe(false);
  });

  test('are dropped by a revert, even if the value is the original', () => {
    hold();
    hold('items.0.body');
    hold('body', 'fr');
    revertChanges({ draft, locale: 'en', keyPath: 'body' });
    expect(getHeldKeyPaths(draft, 'en')).toEqual(['items.0.body']);
    expect(getHeldKeyPaths(draft, 'fr')).toEqual(['body']);
    revertChanges({ draft });
    expect(isDraftModified(draft)).toBe(false);
  });

  test('are dropped by a reset, even if the field is empty', () => {
    draft.currentValues.en.body = '';

    /** @type {any} */
    const args = {
      draft,
      valueMap: draft.currentValues.en,
      fieldConfig: draft.fields[1],
      keyPath: 'body',
      locale: 'en',
    };

    expect(canResetField(args)).toBe(false);
    hold();
    expect(canResetField(args)).toBe(true);
    resetField(args);
    expect(hasHeldValues(draft)).toBe(false);

    hold();
    hold('body', 'fr');
    resetEntry({ draft });
    expect(hasHeldValues(draft)).toBe(false);
  });

  test.each(['en', 'fr'])('follow the items of a list in %s', async (locale) => {
    hold('items.1.body', locale);
    hold('items.2.body', locale, `${HELD} 2`);
    hold('items.1.body:c1:text', locale);
    hold('body', locale);
    await validateEntry({ draft });

    updateListField({
      draft,
      locale,
      keyPath: 'items',
      // eslint-disable-next-line jsdoc/require-jsdoc
      manipulate: ({ valueList, expanderStateList }) => {
        valueList.reverse();
        expanderStateList.reverse();
      },
    });

    expect(draft.heldValues?.[locale]).toEqual({
      'items.0.body': `${HELD} 2`,
      'items.1.body': HELD,
      'items.1.body:c1:text': HELD,
      body: HELD,
    });
    expect(draft.validities[locale]['items.0.body'].valid).toBe(false);
    expect(draft.validities[locale]['items.2.body'].valid).toBe(true);

    // The values of the first two items are different, those of the others the same
    updateListField({
      draft,
      locale,
      keyPath: 'items',
      // eslint-disable-next-line jsdoc/require-jsdoc
      manipulate: ({ valueList, expanderStateList }) => {
        valueList.splice(0, 2);
        expanderStateList.splice(0, 2);
      },
    });

    expect(getHeldKeyPaths(draft, locale).sort()).toEqual(['body', 'items.1.body:c1:text']);
  });

  test('are backed up and restored, but for those of a component', async () => {
    hold();
    hold('body', 'fr');
    hold('body:c1:text');
    draft.currentValues.en.title = 'New';

    /** @type {any} */
    const backup = structuredClone(getDraftValues(draft));

    expect(backup.heldValues).toEqual({ en: { body: HELD }, fr: { body: HELD } });

    draft = createDraft();
    await restoreBackup({ backup, draft });
    expect(draft.currentValues.en.title).toBe('New');
    expect(getHeldValue(draft, 'en', 'body')).toBe(HELD);

    // A backup from before they were introduced
    delete backup.heldValues;
    await restoreBackup({ backup, draft });
    expect(hasHeldValues(draft)).toBe(false);
    expect(adaptBackup({ backup, draft }).heldValues).toEqual({});

    // A locale that’s no longer configured
    backup.heldValues = { fr: { body: HELD }, de: { body: HELD } };
    expect(adaptBackup({ backup, draft }).heldValues).toEqual({ fr: { body: HELD } });

    // None of the locales is configured, so the values go to the default one
    const values = { currentValues: { de: { body: 'b' } }, currentLocales: { de: true } };

    expect(
      adaptBackup({ backup: { ...backup, ...values, heldValues: { de: { body: HELD } } }, draft })
        .heldValues,
    ).toEqual({ en: { body: HELD } });
    expect(
      adaptBackup({ backup: { ...backup, ...values, heldValues: {} }, draft }).heldValues,
    ).toEqual({});
  });

  test('keep the files they refer to in a backup', async () => {
    const file = new File(['a'], 'a.png', { type: 'image/png' });
    const url = `blob:${window.location.origin}/6e2b1c1e-0b5a-4c39-8f6d-0d5a3a3f5b1a`;

    hold('body', 'en', `${HELD} ![](${url})`);
    draft.files[url] = /** @type {any} */ ({ file, folder: undefined });

    /** @type {any} */
    const backup = { ...getDraftValues(draft), files: { [url]: { file, folder: undefined } } };

    draft = createDraft();
    await restoreBackup({ backup, draft });

    const [newURL] = Object.keys(draft.files);

    expect(newURL).not.toBe(url);
    expect(getHeldValue(draft, 'en', 'body')).toBe(`${HELD} ![](${newURL})`);
  });

  test('are dropped by restoring a revision, even if the value is the same', () => {
    hold();
    hold('body', 'fr');
    restoreRevision({
      draft,
      adaptation: /** @type {any} */ ({ contentMap: { en: { ...content } } }),
    });
    expect(hasHeldValues(draft)).toBe(false);

    delete draft.heldValues;
    restoreRevision({ draft, adaptation: /** @type {any} */ ({ contentMap: {} }) });
    expect(hasHeldValues(draft)).toBe(false);
  });

  test('are dropped along with the object they’re in, even in a field without a value', () => {
    draft.currentValues.en.meta = {};
    hold('meta.body');
    removeObjectFields({
      draft,
      locale: 'en',
      keyPath: 'meta',
      fieldConfig: /** @type {any} */ (draft.fields.find(({ name }) => name === 'meta')),
    });
    expect(hasHeldValues(draft)).toBe(false);
  });

  test('come back along with the list item or object they’re in', () => {
    hold('items.1.body');
    hold('items.1.body', 'fr');
    hold('items.1.body:c1:text');
    hold('items.10.body');

    const heldValues = getRemovedHeldValues(draft, 'items.1');

    expect(heldValues).toEqual({ en: { '.body': HELD }, fr: { '.body': HELD } });
    clearHeldValues(draft, 'en');
    clearHeldValues(draft, 'fr');

    // Only in the locales it’s restored in
    restoreHeldValues({ draft, keyPath: 'items.0', heldValues, locales: ['en', 'de'] });
    expect(draft.heldValues).toEqual({ en: { 'items.0.body': HELD }, fr: {} });

    delete draft.currentValues.fr;
    restoreHeldValues({ draft, keyPath: 'items.0', heldValues, locales: ['fr'] });
    restoreHeldValues({ draft, keyPath: 'items.0', locales: ['en'] });
    expect(draft.heldValues).toEqual({ en: { 'items.0.body': HELD }, fr: {} });

    delete draft.heldValues;
    expect(getRemovedHeldValues(draft, 'items.1')).toEqual({});
  });

  test('can be cleared along with the whole entry', () => {
    resetEntry({ draft });
    expect(canResetEntry({ draft })).toBe(false);
    hold('body', 'fr');
    expect(canResetEntry({ draft, locale: 'en' })).toBe(false);
    expect(canResetEntry({ draft })).toBe(true);
  });

  test('belong to a duplicate once it’s made', async () => {
    draft.extraValues.en['body:c1:text'] = 'a';
    hold('body:c1:text');

    const { currentValues, extraValues } = draft;

    const duplicate = createDuplicateDraftState({
      draft,
      currentValues: /** @type {any} */ (getSnapshot(currentValues)),
      files: {},
    });

    expect(duplicate.extraValues.en).toEqual({ 'body:c1:text': 'a' });
    duplicate.validities.en['body:c1:text'] = /** @type {any} */ ({
      valid: false,
      changeHeld: true,
    });
    duplicate.extraValues.en['body:c1:text'] = 'b';
    expect(getHeldValue(duplicate, 'en', 'body:c1:text')).toBeUndefined();
    expect(duplicate.validities.en['body:c1:text'].valid).toBe(true);

    // The original is left alone
    expect(extraValues.en['body:c1:text']).toBe('a');
    expect(getHeldValue(draft, 'en', 'body:c1:text')).toBe(HELD);

    delete draft.heldValues;
    expect(createDuplicateDraftState({ draft, currentValues: {}, files: {} }).heldValues).toEqual(
      {},
    );
  });
});
