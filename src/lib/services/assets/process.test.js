import { beforeEach, describe, expect, it, vi } from 'vitest';

import { partitionProcessedFiles, processFile } from './process';

vi.mock('$lib/services/assets/info', () => ({
  hasCachedThumbnail: vi.fn(async () => false),
}));
vi.mock('$lib/services/assets/name', () => ({
  createAssetNameTemplate: vi.fn((template) => ({ template })),
  fillAssetNameTemplate: vi.fn(() => 'Filled Name.jpg'),
}));
vi.mock('$lib/services/integrations/media-libraries/default');
vi.mock('$lib/services/utils/media/image/validate', () => ({
  isValidImage: vi.fn().mockResolvedValue(true),
}));
vi.mock('$lib/services/assets/file-name');
vi.mock('$lib/services/utils/file');

/**
 * Leading bytes of a HEIC file: an ISO BMFF `ftyp` box with the `heic` major brand.
 * @type {Uint8Array<ArrayBuffer>}
 */
const HEIC_HEADER = new Uint8Array([
  0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0, 0, 0, 0, 0x6d, 0x69, 0x66, 0x31,
  0x68, 0x65, 0x69, 0x63,
]);

describe('assets/process', () => {
  beforeEach(async () => {
    vi.clearAllMocks();

    const { formatFileName } = await import('$lib/services/assets/file-name');

    vi.mocked(formatFileName).mockImplementation((name) => name.toLowerCase().replace(/\s+/g, '-'));

    const { canConvertHEIC, transformFile } =
      await import('$lib/services/integrations/media-libraries/default');

    // Default: return the original file unchanged
    vi.mocked(transformFile).mockImplementation(async (file) => file);
    // The real logic, as the whole module is mocked
    vi.mocked(canConvertHEIC).mockImplementation(
      (transformations) => !!(transformations?.heic ?? transformations?.raster_image),
    );

    const { isValidImage } = await import('$lib/services/utils/media/image/validate');

    // Default: the file is decodable. `clearAllMocks()` doesn’t reset implementations, so this is
    // reset here rather than left to leak from a test that overrides it.
    vi.mocked(isValidImage).mockResolvedValue(true);

    const { hasCachedThumbnail } = await import('$lib/services/assets/info');
    const { getGitHash } = await import('$lib/services/utils/file');

    vi.mocked(hasCachedThumbnail).mockResolvedValue(false);
    vi.mocked(getGitHash).mockResolvedValue('abc123');
  });

  describe('processFile', () => {
    it('should flag a file the browser cannot decode as invalid', async () => {
      const { isValidImage } = await import('$lib/services/utils/media/image/validate');
      const { transformFile } = await import('$lib/services/integrations/media-libraries/default');

      vi.mocked(isValidImage).mockResolvedValue(false);

      const file = new File(['ftypheic'], 'IMG_0001.jpg', { type: 'image/jpeg' });

      const result = await processFile(file, {
        transformations: /** @type {any} */ ({ raster_image: { format: 'webp' } }),
      });

      expect(result.invalid).toBe(true);
      expect(result.file).toBe(file);
      expect(result.oversized).toBe(false);
      expect(result.originalFile).toBeUndefined();
      // There’s nothing to transform, so the work is skipped
      expect(transformFile).not.toHaveBeenCalled();
    });

    it('should process at most four files at the same time across callers', async () => {
      const { isValidImage } = await import('$lib/services/utils/media/image/validate');

      const files = [...Array(6).keys()].map(
        (index) => new File(['data'], `photo-${index}.jpg`, { type: 'image/jpeg' }),
      );

      /** @type {(() => void)[]} */
      const pendingDecodes = [];

      // Hold every decode until released, so the files in flight can be counted. A file field
      // calls `processFile()` once per file, all at once, which used to decode a whole batch of
      // photos at the same time and run the tab out of memory (#1207)
      vi.mocked(isValidImage).mockImplementation(
        () =>
          new Promise((resolve) => {
            pendingDecodes.push(() => resolve(true));
          }),
      );

      const results = Promise.all(files.map((file) => processFile(file)));

      try {
        await vi.waitFor(() => expect(pendingDecodes).toHaveLength(4));
        // Give a file that would wrongly start a chance to do so
        await new Promise((resolve) => {
          setTimeout(resolve, 20);
        });
        expect(pendingDecodes).toHaveLength(4);

        pendingDecodes.splice(0).forEach((release) => release());

        await vi.waitFor(() => expect(pendingDecodes).toHaveLength(2));
        pendingDecodes.splice(0).forEach((release) => release());
      } finally {
        // Free every slot even if an assertion above fails, as the limiter is shared by the file
        vi.mocked(isValidImage).mockResolvedValue(true);
        pendingDecodes.splice(0).forEach((release) => release());
      }

      expect((await results).map(({ file }) => file)).toEqual(files);
    });

    it('should tell the validator whether HEIC images are converted', async () => {
      const { isValidImage } = await import('$lib/services/utils/media/image/validate');
      const file = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });

      await processFile(file);
      expect(isValidImage).toHaveBeenLastCalledWith(file, { convertHEIC: false });

      await processFile(file, { transformations: { jpeg: {} } });
      expect(isValidImage).toHaveBeenLastCalledWith(file, { convertHEIC: false });

      await processFile(file, { transformations: { raster_image: {} } });
      expect(isValidImage).toHaveBeenLastCalledWith(file, { convertHEIC: true });

      await processFile(file, { transformations: { heic: {} } });
      expect(isValidImage).toHaveBeenLastCalledWith(file, { convertHEIC: true });
    });

    it('should not trust a cached thumbnail for a HEIC image', async () => {
      const { isValidImage } = await import('$lib/services/utils/media/image/validate');
      const { hasCachedThumbnail } = await import('$lib/services/assets/info');

      vi.mocked(hasCachedThumbnail).mockResolvedValue(true);
      vi.mocked(isValidImage).mockResolvedValue(false);

      // A thumbnail of a HEIC photo saved with a `.jpg` extension can be generated by the library,
      // but whether the photo can be uploaded depends on the configuration
      const file = new File([HEIC_HEADER], 'IMG_0001.jpg', { type: 'image/jpeg' });
      const result = await processFile(file);

      expect(hasCachedThumbnail).not.toHaveBeenCalled();
      expect(isValidImage).toHaveBeenCalledWith(file, { convertHEIC: false });
      expect(result.invalid).toBe(true);
    });

    it('should trust a cached thumbnail instead of decoding the file again', async () => {
      const { isValidImage } = await import('$lib/services/utils/media/image/validate');
      const { hasCachedThumbnail } = await import('$lib/services/assets/info');
      const { getGitHash } = await import('$lib/services/utils/file');

      vi.mocked(hasCachedThumbnail).mockResolvedValue(true);

      const file = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });
      const result = await processFile(file, { slugify_filename: true });

      // The thumbnail is looked up by the hash of the original file, whose hash is memoized;
      // hashing the renamed copy would read the file again
      expect(getGitHash).toHaveBeenCalledWith(file);
      expect(hasCachedThumbnail).toHaveBeenCalledWith('abc123');
      expect(isValidImage).not.toHaveBeenCalled();
      expect(result.invalid).toBe(false);
      expect(result.file.name).toBe('photo.jpg');
    });

    it('should not hash a file that is not checked for validity', async () => {
      const { isValidImage } = await import('$lib/services/utils/media/image/validate');
      const { hasCachedThumbnail } = await import('$lib/services/assets/info');
      const { getGitHash } = await import('$lib/services/utils/file');
      // A video on its way to a cloud service would otherwise be read in full for nothing
      const file = new File(['content'], 'clip.mp4', { type: 'video/mp4' });
      const result = await processFile(file);

      expect(getGitHash).not.toHaveBeenCalled();
      expect(hasCachedThumbnail).not.toHaveBeenCalled();
      expect(isValidImage).not.toHaveBeenCalled();
      expect(result.invalid).toBe(false);
    });

    it('should fall back to decoding the file when the thumbnail cannot be looked up', async () => {
      const { isValidImage } = await import('$lib/services/utils/media/image/validate');
      const { hasCachedThumbnail } = await import('$lib/services/assets/info');
      const { getGitHash } = await import('$lib/services/utils/file');
      const file = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });

      // The file can’t be read any more, e.g. it was deleted after being picked
      vi.mocked(getGitHash).mockRejectedValue(
        new DOMException('The requested file could not be read', 'NotReadableError'),
      );
      vi.mocked(isValidImage).mockResolvedValue(false);

      // The batch isn’t failed; the file is reported as invalid like any other undecodable one
      await expect(processFile(file)).resolves.toMatchObject({ invalid: true });
      expect(hasCachedThumbnail).not.toHaveBeenCalled();

      vi.mocked(getGitHash).mockResolvedValue('abc123');
      vi.mocked(hasCachedThumbnail).mockRejectedValue(new Error('Database error'));
      vi.mocked(isValidImage).mockResolvedValue(true);

      await expect(processFile(file)).resolves.toMatchObject({ invalid: false });
      expect(isValidImage).toHaveBeenCalledTimes(2);
    });

    it('should return the original file unchanged with no options', async () => {
      const file = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });
      const result = await processFile(file);

      expect(result.file).toBe(file);
      expect(result.originalFile).toBeUndefined();
      expect(result.oversized).toBe(false);
    });

    it('should return the original file unchanged with empty options', async () => {
      const file = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });
      const result = await processFile(file, {});

      expect(result.file).toBe(file);
      expect(result.originalFile).toBeUndefined();
      expect(result.oversized).toBe(false);
    });

    it('should slugify the filename when slugify_filename is true', async () => {
      const { formatFileName } = await import('$lib/services/assets/file-name');

      vi.mocked(formatFileName).mockReturnValue('hello-world.jpg');

      const file = new File(['content'], 'Hello World.jpg', { type: 'image/jpeg' });
      const result = await processFile(file, { slugify_filename: true });

      expect(vi.mocked(formatFileName)).toHaveBeenCalledWith('Hello World.jpg', {
        slugificationEnabled: true,
      });
      expect(result.file.name).toBe('hello-world.jpg');
      expect(result.file).not.toBe(file);
      expect(result.originalFile).toBeUndefined();
      expect(result.oversized).toBe(false);
    });

    it('should preserve file type and lastModified when slugifying', async () => {
      const { formatFileName } = await import('$lib/services/assets/file-name');

      vi.mocked(formatFileName).mockReturnValue('my-file.png');

      const lastModified = 1700000000000;
      const file = new File(['content'], 'My File.png', { type: 'image/png', lastModified });
      const result = await processFile(file, { slugify_filename: true });

      expect(result.file.type).toBe('image/png');
      expect(result.file.lastModified).toBe(lastModified);
      expect(result.file.name).toBe('my-file.png');
    });

    it('should not slugify the filename when slugify_filename is false', async () => {
      const { formatFileName } = await import('$lib/services/assets/file-name');
      const file = new File(['content'], 'Hello World.jpg', { type: 'image/jpeg' });
      const result = await processFile(file, { slugify_filename: false });

      expect(vi.mocked(formatFileName)).not.toHaveBeenCalled();
      expect(result.file).toBe(file);
    });

    it('should fill the name template with the given entry values', async () => {
      const { fillAssetNameTemplate } = await import('$lib/services/assets/name');
      const file = new File(['content'], 'IMG 1.jpg', { type: 'image/jpeg' });
      const nameContext = { content: { release: 521 }, slug: 'hello' };

      await processFile(file, {}, { nameTemplate: 'guestpic{{release}}', nameContext });

      expect(vi.mocked(fillAssetNameTemplate)).toHaveBeenCalledWith({
        nameTemplate: { template: 'guestpic{{release}}' },
        originalName: 'IMG 1.jpg',
        ...nameContext,
      });
    });

    it('should rename the file with the given name template', async () => {
      const { formatFileName } = await import('$lib/services/assets/file-name');
      const { fillAssetNameTemplate } = await import('$lib/services/assets/name');
      const lastModified = 1700000000000;
      const file = new File(['content'], 'IMG 1.jpg', { type: 'image/jpeg', lastModified });

      const result = await processFile(
        file,
        { slugify_filename: false },
        { nameTemplate: '{{filename}}' },
      );

      expect(vi.mocked(fillAssetNameTemplate)).toHaveBeenCalledWith({
        nameTemplate: { template: '{{filename}}' },
        originalName: 'IMG 1.jpg',
      });
      // Sanitized, but not slugified
      expect(vi.mocked(formatFileName)).toHaveBeenCalledWith('Filled Name.jpg', {
        slugificationEnabled: false,
      });
      expect(result.file.name).toBe('filled-name.jpg');
      expect(result.file.type).toBe('image/jpeg');
      expect(result.file.lastModified).toBe(lastModified);
    });

    it('should slugify the name filled with the template if slugify_filename is true', async () => {
      const { formatFileName } = await import('$lib/services/assets/file-name');
      const file = new File(['content'], 'IMG 1.jpg', { type: 'image/jpeg' });

      await processFile(file, { slugify_filename: true }, { nameTemplate: '{{filename}}' });

      expect(vi.mocked(formatFileName)).toHaveBeenCalledWith('Filled Name.jpg', {
        slugificationEnabled: true,
      });
    });

    it('should apply transformations when provided', async () => {
      const { transformFile } = await import('$lib/services/integrations/media-libraries/default');
      const originalFile = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });
      const transformedFile = new File(['transformed'], 'photo.webp', { type: 'image/webp' });
      const transformations = /** @type {any} */ ({ webp: { quality: 80 } });

      vi.mocked(transformFile).mockResolvedValue(transformedFile);

      const result = await processFile(originalFile, { transformations });

      expect(vi.mocked(transformFile)).toHaveBeenCalledWith(originalFile, transformations);
      expect(result.file).toBe(transformedFile);
      expect(result.originalFile).toBe(originalFile);
      expect(result.oversized).toBe(false);
    });

    it('should set originalFile to undefined when transformation returns the same file', async () => {
      const { transformFile } = await import('$lib/services/integrations/media-libraries/default');
      const file = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });
      const transformations = /** @type {any} */ ({ jpeg: { quality: 90 } });

      // Transform returns same file instance (no actual transformation)
      vi.mocked(transformFile).mockResolvedValue(file);

      const result = await processFile(file, { transformations });

      expect(result.file).toBe(file);
      expect(result.originalFile).toBeUndefined();
    });

    it('should not call transformFile when transformations is undefined', async () => {
      const { transformFile } = await import('$lib/services/integrations/media-libraries/default');
      const file = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });
      const result = await processFile(file, { transformations: undefined });

      expect(vi.mocked(transformFile)).not.toHaveBeenCalled();
      expect(result.file).toBe(file);
    });

    it('should mark file as invalid when transformFile throws', async () => {
      // An undecodable HEIC image can’t be uploaded as is, as nothing could display it
      const { transformFile } = await import('$lib/services/integrations/media-libraries/default');

      vi.mocked(transformFile).mockRejectedValue(new Error('Failed to decode HEIC image'));

      const file = new File(['ftypheic'], 'IMG_0001.heic', { type: 'image/heic' });
      const result = await processFile(file, { transformations: { raster_image: {} } });

      expect(result).toEqual({ file, originalFile: undefined, oversized: false, invalid: true });
    });

    it('should mark file as oversized when size exceeds max_file_size', async () => {
      const file = new File(['content'], 'large.jpg', { type: 'image/jpeg' });

      Object.defineProperty(file, 'size', { value: 5000000 });

      const result = await processFile(file, { max_file_size: 1000000 });

      expect(result.oversized).toBe(true);
      expect(result.file).toBe(file);
    });

    it('should not mark file as oversized when size equals max_file_size', async () => {
      const file = new File(['content'], 'exact.jpg', { type: 'image/jpeg' });

      Object.defineProperty(file, 'size', { value: 1000000 });

      const result = await processFile(file, { max_file_size: 1000000 });

      expect(result.oversized).toBe(false);
    });

    it('should not mark file as oversized when size is below max_file_size', async () => {
      const file = new File(['content'], 'small.jpg', { type: 'image/jpeg' });

      Object.defineProperty(file, 'size', { value: 999999 });

      const result = await processFile(file, { max_file_size: 1000000 });

      expect(result.oversized).toBe(false);
    });

    it('should check oversized against transformed file size, not original', async () => {
      const { transformFile } = await import('$lib/services/integrations/media-libraries/default');
      const originalFile = new File(['content'], 'photo.jpg', { type: 'image/jpeg' });
      const transformedFile = new File(['t'], 'photo.webp', { type: 'image/webp' });
      const transformations = /** @type {any} */ ({ jpeg: { format: 'webp' } });

      Object.defineProperty(originalFile, 'size', { value: 2000000 });
      Object.defineProperty(transformedFile, 'size', { value: 500000 });

      vi.mocked(transformFile).mockResolvedValue(transformedFile);

      const result = await processFile(originalFile, { transformations, max_file_size: 1000000 });

      expect(result.file).toBe(transformedFile);
      expect(result.oversized).toBe(false);
    });

    it('should slugify before transforming', async () => {
      const { formatFileName } = await import('$lib/services/assets/file-name');
      const { transformFile } = await import('$lib/services/integrations/media-libraries/default');

      vi.mocked(formatFileName).mockReturnValue('my-photo.jpg');

      const originalFile = new File(['content'], 'My Photo.jpg', { type: 'image/jpeg' });
      const transformedFile = new File(['transformed'], 'my-photo.webp', { type: 'image/webp' });
      const transformations = /** @type {any} */ ({ jpeg: { format: 'webp' } });

      vi.mocked(transformFile).mockResolvedValue(transformedFile);

      const result = await processFile(originalFile, {
        slugify_filename: true,
        transformations,
      });

      // transformFile should receive the slugified file, not the original
      const slugifiedArg = vi.mocked(transformFile).mock.calls[0][0];

      expect(slugifiedArg.name).toBe('my-photo.jpg');
      expect(result.file).toBe(transformedFile);
      // originalFile is set to the pre-transform file (the slugified one, not the original)
      expect(result.originalFile?.name).toBe('my-photo.jpg');
    });

    it('should handle all options together with oversized transformed file', async () => {
      const { formatFileName } = await import('$lib/services/assets/file-name');
      const { transformFile } = await import('$lib/services/integrations/media-libraries/default');

      vi.mocked(formatFileName).mockReturnValue('big-file.jpg');

      const original = new File(['x'], 'Big File.jpg', { type: 'image/jpeg' });
      const transformed = new File(['xx'], 'big-file.webp', { type: 'image/webp' });
      const transformations = /** @type {any} */ ({ jpeg: { format: 'webp' } });

      Object.defineProperty(transformed, 'size', { value: 3000000 });

      vi.mocked(transformFile).mockResolvedValue(transformed);

      const result = await processFile(original, {
        slugify_filename: true,
        transformations,
        max_file_size: 1000000,
      });

      expect(result.file).toBe(transformed);
      expect(result.originalFile?.name).toBe('big-file.jpg');
      expect(result.oversized).toBe(true);
    });
  });

  describe('partitionProcessedFiles', () => {
    it('should group the files by whether they can be uploaded', () => {
      const [valid, oversized, invalid, both] = ['a', 'b', 'c', 'd'].map(
        (name) => new File([], name),
      );

      expect(
        partitionProcessedFiles([
          { file: valid, originalFile: undefined, oversized: false, invalid: false },
          { file: oversized, originalFile: undefined, oversized: true, invalid: false },
          { file: invalid, originalFile: undefined, oversized: false, invalid: true },
          { file: both, originalFile: undefined, oversized: true, invalid: true },
        ]),
      ).toEqual({
        validFiles: [valid],
        oversizedFiles: [oversized],
        invalidFiles: [invalid, both],
      });
    });
  });
});
