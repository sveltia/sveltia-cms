import { getImageCreationLocationName } from '$lib/services/assets/browser/locations.svelte';

/**
 * @import { Locations } from '$lib/services/assets/browser/locations.svelte';
 * @import { ImageCreationMethod } from '$lib/services/assets/image-creation/methods';
 */

/**
 * What a {@link NewFileStore} is made from.
 * @typedef {object} NewFileStoreOptions
 * @property {Locations} locations Locations offered in the dialog.
 * @property {() => void} onLeave Called once the location the file goes to has been selected, to
 * clear what belongs to the previous one, such as the selection.
 * @property {(file: File) => Promise<boolean>} addFile Function adding the file to the selected
 * repository folder, and returning whether it’s been added. It’s not if the user declines to
 * replace an existing file.
 * @property {(file: File) => void} queueFile Function leaving the file to the selected cloud
 * storage service, which uploads it once it can, with {@link NewFileStore.upload}.
 * @property {() => void} onReturn Called once the original location has been selected again, as the
 * file couldn’t be added to the repository folder.
 * @property {() => void} onSettle Called once the panel shown has been replaced, to take care of
 * the focus.
 */

/**
 * Takes a new file, retrieved from a URL or created in the Select Assets dialog, to the location
 * files dropped on the field go to, and back to where it comes from if it can’t be stored there.
 * Created with {@link createNewFileStore}.
 * @typedef {object} NewFileStore
 * @property {ImageCreationMethod | undefined} panelMethod Way to create an image whose panel is to
 * be rendered: the selected one, or, hidden, the one the image being stored was created with, so
 * the image isn’t lost until it’s stored.
 * @property {(file: File) => Promise<void>} store Store a file. Neither retrieving nor creating one
 * is offered without a location to store it.
 * @property {(upload: () => Promise<boolean>) => Promise<void>} upload Run the given function,
 * which uploads the files waiting for the cloud storage service and returns whether they’ve been
 * uploaded. If an image created in the dialog couldn’t be, go back to it, so the user can try
 * again.
 * @property {() => void} release Let go of the image being stored, as the user has moved on.
 */

/**
 * Create the state of storing a new file.
 * @param {NewFileStoreOptions} options Options.
 * @returns {NewFileStore} Store.
 */
export const createNewFileStore = ({
  locations,
  onLeave,
  addFile,
  queueFile,
  onReturn,
  onSettle,
}) => {
  /**
   * File being stored, if any, and the way it was created, unless it was retrieved from a URL. Each
   * one is an object of its own, which tells whether the user has moved on in the meantime.
   * @type {{ method: ImageCreationMethod | undefined } | undefined}
   */
  let storing = $state.raw();

  return {
    /* eslint-disable jsdoc/require-jsdoc -- described in the type */
    get panelMethod() {
      return locations.creationMethod ?? storing?.method;
    },
    store: async (file) => {
      const originalName = locations.current;
      const current = { method: locations.creationMethod };

      storing = current;
      locations.current = /** @type {string} */ (locations.newFileLocationName);
      onLeave();

      if (locations.folderKey === undefined) {
        queueFile(file);
        onSettle();

        return;
      }

      let added = false;

      try {
        added = await addFile(file);
      } finally {
        // The user may have closed the dialog or selected another location in the meantime
        if (storing === current) {
          if (!added) {
            locations.current = originalName;
            onReturn();
          }

          storing = undefined;
          onSettle();
        }
      }
    },
    upload: async (upload) => {
      const current = storing;
      const uploaded = await upload();

      // The files weren’t created here, or the user has moved on in the meantime
      if (!current?.method || storing !== current) {
        return;
      }

      if (!uploaded) {
        locations.current = getImageCreationLocationName(current.method.name);
        onSettle();
      }

      storing = undefined;
    },
    release: () => {
      storing = undefined;
    },
    /* eslint-enable jsdoc/require-jsdoc */
  };
};
