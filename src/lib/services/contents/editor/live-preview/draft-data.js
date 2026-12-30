import { getBlobRegex } from '@sveltia/utils/file';

import { getImageReplacements } from '$lib/services/assets/data/image-references';
import { toRepoPath } from '$lib/services/backends/root-dir';
import { filterRealValues } from '$lib/services/contents/draft';
import { getVisibleValueSnapshot } from '$lib/services/contents/draft/conditions';
import { getReferencedPendingEntrySet } from '$lib/services/contents/draft/pending-entries';
import { planEntryAssetMoves } from '$lib/services/contents/draft/save/asset-move';
import { createSavingEntryData } from '$lib/services/contents/draft/save/changes';
import {
  buildCompanionFileChanges,
  getCompanionDraftsToWrite,
  prepareEntryFiles,
} from '$lib/services/contents/draft/save/companion-files';
import { applyDraftUrlSlug } from '$lib/services/contents/draft/save/entry-path';
import { getSlugs } from '$lib/services/contents/draft/slugs';
import { PROTOCOL_VERSION } from '$lib/services/contents/editor/live-preview/constants';
import { getSitePath } from '$lib/services/contents/entry/site-path';
import { getSlugKey } from '$lib/services/contents/entry/slug-key';
import { combineArrayFileChanges } from '$lib/services/contents/file/array';
import { getGitHash } from '$lib/services/utils/file';
import { unflattenKeys } from '$lib/services/utils/object';

/**
 * @import {
 * Asset,
 * Entry,
 * EntryDraft,
 * FileChange,
 * InternalCollection,
 * InternalLocaleCode,
 * } from '$lib/types/private';
 * @import { EntryAssetMovePlan } from '$lib/services/contents/draft/save/asset-move';
 */

/**
 * @typedef {object} PreviewFile
 * @property {string} path Path of the file from the repository root.
 * @property {string | null} content Text of the file, or `null` if it’s deleted.
 */

/**
 * @typedef {object} PreviewAsset
 * @property {string} path Path the file is saved to.
 * @property {Blob} file File.
 */

/**
 * What’s previewed for a draft in a locale: what saving it would write now.
 * @typedef {object} PreviewData
 * @property {string} collection Collection name.
 * @property {string} [file] Collection file name.
 * @property {InternalLocaleCode} locale Locale.
 * @property {string} slug Entry slug, which is provisional for a new entry.
 * @property {string} path Entry file path in the locale.
 * @property {string | undefined} url Root-relative path of the entry’s page, or `undefined` if the
 * `preview_path` option can’t be filled in yet.
 * @property {boolean} isNew Whether the entry is new.
 * @property {PreviewFile[]} files Files saving would write or delete, including those of the
 * entries created or edited from a Relation field.
 * @property {PreviewAsset[]} assets Files that are not in the repository yet.
 * @property {Asset[]} savingAssets Assets saving would add, and the stored ones it would refer to
 * instead of adding an identical new file.
 * @property {Map<string, string>} movedFolders Folders the entry is leaving, keyed by the old path.
 */

/**
 * Turn file changes into the files and assets to be previewed.
 * @param {FileChange[]} changes File changes.
 * @returns {{ files: PreviewFile[], assets: PreviewAsset[] }} Files and assets.
 */
export const splitChanges = (changes) => {
  /** @type {PreviewFile[]} */
  const files = [];
  /** @type {PreviewAsset[]} */
  const assets = [];

  changes.forEach(({ action, path, previousPath, data }) => {
    if (action === 'delete') {
      files.push({ path, content: null });

      return;
    }

    if (action === 'move' && previousPath) {
      files.push({ path: previousPath, content: null });
    }

    if (typeof data === 'string') {
      files.push({ path, content: data });
    } else if (data) {
      assets.push({ path, file: data });
    }
  });

  return { files, assets };
};

/**
 * Get where the files the entry is taking along come from, for the preview to find them. With the
 * `slug_field` option, folders being merged can have files renamed on the way, so each file is
 * listed by itself before the folders.
 * @param {object} args Arguments.
 * @param {InternalCollection} args.collection Collection.
 * @param {Entry} args.originalEntry Entry as it is stored now.
 * @param {Entry} args.savingEntry Entry as it would be saved.
 * @param {FileChange[]} args.changes Changes the save would make apart from the moves.
 * @param {EntryAssetMovePlan} [args.plan] Plan made beforehand for an entry with companion files.
 * @returns {Map<string, string>} New paths keyed by the old ones.
 */
const getPreviewMoves = ({ collection, originalEntry, savingEntry, changes, plan }) => {
  const { movedFolders, moves } =
    plan ??
    planEntryAssetMoves({
      collection,
      originalEntry,
      savingEntry,
      takenPaths: new Set(changes.map(({ path }) => path)),
    });

  if (!getSlugKey({ collection })) {
    return movedFolders;
  }

  return new Map([
    .../** @type {[string, string][]} */ (moves.map(({ asset, path }) => [asset.path, path])),
    ...movedFolders,
  ]);
};

/**
 * Work out what saving the draft would write now, without saving it or changing anything: no
 * auto-increment number is taken, the draft is left as it is, the event hooks aren’t called and
 * nothing is uploaded or cached.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {InternalLocaleCode} args.locale Locale shown.
 * @returns {Promise<PreviewData>} Data to be previewed.
 */
export const getPreviewData = async ({ draft, locale }) => {
  const {
    collection,
    collectionName,
    collectionFile,
    fileName,
    isIndexFile,
    originalEntry,
    isNew,
  } = draft;

  const config = collectionFile ?? collection;
  const { defaultLocale } = config._i18n;
  /** @type {Asset[]} */
  const reusedAssets = [];
  const slugs = getSlugs({ draft });

  // The companion files a save would write along with the main one
  const fileDrafts = draft.companionFiles
    ? getCompanionDraftsToWrite({ draft, slugs, recreate: false })
    : [];

  const prepared = fileDrafts.length
    ? await prepareEntryFiles({
        draft,
        fileDrafts,
        slugs,
        recreate: false,
        dryRun: true,
        reusedAssets,
      })
    : undefined;

  const { savingEntry, changes, savingAssets } = await createSavingEntryData({
    draft,
    slugs,
    runPreSave: false,
    dryRun: true,
    reusedAssets,
    ...(prepared ? { prepared: prepared.main, assetMovePlan: prepared.assetMovePlan } : {}),
  });

  if (prepared) {
    const companion = await buildCompanionFileChanges({
      draft,
      fileDrafts,
      slugs,
      prepared,
      otherReplacements: getImageReplacements({ changes, savingAssets }),
      dryRun: true,
    });

    // The same asset metadata can be changed by more than one file of the entry
    const paths = new Set(changes.map(({ path }) => path));

    changes.push(...companion.changes.filter(({ path }) => !paths.has(path)));
    savingAssets.push(...companion.savingAssets);
  }

  // The entries created or edited from a Relation field are saved along with this one, so the page
  // can refer to them before they are in the repository. They are read from the draft rather than
  // from the snapshots a save takes, which copy the files, so their blob URLs would be made again
  // on every update
  const pendingEntries = [draft, ...fileDrafts].flatMap((fileDraft) => {
    if (!fileDraft.pendingEntries?.length) {
      return [];
    }

    const referenced = getReferencedPendingEntrySet(fileDraft);

    return fileDraft.pendingEntries.filter((pendingEntry) => referenced.has(pendingEntry));
  });

  // The same entry can be referred to from more than one file, in which case the last one is saved
  const pendingChanges = [
    ...new Map(
      pendingEntries.map((pendingEntry) => [pendingEntry.entry.id, pendingEntry]),
    ).values(),
  ].flatMap((pendingEntry) => pendingEntry.changes);

  // The entries of a collection stored in one file are formatted into the whole file
  const { changes: combinedChanges } = await combineArrayFileChanges([
    ...changes,
    ...pendingChanges,
  ]);

  const { slug = savingEntry.slug, path, content } = savingEntry.locales[locale];

  const sitePath = getSitePath({
    collection,
    collectionFile,
    locale,
    slug,
    path,
    content,
    defaultContent: savingEntry.locales[defaultLocale]?.content,
    isIndexFile,
  });

  return {
    collection: collectionName,
    file: fileName,
    locale,
    slug,
    path,
    // A value filling the template can start the path with more slashes, which would make it the
    // URL of another site, e.g. `//example.com`. The URL parser also reads a backslash as a slash,
    // and drops tabs and newlines
    url: sitePath?.replace(/^[/\\\t\n\r]+/, '/'),
    isNew,
    ...splitChanges(combinedChanges),
    savingAssets: [...savingAssets, ...reusedAssets],
    movedFolders: originalEntry
      ? getPreviewMoves({
          collection,
          originalEntry,
          savingEntry,
          changes,
          plan: prepared?.assetMovePlan,
        })
      : new Map(),
  };
};

/**
 * Give the paths of files from the repository root, as the protocol does, rather than from the
 * `root_dir` the CMS works in.
 * @template {{ path: string }} T
 * @param {T[]} files Files or assets.
 * @returns {T[]} New list.
 */
const withRepoPaths = (files) => files.map((file) => ({ ...file, path: toRepoPath(file.path) }));

/**
 * Get the message asking a renderer worker to render the draft.
 * @param {PreviewData} data Data to be previewed.
 * @returns {{ type: string, path: string, url: string, files: PreviewFile[], assets:
 * PreviewAsset[] }} Message, without the ID.
 */
export const buildRenderMessage = ({ path, url, files, assets }) => ({
  type: 'sveltia-cms:render',
  path: toRepoPath(path),
  url: /** @type {string} */ (url),
  files: withRepoPaths(files),
  assets: withRepoPaths(assets),
});

/**
 * Get the message giving a page the draft. The values are given as they are in the editor, with
 * blob URLs for new files, and each of those files is listed along with where it’s saved to.
 * @param {object} args Arguments.
 * @param {EntryDraft} args.draft Entry draft.
 * @param {PreviewData} args.data Data to be previewed.
 * @returns {Promise<Record<string, any>>} Message.
 */
export const buildEntryMessage = async ({ draft, data }) => {
  const { collection, file, locale, slug, path, isNew, files, savingAssets } = data;
  const content = getVisibleValueSnapshot(draft, locale) ?? {};
  const values = filterRealValues(applyDraftUrlSlug({ draft, locale, content }));

  const blobURLs = new Set(
    Object.values(values).flatMap((value) =>
      typeof value === 'string' ? [...value.matchAll(getBlobRegex('g'))].map(([url]) => url) : [],
    ),
  );

  const assets = await Promise.all(
    [...blobURLs].map(async (url) => {
      const blob = draft.files[url]?.file;

      if (!blob) {
        return undefined;
      }

      // The same file picked twice is saved once, under the first of the blob URLs
      const sha = await getGitHash(blob);

      const asset =
        savingAssets.find(({ blobURL }) => blobURL === url) ??
        savingAssets.find((savingAsset) => savingAsset.sha === sha);

      return asset ? { path: asset.path, url, file: blob } : undefined;
    }),
  );

  return {
    type: 'sveltia-cms:entry',
    version: PROTOCOL_VERSION,
    collection,
    ...(file && { file }),
    locale,
    slug,
    path: toRepoPath(path),
    isNew,
    data: unflattenKeys(values),
    files: withRepoPaths(files),
    assets: withRepoPaths(
      /** @type {{ path: string, url: string, file: Blob }[]} */ (assets.filter(Boolean)),
    ),
  };
};
