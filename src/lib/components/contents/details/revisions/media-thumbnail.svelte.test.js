import { beforeEach, describe, expect, test, vi } from 'vitest';

import { createMockDraft, renderWithDraft } from '$lib/test/draft';

import MediaThumbnail from './media-thumbnail.svelte';
import ValueDiff from './value-diff.svelte';

/**
 * @import { MediaField } from '$lib/types/public';
 */

const { getMediaFieldPreview } = vi.hoisted(() => ({ getMediaFieldPreview: vi.fn() }));

vi.mock('$lib/services/contents/fields/file/preview', () => ({ getMediaFieldPreview }));

/** A transparent 1×1 PNG, which loads without a network request. */
const PNG_DATA_URL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/** @type {MediaField} */
const imageField = { name: 'cover', widget: 'image' };

beforeEach(() => {
  getMediaFieldPreview.mockImplementation(async ({ value, kind }) =>
    value.includes('missing')
      ? { kind: kind ?? 'image', src: undefined }
      : { kind: kind ?? 'image', src: PNG_DATA_URL },
  );
});

describe('MediaThumbnail', () => {
  test('shows a thumbnail of the file the value refers to', async () => {
    const draft = createMockDraft({ fields: [imageField] });

    const { container } = await renderWithDraft(MediaThumbnail, {
      draft,
      props: { value: '/images/red.png', field: imageField, typedKeyPath: 'cover', locale: 'en' },
    });

    await expect.poll(() => container.querySelector('.thumbnail img')).toBeTruthy();
    expect(getMediaFieldPreview).toHaveBeenCalledWith(
      expect.objectContaining({
        value: '/images/red.png',
        // An Image field’s value is known to be an image
        kind: 'image',
        entry: draft.originalEntry,
        collectionName: draft.collectionName,
        fieldConfig: imageField,
        typedKeyPath: 'cover',
        locale: 'en',
        thumbnail: true,
      }),
    );
  });

  test('finds the file against the given draft rather than the one in the editor', async () => {
    await renderWithDraft(MediaThumbnail, {
      draft: createMockDraft({ fields: [imageField] }),
      props: {
        value: 'other.png',
        field: imageField,
        typedKeyPath: 'cover',
        draft: createMockDraft({ collectionName: 'pages', fields: [imageField] }),
      },
    });

    await expect
      .poll(() => getMediaFieldPreview.mock.calls.at(-1)?.[0])
      .toMatchObject({ value: 'other.png', collectionName: 'pages' });
  });

  test('leaves the kind of a File field’s value to be found out', async () => {
    /** @type {MediaField} */
    const fileField = { name: 'doc', widget: 'file' };

    await renderWithDraft(MediaThumbnail, {
      draft: createMockDraft({ fields: [fileField] }),
      props: { value: '/files/a.png', field: fileField, typedKeyPath: 'doc' },
    });

    await expect
      .poll(() => getMediaFieldPreview.mock.calls.at(-1)?.[0])
      .toMatchObject({ value: '/files/a.png', kind: undefined });
  });

  test('shows nothing for a file that can’t be found', async () => {
    const { container } = await renderWithDraft(MediaThumbnail, {
      draft: createMockDraft({ fields: [imageField] }),
      props: { value: '/images/missing.png', field: imageField, typedKeyPath: 'cover' },
    });

    await expect.poll(() => getMediaFieldPreview.mock.calls.length).toBeGreaterThan(0);
    expect(container.querySelector('.thumbnail')).toBeNull();
  });
});

describe('ValueDiff with files', () => {
  test('shows a thumbnail on each side that refers to a file', async () => {
    const { container } = await renderWithDraft(ValueDiff, {
      draft: createMockDraft({ fields: [imageField] }),
      props: {
        label: 'Cover',
        rows: [],
        // Not a valid language tag, but it’s the code an entry-relative path is looked up with
        locale: 'en_US',
        media: { field: imageField, typedKeyPath: 'cover', from: undefined, to: '/images/b.png' },
      },
    });

    /**
     * Get the cells of the thumbnail row.
     * @returns {Element[]} Cells.
     */
    const cells = () => [...container.querySelectorAll('.media > div')];

    await expect.poll(() => cells()[1]?.querySelector('img')).toBeTruthy();
    expect(cells()).toHaveLength(2);
    expect(getMediaFieldPreview).toHaveBeenCalledWith(expect.objectContaining({ locale: 'en_US' }));
    // Nothing on the side without a file
    expect(cells()[0].childElementCount).toBe(0);
  });
});
