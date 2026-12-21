/**
 * Create a blob URL for a file that changes over time, e.g. to show a preview of it. A blob URL
 * keeps the whole file in memory until it’s revoked, so this is done as soon as the file is
 * replaced or gone, or the component is destroyed. Call this during component initialization, as
 * it sets up an effect.
 * @param {() => Blob | undefined} getBlob Function returning the file, if any.
 * @returns {{ readonly current: string | undefined }} Blob URL, if there is a file.
 */
export const createBlobURL = (getBlob) => {
  /** @type {string | undefined} */
  let current = $state();

  $effect(() => {
    const blob = getBlob();

    if (!blob) {
      return undefined;
    }

    const url = URL.createObjectURL(blob);

    current = url;

    return () => {
      URL.revokeObjectURL(url);
      current = undefined;
    };
  });

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described above */
    get current() {
      return current;
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};
