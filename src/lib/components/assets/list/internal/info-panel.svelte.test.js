import { sleep } from '@sveltia/utils/misc';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { getAssetDetails, getAssetUsedEntries } from '$lib/services/assets/details';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { backendName } from '$lib/services/backends';
import { repository } from '$lib/services/backends/git/github/repository';
import { entryTemplateFiles } from '$lib/services/contents/templates';
import { assetRequests } from '$lib/services/workflow/asset-branch';
import { createMockAsset, createMockImageFile, initTestConfig, setEntries } from '$lib/test/config';

import InfoPanel from './info-panel.svelte';

vi.mock('$lib/services/assets/details', async (importOriginal) => {
  const actual = /** @type {any} */ (await importOriginal());

  return {
    ...actual,
    getAssetDetails: vi.fn(actual.getAssetDetails),
    getAssetUsedEntries: vi.fn(actual.getAssetUsedEntries),
  };
});

/**
 * Get the info sections as a heading-to-text map.
 * @param {HTMLElement} container Container.
 * @returns {Record<string, string>} Map.
 */
const getSections = (container) =>
  Object.fromEntries(
    [...container.querySelectorAll('section')].map((section) => [
      section.querySelector('h4')?.textContent?.trim(),
      section.querySelector('p')?.textContent?.replace(/\s+/g, ' ').trim(),
    ]),
  );

describe('InfoPanel', () => {
  beforeAll(async () => {
    await initTestConfig({
      site_url: 'https://example.com',
      collections: [
        {
          name: 'posts',
          label: 'Posts',
          folder: 'content/posts',
          fields: [{ name: 'cover', widget: 'file' }],
        },
      ],
    });
    setEntries([]);
  });

  afterEach(() => {
    backendName.current = undefined;
  });

  test('shows the details of a document', async () => {
    const asset = createMockAsset({
      name: 'notes.txt',
      file: new File(['Hello, world!'], 'notes.txt', { type: 'text/plain' }),
      asset: {
        commitAuthor: { name: 'Melvin', login: 'melvin', email: 'melvin@example.com' },
        commitDate: new Date('2024-01-15T10:00:00Z'),
      },
    });

    const { container } = await render(InfoPanel, { asset });

    await expect.element(page.getByRole('heading', { name: 'Used in' })).toBeInTheDocument();
    await expect.poll(() => getSections(container)['Used in']).toBe('None');

    expect(getSections(container)).toEqual({
      // No label is defined for the extension, so the MIME type is shown
      Kind: 'text/plain',
      Size: '\u206813\u2069 bytes',
      'Public URL': 'https://example.com/uploads/notes.txt',
      'File Path': '/static/uploads/notes.txt',
      'Used in': 'None',
      'Updated by': 'Melvin',
      'Updated on': 'Jan 15, 2024, 10:00 AM',
    });

    const link = page.getByRole('link', { name: 'https://example.com/uploads/notes.txt' });

    await expect.element(link).toHaveAttribute('target', '_blank');
    expect(container.querySelector('img')).toBeNull();
  });

  test('lists a template using the asset instead of saying it’s unused', async () => {
    const asset = createMockAsset({
      name: 'cover.txt',
      file: new File(['x'], 'cover.txt', { type: 'text/plain' }),
    });

    entryTemplateFiles.current = [
      /** @type {any} */ ({
        path: '.sveltia/templates/posts/news.json',
        text: JSON.stringify({
          label: 'News',
          content: { _default: { cover: '/uploads/cover.txt' } },
        }),
      }),
    ];

    const { container } = await render(InfoPanel, { asset });

    await expect.poll(() => getSections(container)['Used in']).toContain('News');
    entryTemplateFiles.current = [];
  });

  test('shows the modification date of a local file', async () => {
    const asset = createMockAsset({
      name: 'notes.txt',
      file: new File(['Hello, world!'], 'notes.txt', { type: 'text/plain' }),
      asset: { lastModified: new Date('2024-01-15T10:00:00Z') },
    });

    const { container } = await render(InfoPanel, { asset });

    await expect.poll(() => getSections(container)['Used in']).toBe('None');

    expect(getSections(container)).toEqual(
      expect.objectContaining({ 'Modified on': 'Jan 15, 2024, 10:00 AM' }),
    );
    expect(getSections(container)).not.toHaveProperty('Updated on');
  });

  test('shows the dimensions and a preview of an image', async () => {
    const file = await createMockImageFile();
    const asset = createMockAsset({ name: 'photo.png', file });
    const { container } = await render(InfoPanel, { asset, showPreview: true });

    await expect.poll(() => getSections(container).Dimensions).toBe('4×3');
    expect(getSections(container).Kind).toBe('PNG image');
    await expect.poll(() => container.querySelector('img')?.getAttribute('src')).toMatch(/^blob:/);
  });

  test('shows that an asset is waiting for review', async () => {
    const asset = createMockAsset({
      name: 'logo.png',
      asset: { workflow: { branch: 'cms/=assets/aaaa1111' } },
    });

    assetRequests.current = /** @type {any} */ ([
      { branch: 'cms/=assets/aaaa1111', status: 'draft', files: [] },
    ]);

    await render(InfoPanel, { asset });
    await expect.element(page.getByRole('heading', { name: 'Awaiting Review' })).toBeVisible();

    assetRequests.current = [];
  });

  test('treats a PDF document as previewable, whatever the case of its extension', async () => {
    const asset = createMockAsset({
      name: 'Brochure.PDF',
      file: new File(['%PDF-1.4'], 'Brochure.PDF', { type: 'application/pdf' }),
    });

    const { container } = await render(InfoPanel, { asset, showPreview: true });

    await expect.poll(() => getSections(container).Dimensions).toBeDefined();
  });

  test('shows the duration, creation date and location of a video', async () => {
    backendName.current = 'github';
    Object.assign(repository, { blobBaseURL: 'https://github.com/owner/repo/blob/main' });

    // Reading the metadata requires a real video file, so it’s served ready-made
    vi.mocked(getAssetDetails).mockResolvedValueOnce({
      publicURL: 'https://example.com/uploads/clip.mp4',
      repoBlobURL: 'https://github.com/owner/repo/blob/main/static/uploads/clip.mp4',
      dimensions: { width: 1280, height: 720 },
      duration: 754,
      createdDate: new Date('2024-06-01T12:00:00Z'),
      coordinates: { latitude: 45.5, longitude: -73.6 },
    });

    const asset = createMockAsset({ name: 'clip.mp4' });
    const { container } = await render(InfoPanel, { asset });

    await expect.poll(() => getSections(container).Duration).toBe('00:12:34');
    expect(getSections(container)).toEqual(
      expect.objectContaining({
        Kind: 'MP4 video',
        Dimensions: '1280×720',
        'File Path': '/static/uploads/clip.mp4',
        'Created Date': 'Jun 1, 2024, 12:00 PM',
      }),
    );
    // The file size is unknown, so it’s left out
    expect(getSections(container).Size).toBeUndefined();
    await expect
      .element(page.getByRole('link', { name: '/static/uploads/clip.mp4' }))
      .toHaveAttribute('href', 'https://github.com/owner/repo/blob/main/static/uploads/clip.mp4');
    // The map library is loaded on demand
    await expect.poll(() => container.querySelector('.leaflet-container')).not.toBeNull();

    Object.assign(repository, { blobBaseURL: '' });
  });

  test('shows a placeholder for the unknown duration of an audio file', async () => {
    // The file can’t be downloaded from the test backend, and the failure is logged
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    const asset = createMockAsset({
      name: 'song.mp3',
      asset: { commitAuthor: { name: '', login: 'melvin', email: 'melvin@example.com' } },
    });

    const { container } = await render(InfoPanel, { asset });

    await expect.poll(() => getSections(container)['Used in']).toBe('None');
    expect(getSections(container)).toEqual(
      expect.objectContaining({
        Duration: '–',
        Dimensions: '–',
        // The URL doesn’t need the file
        'Public URL': 'https://example.com/uploads/song.mp3',
        'Updated by': 'melvin',
      }),
    );
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Failed to retrieve blob' }),
    );
  });

  test('keeps the details when the used entries can’t be looked up', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});

    vi.mocked(getAssetUsedEntries).mockRejectedValueOnce(new Error('Failed'));

    const { container } = await render(InfoPanel, { asset: createMockAsset({ name: 'a.txt' }) });

    await expect.poll(() => getSections(container)['Used in']).toBe('None');
    expect(getSections(container)['Public URL']).toBe('https://example.com/uploads/a.txt');
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ message: 'Failed' }));
  });

  test('ignores the details of an asset focused earlier that arrive late', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(getAssetDetails).mockReturnValueOnce(/** @type {any} */ (promise));

    const first = createMockAsset({ name: 'first.txt' });
    const second = createMockAsset({ name: 'second.txt' });
    const { container, rerender } = await render(InfoPanel, { asset: first });

    await rerender({ asset: second });
    await expect.poll(() => getSections(container)['Public URL']).toMatch(/second\.txt$/);

    resolve({ ...(await getAssetDetails(first)), publicURL: 'https://example.com/first.txt' });
    await sleep(50);

    expect(getSections(container)['Public URL']).toMatch(/second\.txt$/);
  });

  test('clears the details of the previous asset while the next one loads, or fails to', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const first = createMockAsset({ name: 'first.txt' });
    const second = createMockAsset({ name: 'second.txt' });
    const { container, rerender } = await render(InfoPanel, { asset: first });

    await expect.poll(() => getSections(container)['Public URL']).toMatch(/first\.txt$/);
    await expect.poll(() => getSections(container)['Used in']).toBe('None');

    const { promise, reject } = Promise.withResolvers();

    vi.mocked(getAssetDetails).mockReturnValueOnce(/** @type {any} */ (promise));
    await rerender({ asset: second });

    // The first asset’s details are gone while the second one’s are loading
    await expect.poll(() => getSections(container)['Public URL']).toBe('–');
    expect(getSections(container)['Used in']).toBe('Loading…');

    // The details can’t be retrieved, so only the basic info is shown
    reject(new Error('Failed'));
    await expect.poll(() => getSections(container)['Used in']).toBe('None');
    expect(getSections(container)['Public URL']).toBe('–');
    expect(getSections(container)['File Path']).toBe('/static/uploads/second.txt');
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ message: 'Failed' }));
  });

  test('ignores a late failure to get the details of an asset focused earlier', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { promise, reject } = Promise.withResolvers();

    vi.mocked(getAssetDetails).mockReturnValueOnce(/** @type {any} */ (promise));

    const first = createMockAsset({ name: 'first.txt' });
    const second = createMockAsset({ name: 'second.txt' });
    const { container, rerender } = await render(InfoPanel, { asset: first });

    await rerender({ asset: second });
    await expect.poll(() => getSections(container)['Public URL']).toMatch(/second\.txt$/);

    reject(new Error('Failed'));
    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith(expect.objectContaining({ message: 'Failed' })),
    );
    await expect.poll(() => getSections(container)['Used in']).toBe('None');
    expect(getSections(container)['Public URL']).toMatch(/second\.txt$/);
  });

  test('falls back to the extension and the author’s email', async () => {
    const asset = createMockAsset({
      name: 'data.qqq',
      asset: { commitAuthor: { name: '', login: '', email: 'melvin@example.com' } },
    });

    const { container } = await render(InfoPanel, { asset });

    await expect.poll(() => getSections(container)['Used in']).toBe('None');
    expect(getSections(container)).toEqual(
      expect.objectContaining({ Kind: 'QQQ', 'Updated by': 'melvin@example.com' }),
    );
  });
});

describe('InfoPanel with asset metadata', () => {
  beforeAll(async () => {
    await initTestConfig({
      site_url: 'https://example.com',
      media_libraries: { default: { config: { metadata: true } } },
    });
    setEntries([]);
  });

  afterEach(() => {
    assetMetadataFiles.current = [];
  });

  test('shows the metadata after the file details, and the button to edit it last', async () => {
    const asset = createMockAsset({
      name: 'notes.txt',
      file: new File(['Hello, world!'], 'notes.txt', { type: 'text/plain' }),
      asset: {
        commitAuthor: { name: 'Melvin', login: 'melvin', email: 'melvin@example.com' },
        commitDate: new Date('2024-01-15T10:00:00Z'),
      },
    });

    assetMetadataFiles.current = [
      {
        path: `.sveltia/media/${asset.path}.json`,
        name: 'notes.txt.json',
        sha: 'abc',
        size: 0,
        text: JSON.stringify({ credit: 'Photo by Jane', alt: { _default: 'A note' } }),
        type: 'assetMetadata',
      },
    ];

    const { container } = await render(InfoPanel, { asset });

    await expect.poll(() => getSections(container)['Used in']).toBe('None');

    expect(
      [...container.querySelectorAll('section')].map(
        (section) => section.querySelector('h4')?.textContent?.trim() ?? '',
      ),
    ).toEqual([
      'Kind',
      'Size',
      'Updated by',
      'Updated on',
      'Public URL',
      'File Path',
      'Used in',
      'Alternative Text',
      'Credit',
      // The section holding the button has no heading
      '',
    ]);
    expect(container.querySelector('section:last-of-type button')).toHaveTextContent(
      'Edit Metadata',
    );
  });
});
