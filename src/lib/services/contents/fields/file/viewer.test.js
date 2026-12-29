import { beforeEach, describe, expect, test, vi } from 'vitest';

import { fetchExternalAssetBlob } from '$lib/services/assets/external/data';
import { getAssetBlob, getAssetBlobURL } from '$lib/services/assets/info';
import { getMediaFieldSource } from '$lib/services/assets/media-field';
import { getMediaFieldKind } from '$lib/services/contents/fields';

import { getFileSource } from './source';
import { getViewableFile } from './viewer';

vi.mock('$lib/services/assets', () => ({ getAssetByPath: vi.fn() }));
vi.mock('$lib/services/assets/external/data', () => ({ fetchExternalAssetBlob: vi.fn() }));
vi.mock('$lib/services/assets/info', () => ({ getAssetBlob: vi.fn(), getAssetBlobURL: vi.fn() }));
vi.mock('$lib/services/assets/media-field', () => ({ getMediaFieldSource: vi.fn() }));

/**
 * Get the source of a value.
 * @param {any} value Field value.
 * @param {Record<string, any>} [args] Arguments to override.
 * @returns {any} Source.
 */
const getSource = (value, args = {}) =>
  getFileSource({ value, draft: undefined, collectionName: 'posts', ...args });

/**
 * Get the viewable file of a value.
 * @param {any} value Field value.
 * @param {Record<string, any>} [args] Arguments to override.
 * @returns {any} File.
 */
const get = (value, args = {}) =>
  getViewableFile(getSource(value, args), getMediaFieldKind(args.fieldConfig?.widget));

describe('getViewableFile', () => {
  beforeEach(() => {
    vi.mocked(getMediaFieldSource).mockImplementation(({ value }) =>
      /^(?:https?|data):/.test(value) ? { url: value } : undefined,
    );
  });

  test('ignores a missing file', () => {
    expect(get('/uploads/missing.png')).toBeUndefined();
  });

  test('describes an unsaved file', async () => {
    const file = new File(['text'], 'notes.txt', { type: 'text/plain' });
    const draft = { files: { 'blob:a': { file } } };
    const result = get('blob:a', { draft });

    expect(result).toMatchObject({ name: 'notes.txt', kind: 'other', type: 'text/plain' });
    await expect(result.getURL()).resolves.toBe('blob:a');
    await expect(result.getText()).resolves.toBe('text');
  });

  test('uses the file’s own type for an unsaved file with an unknown extension', () => {
    const file = new File(['%PDF'], 'movie.mp4', { type: 'video/mp4' });

    expect(get('blob:a', { draft: { files: { 'blob:a': { file } } } })).toMatchObject({
      kind: 'video',
      type: 'video/mp4',
    });

    const unknown = new File(['x'], 'data.unknown', { type: 'text/plain' });

    expect(get('blob:b', { draft: { files: { 'blob:b': { file: unknown } } } })).toBeUndefined();
  });

  test('takes an unsaved file as a PDF only if it’s of that type', () => {
    const pdf = new File(['%PDF'], 'a.pdf', { type: 'application/pdf' });
    const renamed = new File(['<p>'], 'b.pdf', { type: 'text/plain' });
    const draft = { files: { 'blob:a': { file: pdf }, 'blob:b': { file: renamed } } };

    expect(get('blob:a', { draft })).toMatchObject({ type: 'application/pdf' });
    expect(get('blob:b', { draft })).toMatchObject({ type: 'text/plain' });
  });

  test('ignores a blob URL that is not in the draft', () => {
    expect(get('blob:a', { draft: { files: {} } })).toBeUndefined();
    expect(get('blob:a')).toBeUndefined();
  });

  test('describes a repository asset', async () => {
    const asset = { name: 'report.pdf', kind: 'document' };

    vi.mocked(getMediaFieldSource).mockReturnValue(/** @type {any} */ ({ asset }));
    vi.mocked(getAssetBlobURL).mockResolvedValue('blob:pdf');
    vi.mocked(getAssetBlob).mockResolvedValue(new Blob(['content']));

    const result = get('/uploads/report.pdf');

    expect(result).toMatchObject({ name: 'report.pdf', type: 'application/pdf', asset });
    await expect(result.getURL()).resolves.toBe('blob:pdf');
    await expect(result.getText()).resolves.toBe('content');
  });

  test('uses the text already read for a text asset', async () => {
    vi.mocked(getMediaFieldSource).mockReturnValue(
      /** @type {any} */ ({ asset: { name: 'a.md', kind: 'other', text: '# A' } }),
    );

    await expect(get('/uploads/a.md').getText()).resolves.toBe('# A');
    expect(getAssetBlob).not.toHaveBeenCalled();
  });

  test('ignores an asset that can’t be previewed', () => {
    vi.mocked(getMediaFieldSource).mockReturnValue(
      /** @type {any} */ ({ asset: { name: 'a.docx', kind: 'document' } }),
    );

    expect(get('/uploads/a.docx')).toBeUndefined();
  });

  test('describes a file on an external location', async () => {
    vi.mocked(fetchExternalAssetBlob).mockResolvedValue(new Blob(['remote']));

    const url = 'https://example.com/files/My%20Notes.txt?v=1';
    const result = get(url);

    expect(result).toMatchObject({ name: 'My Notes.txt', kind: 'other', type: 'text/plain' });
    await expect(result.getURL()).resolves.toBe(url);
    await expect(result.getText()).resolves.toBe('remote');
    expect(fetchExternalAssetBlob).toHaveBeenCalledWith({ downloadURL: url });
  });

  test('takes an image URL without an extension as an image for an Image field only', () => {
    const url = 'https://example.com/photo/123';

    expect(get(url, { fieldConfig: { widget: 'image' } })).toMatchObject({ kind: 'image' });
    expect(get(url, { fieldConfig: { widget: 'file' } })).toBeUndefined();
  });

  test('takes a URL without an extension as a video for a Video field', () => {
    const url = 'https://example.com/video/123';

    expect(get(url, { fieldConfig: { widget: 'video' } })).toMatchObject({ kind: 'video' });
  });

  test('goes by the extension on an image host', () => {
    expect(get('https://images.example.com/report.pdf')).toMatchObject({
      kind: 'document',
      type: 'application/pdf',
    });
    expect(get('https://images.example.com/photo-123')).toMatchObject({ kind: 'image' });
  });

  test('describes a data URL without a name', () => {
    expect(get('data:image/png;base64,AAAA')).toMatchObject({ name: '', kind: 'image' });
  });
});

describe('getViewableFile() with a YouTube video', () => {
  test('has nothing to view', () => {
    const source = { url: 'https://youtu.be/dQw4w9WgXcQ', youtube: { id: 'dQw4w9WgXcQ' } };

    expect(getViewableFile(source, 'video')).toBeUndefined();
  });
});
