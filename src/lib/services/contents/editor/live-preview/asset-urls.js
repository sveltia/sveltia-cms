import { getAssetByInternalPath } from '$lib/services/assets';
import { createDisplayBlobURL, getAssetBlob } from '$lib/services/assets/info';
import { fromRepoPath } from '$lib/services/backends/root-dir';
import { getPathInMovedFolder } from '$lib/services/contents/draft/save/moved-folders';
import { ASSET_URL_PREFIX } from '$lib/services/contents/editor/live-preview/constants';
import { getEntryAssetVersion } from '$lib/services/workflow/assets';

/**
 * @import { Asset, Entry } from '$lib/types/private';
 * @import { PreviewAsset } from '$lib/services/contents/editor/live-preview/draft-data';
 */

/**
 * Regular expression matching an asset URL a renderer has written in an attribute or style sheet.
 * It stops where the next one starts, as minified CSS can have several without any space.
 */
const ASSET_URL_REGEX = /\/@sveltia-cms\/asset\/(?:(?!\/@sveltia-cms\/)[^\s"<>?#,\\])+/g;

/**
 * The same, along with the query string following the URL, if any.
 */
const ASSET_URL_QUERY_REGEX = new RegExp(
  `(${ASSET_URL_REGEX.source})(\\?[^\\s"'<>#,\\\\();]*)?`,
  'g',
);

/**
 * How many times a URL is cut back to find where it ends. There is a limit because content can hold
 * a text of any length that looks like a URL.
 */
const MAX_CUTS = 50;

/**
 * Get the path of a file from its URL.
 * @param {string} url Asset URL.
 * @returns {string | undefined} Path, or `undefined` if the URL isn’t well formed.
 */
export const getAssetPath = (url) => {
  try {
    return url.slice(ASSET_URL_PREFIX.length).split('/').map(decodeURIComponent).join('/');
  } catch {
    return undefined;
  }
};

/**
 * Get all the elements of a tree, those in templates included, which hold the declarative shadow
 * roots.
 * @param {Document | DocumentFragment} root Tree.
 * @returns {Element[]} Elements.
 */
const getAllElements = (root) =>
  [...root.querySelectorAll('*')].flatMap((element) => {
    const { content } = /** @type {HTMLTemplateElement} */ (element);

    // Only an HTML `<template>` element has a content fragment
    return element.localName === 'template' && content
      ? [element, ...getAllElements(content)]
      : [element];
  });

/**
 * Find the values holding asset URLs in a document.
 * @param {Document} doc Document.
 * @returns {{ get: () => string, set: (value: string) => void }[]} Accessors of the values.
 */
const findValues = (doc) => [
  ...getAllElements(doc).flatMap((element) =>
    [...element.attributes]
      .filter(({ value }) => value.includes(ASSET_URL_PREFIX))
      .map((attribute) => ({
        /**
         * Get the value.
         * @returns {string} Value.
         */
        get: () => attribute.value,
        /**
         * Set the value.
         * @param {string} value Value.
         */
        set: (value) => {
          attribute.value = value;
        },
      })),
  ),
  ...getAllElements(doc)
    .filter((element) => element.localName === 'style')
    .filter(({ textContent }) => textContent?.includes(ASSET_URL_PREFIX))
    .map((element) => ({
      /**
       * Get the style sheet.
       * @returns {string} CSS code.
       */
      get: () => /** @type {string} */ (element.textContent),
      /**
       * Set the style sheet.
       * @param {string} value CSS code.
       */
      set: (value) => {
        element.textContent = value;
      },
    })),
];

/**
 * Create a resolver of asset URLs, which keeps the blob URLs it has made while they are used.
 * @returns {{
 * resolve: (args: { doc: Document, assets: PreviewAsset[],
 * movedFolders: Map<string, string>, entry?: Entry }) => Promise<() => void>,
 * dispose: () => void,
 * }} Resolver.
 */
export const createAssetURLResolver = () => {
  /** @type {Map<Blob | string, Promise<string | undefined>>} Blob URLs, keyed by file. */
  const urls = new Map();
  let disposed = false;
  let generation = 0;

  /**
   * Get the file to be shown for a path: a new one, or else the saved one.
   * @param {string} path File path.
   * @param {PreviewAsset[]} assets New files.
   * @param {Map<string, string>} movedFolders Folders the entry is leaving.
   * @param {Entry | undefined} entry Entry being previewed, which decides the version of an
   * Editorial Workflow asset.
   * @returns {{ key: Blob | string, getBlob: () => Promise<Blob> } | undefined} File.
   */
  const findFile = (path, assets, movedFolders, entry) => {
    const unsaved = assets.find((asset) => asset.path === path)?.file;

    if (unsaved) {
      return {
        key: unsaved,
        /**
         * Get the new file.
         * @returns {Promise<Blob>} File.
         */
        getBlob: async () => unsaved,
      };
    }

    // A file still in the folder the entry is moving from
    const oldPath = [...movedFolders]
      .map(([oldFolder, newFolder]) =>
        // A file renamed on the way is listed by itself, before the folders
        newFolder === path ? oldFolder : getPathInMovedFolder(path, newFolder, oldFolder),
      )
      .find(Boolean);

    /**
     * Get the saved asset the entry has at a path.
     * @param {string} assetPath Path.
     * @returns {Asset | undefined} Asset.
     */
    const find = (assetPath) => getEntryAssetVersion(getAssetByInternalPath(assetPath), entry);
    const asset = find(path) ?? (oldPath ? find(oldPath) : undefined);

    if (!asset) {
      return undefined;
    }

    return {
      key: `${asset.path}\n${asset.sha}`,
      /**
       * Get the saved file.
       * @returns {Promise<Blob>} File.
       */
      getBlob: () => getAssetBlob(asset),
    };
  };

  /**
   * Revoke a blob URL once it’s made.
   * @param {Promise<string | undefined>} promise URL.
   */
  const revoke = (promise) => {
    promise.then((url) => url && URL.revokeObjectURL(url));
  };

  return {
    /**
     * Replace the asset URLs in a document.
     * @param {object} args Arguments.
     * @param {Document} args.doc Document, modified in place.
     * @param {PreviewAsset[]} args.assets New files.
     * @param {Map<string, string>} args.movedFolders Folders the entry is leaving.
     * @param {Entry} [args.entry] Entry being previewed, published or not.
     * @returns {Promise<() => void>} Function to call once the document is shown, which revokes the
     * blob URLs it doesn’t use.
     */
    resolve: async ({ doc, assets, movedFolders, entry }) => {
      generation += 1;

      const currentGeneration = generation;
      const values = findValues(doc);
      /** @type {Set<Blob | string>} */
      const used = new Set();
      /** @type {Map<string, { blobURL: string, suffix: string }>} */
      const resolved = new Map();
      const tokens = new Set(values.flatMap(({ get }) => get().match(ASSET_URL_REGEX) ?? []));

      await Promise.all(
        [...tokens].map(async (token) => {
          // A URL in a style sheet or `url()` can be followed by punctuation not part of it, like
          // `);color:red}`, so it’s cut back until a file is found. A semicolon is never part of
          // it, as it would have been encoded
          let [url] = token.split(';', 1);
          let file;

          for (let cuts = 0; cuts <= MAX_CUTS; cuts += 1) {
            const path = getAssetPath(url);

            // A renderer writes the path from the repository root
            file =
              path === undefined
                ? undefined
                : findFile(fromRepoPath(path), assets, movedFolders, entry);

            const end = Math.max(url.lastIndexOf(')'), url.lastIndexOf("'"));

            if (file || end < 0) {
              break;
            }

            url = url.slice(0, end);
          }

          if (!file) {
            return;
          }

          const { key, getBlob } = file;
          let promise = urls.get(key);

          if (!promise) {
            promise = getBlob()
              .then(createDisplayBlobURL)
              .catch((ex) => {
                // eslint-disable-next-line no-console
                console.error(ex);
                urls.delete(key);

                return undefined;
              });
            urls.set(key, promise);
          }

          used.add(key);

          const blobURL = await promise;

          if (blobURL) {
            resolved.set(token, { blobURL, suffix: token.slice(url.length) });
          }
        }),
      );

      values.forEach(({ get, set }) => {
        set(
          get().replace(ASSET_URL_QUERY_REGEX, (match, token, query = '') => {
            const result = resolved.get(token);

            if (!result) {
              return match;
            }

            const { blobURL, suffix } = result;

            // A blob URL with a query string can’t be loaded, so the one of the asset URL is
            // dropped. With other text in between, the query string belongs to something else
            return suffix ? `${blobURL}${suffix}${query}` : blobURL;
          }),
        );
      });

      // Disposed while the files were being read
      if (disposed) {
        urls.forEach(revoke);
        urls.clear();
      }

      return () => {
        // A later document may use what this one doesn’t
        if (currentGeneration !== generation) {
          return;
        }

        [...urls].forEach(([key, promise]) => {
          if (!used.has(key)) {
            urls.delete(key);
            revoke(promise);
          }
        });
      };
    },
    /**
     * Revoke all the blob URLs.
     */
    dispose: () => {
      disposed = true;
      urls.forEach(revoke);
      urls.clear();
    },
  };
};
