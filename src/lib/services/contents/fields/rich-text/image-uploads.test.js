import { beforeEach, describe, expect, test, vi } from 'vitest';

import { cmsConfig } from '$lib/services/config/state';
import { processResource } from '$lib/services/contents/fields/file/process';
import {
  getRejectedFileNames,
  processResources,
} from '$lib/services/contents/fields/file/resources';
import {
  getImageSrcFieldConfig,
  insertInlineImages,
  processSelectedImages,
  sortDroppedImages,
} from '$lib/services/contents/fields/rich-text/image-uploads';
import { createConcurrencyProbe } from '$lib/test/concurrency';

vi.mock('$lib/services/contents/fields/file/process', () => ({ processResource: vi.fn() }));
vi.mock('$lib/services/contents/fields/file/resources', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  processResources: vi.fn(),
}));

/**
 * @import { MediaFieldAssetOptions } from '$lib/services/contents/fields/file/resources';
 */

describe('getImageSrcFieldConfig()', () => {
  test('returns the `src` field of the image component', () => {
    const src = { name: 'src', widget: 'image' };

    expect(
      getImageSrcFieldConfig(
        /** @type {any} */ ({ fields: [{ name: 'alt', widget: 'string' }, src] }),
      ),
    ).toBe(src);
    expect(getImageSrcFieldConfig(undefined)).toBeUndefined();
    expect(getImageSrcFieldConfig(/** @type {any} */ ({}))).toBeUndefined();
  });
});

describe('sortDroppedImages()', () => {
  const file = new File(['x'], 'photo.png', { type: 'image/png' });
  const images = [{ file, alt: 'Photo' }, { src: 'https://example.com/remote.png' }];

  /**
   * Build the asset options.
   * @param {Partial<MediaFieldAssetOptions>} [options] Options to override.
   * @returns {MediaFieldAssetOptions} Options.
   */
  const getAssetOptions = (options = {}) =>
    /** @type {MediaFieldAssetOptions} */ ({
      folderMap: /** @type {any} */ ({}),
      folder: /** @type {any} */ ({ internalPath: 'static/uploads' }),
      enabled: true,
      libraryConfig: /** @type {any} */ ({}),
      cloudServiceEntries: /** @type {any} */ ([['aws_s3', { upload: vi.fn() }]]),
      ...options,
    });

  beforeEach(() => {
    cmsConfig.current = /** @type {any} */ ({});
  });

  test('inserts every image right away when files go to the repository', () => {
    expect(
      sortDroppedImages({ images, srcFieldConfig: undefined, assetOptions: getAssetOptions() }),
    ).toEqual({ inlineImages: images, uploadFiles: [], rejected: false });
  });

  test('uploads the files to the cloud service marked as the default', () => {
    cmsConfig.current = /** @type {any} */ ({ media_libraries: { aws_s3: { default: true } } });

    expect(
      sortDroppedImages({ images, srcFieldConfig: undefined, assetOptions: getAssetOptions() }),
    ).toEqual({ inlineImages: [images[1]], uploadFiles: [file], rejected: false });
  });

  test('rejects the files when no location can take them', () => {
    expect(
      sortDroppedImages({
        images,
        srcFieldConfig: undefined,
        assetOptions: getAssetOptions({ enabled: false, cloudServiceEntries: [] }),
      }),
    ).toEqual({ inlineImages: [images[1]], uploadFiles: [], rejected: true });
    expect(
      sortDroppedImages({
        images: [images[1]],
        srcFieldConfig: undefined,
        assetOptions: getAssetOptions({ enabled: false, cloudServiceEntries: [] }),
      }),
    ).toEqual({ inlineImages: [images[1]], uploadFiles: [], rejected: false });
  });
});

describe('image insertion', () => {
  const file = new File(['x'], 'photo.png', { type: 'image/png' });
  /** @type {any} */
  const draft = { id: 'draft' };
  /** @type {any} */
  const folder = { internalPath: 'static/uploads' };
  /** @type {any} */
  const libraryConfig = { max_file_size: 1000 };
  const insertImage = vi.fn();

  /**
   * Build the arguments shared by both functions.
   * @param {() => boolean} [isCurrent] Function to check whether the content is still shown.
   * @returns {any} Arguments.
   */
  const getArgs = (isCurrent = () => true) => ({
    draft,
    folder,
    libraryConfig,
    locale: 'en',
    isCurrent,
    insertImage,
  });

  describe('insertInlineImages()', () => {
    test('saves files and inserts every image in order', async () => {
      vi.mocked(processResource).mockResolvedValue(
        /** @type {any} */ ({ value: '/uploads/a.png' }),
      );

      const { done } = await insertInlineImages({
        ...getArgs(),
        images: [{ file, alt: 'A' }, { src: 'https://example.com/b.png' }, { src: '' }],
      });

      expect(done).toBe(true);
      expect(processResource).toHaveBeenCalledExactlyOnceWith({
        draft,
        resource: { file, folder },
        libraryConfig,
        locale: 'en',
      });
      expect(insertImage.mock.calls).toEqual([
        ['/uploads/a.png', 'A'],
        ['https://example.com/b.png', ''],
      ]);
    });

    test('encodes a space in the path of a saved file', async () => {
      vi.mocked(processResource).mockResolvedValue(
        /** @type {any} */ ({ value: '/uploads/my photo.png' }),
      );

      await insertInlineImages({ ...getArgs(), images: [{ file, alt: 'A' }] });

      expect(insertImage.mock.calls).toEqual([['/uploads/my%20photo.png', 'A']]);
    });

    test('reports the files that couldn’t be used, and the credits of the others', async () => {
      const other = new File(['y'], 'big.png', { type: 'image/png' });

      vi.mocked(processResource).mockImplementation(
        async ({ resource }) =>
          /** @type {any} */ (
            resource.file === file
              ? { value: '/uploads/a.png', credit: 'Photo by A' }
              : { value: undefined, oversizedFileName: 'big.png' }
          ),
      );

      expect(
        await insertInlineImages({ ...getArgs(), images: [{ file }, { file: other }, { file }] }),
      ).toEqual({
        done: true,
        // The same file counts once
        credit: 'Photo by A',
        rejected: {
          oversizedFileNames: ['big.png'],
          invalidFileNames: [],
          mismatchedFileNames: [],
        },
      });
    });

    test('skips a file that couldn’t be saved', async () => {
      vi.mocked(processResource).mockResolvedValue(/** @type {any} */ ({ value: undefined }));

      expect((await insertInlineImages({ ...getArgs(), images: [{ file }] })).done).toBe(true);
      expect(insertImage).not.toHaveBeenCalled();
    });

    test('stops once the editor shows other content', async () => {
      vi.mocked(processResource).mockResolvedValue(
        /** @type {any} */ ({ value: '/uploads/a.png' }),
      );

      const { done } = await insertInlineImages({
        ...getArgs(() => false),
        images: [{ file }, { src: 'https://example.com/b.png' }],
      });

      expect(done).toBe(false);
      expect(insertImage).not.toHaveBeenCalled();
    });
    test('processes a few files at a time and inserts them in order', async () => {
      const files = [...Array(6).keys()].map((i) => new File([`${i}`], `${i}.png`));
      /** @type {Map<File, (value: any) => void>} */
      const resolvers = new Map();
      const probe = createConcurrencyProbe();

      vi.mocked(processResource).mockImplementation(
        probe.track(
          ({ resource }) =>
            new Promise((resolve) => {
              resolvers.set(/** @type {File} */ (resource.file), resolve);
            }),
        ),
      );

      const promise = insertInlineImages({
        ...getArgs(),
        images: files.map((f) => ({ file: f, alt: f.name })),
      });

      await vi.waitFor(() => expect(resolvers.size).toBe(4));
      // The later files finish first, but nothing is inserted before the first one is done
      [3, 2, 1].forEach((i) => {
        /** @type {any} */ (resolvers.get(files[i]))({ value: `/uploads/${i}.png` });
      });
      await vi.waitFor(() => expect(resolvers.size).toBe(6));
      expect(insertImage).not.toHaveBeenCalled();
      [5, 4, 0].forEach((i) => {
        /** @type {any} */ (resolvers.get(files[i]))({ value: `/uploads/${i}.png` });
      });

      expect((await promise).done).toBe(true);
      expect(probe.max).toBe(4);
      expect(insertImage.mock.calls).toEqual(files.map((f, i) => [`/uploads/${i}.png`, f.name]));
    });

    test('processes identical files once and inserts each of them', async () => {
      const copy = new File(['x'], 'copy.png', { type: 'image/png' });

      vi.mocked(processResource).mockResolvedValue(/** @type {any} */ ({ value: 'blob:a' }));

      const { done } = await insertInlineImages({
        ...getArgs(),
        images: [
          { file, alt: 'A' },
          { file: copy, alt: 'B' },
        ],
      });

      expect(done).toBe(true);
      expect(processResource).toHaveBeenCalledOnce();
      expect(insertImage.mock.calls).toEqual([
        ['blob:a', 'A'],
        ['blob:a', 'B'],
      ]);
    });

    test('waits for an image to be inserted before inserting the next one', async () => {
      /** @type {string[]} */
      const log = [];

      const insertAsync = vi.fn(async (/** @type {string} */ src) => {
        log.push(`start ${src}`);
        await Promise.resolve();
        log.push(`end ${src}`);
      });

      await insertInlineImages({
        ...getArgs(),
        insertImage: insertAsync,
        images: [{ src: 'a.png' }, { src: 'b.png' }],
      });

      expect(log).toEqual(['start a.png', 'end a.png', 'start b.png', 'end b.png']);
    });

    test('doesn’t process the files left once the editor shows other content', async () => {
      let current = true;
      const files = [...Array(6).keys()].map((i) => new File([`${i}`], `${i}.png`));

      vi.mocked(processResource).mockImplementation(async () => {
        await Promise.resolve();
        current = false;

        return /** @type {any} */ ({ value: '/uploads/a.png' });
      });

      const { done } = await insertInlineImages({
        ...getArgs(() => current),
        images: files.map((f) => ({ file: f })),
      });

      expect(done).toBe(false);
      // The first four had started by then
      expect(processResource).toHaveBeenCalledTimes(4);
      expect(insertImage).not.toHaveBeenCalled();
    });

    test('throws the first failure without leaving the later ones unhandled', async () => {
      const other = new File(['y'], 'other.png', { type: 'image/png' });

      vi.mocked(processResource)
        .mockRejectedValueOnce(new Error('first'))
        .mockRejectedValueOnce(new Error('second'));

      await expect(
        insertInlineImages({ ...getArgs(), images: [{ file }, { file: other }] }),
      ).rejects.toThrow('first');
    });
  });

  describe('processSelectedImages()', () => {
    /** @type {any[]} */
    const resources = [{ file }, { url: 'https://example.com/c.png' }, { file }];
    const noRejections = getRejectedFileNames([]);

    test('processes the resources and returns the props of the images that have a URL', async () => {
      vi.mocked(processResources).mockResolvedValue(
        /** @type {any} */ ([
          { value: '/uploads/a.png', alt: { en: 'A cat' }, credit: 'Photo by A' },
          { value: undefined, oversizedFileName: 'huge.png', credit: 'Photo by B' },
          { value: 'https://example.com/c.png', alt: { fr: 'Un chat' } },
          { value: 'https://example.com/d.png', credit: 'Photo by D' },
        ]),
      );

      expect(await processSelectedImages({ ...getArgs(), resources, accept: 'image/png' })).toEqual(
        {
          // An existing asset comes with its alternative text for the locale
          images: [
            { src: '/uploads/a.png', alt: 'A cat', credit: 'Photo by A' },
            { src: 'https://example.com/c.png', alt: '' },
            { src: 'https://example.com/d.png', alt: '', credit: 'Photo by D' },
          ],
          // Only the credits of the images inserted
          credit: 'Photo by A\nPhoto by D',
          rejected: { ...noRejections, oversizedFileNames: ['huge.png'] },
        },
      );
      expect(processResources).toHaveBeenCalledExactlyOnceWith({
        draft,
        resources,
        folder,
        libraryConfig,
        accept: 'image/png',
        locale: 'en',
      });
    });

    test('encodes a space in the path of an image, as the image field does', async () => {
      vi.mocked(processResources).mockResolvedValue(
        /** @type {any} */ ([{ value: '/uploads/my photo.png' }]),
      );

      expect(await processSelectedImages({ ...getArgs(), resources: [{ file }] })).toEqual({
        images: [{ src: '/uploads/my%20photo.png', alt: '' }],
        credit: '',
        rejected: noRejections,
      });
    });

    test('returns nothing once the editor shows other content', async () => {
      vi.mocked(processResources).mockResolvedValue(
        /** @type {any} */ ([{ value: undefined, oversizedFileName: 'huge.png' }]),
      );

      expect(await processSelectedImages({ ...getArgs(() => false), resources })).toEqual({
        images: [],
        credit: '',
        rejected: noRejections,
      });
    });
  });
});
