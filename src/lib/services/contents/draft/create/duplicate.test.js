import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createDuplicateDraftState,
  duplicateDraft,
  propagateDuplicatedValues,
  resetUniqueValues,
} from './duplicate.js';

// Mock dependencies
vi.mock('$lib/services/contents/draft/create/proxy.svelte', async (importOriginal) => ({
  ...(await importOriginal()),
  createProxy: vi.fn(({ target }) => target),
}));

vi.mock('$lib/services/contents/editor', () => ({
  showDuplicateToast: { current: undefined },
}));

vi.mock('$lib/services/contents/entry/fields', async (importOriginal) => ({
  getDraftFieldArgs: /** @type {typeof import('$lib/services/contents/entry/fields')} */ (
    await importOriginal()
  ).getDraftFieldArgs,
  getField: vi.fn(),
}));

vi.mock('$lib/services/contents/fields/compute/helpers', () => ({
  hasUuidTag: vi.fn((template) => template.includes('{{uuid')),
}));

vi.mock('$lib/services/contents/fields/hidden/defaults', () => ({
  getDefaultValueMap: vi.fn(),
}));

vi.mock('$lib/services/contents/fields/uuid/helpers', () => ({
  getInitialValue: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/create', () => ({
  getSlugEditorProp: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/create/duplicate-assets', () => ({
  copyEntryRelativeAssets: vi.fn(async () => ({})),
}));

vi.mock('$lib/services/contents/collection/entries/reorder/config', () => ({
  getOrderFieldKey: vi.fn(),
}));

vi.mock('$lib/services/contents/collection/nested', () => ({
  getSharedEntryFileName: vi.fn(() => undefined),
}));

describe('contents/draft/create/duplicate', () => {
  /** @type {any} */
  let mockEntryDraft;
  /** @type {any} */
  let entryDraft;
  /** @type {any} */
  let mockShowDuplicateToast;
  /** @type {any} */
  let mockGetField;
  /** @type {any} */
  let mockGetHiddenFieldDefaultValueMap;
  /** @type {any} */
  let mockGetInitialUuidValue;
  /** @type {any} */
  let mockGetSlugEditorProp;

  beforeEach(async () => {
    vi.clearAllMocks();

    // Import mocked modules
    const { showDuplicateToast } = await import('$lib/services/contents/editor');
    const { getField } = await import('$lib/services/contents/entry/fields');
    const { getDefaultValueMap } = await import('$lib/services/contents/fields/hidden/defaults');
    const { getInitialValue } = await import('$lib/services/contents/fields/uuid/helpers.js');
    const { getSlugEditorProp } = await import('$lib/services/contents/draft/create');

    const { copyEntryRelativeAssets } =
      await import('$lib/services/contents/draft/create/duplicate-assets');

    vi.mocked(copyEntryRelativeAssets).mockImplementation(async () => ({}));

    mockShowDuplicateToast = showDuplicateToast;
    showDuplicateToast.current = false;
    mockGetField = getField;
    mockGetHiddenFieldDefaultValueMap = getDefaultValueMap;
    mockGetInitialUuidValue = getInitialValue;
    mockGetSlugEditorProp = getSlugEditorProp;
    mockGetSlugEditorProp.mockReturnValue({ en: true, ja: 'readonly' });

    // Setup default mock entry draft
    mockEntryDraft = {
      collectionName: 'posts',
      fileName: undefined,
      collection: {
        _type: 'entry',
        _i18n: {
          defaultLocale: 'en',
          canonicalSlug: { key: 'translationKey' },
        },
      },
      collectionFile: undefined,
      extraValues: { en: {}, ja: {} },
      currentValues: {
        en: {
          title: 'Test Post',
          slug: 'test-post',
          translationKey: 'abc123',
        },
        ja: {
          title: 'テスト記事',
          slug: 'test-post',
          translationKey: 'abc123',
        },
      },
      validities: {
        en: { title: { valid: true } },
        ja: { title: { valid: true } },
      },
      isIndexFile: false,
      isNew: false,
      slugEditor: { en: false, ja: false },
      originalEntry: { id: 'existing-id' },
      originalSlugs: { en: 'test-post', ja: 'test-post' },
      currentSlugs: { en: 'test-post', ja: 'test-post' },
    };

    entryDraft = { current: mockEntryDraft };
  });

  describe('duplicateDraft', () => {
    it('copies the original’s own assets into the duplicate', async () => {
      const { copyEntryRelativeAssets } =
        await import('$lib/services/contents/draft/create/duplicate-assets');

      const file = new File(['image'], 'photo.jpg', { type: 'image/jpeg' });
      const folder = /** @type {any} */ ({ collectionName: 'posts', entryRelative: true });

      mockEntryDraft.files = { 'blob:existing': { file, folder, replace: false } };

      vi.mocked(copyEntryRelativeAssets).mockImplementation(async ({ currentValues }) => {
        // The values are updated in place, the same as the real implementation does
        currentValues.en.image = 'blob:copy';

        return { 'blob:copy': { file, folder, replace: false } };
      });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(copyEntryRelativeAssets).toHaveBeenCalledWith({
        draft: mockEntryDraft,
        currentValues: expect.objectContaining({ en: expect.any(Object) }),
      });
      // The pending uploads of the original are carried over along with the copies
      expect(Object.keys(newDraft.files)).toEqual(['blob:existing', 'blob:copy']);
      expect(newDraft.currentValues.en.image).toBe('blob:copy');
      // The original draft’s values are untouched
      expect(mockEntryDraft.currentValues.en.image).toBeUndefined();
    });

    it('starts the duplicate’s original values and locales from its own', async () => {
      const { copyEntryRelativeAssets } =
        await import('$lib/services/contents/draft/create/duplicate-assets');

      vi.mocked(copyEntryRelativeAssets).mockImplementation(async ({ currentValues }) => {
        currentValues.en.image = 'blob:copy';

        return {};
      });

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) =>
        keyPath === 'id' ? { widget: 'uuid' } : undefined,
      );
      mockGetInitialUuidValue.mockReturnValue('new-uuid');
      mockEntryDraft.currentValues.en.id = 'old-uuid';
      mockEntryDraft.currentValues.en['aliases.0'] = '/posts/old-post';
      mockEntryDraft.currentValues.en.image = 'photo.jpg';
      mockEntryDraft.originalValues = structuredClone(mockEntryDraft.currentValues);
      mockEntryDraft.originalLocales = { en: true, ja: false };
      mockEntryDraft.currentLocales = { en: true, ja: true };

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      // A revert brings back the duplicate’s own values, not the original’s
      expect(newDraft.originalValues).toEqual(newDraft.currentValues);
      expect(newDraft.originalValues.en).toEqual(
        expect.objectContaining({ id: 'new-uuid', image: 'blob:copy' }),
      );
      expect(newDraft.originalValues.en['aliases.0']).toBeUndefined();
      // Detached from the values being edited
      expect(newDraft.originalValues.en).not.toBe(newDraft.currentValues.en);
      expect(newDraft.originalLocales).toEqual({ en: true, ja: true });
      expect(newDraft.currentLocales).toEqual({ en: true, ja: true });
      expect(newDraft.originalLocales).not.toBe(newDraft.currentLocales);
      // The draft is new, so it can be saved as is
      expect(newDraft.isNew).toBe(true);
    });

    it('gives up if the editor moves on while the assets are being copied', async () => {
      const { copyEntryRelativeAssets } =
        await import('$lib/services/contents/draft/create/duplicate-assets');

      vi.mocked(copyEntryRelativeAssets).mockImplementation(async () => {
        // The editor is closed meanwhile
        entryDraft.current = undefined;

        return {};
      });

      await expect(duplicateDraft(entryDraft)).resolves.toBeUndefined();
      expect(entryDraft.current).toBeUndefined();
      expect(mockShowDuplicateToast.current).toBe(false);
    });

    it('files the copy alongside the original, not inside it', async () => {
      const { getSharedEntryFileName } = await import('$lib/services/contents/collection/nested');

      // Every entry owns a folder, so `currentPath` is the original entry’s own folder
      vi.mocked(getSharedEntryFileName).mockReturnValue('_index');
      mockEntryDraft.originalPath = 'company/about';
      mockEntryDraft.currentPath = 'company/about';

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentPath).toBe('company');
      expect(setCallArg.originalPath).toBe('company');
    });

    it('files a copy of a top-level entry in the collection root', async () => {
      const { getSharedEntryFileName } = await import('$lib/services/contents/collection/nested');

      vi.mocked(getSharedEntryFileName).mockReturnValue('_index');
      mockEntryDraft.originalPath = 'about';
      mockEntryDraft.currentPath = 'about';

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentPath).toBe('');
    });

    it.each([
      ['2077/hello', ''],
      ['docs/2077/hello', 'docs'],
      // Moved out of the template’s folders
      ['2077/docs/hello', '2077/docs'],
      ['', ''],
    ])('starts a copy of “%s” from “%s” with a `path` template', async (path, expected) => {
      const { getSharedEntryFileName } = await import('$lib/services/contents/collection/nested');

      vi.mocked(getSharedEntryFileName).mockReturnValue('index');
      mockEntryDraft.collection._file = { subPath: '{{year}}/{{slug}}/index' };
      mockEntryDraft.originalPath = path;
      mockEntryDraft.currentPath = path;

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentPath).toBe(expected);
      expect(newDraft.originalPath).toBe(expected);
      // The folder is exact, so the `path` option mustn’t drop any of it
      expect(newDraft.pathPicked).toBe(true);
    });

    it('keeps the folder when entries are files rather than folders', async () => {
      const { getSharedEntryFileName } = await import('$lib/services/contents/collection/nested');

      // Without a shared file name the entry doesn’t own its folder, so the copy stays beside it
      vi.mocked(getSharedEntryFileName).mockReturnValue(undefined);
      mockEntryDraft.originalPath = 'products';
      mockEntryDraft.currentPath = 'products';

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentPath).toBe('products');
    });

    it('leaves the path unset for a collection without the path editor', async () => {
      const { getSharedEntryFileName } = await import('$lib/services/contents/collection/nested');

      vi.mocked(getSharedEntryFileName).mockReturnValue(undefined);

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentPath).toBeUndefined();
      expect(setCallArg.originalPath).toBeUndefined();
    });

    it('doesn’t take the default template, if the collection has one', async () => {
      await duplicateDraft(entryDraft);
      expect(entryDraft.current.templateId).toBeUndefined();

      entryDraft.current = {
        ...mockEntryDraft,
        collection: { ...mockEntryDraft.collection, default_template: 'review' },
      };
      await duplicateDraft(entryDraft);
      expect(entryDraft.current.templateId).toBe('');
    });

    it('should remove canonical slug from all locales', async () => {
      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.en.translationKey).toBeUndefined();
      expect(setCallArg.currentValues.ja.translationKey).toBeUndefined();
    });

    it('should remove aliases from all locales', async () => {
      mockEntryDraft.currentValues.en['aliases.0'] = '/posts/old-post';
      mockEntryDraft.currentValues.ja.aliases = '/posts/old-post';

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.en['aliases.0']).toBeUndefined();
      expect(setCallArg.currentValues.ja.aliases).toBeUndefined();
    });

    it('should remove aliases stored under the `aliases_field` property name', async () => {
      mockEntryDraft.collection.aliases_field = 'redirect_from';
      mockEntryDraft.currentValues.en['redirect_from.0'] = '/posts/old-post';
      mockEntryDraft.currentValues.ja['redirect_from.0'] = '/posts/old-post';

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.en['redirect_from.0']).toBeUndefined();
      expect(setCallArg.currentValues.ja['redirect_from.0']).toBeUndefined();
    });

    it('should drop the manual sort order field from all locales when reorder is enabled', async () => {
      const { getOrderFieldKey } =
        await import('$lib/services/contents/collection/entries/reorder/config');

      vi.mocked(getOrderFieldKey).mockReturnValue('order');

      mockEntryDraft.currentValues.en.order = 5;
      mockEntryDraft.currentValues.ja.order = 5;

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.en.order).toBeUndefined();
      expect(setCallArg.currentValues.ja.order).toBeUndefined();
    });

    it('should drop a custom-keyed sort order field when reorder uses a custom key', async () => {
      const { getOrderFieldKey } =
        await import('$lib/services/contents/collection/entries/reorder/config');

      vi.mocked(getOrderFieldKey).mockReturnValue('weight');

      mockEntryDraft.currentValues.en.weight = 7;
      mockEntryDraft.currentValues.ja.weight = 7;

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.en.weight).toBeUndefined();
      expect(setCallArg.currentValues.ja.weight).toBeUndefined();
    });

    it('should not touch any field when reorder is disabled', async () => {
      const { getOrderFieldKey } =
        await import('$lib/services/contents/collection/entries/reorder/config');

      vi.mocked(getOrderFieldKey).mockReturnValue(undefined);

      mockEntryDraft.currentValues.en.order = 5;

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.en.order).toBe(5);
    });

    it('should reset uuid field values', async () => {
      mockEntryDraft.currentValues.en.uuid = 'old-uuid-value';
      mockEntryDraft.currentValues.ja.uuid = 'old-uuid-value';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'uuid') {
          return { widget: 'uuid', i18n: true };
        }

        return undefined;
      });

      mockGetInitialUuidValue.mockReturnValue('new-uuid-value');

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.en.uuid).toBe('new-uuid-value');
      expect(setCallArg.currentValues.ja.uuid).toBe('new-uuid-value');
    });

    it('should not reset uuid field for non-default locale when i18n is false', async () => {
      mockEntryDraft.currentValues.en.uuid = 'old-uuid-value';
      mockEntryDraft.currentValues.ja.uuid = 'old-uuid-value-ja';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'uuid') {
          return { widget: 'uuid', i18n: false };
        }

        return undefined;
      });

      mockGetInitialUuidValue.mockReturnValue('new-uuid-value');

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.en.uuid).toBe('new-uuid-value');
      expect(setCallArg.currentValues.ja.uuid).toBe('old-uuid-value-ja');
    });

    it('should give a duplicated uuid field the default locale’s new value', async () => {
      mockEntryDraft.currentValues.en.uuid = 'old-uuid-value';
      mockEntryDraft.currentValues.ja.uuid = 'old-uuid-value';

      const uuidField = { widget: 'uuid', i18n: 'duplicate' };

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'uuid') {
          return uuidField;
        }

        return undefined;
      });

      mockGetInitialUuidValue.mockReturnValueOnce('new-uuid-en').mockReturnValue('another-uuid');

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.en.uuid).toBe('new-uuid-en');
      expect(newDraft.currentValues.ja.uuid).toBe('new-uuid-en');
    });

    it('should give a uuid field in a duplicated list the default locale’s new value', async () => {
      // The default locale comes after the other one, so its new value isn’t there yet when the
      // other locale is reset
      mockEntryDraft.currentValues = {
        ja: { 'items.0.id': 'old-uuid-value', 'items.0.name': 'First' },
        en: { 'items.0.id': 'old-uuid-value', 'items.0.name': 'First' },
      };

      const uuidField = { widget: 'uuid' };

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'items') {
          return { widget: 'list', i18n: 'duplicate', fields: [] };
        }

        if (keyPath === 'items.0.id') {
          return uuidField;
        }

        return keyPath === 'items.0.name' ? { widget: 'string' } : undefined;
      });

      mockGetInitialUuidValue.mockReturnValueOnce('new-uuid-en').mockReturnValue('another-uuid');

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.en['items.0.id']).toBe('new-uuid-en');
      expect(newDraft.currentValues.ja['items.0.id']).toBe('new-uuid-en');
    });

    it('should give a uuid field in a list item missing from the default locale a new value', async () => {
      mockEntryDraft.currentValues = {
        en: { 'items.0.id': 'old-uuid-0', 'items.0.name': 'First' },
        ja: {
          'items.0.id': 'old-uuid-0',
          'items.0.name': 'First',
          'items.1.id': 'old-uuid-1',
          'items.1.name': 'Second',
        },
      };

      const uuidField = { widget: 'uuid' };

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'items') {
          return { widget: 'list', i18n: 'duplicate', fields: [] };
        }

        if (/^items\.\d+\.id$/.test(keyPath)) {
          return uuidField;
        }

        return /^items\.\d+\.name$/.test(keyPath) ? { widget: 'string' } : undefined;
      });

      mockGetInitialUuidValue.mockReturnValueOnce('new-uuid-en').mockReturnValue('new-uuid-ja');

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.en['items.0.id']).toBe('new-uuid-en');
      expect(newDraft.currentValues.ja['items.0.id']).toBe('new-uuid-en');
      expect(newDraft.currentValues.ja['items.1.id']).toBe('new-uuid-ja');
    });

    it('should clear a translatable compute field holding a UUID in every locale', async () => {
      mockEntryDraft.currentValues.en.id = 'post-de305d54-75b4-431b-adb2-eb6b9e546014';
      mockEntryDraft.currentValues.ja.id = 'post-de305d54-75b4-431b-adb2-eb6b9e546014';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'id') {
          return { widget: 'compute', value: 'post-{{uuid}}', i18n: true };
        }

        return undefined;
      });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      // The field is resolved again, with a new UUID, once the draft is in place
      expect(newDraft.currentValues.en.id).toBe('');
      expect(newDraft.currentValues.ja.id).toBe('');
    });

    it('should clear a duplicated compute field holding a UUID only in the default locale', async () => {
      mockEntryDraft.currentValues.en.id = 'post-de305d54-75b4-431b-adb2-eb6b9e546014';
      mockEntryDraft.currentValues.ja.id = 'post-de305d54-75b4-431b-adb2-eb6b9e546014';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'id') {
          return { widget: 'compute', value: 'post-{{uuid}}', i18n: 'duplicate' };
        }

        return undefined;
      });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      // The default locale’s new value is copied to the other locales once it’s resolved
      expect(newDraft.currentValues.en.id).toBe('');
      expect(newDraft.currentValues.ja.id).toBe('post-de305d54-75b4-431b-adb2-eb6b9e546014');
    });

    it('should not clear a compute field holding a UUID for non-default locale when i18n is false', async () => {
      mockEntryDraft.currentValues.en.id = 'post-de305d54-75b4-431b-adb2-eb6b9e546014';
      mockEntryDraft.currentValues.ja.id = 'post-de305d54-75b4-431b-adb2-eb6b9e546014';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'id') {
          return { widget: 'compute', value: 'post-{{uuid}}' };
        }

        return undefined;
      });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.en.id).toBe('');
      expect(newDraft.currentValues.ja.id).toBe('post-de305d54-75b4-431b-adb2-eb6b9e546014');
    });

    it('should keep a compute field holding no UUID', async () => {
      mockEntryDraft.currentValues.en.id = 'post-test-post';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'id') {
          return { widget: 'compute', value: 'post-{{fields.slug}}' };
        }

        return undefined;
      });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.en.id).toBe('post-test-post');
    });

    it('should reset hidden field values', async () => {
      mockEntryDraft.currentValues.en.hiddenField = 'old-value';
      mockEntryDraft.currentValues.ja.hiddenField = 'old-value';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'hiddenField') {
          return { widget: 'hidden', default: 'new-default-value', i18n: true };
        }

        return undefined;
      });

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ hiddenField: 'new-default-value' });

      await duplicateDraft(entryDraft);

      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledWith({
        fieldConfig: { widget: 'hidden', default: 'new-default-value', i18n: true },
        keyPath: 'hiddenField',
        locale: 'en',
        defaultLocale: 'en',
      });

      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledWith({
        fieldConfig: { widget: 'hidden', default: 'new-default-value', i18n: true },
        keyPath: 'hiddenField',
        locale: 'ja',
        defaultLocale: 'en',
      });
    });

    it('should reset a hidden field whose list value is flattened', async () => {
      const fieldConfig = { widget: 'hidden', default: ['default1', 'default2'], i18n: true };

      mockEntryDraft.currentValues.en['tags.0'] = 'tag1';
      mockEntryDraft.currentValues.en['tags.1'] = 'tag2';

      // Like the real `getField()`, only the field’s own key path resolves to it
      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) =>
        keyPath === 'tags' ? fieldConfig : undefined,
      );

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({
        tags: ['default1', 'default2'],
      });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.en['tags.0']).toBeUndefined();
      expect(newDraft.currentValues.en['tags.1']).toBeUndefined();
      expect(newDraft.currentValues.en.tags).toEqual(['default1', 'default2']);
      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledOnce();
      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledWith({
        fieldConfig,
        keyPath: 'tags',
        locale: 'en',
        defaultLocale: 'en',
      });
    });

    it('should reset a hidden field whose object value is flattened in a list item', async () => {
      const fieldConfig = { widget: 'hidden', default: 'new', i18n: true };

      mockEntryDraft.currentValues.en['items.0.name'] = 'First';
      mockEntryDraft.currentValues.en['items.0.meta.id'] = 1;
      mockEntryDraft.currentValues.en['items.0.meta.kind'] = 'a';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'items' || keyPath === 'items.0') {
          return { widget: 'list', fields: [] };
        }

        if (keyPath === 'items.0.meta') {
          return fieldConfig;
        }

        return keyPath === 'items.0.name' ? { widget: 'string' } : undefined;
      });

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ 'items.0.meta': 'new' });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.en['items.0.name']).toBe('First');
      expect(newDraft.currentValues.en['items.0.meta.id']).toBeUndefined();
      expect(newDraft.currentValues.en['items.0.meta.kind']).toBeUndefined();
      expect(newDraft.currentValues.en['items.0.meta']).toBe('new');
      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledOnce();
    });

    it('should give a duplicated hidden field the default locale’s new value', async () => {
      mockEntryDraft.currentValues.en.hiddenField = 'old-value';
      mockEntryDraft.currentValues.ja.hiddenField = 'old-value';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'hiddenField') {
          return { widget: 'hidden', default: '{{uuid}}', i18n: 'duplicate' };
        }

        return undefined;
      });

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ hiddenField: 'new-value-en' });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledOnce();
      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledWith({
        fieldConfig: { widget: 'hidden', default: '{{uuid}}', i18n: 'duplicate' },
        keyPath: 'hiddenField',
        locale: 'en',
        defaultLocale: 'en',
      });
      expect(newDraft.currentValues.en.hiddenField).toBe('new-value-en');
      expect(newDraft.currentValues.ja.hiddenField).toBe('new-value-en');
    });

    it('should renew duplicated values in another locale if the default locale has none', async () => {
      // An entry that only exists in other locales, e.g. with the `multiple_folders` structure
      mockEntryDraft.currentValues = {
        ja: { hiddenField: 'old-value', id: 'old-uuid' },
        fr: { hiddenField: 'old-value', id: 'old-uuid' },
      };

      const hiddenField = { widget: 'hidden', default: '{{uuid}}', i18n: 'duplicate' };
      const uuidField = { widget: 'uuid', i18n: 'duplicate' };

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) =>
        keyPath === 'hiddenField' ? hiddenField : keyPath === 'id' ? uuidField : undefined,
      );

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ hiddenField: 'new-value' });
      mockGetInitialUuidValue.mockReturnValue('new-uuid');

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      // The first locale stands in for the default locale, with the real default locale still
      // given for the localized default value
      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledOnce();
      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledWith({
        fieldConfig: hiddenField,
        keyPath: 'hiddenField',
        locale: 'ja',
        defaultLocale: 'en',
      });
      expect(mockGetInitialUuidValue).toHaveBeenCalledOnce();
      expect(newDraft.currentValues).toEqual({
        ja: { hiddenField: 'new-value', id: 'new-uuid' },
        fr: { hiddenField: 'new-value', id: 'new-uuid' },
      });
    });

    it('should copy a duplicated hidden field’s list value without sharing it', async () => {
      // The default locale comes after the other one, so its new value isn’t there yet when the
      // other locale is reset
      mockEntryDraft.currentValues = {
        ja: { 'tags.0': 'old1', 'tags.1': 'old2' },
        en: { 'tags.0': 'old1', 'tags.1': 'old2' },
      };

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) =>
        keyPath === 'tags'
          ? { widget: 'hidden', default: ['a', 'b'], i18n: 'duplicate' }
          : undefined,
      );

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ tags: ['a', 'b'] });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.ja).toEqual({ tags: ['a', 'b'] });
      expect(newDraft.currentValues.ja.tags).not.toBe(newDraft.currentValues.en.tags);
    });

    it('should give a hidden field in a duplicated list the default locale’s new value', async () => {
      mockEntryDraft.currentValues.en['items.0.name'] = 'First';
      mockEntryDraft.currentValues.en['items.0.secret'] = 'old-value';
      mockEntryDraft.currentValues.ja['items.0.name'] = 'First';
      mockEntryDraft.currentValues.ja['items.0.secret'] = 'old-value';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'items') {
          return { widget: 'list', i18n: 'duplicate', fields: [] };
        }

        if (keyPath === 'items.0.secret') {
          return { widget: 'hidden', default: '{{uuid}}' };
        }

        return keyPath === 'items.0.name' ? { widget: 'string' } : undefined;
      });

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ 'items.0.secret': 'new-value-en' });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.en['items.0.secret']).toBe('new-value-en');
      expect(newDraft.currentValues.ja['items.0.secret']).toBe('new-value-en');
    });

    it('should keep the value of a hidden field without a default value', async () => {
      mockEntryDraft.currentValues = {
        en: { 'items.0.template': 'hero', 'tags.0': 'a', 'tags.1': 'b', lang: 'en' },
        // The second item only exists in this locale
        ja: { 'items.0.template': 'old', 'items.1.template': 'card', 'tags.0': 'c', lang: 'ja' },
      };

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'items') {
          return { widget: 'list', i18n: 'duplicate', fields: [] };
        }

        if (/^items\.\d+\.template$/.test(keyPath)) {
          return { widget: 'hidden' };
        }

        if (keyPath === 'tags') {
          return { widget: 'hidden', i18n: 'duplicate' };
        }

        return keyPath === 'lang' ? { widget: 'hidden', i18n: true } : undefined;
      });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(mockGetHiddenFieldDefaultValueMap).not.toHaveBeenCalled();
      expect(newDraft.currentValues).toEqual({
        en: { 'items.0.template': 'hero', 'tags.0': 'a', 'tags.1': 'b', lang: 'en' },
        ja: {
          'items.0.template': 'hero',
          'items.1.template': 'card',
          'tags.0': 'a',
          'tags.1': 'b',
          lang: 'ja',
        },
      });
    });

    it('should replace the value of a hidden field without a default with a provided one', () => {
      const fieldConfig = { widget: 'hidden', i18n: true };
      const valueMap = { 'tags.0': 'a', 'tags.1': 'b' };

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) =>
        keyPath === 'tags' ? fieldConfig : undefined,
      );

      resetUniqueValues({
        getFieldArgs: /** @type {any} */ ({ collectionName: 'posts' }),
        locale: 'en',
        defaultLocale: 'en',
        valueMap,
        canonicalSlugKey: 'translationKey',
        aliasesKey: undefined,
        orderFieldKey: undefined,
        providedValues: { 'tags.0': 'c' },
      });

      expect(valueMap).toEqual({ 'tags.0': 'c' });
    });

    it('should drop a duplicated hidden field the default locale doesn’t hold', async () => {
      mockEntryDraft.currentValues.ja.hiddenField = 'old-value';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'hiddenField') {
          return { widget: 'hidden', default: '{{uuid}}', i18n: 'duplicate' };
        }

        return undefined;
      });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(mockGetHiddenFieldDefaultValueMap).not.toHaveBeenCalled();
      expect(newDraft.currentValues.en).not.toHaveProperty('hiddenField');
      expect(newDraft.currentValues.ja).not.toHaveProperty('hiddenField');
    });

    it('should reset all validities', async () => {
      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.validities).toEqual({
        en: {},
        ja: {},
      });
    });

    it('should set isNew to true', async () => {
      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.isNew).toBe(true);
    });

    it('should generate a new id', async () => {
      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.id).toBeDefined();
      expect(setCallArg.id).not.toBe(mockEntryDraft.id);
    });

    it('should update createdAt timestamp', async () => {
      const beforeTime = Date.now();
      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const afterTime = Date.now();
      const setCallArg = newDraft;

      expect(setCallArg.createdAt).toBeDefined();
      expect(setCallArg.createdAt).toBeGreaterThanOrEqual(beforeTime);
      expect(setCallArg.createdAt).toBeLessThanOrEqual(afterTime);
    });

    it('should clear originalEntry', async () => {
      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.originalEntry).toBeUndefined();
    });

    it('should reset slugs', async () => {
      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.originalSlugs).toEqual({});
      expect(setCallArg.currentSlugs).toEqual({});
    });

    it('should recompute slugEditor via getSlugEditorProp with no originalEntry id', async () => {
      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(mockGetSlugEditorProp).toHaveBeenCalledWith({
        collection: mockEntryDraft.collection,
        collectionFile: mockEntryDraft.collectionFile,
        originalSlugs: {},
      });

      const setCallArg = newDraft;

      expect(setCallArg.slugEditor).toEqual({ en: true, ja: 'readonly' });
    });

    it("should not carry over the original entry's false slugEditor values", async () => {
      // Simulate an existing entry whose slug editor was disabled
      mockEntryDraft.slugEditor = { en: false, ja: false };
      mockGetSlugEditorProp.mockReturnValue({ en: true, ja: false });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.slugEditor).toEqual({ en: true, ja: false });
      expect(setCallArg.slugEditor).not.toEqual({ en: false, ja: false });
    });

    it('should replace the draft in the state with new value proxies and reset validities', async () => {
      const { createProxy } = await import('$lib/services/contents/draft/create/proxy.svelte');
      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(entryDraft.current).toBe(newDraft);
      expect(newDraft).not.toBe(mockEntryDraft);
      expect(newDraft.interacted).toBe(false);
      expect(newDraft.validities).toEqual({ en: {}, ja: {} });
      // The original draft’s values are left untouched
      expect(mockEntryDraft.currentValues.en.translationKey).toBe('abc123');
      expect(createProxy).toHaveBeenCalledWith({
        draft: newDraft,
        locale: 'en',
        target: newDraft.currentValues.en,
      });
      expect(createProxy).toHaveBeenCalledWith({
        draft: newDraft,
        locale: 'ja',
        target: newDraft.currentValues.ja,
      });
    });

    it('should show duplicate toast', async () => {
      await duplicateDraft(entryDraft);

      expect(mockShowDuplicateToast.current).toBe(true);
    });

    it('should use collectionFile i18n when available', async () => {
      mockEntryDraft.collectionFile = {
        _i18n: {
          defaultLocale: 'fr',
          canonicalSlug: { key: 'customKey' },
        },
      };

      mockEntryDraft.currentValues = {
        fr: { customKey: 'should-be-removed' },
        en: { customKey: 'should-be-removed' },
      };

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.fr.customKey).toBeUndefined();
      expect(setCallArg.currentValues.en.customKey).toBeUndefined();
    });

    it('should preserve other field values', async () => {
      mockGetField.mockReturnValue(undefined);

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      expect(setCallArg.currentValues.en.title).toBe('Test Post');
      expect(setCallArg.currentValues.ja.title).toBe('テスト記事');
    });

    it('should reset uuid field with i18n translate for non-default locale', async () => {
      mockEntryDraft.currentValues.en.uuid = 'en-uuid-value';
      mockEntryDraft.currentValues.ja.uuid = 'ja-uuid-value';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'uuid') {
          return { widget: 'uuid', i18n: 'translate' };
        }

        return undefined;
      });

      mockGetInitialUuidValue.mockReturnValueOnce('new-uuid-en').mockReturnValueOnce('new-uuid-ja');

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      // A translatable field gets a UUID of its own in each locale
      expect(newDraft.currentValues.en.uuid).toBe('new-uuid-en');
      expect(newDraft.currentValues.ja.uuid).toBe('new-uuid-ja');
    });

    it('should reset hidden field with i18n translate for non-default locale', async () => {
      mockEntryDraft.currentValues.en.hiddenField = 'en-value';
      mockEntryDraft.currentValues.ja.hiddenField = 'ja-value';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'hiddenField') {
          return { widget: 'hidden', default: 'new-default-value', i18n: 'translate' };
        }

        return undefined;
      });

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ hiddenField: 'new-default-value' });

      await duplicateDraft(entryDraft);

      // Should be called for both locales
      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledWith({
        fieldConfig: { widget: 'hidden', default: 'new-default-value', i18n: 'translate' },
        keyPath: 'hiddenField',
        locale: 'en',
        defaultLocale: 'en',
      });

      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledWith({
        fieldConfig: { widget: 'hidden', default: 'new-default-value', i18n: 'translate' },
        keyPath: 'hiddenField',
        locale: 'ja',
        defaultLocale: 'en',
      });
    });

    it('should reset a hidden field once although its key path holds a value along with its items', async () => {
      mockEntryDraft.currentValues.en = {
        tags: [], // Parent array already exists
        'tags.0': 'tag1',
        'tags.1': 'tag2',
      };

      mockEntryDraft.currentValues.ja = {
        tags: [],
        'tags.0': 'tag1',
        'tags.1': 'tag2',
      };

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'tags' || keyPath === 'tags.0' || keyPath === 'tags.1') {
          return { widget: 'hidden', default: ['default1', 'default2'], i18n: true };
        }

        return undefined;
      });

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({
        tags: ['default1', 'default2'],
      });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      // The 'tags' key should exist (or be re-assigned), and 'tags.0', 'tags.1' should be deleted
      expect(setCallArg.currentValues.en['tags.0']).toBeUndefined();
      expect(setCallArg.currentValues.en['tags.1']).toBeUndefined();
      expect(setCallArg.currentValues.en.tags).toEqual(['default1', 'default2']);
      // Once for each locale
      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledTimes(2);
    });

    it('should keep the default of a hidden field whose key path comes after its items', async () => {
      mockEntryDraft.currentValues.en = { 'tags.0': 'tag1', tags: [] };
      mockEntryDraft.currentValues.ja = {};

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) =>
        keyPath === 'tags' ? { widget: 'hidden', default: ['default1'], i18n: true } : undefined,
      );

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ tags: ['default1'] });

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));

      expect(newDraft.currentValues.en['tags.0']).toBeUndefined();
      expect(newDraft.currentValues.en.tags).toEqual(['default1']);
      expect(mockGetHiddenFieldDefaultValueMap).toHaveBeenCalledOnce();
    });

    it('should reset hidden field for non-default locale when i18n is true or translate', async () => {
      // This test covers branches where i18n can be various values
      mockEntryDraft.currentValues.en.hiddenField = 'en-value';
      mockEntryDraft.currentValues.ja.hiddenField = 'ja-value';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'hiddenField') {
          return { widget: 'hidden', default: 'new-default-value', i18n: 'duplicate' };
        }

        return undefined;
      });

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ hiddenField: 'new-default-value' });

      await duplicateDraft(entryDraft);

      // When i18n is 'duplicate', should only be called for default locale
      const { calls } = mockGetHiddenFieldDefaultValueMap.mock;
      const jaLocaleCall = (calls ?? []).filter((/** @type {any} */ c) => c[0].locale === 'ja');

      expect(jaLocaleCall).toHaveLength(0);
    });

    it('should not reset uuid field for non-default locale when i18n is unspecified (??false branch)', async () => {
      mockEntryDraft.currentValues.en.uuid = 'old-uuid-value';
      mockEntryDraft.currentValues.ja.uuid = 'old-uuid-value-ja';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'uuid') {
          // No i18n property at all → fieldConfig.i18n is undefined → ?? false fires
          return { widget: 'uuid' };
        }

        return undefined;
      });

      mockGetInitialUuidValue.mockReturnValue('new-uuid-value');

      const newDraft = /** @type {any} */ (await duplicateDraft(entryDraft));
      const setCallArg = newDraft;

      // Default locale resets (condition true via locale === defaultLocale)
      expect(setCallArg.currentValues.en.uuid).toBe('new-uuid-value');
      // Non-default locale does not reset (fieldConfig.i18n is undefined → ?? false → condition
      // false)
      expect(setCallArg.currentValues.ja.uuid).toBe('old-uuid-value-ja');
    });

    it('should not reset hidden field for non-default locale when i18n is unspecified (??false branch)', async () => {
      mockEntryDraft.currentValues.en.hiddenField = 'old-value';
      mockEntryDraft.currentValues.ja.hiddenField = 'old-value-ja';

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'hiddenField') {
          // No i18n property at all → fieldConfig.i18n is undefined → ?? false fires
          return { widget: 'hidden', default: 'new-default-value' };
        }

        return undefined;
      });

      mockGetHiddenFieldDefaultValueMap.mockReturnValue({ hiddenField: 'new-default-value' });

      await duplicateDraft(entryDraft);

      // Should only call for defaultLocale (en), not for ja
      const { calls } = mockGetHiddenFieldDefaultValueMap.mock;
      const jaLocaleCall = (calls ?? []).filter((/** @type {any} */ c) => c[0].locale === 'ja');

      expect(jaLocaleCall).toHaveLength(0);
    });
  });

  describe('resetUniqueValues', () => {
    const getFieldArgs = { collectionName: 'posts', fileName: undefined, isIndexFile: false };

    it('removes the slug, aliases and order and resets a UUID in the default locale', () => {
      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) =>
        keyPath === 'id' ? { widget: 'uuid' } : undefined,
      );
      mockGetInitialUuidValue.mockReturnValue('new-uuid');

      const valueMap = {
        translationKey: 'abc',
        'aliases.0': '/old',
        order: 3,
        id: 'old-uuid',
        title: 'Title',
      };

      const result = resetUniqueValues({
        getFieldArgs,
        locale: 'en',
        defaultLocale: 'en',
        valueMap,
        canonicalSlugKey: 'translationKey',
        aliasesKey: 'aliases',
        orderFieldKey: 'order',
      });

      expect(valueMap).toEqual({ id: 'new-uuid', title: 'Title' });
      expect(result.duplicatedHiddenKeyPaths.size).toBe(0);
      expect(result.clearedUuidFields.size).toBe(0);
    });

    it('clears duplicated UUID and Hidden fields in another locale and reports them', () => {
      const uuidField = { widget: 'uuid', i18n: 'duplicate' };

      mockGetField.mockImplementation((/** @type {any} */ { keyPath }) => {
        if (keyPath === 'id') {
          return uuidField;
        }

        if (keyPath === 'tags') {
          return { widget: 'hidden', default: ['a'], i18n: 'duplicate' };
        }

        return undefined;
      });

      const valueMap = { id: 'old-uuid', 'tags.0': 'x', title: 'Titre' };

      const result = resetUniqueValues({
        getFieldArgs,
        locale: 'ja',
        defaultLocale: 'en',
        valueMap,
        canonicalSlugKey: 'translationKey',
        aliasesKey: undefined,
        orderFieldKey: undefined,
      });

      expect(valueMap).toEqual({ id: '', title: 'Titre' });
      expect([...result.duplicatedHiddenKeyPaths]).toEqual(['tags']);
      expect([...result.clearedUuidFields]).toEqual([['id', uuidField]]);
      expect(mockGetHiddenFieldDefaultValueMap).not.toHaveBeenCalled();
    });
  });

  describe('propagateDuplicatedValues', () => {
    it('copies the source locale’s Hidden values and fills the cleared UUIDs left empty', () => {
      mockGetField.mockReturnValue(undefined);
      mockGetInitialUuidValue.mockReturnValue('fresh-uuid');

      const uuidField = /** @type {any} */ ({ widget: 'uuid', i18n: 'duplicate' });

      /** @type {Record<string, Record<string, any>>} */
      const currentValues = {
        en: { tags: ['a', 'b'] },
        ja: { 'items.0.id': '' },
      };

      propagateDuplicatedValues({
        currentValues,
        sourceLocale: 'en',
        getFieldArgs: { collectionName: 'posts', fileName: undefined, isIndexFile: false },
        duplicatedHiddenFieldMap: new Map([['ja', new Set(['tags', 'missing'])]]),
        clearedUuidFieldMap: new Map([['ja', new Map([['items.0.id', uuidField]])]]),
      });

      expect(currentValues.ja).toEqual({ 'items.0.id': 'fresh-uuid', tags: ['a', 'b'] });
      expect(currentValues.ja.tags).not.toBe(currentValues.en.tags);
    });
  });

  describe('createDuplicateDraftState', () => {
    it('creates a new draft from the original with the given values and files', () => {
      const file = new File(['x'], 'a.txt');

      const newDraft = createDuplicateDraftState({
        draft: { ...mockEntryDraft, currentLocales: { en: true }, currentPath: 'posts/a.md' },
        currentValues: { en: { title: 'Copy' } },
        files: { 'a.txt': /** @type {any} */ ({ file }) },
      });

      expect(newDraft.isNew).toBe(true);
      expect(newDraft.originalEntry).toBeUndefined();
      expect(newDraft.currentPath).toBe('posts/a.md');
      expect(newDraft.originalValues).toEqual({ en: { title: 'Copy' } });
      expect(newDraft.currentValues).toEqual({ en: { title: 'Copy' } });
      expect(newDraft.files).toEqual({ 'a.txt': { file } });
      expect(newDraft.validities).toEqual({ en: {}, ja: {} });
      expect(newDraft.slugEditor).toEqual({ en: true, ja: 'readonly' });
    });
  });
});
