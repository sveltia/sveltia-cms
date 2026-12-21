import { getMediaLibraryOptions } from '$lib/services/integrations/media-libraries';

/**
 * @import { ImageCreationMethodName, MediaField } from '$lib/types/public';
 */

/**
 * Way of creating an image.
 * @typedef {object} ImageCreationMethod
 * @property {ImageCreationMethodName} name Name, which is also the key of the label under
 * `image_creation.methods` in the locale files.
 * @property {string} icon Icon name.
 * @property {() => boolean} [isSupported] Function telling whether the browser supports it. The
 * camera and the screen can only be captured in a secure context, and the screen not on most
 * phones.
 */

/**
 * All the ways of creating an image, in the order they’re listed.
 * @type {ImageCreationMethod[]}
 */
const IMAGE_CREATION_METHODS = [
  { name: 'ai', icon: 'auto_awesome' },
  {
    name: 'camera',
    icon: 'photo_camera',
    /**
     * Check if the browser can capture a camera.
     * @returns {boolean} Result.
     */
    isSupported: () => !!navigator.mediaDevices?.getUserMedia,
  },
  {
    name: 'screenshot',
    icon: 'screenshot_monitor',
    /**
     * Check if the browser can capture the screen.
     * @returns {boolean} Result.
     */
    isSupported: () => !!navigator.mediaDevices?.getDisplayMedia,
  },
  { name: 'qr_code', icon: 'qr_code_2' },
];

/**
 * Get the ways of creating an image that are offered, which can be limited, or turned off
 * altogether, with the `image_creation` media library option.
 * @param {object} [options] Options.
 * @param {MediaField} [options.fieldConfig] Field configuration. Without it, the site-level option
 * is used, e.g. for the Asset Library.
 * @returns {ImageCreationMethod[]} Methods. Empty if creating an image isn’t offered.
 */
export const getImageCreationMethods = ({ fieldConfig } = {}) => {
  const options = getMediaLibraryOptions({ libraryName: 'image_creation', fieldConfig });

  // Explicitly disabled
  if (options === false) {
    return [];
  }

  const { methods } = options;

  return IMAGE_CREATION_METHODS.filter(
    ({ name, isSupported }) =>
      (!Array.isArray(methods) || methods.includes(name)) && (isSupported?.() ?? true),
  );
};
