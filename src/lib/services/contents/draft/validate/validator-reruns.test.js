// @vitest-environment happy-dom
// @ts-nocheck
/* eslint-disable no-console */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { validatorRegistry } from '$lib/services/api/registries';
import { getCollection } from '$lib/services/contents/collection';
import { validateEntry } from '$lib/services/contents/draft/validate';
import { revalidateField } from '$lib/services/contents/draft/validate/fields';
import {
  enableValidatorReruns,
  scheduleValidatorRerun,
  stopValidatorReruns,
} from '$lib/services/contents/draft/validate/validator-reruns';
import { initTestConfig } from '$lib/test/config';

const fields = [
  { name: 'title', widget: 'string', required: false, i18n: true },
  { name: 'tags', widget: 'list', required: false, i18n: true },
];

/**
 * Build a draft of a collection with two locales.
 * @param {object} [values] Values of each locale.
 * @returns {any} Draft.
 */
const createDraft = (values = {}) => ({
  collectionName: 'posts',
  collection: getCollection('posts'),
  fields,
  defaultLocale: 'en',
  isIndexFile: false,
  isNew: true,
  currentLocales: { en: true, fr: true },
  currentValues: { en: {}, fr: {}, ...values },
  extraValues: { en: {}, fr: {} },
  originalSlugs: {},
  currentSlugs: {},
  slugEditor: {},
  files: {},
  validities: {},
  validationMessages: {},
});

/**
 * Register a validator.
 * @param {any} validate Function.
 */
const register = (validate) => {
  validatorRegistry.add({ validate });
};

describe('contents/draft/validate/validator-reruns', () => {
  beforeAll(async () => {
    // The configuration is only loaded in a secure context
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

    await initTestConfig({
      i18n: { structure: 'multiple_folders', locales: ['en', 'fr'], default_locale: 'en' },
      collections: [{ name: 'posts', folder: 'content/posts', i18n: true, fields }],
    });
  });

  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    validatorRegistry.clear();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  /**
   * Validate a draft, then edit a field.
   * @param {any} draft Draft.
   * @param {string} keyPath Key path.
   * @param {any} value Value.
   */
  const edit = (draft, keyPath, value) => {
    draft.currentValues.en[keyPath] = value;
    revalidateField({
      draft,
      locale: 'en',
      keyPath,
      value,
      valueMap: draft.currentValues.en,
    });
  };

  /**
   * Require the title to differ from the tag.
   * @param {any} args Arguments.
   * @returns {any} Result.
   */
  const crossField = (args) =>
    args.locale === 'en' && args.data.title === args.data.tags?.[0]
      ? { tags: 'Same', '': 'Entry' }
      : undefined;

  test('clears an error on another field after a while', async () => {
    vi.useFakeTimers();

    const draft = createDraft({ en: { title: 'a', 'tags.0': 'a' } });
    const validate = vi.fn(crossField);

    register(validate);
    expect(await validateEntry({ draft })).toBe(false);
    expect(draft.validationMessages.en.tags).toEqual(['Same']);

    edit(draft, 'title', 'b');
    // Built-in validity is updated at once, keeping the validator messages
    edit(draft, 'tags.0', 'a');
    expect(draft.validities.en.tags.validatorMessages).toEqual(['Same']);
    expect(draft.validationMessages.en.tags).toEqual(['Same']);

    validate.mockClear();
    await vi.advanceTimersByTimeAsync(299);
    expect(validate).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    // Only one run for both locales
    expect(validate).toHaveBeenCalledTimes(2);
    expect(draft.validities.en.tags).toMatchObject({ valid: true });
    expect(draft.validities.en.tags.validatorMessages).toBeUndefined();
    expect(draft.validationMessages.en.tags).toEqual([]);
    expect(draft.validities.en._entry).toBeUndefined();

    // And it comes back
    edit(draft, 'title', 'a');
    await vi.advanceTimersByTimeAsync(300);
    expect(draft.validities.en.tags.valid).toBe(false);
    expect(draft.validationMessages.en.tags).toEqual(['Same']);
    expect(draft.validities.en._entry.validatorMessages).toEqual(['Entry']);
  });

  test('aborts the run in flight and discards its result', async () => {
    vi.useFakeTimers();

    const draft = createDraft();
    const runs = [];
    let slow = false;

    register(({ locale, signal }) => {
      if (locale !== 'en' || !slow) {
        return 'Initial';
      }

      return new Promise((resolve, reject) => {
        runs.push({ resolve, reject, signal });
      });
    });
    await validateEntry({ draft });

    slow = true;
    scheduleValidatorRerun(draft);
    await vi.advanceTimersByTimeAsync(300);
    scheduleValidatorRerun(draft);
    expect(runs[0].signal.aborted).toBe(true);
    runs[0].reject(new Error('Aborted'));
    await vi.advanceTimersByTimeAsync(0);
    expect(draft.validities.en._entry.validatorMessages).toEqual(['Initial']);
    expect(console.error).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(300);
    runs[1].resolve('Latest');
    await vi.advanceTimersByTimeAsync(0);
    expect(draft.validities.en._entry.validatorMessages).toEqual(['Latest']);
  });

  test('runs again if the values changed without an edit', async () => {
    vi.useFakeTimers();

    const draft = createDraft();
    let change = false;

    const validate = vi.fn(({ locale }) => {
      if (change && locale === 'en') {
        change = false;
        draft.currentLocales.fr = false;
      }
    });

    register(validate);
    await validateEntry({ draft });
    validate.mockClear();
    change = true;
    scheduleValidatorRerun(draft);
    await vi.advanceTimersByTimeAsync(300);
    await vi.advanceTimersByTimeAsync(300);

    expect(validate).toHaveBeenCalledTimes(3);
  });

  test('doesn’t run unless the last full validation ran validators', async () => {
    vi.useFakeTimers();

    const validate = vi.fn();
    const draft = createDraft();

    scheduleValidatorRerun(draft);
    await validateEntry({ draft });
    register(validate);
    scheduleValidatorRerun(draft);
    await vi.advanceTimersByTimeAsync(300);
    expect(validate).not.toHaveBeenCalled();
  });

  test('stops once a draft is saved as incomplete, and removes the errors', async () => {
    vi.useFakeTimers();

    const validate = vi.fn(() => 'No');
    const draft = createDraft();

    register(validate);
    await validateEntry({ draft });
    scheduleValidatorRerun(draft);
    await validateEntry({ draft, enforceRequired: false });
    expect(draft.validities.en._entry).toBeUndefined();
    validate.mockClear();
    scheduleValidatorRerun(draft);
    await vi.advanceTimersByTimeAsync(1000);
    expect(validate).not.toHaveBeenCalled();
  });

  test('can be turned on and off', () => {
    const draft = createDraft();

    enableValidatorReruns(draft);
    enableValidatorReruns(draft);
    stopValidatorReruns(draft);
    stopValidatorReruns(draft);
    expect(() => scheduleValidatorRerun(draft)).not.toThrow();
  });
});
