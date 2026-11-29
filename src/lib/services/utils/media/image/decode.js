import { createConcurrencyLimiter } from '$lib/services/utils/scheduling';

/**
 * Limit the images being decoded at full size at the same time, across every feature that does it:
 * validating a file before upload, transforming it, and generating an image thumbnail. Each feature
 * has its own queue, but they run side by side, e.g. while the Asset Library shows the thumbnails
 * of a folder a batch of photos is being uploaded to. A decoded 12-megapixel photo takes about
 * 50 MB, so a batch decoded all at once runs the tab out of memory, at which point Firefox fails to
 * decode a random valid file and Chrome crashes the tab. A video frame or a PDF page drawn for a
 * thumbnail is left out, as it’s far smaller than a photo.
 *
 * A task must not wait for another decode while holding a slot, or the two can deadlock.
 * @see https://github.com/sveltia/sveltia-cms/issues/1207
 */
export const limitImageDecoding = createConcurrencyLimiter(4);
