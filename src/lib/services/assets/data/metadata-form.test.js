import { describe, expect, test, vi } from 'vitest';

import { AssetMetadataForm } from '$lib/services/assets/data/metadata-form.svelte';
import { getFocalPointImageURL } from '$lib/services/assets/focal-point-image';

vi.mock('@sveltia/i18n', async () => (await import('$lib/test/i18n')).createI18nMock());
vi.mock('$lib/services/assets/focal-point-image', () => ({ getFocalPointImageURL: vi.fn() }));

/**
 * @import { SingleImageAnalysisRequest } from '$lib/services/integrations/ai/image-analysis';
 * @import { NormalizedAssetMetadataField } from '$lib/services/assets/metadata-fields';
 */

/** @type {NormalizedAssetMetadataField[]} */
const FIELDS = [
  { name: 'location', label: 'Location', widget: 'string', i18n: true, options: [] },
  { name: 'year', label: 'Year', widget: 'number', i18n: false, options: [] },
  { name: 'featured', label: 'Featured', widget: 'boolean', i18n: false, options: [] },
];

const LOCALES = ['en', 'ja'];

describe('AssetMetadataForm', () => {
  test('starts with the current values, filled in for each locale', () => {
    const form = new AssetMetadataForm({
      metadata: {
        credit: 'Photo by Jane',
        alt: { en: 'A cow', de: 'Eine Kuh' },
        license: { name: 'CC0', url: 'https://example.com/' },
        fields: { location: { en: 'Hokkaido' }, year: 2024 },
        tags: ['farm'],
      },
      fields: FIELDS,
      locales: LOCALES,
    });

    expect(form.credit).toBe('Photo by Jane');
    expect(form.alt).toEqual({ en: 'A cow', ja: '' });
    expect(form.description).toEqual({ en: '', ja: '' });
    expect(form.licenseName).toBe('CC0');
    expect(form.licenseURL).toBe('https://example.com/');
    expect(form.customFields).toEqual({
      location: { en: 'Hokkaido', ja: '' },
      year: '2024',
      featured: undefined,
    });
    expect(form.tags).toEqual(['farm']);
    expect(form.unchanged).toBe(true);
    expect(form.canSave).toBe(false);
    // The values being edited are copies
    form.customFields.location.ja = '北海道';
    expect(form.initialValues.customFields.location.ja).toBe('');
  });

  test('takes the configured properties and locales by default', () => {
    const form = new AssetMetadataForm({ metadata: undefined });

    expect(form.fields).toEqual([]);
    expect(form.locales).toEqual(['_default']);
  });

  test('starts empty without metadata', () => {
    const form = new AssetMetadataForm({ metadata: undefined, fields: [], locales: ['_default'] });

    expect(form.getValues()).toEqual({
      credit: '',
      alt: { _default: '' },
      description: { _default: '' },
      license: { name: '', url: '' },
      fields: {},
      tags: [],
    });
  });

  test('tells whether anything has changed', () => {
    const form = new AssetMetadataForm({ metadata: undefined, fields: FIELDS, locales: LOCALES });

    /** @type {[Record<string, any>, string, any, any][]} */
    const edits = [
      [form, 'credit', 'A', ''],
      [form.alt, 'ja', 'A', ''],
      [form.description, 'en', 'A', ''],
      [form, 'licenseName', 'A', ''],
      [form, 'licenseURL', 'A', ''],
      [form.customFields, 'year', '1', ''],
      [form, 'tags', ['a'], []],
    ];

    edits.forEach(([target, key, value, original]) => {
      target[key] = value;
      expect(form.unchanged).toBe(false);
      target[key] = original;
      expect(form.unchanged).toBe(true);
    });
  });

  test('rejects a license URL that isn’t a web page or has no license name', () => {
    const form = new AssetMetadataForm({ metadata: undefined, fields: [], locales: LOCALES });

    form.licenseURL = 'https://example.com/';
    expect(form.licenseURLInvalid).toBe(true);
    expect(form.canSave).toBe(false);
    form.licenseName = 'CC0';
    expect(form.licenseURLInvalid).toBe(false);
    expect(form.canSave).toBe(true);
    form.licenseURL = 'ftp://example.com/';
    expect(form.licenseURLInvalid).toBe(true);
    form.licenseURL = ' ';
    expect(form.licenseURLInvalid).toBe(false);
  });

  test('rejects an edited number that can’t be read, but not an untouched one', () => {
    const form = new AssetMetadataForm({
      metadata: { fields: { year: 'unknown' } },
      fields: FIELDS,
      locales: LOCALES,
    });

    form.credit = 'A';
    expect(form.invalidNumberFields).toEqual([]);
    expect(form.canSave).toBe(true);
    form.customFields.year = '0x1F';
    expect(form.invalidNumberFields).toEqual(['year']);
    expect(form.canSave).toBe(false);
    form.customFields.year = ' ';
    expect(form.invalidNumberFields).toEqual([]);
  });

  test('saves the focal point only once it has been moved', () => {
    const form = new AssetMetadataForm({
      metadata: { focus: { x: 30, y: 70 } },
      fields: [],
      locales: LOCALES,
    });

    expect(form.focus).toEqual({ x: 30, y: 70 });
    expect(form.getValues()).not.toHaveProperty('focus');

    form.focus = { x: 40, y: 70 };
    expect(form.unchanged).toBe(false);
    expect(form.getValues().focus).toEqual({ x: 40, y: 70 });

    // Reset to the center
    form.focus = undefined;
    expect(form.getValues().focus).toBe(null);

    form.focus = { x: 30, y: 70 };
    expect(form.unchanged).toBe(true);

    // An asset without one
    const another = new AssetMetadataForm({ metadata: undefined, fields: [], locales: LOCALES });

    expect(another.focus).toBe(undefined);
    another.focus = { x: 10, y: 20 };
    expect(another.getValues().focus).toEqual({ x: 10, y: 20 });
    // Moved back to the center, where it is when none is set
    another.focus = { x: 50, y: 50 };
    expect(another.unchanged).toBe(true);
    expect(another.getValues()).not.toHaveProperty('focus');
  });

  test('adds a new tag once, and clears the box', () => {
    const form = new AssetMetadataForm({
      metadata: { tags: ['farm'] },
      fields: [],
      locales: LOCALES,
    });

    form.newTag = ' barn ';
    form.addNewTag();
    expect(form.tags).toEqual(['farm', 'barn']);
    expect(form.newTag).toBe('');
    form.newTag = 'farm';
    form.addNewTag();
    form.newTag = ' ';
    form.addNewTag();
    expect(form.tags).toEqual(['farm', 'barn']);
  });

  test('asks an AI model for what’s missing, and keeps what’s entered in the meantime', () => {
    const tagRequest = /** @type {SingleImageAnalysisRequest} */ ({
      property: 'tags',
      choices: [],
      restricted: false,
    });

    const form = new AssetMetadataForm({
      metadata: { alt: { en: 'A barn' } },
      fields: [],
      locales: ['en', 'ja'],
    });

    expect(form.getMissingRequests(tagRequest)).toEqual([
      { property: 'alt', locales: ['ja'] },
      { property: 'description', locales: ['en', 'ja'] },
      tagRequest,
      { property: 'focus' },
    ]);
    // No tag can be suggested
    expect(form.getMissingRequests().map(({ property }) => property)).not.toContain('tags');

    form.description.en = 'Mine';
    form.fillMissing({
      alt: { ja: '納屋' },
      description: { en: 'Red', ja: '赤い' },
      tags: ['barn'],
      focus: { x: 20, y: 30 },
    });
    expect(form.alt).toEqual({ en: 'A barn', ja: '納屋' });
    expect(form.description).toEqual({ en: 'Mine', ja: '赤い' });
    expect(form.tags).toEqual(['barn']);
    expect(form.focus).toEqual({ x: 20, y: 30 });
    expect(form.getMissingRequests(tagRequest)).toEqual([]);

    form.fillMissing({ tags: ['farm'], focus: { x: 1, y: 2 } });
    expect(form.tags).toEqual(['barn']);
    expect(form.focus).toEqual({ x: 20, y: 30 });

    // The model hasn’t given anything else
    form.fillMissing({});
    expect(form.alt).toEqual({ en: 'A barn', ja: '納屋' });
  });

  test('gets the values to save, with the edited custom properties only', () => {
    const form = new AssetMetadataForm({
      metadata: { fields: { location: 'Hokkaido', year: 2024, featured: true } },
      fields: FIELDS,
      locales: LOCALES,
    });

    expect(form.getValues().fields).toEqual({});

    form.customFields.location.ja = '北海道';
    form.customFields.year = ' 2025 ';
    form.customFields.featured = false;

    expect(form.getValues().fields).toEqual({
      location: { en: 'Hokkaido', ja: '北海道' },
      year: 2025,
      featured: false,
    });

    // An emptied number removes the value
    form.customFields.year = '';
    expect(form.getValues().fields?.year).toBe('');
  });

  test('loads the image to set the focal point on', async () => {
    const form = new AssetMetadataForm({ metadata: undefined, fields: [], locales: ['_default'] });
    const file = new File([], 'cow.jpg', { type: 'image/jpeg' });

    vi.mocked(getFocalPointImageURL).mockResolvedValueOnce('blob:cow');
    await form.loadImage({ file, value: 'blob:cow' });

    expect(getFocalPointImageURL).toHaveBeenCalledWith({ file, value: 'blob:cow' });
    expect(form.imageSrc).toBe('blob:cow');
    // The image is only part of the dialog, not a value to save
    expect(form.unchanged).toBe(true);

    const blob = new Blob(['cow']);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ blob: vi.fn(async () => blob) })),
    );
    expect(await form.getImage()).toBe(blob);
    expect(fetch).toHaveBeenCalledWith('blob:cow');
    vi.unstubAllGlobals();

    vi.mocked(getFocalPointImageURL).mockResolvedValueOnce(undefined);
    await form.loadImage({ value: 'images/cow.txt' });
    expect(form.imageSrc).toBeUndefined();
  });
});
