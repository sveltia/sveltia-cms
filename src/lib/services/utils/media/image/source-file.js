/**
 * Files an image has been made from, keyed by the new file. Drawing an image on a canvas, as when
 * it’s resized, converted or edited, drops its Exif data, which can then be read from the original.
 * @type {WeakMap<File, File>}
 */
const sourceFiles = new WeakMap();

/**
 * Remember the file an image has been made from.
 * @param {File} file New file.
 * @param {File} source File it’s been made from. Ignored if it’s the same file.
 */
export const setSourceFile = (file, source) => {
  if (file !== source) {
    sourceFiles.set(file, source);
  }
};

/**
 * Get the original of an image, however many times it’s been changed since.
 * @param {File} file File.
 * @returns {File} Original file, or the file itself if it hasn’t been made from another one.
 */
export const getSourceFile = (file) => {
  const source = sourceFiles.get(file);

  return source ? getSourceFile(source) : file;
};
