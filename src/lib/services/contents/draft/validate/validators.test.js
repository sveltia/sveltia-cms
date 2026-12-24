// @vitest-environment happy-dom
// @ts-nocheck
/* eslint-disable jsdoc/require-jsdoc, no-console */
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';

import { validatorRegistry } from '$lib/services/api/registries';
import { getCollection } from '$lib/services/contents/collection';
import { createValueMap } from '$lib/services/contents/draft/create/versioned-map.svelte';
import { validateDraft, validateEntry } from '$lib/services/contents/draft/validate';
import {
  registerCustomFieldInstance,
  resetCustomFieldValidation,
  triggerCustomFieldValidation,
} from '$lib/services/contents/draft/validate/custom-fields';
import { getMatchingValidators } from '$lib/services/contents/draft/validate/validators';
import { initTestConfig } from '$lib/test/config';

vi.mock('$lib/services/api/immutable', () => import('$lib/test/immutable'));

const fields = [
  { name: 'title', widget: 'string', required: false, i18n: true },
  { name: 'tags', widget: 'list', required: false, i18n: true },
  {
    name: 'speakers',
    widget: 'list',
    required: false,
    i18n: true,
    fields: [{ name: 'name', widget: 'string', required: false }],
  },
  { name: 'links', widget: 'list', required: false, i18n: true, field: { name: 'url' } },
  {
    name: 'blocks',
    widget: 'list',
    required: false,
    i18n: true,
    types: [{ name: 'text', widget: 'object', fields: [{ name: 'body', required: false }] }],
  },
  {
    name: 'colors',
    widget: 'select',
    multiple: true,
    required: false,
    i18n: true,
    options: ['red', 'blue'],
  },
  { name: 'meta', widget: 'keyvalue', required: false, i18n: true },
  { name: 'snippet', widget: 'code', required: false, i18n: true },
  {
    name: 'seo',
    widget: 'object',
    required: false,
    i18n: true,
    fields: [{ name: 'title', widget: 'string', required: false }],
  },
  {
    name: 'extra',
    widget: 'string',
    required: false,
    i18n: true,
    condition: { field: 'title', eq: 'show' },
  },
  { name: 'shared', widget: 'string', required: false, i18n: 'duplicate' },
  { name: 'local', widget: 'string', required: false },
  { name: 'updated', widget: 'datetime', required: false, i18n: true, auto_now: true },
  { name: 'layout', widget: 'hidden', required: false, i18n: true },
  { name: 'order', widget: 'number', required: false, i18n: true, auto_increment: true },
];

/**
 * Build a draft of the `posts` collection.
 * @param {object} [values] Values of each locale.
 * @param {object} [overrides] Other draft properties.
 * @returns {any} Draft.
 */
const createDraft = (values = {}, overrides = {}) => {
  const collection = getCollection('posts');
  const currentValues = { en: {}, fr: {}, de: {}, ...values };

  return {
    collectionName: 'posts',
    collection,
    fields: collection.fields,
    defaultLocale: 'en',
    isIndexFile: false,
    isNew: true,
    currentLocales: { en: true, fr: true, de: false },
    currentValues,
    extraValues: { en: {}, fr: {}, de: {} },
    originalSlugs: {},
    currentSlugs: {},
    slugEditor: {},
    files: {},
    validities: {},
    validationMessages: {},
    ...overrides,
  };
};

/**
 * Register a validator.
 * @param {any} validate Function.
 * @param {object} [options] Options.
 */
const register = (validate, options = {}) => {
  validatorRegistry.add({ ...options, validate });
};

describe('contents/draft/validate/validators', () => {
  beforeAll(async () => {
    // The configuration is only loaded in a secure context
    Object.defineProperty(window, 'isSecureContext', { value: true, configurable: true });

    await initTestConfig({
      i18n: { structure: 'multiple_folders', locales: ['en', 'fr', 'de'], default_locale: 'en' },
      collections: [{ name: 'posts', folder: 'content/posts', i18n: true, fields }],
    });
  });

  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    validatorRegistry.clear();
    vi.restoreAllMocks();
  });

  describe('getMatchingValidators()', () => {
    test('picks the validators for the collection and file, in order', () => {
      register('a');
      register('b', { collection: 'posts' });
      register('c', { collection: 'pages' });
      register('d', { collection: 'posts', file: 'about' });

      const get = (args) => getMatchingValidators(args).map(({ validate }) => validate);

      expect(get({ collectionName: 'posts' })).toEqual(['a', 'b']);
      expect(get({ collectionName: 'posts', fileName: 'about' })).toEqual(['a', 'b', 'd']);
    });
  });

  describe('arguments', () => {
    test('gives each enabled locale the content of all of them', async () => {
      const validate = vi.fn();

      register(validate);
      await validateDraft({
        draft: createDraft(
          {
            en: { title: 'A', 'speakers.0.name': 'x', extra: 'hidden' },
            fr: { title: 'show', extra: 'shown' },
            de: { title: 'off' },
          },
          { isNew: false, originalEntry: { slug: 'hello' } },
        ),
      });

      expect(validate).toHaveBeenCalledTimes(2);
      expect(validate.mock.calls[0][0]).toEqual({
        data: { title: 'A', speakers: [{ name: 'x' }] },
        locale: 'en',
        defaultLocale: 'en',
        i18n: { fr: { data: { title: 'show', extra: 'shown' } } },
        slug: 'hello',
        isNew: false,
        collection: 'posts',
        file: undefined,
        signal: expect.any(AbortSignal),
      });
      expect(validate.mock.calls[1][0].locale).toBe('fr');
    });

    test('gives a new entry an empty slug', async () => {
      const validate = vi.fn();

      register(validate);
      await validateDraft({ draft: createDraft() });

      expect(validate.mock.calls[0][0]).toMatchObject({ slug: '', isNew: true });
    });

    test('gives copies that can be changed freely', async () => {
      const meta = { speakers: [], 'speakers.0.name': 'x', colors: [] };
      const draft = createDraft({ en: meta });
      const before = structuredClone(draft.currentValues);
      const seen = [];

      register(({ data }) => {
        data.speakers.push({ name: 'y' });
        data.speakers[0].name = 'changed';
      });
      register(({ data, locale }) => {
        if (locale === 'en') {
          seen.push(data.speakers);
        }
      });
      await validateDraft({ draft });

      expect(draft.currentValues).toEqual(before);
      expect(seen).toEqual([[{ name: 'x' }]]);
    });
  });

  describe('results', () => {
    test('accepts the valid results', async () => {
      [undefined, null, true, '', {}, { title: '', tags: [] }, 42].forEach((result) => {
        register(() => result);
      });

      const { valid, validities } = await validateDraft({ draft: createDraft() });

      expect(valid).toBe(true);
      expect(validities.en._entry).toBeUndefined();
      expect(console.warn).toHaveBeenCalled();
    });

    test('reports whole-entry errors in registration order', async () => {
      register(async () => 'First');
      register(() => false);
      register(() => ({ '': ['Third', '', 1] }));

      const { valid, validities } = await validateDraft({ draft: createDraft() });

      expect(valid).toBe(false);
      expect(validities.en._entry).toMatchObject({
        valid: false,
        validatorMessages: ['First', 'validation.invalid_value', 'Third'],
      });
      expect(validities.de?._entry).toBeUndefined();
    });

    test('turns a thrown error into a whole-entry error', async () => {
      register(() => {
        throw new Error('Boom');
      });
      register(() => Promise.reject(new Error('')));
      // eslint-disable-next-line prefer-promise-reject-errors
      register(() => Promise.reject('nope'));

      const { validities } = await validateDraft({ draft: createDraft() });

      expect(validities.en._entry.validatorMessages).toEqual([
        'Boom',
        'validation.unexpected_error',
        'validation.unexpected_error',
      ]);
      expect(console.error).toHaveBeenCalled();
    });

    test('puts field errors where the editor shows them', async () => {
      register(({ locale }) =>
        locale === 'en'
          ? {
              title: 'Title error',
              'tags.0': 'Tag error',
              'tags.1': 'Tag error 2',
              'speakers.0': 'Speaker error',
              'speakers.0.name': 'Name error',
              'links.0': 'Link error',
              'blocks.0': 'Block error',
              'colors.0': 'Color error',
              'meta.color': 'Meta error',
              'snippet.code': 'Code error',
              'seo.title': 'SEO error',
            }
          : undefined,
      );

      const draft = createDraft({
        en: { 'tags.0': 'a', 'speakers.0.name': 'x', 'blocks.0.type': 'text', 'links.0': 'u' },
      });

      const { validities, validationMessages, valid } = await validateDraft({ draft });
      const invalid = Object.keys(validities.en).filter((key) => !validities.en[key].valid);

      expect(valid).toBe(false);
      expect(invalid.sort()).toEqual(
        [
          'blocks',
          'colors',
          'links.0',
          'meta',
          'seo.title',
          'snippet',
          'speakers',
          'speakers.0.name',
          'tags',
          'title',
        ].sort(),
      );
      expect(validationMessages.en.tags).toEqual(['Tag error', 'Tag error 2']);
      expect(validationMessages.en.speakers).toEqual(['Speaker error']);
      expect(validationMessages.en['seo.title']).toEqual(['SEO error']);
    });

    test('turns errors on Hidden fields into whole-entry errors', async () => {
      register(({ locale }) => (locale === 'en' ? { layout: 'Unknown' } : undefined));

      const { validities } = await validateDraft({ draft: createDraft() });

      expect(validities.en._entry.validatorMessages).toEqual(['layout: Unknown']);
      expect(validities.en.layout?.valid).not.toBe(false);
      expect(console.warn).not.toHaveBeenCalled();
    });

    test('calls a validator as a method', async () => {
      validatorRegistry.add({
        message: 'From this',
        validate() {
          return this.message;
        },
      });

      const { validities } = await validateDraft({ draft: createDraft() });

      expect(validities.en._entry.validatorMessages).toEqual(['From this']);
    });

    test('keeps errors on unknown key paths as whole-entry errors', async () => {
      register(({ locale }) =>
        locale === 'en'
          ? { nope: 'A', 'speakers.*.name': 'B', constructor: 'C', 'title.0': 'D' }
          : undefined,
      );

      const { validities } = await validateDraft({ draft: createDraft() });

      expect(validities.en._entry.validatorMessages).toEqual([
        'nope: A',
        'speakers.*.name: B',
        'constructor: C',
        'title.0: D',
      ]);
      expect(console.warn).toHaveBeenCalledTimes(4);
    });

    test('ignores errors on fields that aren’t validated', async () => {
      register(() => ({
        extra: 'hidden by condition',
        shared: 'duplicate',
        local: 'not translatable',
        updated: 'auto',
        order: 'auto',
      }));

      const { validities } = await validateDraft({ draft: createDraft() });

      // `shared` and `local` can be edited in the default locale
      expect(Object.keys(validities.en).filter((key) => !validities.en[key].valid)).toEqual([
        'shared',
        'local',
      ]);
      expect(validities.fr._entry).toBeUndefined();
      expect(validities.fr.shared).toBeUndefined();
      expect(validities.fr.local).toBeUndefined();
    });

    test('runs even if the built-in rules fail, and appends the messages', async () => {
      register(({ locale }) => (locale === 'en' ? { tags: 'Custom' } : undefined));

      const draft = createDraft({ en: { 'tags.0': 'a' } });
      const collection = getCollection('posts');
      const tags = collection.fields.find(({ name }) => name === 'tags');

      tags.min = 2;

      try {
        const { validationMessages } = await validateDraft({ draft });

        expect(validationMessages.en.tags).toEqual(['validation.range_underflow.add', 'Custom']);
      } finally {
        delete tags.min;
      }
    });

    test('doesn’t run for an incomplete draft save', async () => {
      const validate = vi.fn(() => 'No');

      register(validate);

      const { valid } = await validateDraft({ draft: createDraft(), enforceRequired: false });

      expect(valid).toBe(true);
      expect(validate).not.toHaveBeenCalled();
    });
  });

  describe('values changing mid-run', () => {
    test('runs again with the latest values', async () => {
      const draft = createDraft();

      draft.currentValues.en = createValueMap({ title: 'a' });

      const signals = [];

      const validate = vi.fn(({ data, locale, signal }) => {
        if (locale === 'en') {
          signals.push(signal);

          if (data.title === 'a') {
            draft.currentValues.en.title = 'b';
          }

          return data.title;
        }

        return undefined;
      });

      register(validate);

      const { validities } = await validateDraft({ draft });

      expect(validities.en._entry.validatorMessages).toEqual(['b']);
      expect(signals.map((signal) => signal.aborted)).toEqual([true, false]);
    });

    test('runs again for a plain object that changed', async () => {
      const draft = createDraft({ en: { title: 'a' } });

      const validate = vi.fn(({ data, locale }) => {
        if (locale === 'en' && data.title === 'a') {
          draft.currentValues.en.title = 'b';
        }
      });

      register(validate);
      await validateDraft({ draft });

      expect(validate.mock.calls.filter(([{ locale }]) => locale === 'en')).toHaveLength(2);
    });

    test('keeps running until the values hold still', async () => {
      const draft = createDraft();
      let count = 0;

      register(({ data, locale }) => {
        if (locale !== 'en') {
          return undefined;
        }

        count += 1;

        if (count < 8) {
          draft.currentValues.en.title = `${count}`;
        }

        return data.title === '7' ? 'Bad' : undefined;
      });

      expect((await validateDraft({ draft })).valid).toBe(false);
      expect(count).toBe(8);
    });

    test('waits for the custom fields changed meanwhile', async () => {
      const { promise, resolve } = Promise.withResolvers();
      const instance = { isValid: () => promise };
      const args = { locale: 'en', keyPath: 'title' };
      const done = vi.fn();

      registerCustomFieldInstance({ ...args, instance });
      register(({ locale }) => {
        if (locale === 'en') {
          triggerCustomFieldValidation({ ...args, value: 'x', fieldConfig: { name: 'title' } });
        }
      });

      const validation = validateDraft({ draft: createDraft() }).then(done);

      await new Promise((_resolve) => {
        setTimeout(_resolve, 20);
      });
      expect(done).not.toHaveBeenCalled();
      resolve(false);
      await validation;
      expect(done).toHaveBeenCalled();
      resetCustomFieldValidation();
    });
  });

  describe('locale disabled mid-run', () => {
    test('leaves no error for it', async () => {
      const draft = createDraft();
      let first = true;

      register(({ locale }) => {
        if (locale === 'en' && first) {
          first = false;
          draft.currentLocales.fr = false;
        }

        return 'No';
      });

      const { validities } = await validateDraft({ draft });

      expect(validities.fr._entry).toBeUndefined();
      expect(validities.en._entry).toBeDefined();
    });
  });

  describe('overlapping validations', () => {
    test('keeps the results of the one started last', async () => {
      const { promise, resolve } = Promise.withResolvers();
      const draft = createDraft();

      register(() => promise);

      const first = validateEntry({ draft });

      expect(await validateEntry({ draft, enforceRequired: false })).toBe(true);
      resolve('No');
      expect(await first).toBe(false);
      expect(draft.validities.en._entry).toBeUndefined();
    });
  });
});
