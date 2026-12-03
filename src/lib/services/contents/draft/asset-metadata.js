import { createAssetMetadataText } from '$lib/services/assets/data/metadata';
import { hasReadonlyAsset } from '$lib/services/assets/folders';
import {
  getAssetMetadataPath,
  getBranchAssetMetadataFile,
  parseAssetMetadata,
  serializeAssetMetadata,
} from '$lib/services/assets/metadata';
import {
  createMetadataDeleteChange,
  createMetadataWriteChange,
  isSameMetadataText,
} from '$lib/services/assets/metadata-changes';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
import { getUnpublishedEntryByDraft, isWorkflowDraft } from '$lib/services/workflow';
import { getUsedAssetPaths } from '$lib/services/workflow/assets';

/**
 * @import {
 * Asset,
 * AssetMetadata,
 * EditableAssetMetadata,
 * Entry,
 * EntryDraft,
 * FileChange,
 * } from '$lib/types/private';
 */

/**
 * @typedef {object} MetadataFile
 * @property {string} path File path.
 * @property {string} sha Git object ID of the file.
 * @property {string} [text] Text of the file, if known.
 */

/**
 * Asset in a File or Image field of a draft: a saved asset, or an unsaved file referenced with a
 * blob URL, which has no asset yet.
 * @typedef {object} DraftAssetTarget
 * @property {string} value Field value: the path of the asset, or the blob URL of the file.
 * @property {Asset} [asset] Saved asset, if the value refers to one.
 */

/**
 * Get the metadata file of the asset at the given path that a save of the given draft starts from:
 * the version on the pull request branch of the entry, if the entry has one, or the one on the
 * configured branch. See {@link getBranchAssetMetadataFile}.
 * @param {EntryDraft} draft Entry draft.
 * @param {string} assetPath Asset path.
 * @returns {MetadataFile | undefined} File, or `undefined` if the asset has none.
 */
const getBaseMetadataFile = (draft, assetPath) =>
  getBranchAssetMetadataFile(
    assetPath,
    getUnpublishedEntryByDraft(draft)?.workflow.pullRequest.files,
  );

/**
 * Check whether the metadata of the saved asset at the given path can be edited along with the
 * given draft. With Editorial Workflow, the metadata goes to the pull request of the entry and is
 * published along with it, but a reviewer doesn’t see it, while an asset’s metadata applies
 * wherever the asset is used. So only that of an asset the pull request uploads can be edited
 * there, e.g. a photo added to the entry, and the publish check refuses any other: one the pull
 * request only moves, e.g. along with the entry, keeps its metadata as published. Without the
 * workflow, the metadata of any asset can be edited, as long as the text of its metadata file is
 * known.
 * @param {EntryDraft} draft Entry draft.
 * @param {string} assetPath Asset path.
 * @returns {boolean} Result.
 */
const canEditSavedAssetMetadata = (draft, assetPath) => {
  const base = getBaseMetadataFile(draft, assetPath);

  // The content of a file whose text isn’t known would be lost when it’s written anew
  if (base && base.text === undefined) {
    return false;
  }

  return (
    !isWorkflowDraft(draft) ||
    !!getUnpublishedEntryByDraft(draft)?.workflow.pullRequest.files.some(
      ({ path, deleted, renamed, previousPath }) =>
        path === assetPath && !deleted && !renamed && !previousPath,
    )
  );
};

/**
 * Get those of the given metadata edits of the saved assets that can still be saved along with the
 * given draft, e.g. when restoring a backup taken before the `metadata` media library option was
 * turned off, or before the entry was saved to a pull request.
 * @param {EntryDraft} draft Entry draft.
 * @param {Record<string, EditableAssetMetadata>} assetMetadata Edits keyed by asset path.
 * @returns {Record<string, EditableAssetMetadata>} Edits.
 */
export const getSavableAssetMetadata = (draft, assetMetadata) =>
  getDefaultMediaLibraryOptions().config.metadata === true
    ? Object.fromEntries(
        Object.entries(assetMetadata).filter(([assetPath]) =>
          canEditSavedAssetMetadata(draft, assetPath),
        ),
      )
    : {};

/**
 * Check whether the metadata of the asset in a File or Image field of the given draft can be edited
 * in the field: the `metadata` media library option is enabled, and the value is a saved asset in
 * the repository, outside a read-only folder, or an unsaved file. The edits are saved along with
 * the entry, but not with an entry created from a Relation field, which is saved along with another
 * entry. With Editorial Workflow, a saved asset has to be one the pull request of the entry holds:
 * see {@link canEditSavedAssetMetadata}.
 * @param {EntryDraft} draft Entry draft.
 * @param {DraftAssetTarget} target Asset.
 * @returns {boolean} Result.
 */
export const canEditDraftAssetMetadata = (draft, { value, asset }) =>
  getDefaultMediaLibraryOptions().config.metadata === true &&
  !draft.quickAddHost &&
  (asset
    ? !hasReadonlyAsset([asset]) && canEditSavedAssetMetadata(draft, asset.path)
    : !!draft.files[value]);

/**
 * Get the metadata of the asset in a File or Image field of the given draft, as the Edit Metadata
 * dialog shows it: that of an unsaved file kept in the draft, or that of a saved asset with the
 * edits made in the draft applied.
 * @param {EntryDraft} draft Entry draft.
 * @param {DraftAssetTarget} target Asset.
 * @returns {AssetMetadata | undefined} Metadata, if any.
 */
export const getDraftAssetMetadata = (draft, { value, asset }) => {
  if (!asset) {
    return draft.files[value]?.metadata;
  }

  const baseText = getBaseMetadataFile(draft, asset.path)?.text;
  const values = draft.assetMetadata?.[asset.path];
  const text = values ? createAssetMetadataText({ text: baseText, values }) : baseText;

  return text ? parseAssetMetadata(text) : undefined;
};

/**
 * Combine the given metadata edits with those already made in the draft. The Edit Metadata dialog
 * only gives the custom properties it has changed, so those edited before are kept.
 * @param {EditableAssetMetadata | undefined} previous Edits made before.
 * @param {EditableAssetMetadata} values New edits.
 * @returns {EditableAssetMetadata} Edits.
 */
const mergeEdits = (previous, values) =>
  previous ? { ...previous, ...values, fields: { ...previous.fields, ...values.fields } } : values;

/**
 * Apply the given metadata edits to the asset in a File or Image field of the given draft. They’re
 * saved along with the entry: the metadata of an unsaved file goes with the file, and the edits of
 * a saved asset are kept in the draft until then. Edits that leave the metadata as it is are
 * dropped, so they don’t keep the draft modified.
 * @param {EntryDraft} draft Entry draft.
 * @param {DraftAssetTarget} target Asset.
 * @param {EditableAssetMetadata} values Edits from the Edit Metadata dialog.
 */
export const updateDraftAssetMetadata = (draft, { value, asset }, values) => {
  if (!asset) {
    const item = draft.files[value];

    /* v8 ignore next 3 -- the file is held in the draft as long as its field shows it */
    if (!item) {
      return;
    }

    const text = createAssetMetadataText({
      text: item.metadata ? serializeAssetMetadata(item.metadata) : undefined,
      values,
    });

    if (text) {
      item.metadata = parseAssetMetadata(text);
    } else {
      delete item.metadata;
    }

    return;
  }

  const baseText = getBaseMetadataFile(draft, asset.path)?.text;
  const edits = mergeEdits(draft.assetMetadata?.[asset.path], values);

  draft.assetMetadata ??= {};

  if (isSameMetadataText(createAssetMetadataText({ text: baseText, values: edits }), baseText)) {
    delete draft.assetMetadata[asset.path];
  } else {
    draft.assetMetadata[asset.path] = edits;
  }
};

/**
 * Wrap the given change in a list, which is empty if there’s no change.
 * @param {FileChange | undefined} change Change.
 * @returns {FileChange[]} Changes.
 */
const toChanges = (change) => (change ? [change] : []);

/**
 * Get the changes that save the metadata edits made in the given draft to the assets it uses. They
 * go to the pull request branch with the entry, if the entry has one. An asset the save moves, e.g.
 * one stored with the entry when the entry is renamed, has its metadata written at the new path,
 * and the edits of an asset the entry no longer uses, or the save deletes, are dropped, as they
 * would no longer belong with the entry. So are those of an asset whose metadata can’t be edited
 * with the entry under Editorial Workflow.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {FileChange[]} args.changes Changes the save makes so far, including those to the assets.
 * @param {Entry} args.savingEntry Entry being saved.
 * @returns {FileChange[]} Changes to the metadata files.
 */
export const getDraftAssetMetadataChanges = ({ draft, changes, savingEntry }) =>
  Object.entries(draft.assetMetadata ?? {}).flatMap(([assetPath, values]) => {
    if (
      changes.some(({ action, path }) => action === 'delete' && path === assetPath) ||
      // E.g. an edit restored from a backup taken before the entry was saved to a pull request
      !canEditSavedAssetMetadata(draft, assetPath)
    ) {
      return [];
    }

    const targetPath =
      changes.find(({ previousPath }) => previousPath === assetPath)?.path ?? assetPath;

    if (!getUsedAssetPaths(savingEntry, [], [targetPath]).size) {
      return [];
    }

    const base = getBaseMetadataFile(draft, assetPath);
    const text = createAssetMetadataText({ text: base?.text, values });
    const targetMetadataPath = getAssetMetadataPath(targetPath);

    if (targetPath === assetPath) {
      return toChanges(createMetadataWriteChange(base, targetMetadataPath, text));
    }

    // A file left at the new path is written over rather than moved onto, which a Git service
    // refuses
    const leftover = getBaseMetadataFile(draft, targetPath);

    if (!base || leftover) {
      return [
        ...toChanges(createMetadataWriteChange(leftover, targetMetadataPath, text)),
        ...(base ? [createMetadataDeleteChange(base)] : []),
      ];
    }

    return text === undefined
      ? [createMetadataDeleteChange(base)]
      : [
          {
            action: 'move',
            previousPath: base.path,
            path: targetMetadataPath,
            previousSha: base.sha,
            data: text,
          },
        ];
  });
