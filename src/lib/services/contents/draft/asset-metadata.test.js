// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { hasReadonlyAsset } from '$lib/services/assets/folders';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import {
  canEditDraftAssetMetadata,
  getDraftAssetMetadata,
  getDraftAssetMetadataChanges,
  getSavableAssetMetadata,
  updateDraftAssetMetadata,
} from '$lib/services/contents/draft/asset-metadata';
import { getDefaultMediaLibraryOptions } from '$lib/services/integrations/media-libraries/default';
import { getUnpublishedEntryByDraft, isWorkflowDraft } from '$lib/services/workflow';
import { getUsedAssetPaths } from '$lib/services/workflow/assets';

vi.mock('$lib/services/assets/folders', async (importOriginal) => ({
  ...(await importOriginal()),
  hasReadonlyAsset: vi.fn(() => false),
}));
vi.mock('$lib/services/integrations/media-libraries/default', () => ({
  getDefaultMediaLibraryOptions: vi.fn(() => ({ config: { metadata: true } })),
}));
vi.mock('$lib/services/workflow', () => ({
  getUnpublishedEntryByDraft: vi.fn(),
  isWorkflowDraft: vi.fn(() => false),
}));
vi.mock('$lib/services/workflow/assets', () => ({
  getUsedAssetPaths: vi.fn((_entry, _companions, paths) => new Set(paths)),
}));

/**
 * @import { EntryDraft } from '$lib/types/private';
 */

const asset = /** @type {any} */ ({ path: 'static/barn.jpg' });
const savingEntry = /** @type {any} */ ({});
/**
 * Create a draft.
 * @param {Record<string, any>} [props] Properties to add.
 * @returns {EntryDraft} Draft.
 */
const createDraft = (props = {}) => /** @type {any} */ ({ files: {}, assetMetadata: {}, ...props });

/**
 * Set the metadata files on the configured branch.
 * @param {Record<string, Record<string, any>>} map Metadata keyed by asset path.
 */
const setMetadata = (map) => {
  assetMetadataFiles.current = Object.entries(map).map(([path, data]) => ({
    path: `.sveltia/media/${path}.json`,
    name: `${path}.json`,
    sha: `sha-${path}`,
    size: 0,
    text: JSON.stringify(data),
    type: 'assetMetadata',
  }));
};

/**
 * Set the files of the pull request of the draft’s entry.
 * @param {any[]} files Files.
 */
const setBranchFiles = (files) => {
  vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(
    /** @type {any} */ ({ workflow: { pullRequest: { files } } }),
  );
};

const VALUES = { credit: 'Photo by Joe', alt: { en: 'A red barn' } };

beforeEach(() => {
  vi.mocked(getUnpublishedEntryByDraft).mockReturnValue(undefined);
});

afterEach(() => {
  assetMetadataFiles.current = [];
});

describe('canEditDraftAssetMetadata()', () => {
  test('needs the metadata option, and a saved asset outside a read-only folder or a file', () => {
    const draft = createDraft({ files: { 'blob:a': { file: new File([], 'a.jpg') } } });

    expect(canEditDraftAssetMetadata(draft, { value: '/barn.jpg', asset })).toBe(true);
    expect(canEditDraftAssetMetadata(draft, { value: 'blob:a' })).toBe(true);
    expect(canEditDraftAssetMetadata(draft, { value: 'blob:b' })).toBe(false);

    // The text of the metadata file on the branch isn’t known, so it would be lost
    setBranchFiles([{ path: '.sveltia/media/static/barn.jpg.json', sha: 'other', deleted: false }]);
    expect(canEditDraftAssetMetadata(draft, { value: '/barn.jpg', asset })).toBe(false);
    setBranchFiles([]);

    vi.mocked(hasReadonlyAsset).mockReturnValueOnce(true);
    expect(canEditDraftAssetMetadata(draft, { value: '/barn.jpg', asset })).toBe(false);

    // An entry created from a Relation field
    expect(
      canEditDraftAssetMetadata(createDraft({ quickAddHost: {} }), { value: '/barn.jpg', asset }),
    ).toBe(false);

    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValueOnce(
      /** @type {any} */ ({ config: { metadata: false } }),
    );
    expect(canEditDraftAssetMetadata(draft, { value: '/barn.jpg', asset })).toBe(false);
  });
});

describe('canEditDraftAssetMetadata() with Editorial Workflow', () => {
  afterEach(() => {
    vi.mocked(isWorkflowDraft).mockReturnValue(false);
  });

  test('only takes an asset the pull request uploads, or a file', () => {
    const draft = createDraft({ files: { 'blob:a': { file: new File([], 'a.jpg') } } });

    vi.mocked(isWorkflowDraft).mockReturnValue(true);

    // No pull request yet
    expect(canEditDraftAssetMetadata(draft, { value: '/barn.jpg', asset })).toBe(false);
    expect(canEditDraftAssetMetadata(draft, { value: 'blob:a' })).toBe(true);

    setBranchFiles([{ path: 'static/barn.jpg', sha: '', deleted: false }]);
    expect(canEditDraftAssetMetadata(draft, { value: '/barn.jpg', asset })).toBe(true);

    // Removed or only moved by the pull request
    setBranchFiles([{ path: 'static/barn.jpg', sha: '', deleted: true }]);
    expect(canEditDraftAssetMetadata(draft, { value: '/barn.jpg', asset })).toBe(false);
    setBranchFiles([
      { path: 'static/barn.jpg', sha: '', deleted: false, previousPath: 'static/a.jpg' },
    ]);
    expect(canEditDraftAssetMetadata(draft, { value: '/barn.jpg', asset })).toBe(false);
    setBranchFiles([{ path: 'static/barn.jpg', sha: '', deleted: false, renamed: true }]);
    expect(canEditDraftAssetMetadata(draft, { value: '/barn.jpg', asset })).toBe(false);
  });

  test('drops the edits of an asset the pull request doesn’t upload', () => {
    const draft = createDraft({ assetMetadata: { 'static/barn.jpg': VALUES } });

    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    setBranchFiles([{ path: 'content/posts/a.md', sha: '', deleted: false }]);

    expect(getDraftAssetMetadataChanges({ draft, changes: [], savingEntry })).toEqual([]);

    setBranchFiles([{ path: 'static/barn.jpg', sha: '', deleted: false }]);

    expect(getDraftAssetMetadataChanges({ draft, changes: [], savingEntry })).toEqual([
      expect.objectContaining({ action: 'create', path: '.sveltia/media/static/barn.jpg.json' }),
    ]);
  });
});

describe('getSavableAssetMetadata()', () => {
  afterEach(() => {
    vi.mocked(isWorkflowDraft).mockReturnValue(false);
  });

  test('keeps the edits that can still be saved', () => {
    const edits = { 'static/barn.jpg': VALUES, 'static/kite.jpg': VALUES };

    expect(getSavableAssetMetadata(createDraft(), edits)).toEqual(edits);

    // Only an asset the pull request uploads
    vi.mocked(isWorkflowDraft).mockReturnValue(true);
    setBranchFiles([{ path: 'static/kite.jpg', sha: '', deleted: false }]);
    expect(getSavableAssetMetadata(createDraft(), edits)).toEqual({
      'static/kite.jpg': VALUES,
    });

    // The option turned off
    vi.mocked(getDefaultMediaLibraryOptions).mockReturnValueOnce(
      /** @type {any} */ ({ config: { metadata: false } }),
    );
    expect(getSavableAssetMetadata(createDraft(), edits)).toEqual({});
  });
});

describe('getDraftAssetMetadata()', () => {
  test('gets the metadata of an unsaved file', () => {
    const draft = createDraft({ files: { 'blob:a': { metadata: { credit: 'A' } } } });

    expect(getDraftAssetMetadata(draft, { value: 'blob:a' })).toEqual({ credit: 'A' });
    expect(getDraftAssetMetadata(draft, { value: 'blob:b' })).toBe(undefined);
  });

  test('gets the metadata of a saved asset, with the edits made in the draft', () => {
    const draft = createDraft();

    expect(getDraftAssetMetadata(draft, { value: '', asset })).toBe(undefined);

    setMetadata({ 'static/barn.jpg': { credit: 'Photo by Jane', tags: ['farm'] } });
    expect(getDraftAssetMetadata(draft, { value: '', asset })).toEqual({
      credit: 'Photo by Jane',
      tags: ['farm'],
    });

    draft.assetMetadata = { 'static/barn.jpg': VALUES };
    expect(getDraftAssetMetadata(draft, { value: '', asset })).toEqual({
      credit: 'Photo by Joe',
      alt: { en: 'A red barn' },
      tags: ['farm'],
    });
  });

  test('takes the metadata on the pull request branch of the entry', () => {
    const draft = createDraft();

    setMetadata({ 'static/barn.jpg': { credit: 'Photo by Jane' } });
    setBranchFiles([
      {
        path: '.sveltia/media/static/barn.jpg.json',
        sha: 'branch',
        text: JSON.stringify({ credit: 'Photo by Ana' }),
        deleted: false,
      },
    ]);
    expect(getDraftAssetMetadata(draft, { value: '', asset })).toEqual({ credit: 'Photo by Ana' });

    // Deleted on the branch
    setBranchFiles([{ path: '.sveltia/media/static/barn.jpg.json', sha: '', deleted: true }]);
    expect(getDraftAssetMetadata(draft, { value: '', asset })).toBe(undefined);

    // Without its text, which is that of the published file with the same Git object ID
    setBranchFiles([
      {
        path: '.sveltia/media/static/barn.jpg.json',
        sha: 'sha-static/barn.jpg',
        deleted: false,
      },
    ]);
    expect(getDraftAssetMetadata(draft, { value: '', asset })).toEqual({
      credit: 'Photo by Jane',
    });

    // Not changed on the branch
    setBranchFiles([{ path: 'content/posts/a.md', sha: '', deleted: false }]);
    expect(getDraftAssetMetadata(draft, { value: '', asset })).toEqual({
      credit: 'Photo by Jane',
    });
  });
});

describe('updateDraftAssetMetadata()', () => {
  test('updates the metadata of an unsaved file, or removes it once empty', () => {
    const draft = createDraft({
      files: { 'blob:a': { metadata: { credit: 'A', source: { service: 'pexels' } } } },
    });

    updateDraftAssetMetadata(draft, { value: 'blob:a' }, VALUES);
    expect(draft.files['blob:a'].metadata).toEqual({
      credit: 'Photo by Joe',
      source: { service: 'pexels' },
      alt: { en: 'A red barn' },
    });

    draft.files['blob:b'] = /** @type {any} */ ({});
    updateDraftAssetMetadata(draft, { value: 'blob:b' }, { credit: '', alt: {} });
    expect(draft.files['blob:b']).toEqual({});
    updateDraftAssetMetadata(draft, { value: 'blob:b' }, VALUES);
    expect(draft.files['blob:b'].metadata).toEqual({
      credit: 'Photo by Joe',
      alt: { en: 'A red barn' },
    });
    updateDraftAssetMetadata(draft, { value: 'blob:b' }, { credit: '', alt: { en: '' } });
    expect(draft.files['blob:b']).toEqual({});
  });

  test('keeps the edits of a saved asset, combined with the earlier ones', () => {
    const draft = createDraft({ assetMetadata: undefined });

    setMetadata({ 'static/barn.jpg': { credit: 'Photo by Jane' } });

    updateDraftAssetMetadata(draft, { value: '', asset }, { ...VALUES, fields: { year: 1902 } });
    updateDraftAssetMetadata(
      draft,
      { value: '', asset },
      { credit: 'Photo by Ana', alt: { en: 'A barn' }, fields: { location: 'Hokkaido' } },
    );

    expect(draft.assetMetadata).toEqual({
      'static/barn.jpg': {
        credit: 'Photo by Ana',
        alt: { en: 'A barn' },
        fields: { year: 1902, location: 'Hokkaido' },
      },
    });

    // Back to the metadata as it is
    updateDraftAssetMetadata(
      draft,
      { value: '', asset },
      { credit: 'Photo by Jane', alt: { en: '' }, fields: { year: '', location: '' } },
    );

    expect(draft.assetMetadata).toEqual({});

    // Nothing to write for an asset without metadata
    updateDraftAssetMetadata(
      draft,
      { value: '', asset: /** @type {any} */ ({ path: 'static/new.jpg' }) },
      {
        credit: '',
        alt: {},
      },
    );
    expect(draft.assetMetadata).toEqual({});

    // A file that can’t be read is written anew
    assetMetadataFiles.current = [
      {
        path: '.sveltia/media/static/barn.jpg.json',
        name: 'barn.jpg.json',
        sha: 'broken',
        size: 0,
        text: '{',
        type: 'assetMetadata',
      },
    ];
    updateDraftAssetMetadata(draft, { value: '', asset }, VALUES);
    expect(draft.assetMetadata).toEqual({ 'static/barn.jpg': VALUES });
  });
});

describe('getDraftAssetMetadataChanges()', () => {
  test('writes the edits of the assets in place', () => {
    const draft = createDraft({
      assetMetadata: {
        'static/barn.jpg': VALUES,
        'static/new.jpg': VALUES,
        'static/gone.jpg': { credit: '', alt: {} },
        'static/same.jpg': { credit: 'A', alt: {} },
        // Nothing to write
        'static/empty.jpg': { credit: '', alt: {} },
      },
    });

    setMetadata({
      'static/barn.jpg': { credit: 'Photo by Jane' },
      'static/gone.jpg': { credit: 'B' },
      'static/same.jpg': { credit: 'A' },
    });

    // The file of `same.jpg` is written by hand, without the formatting the CMS uses, but holds the
    // same metadata
    expect(getDraftAssetMetadataChanges({ draft, changes: [], savingEntry })).toEqual([
      {
        action: 'update',
        path: '.sveltia/media/static/barn.jpg.json',
        previousSha: 'sha-static/barn.jpg',
        data: '{\n  "credit": "Photo by Joe",\n  "alt": {\n    "en": "A red barn"\n  }\n}\n',
      },
      {
        action: 'create',
        path: '.sveltia/media/static/new.jpg.json',
        data: '{\n  "credit": "Photo by Joe",\n  "alt": {\n    "en": "A red barn"\n  }\n}\n',
      },
      {
        action: 'delete',
        path: '.sveltia/media/static/gone.jpg.json',
        previousSha: 'sha-static/gone.jpg',
      },
    ]);

    expect(
      getDraftAssetMetadataChanges({
        draft: createDraft({ assetMetadata: undefined }),
        changes: [],
        savingEntry,
      }),
    ).toEqual([]);
  });

  test('drops the edits of an asset deleted, or no longer used', () => {
    const draft = createDraft({ assetMetadata: { 'static/barn.jpg': VALUES } });

    expect(
      getDraftAssetMetadataChanges({
        draft,
        changes: [{ action: 'delete', path: 'static/barn.jpg' }],
        savingEntry,
      }),
    ).toEqual([]);

    vi.mocked(getUsedAssetPaths).mockReturnValueOnce(new Set());
    expect(getDraftAssetMetadataChanges({ draft, changes: [], savingEntry })).toEqual([]);
  });

  test('writes the edits of a moved asset at its new path', () => {
    const changes = /** @type {any[]} */ ([
      { action: 'move', path: 'static/b/barn.jpg', previousPath: 'static/a/barn.jpg' },
    ]);

    const data = '{\n  "credit": "Photo by Joe",\n  "alt": {\n    "en": "A red barn"\n  }\n}\n';
    const draft = createDraft({ assetMetadata: { 'static/a/barn.jpg': VALUES } });

    // Without metadata of its own
    expect(getDraftAssetMetadataChanges({ draft, changes, savingEntry })).toEqual([
      { action: 'create', path: '.sveltia/media/static/b/barn.jpg.json', data },
    ]);

    // With metadata of its own
    setMetadata({ 'static/a/barn.jpg': { credit: 'Photo by Jane' } });
    expect(getDraftAssetMetadataChanges({ draft, changes, savingEntry })).toEqual([
      {
        action: 'move',
        previousPath: '.sveltia/media/static/a/barn.jpg.json',
        path: '.sveltia/media/static/b/barn.jpg.json',
        previousSha: 'sha-static/a/barn.jpg',
        data,
      },
    ]);

    // Cleared
    expect(
      getDraftAssetMetadataChanges({
        draft: createDraft({ assetMetadata: { 'static/a/barn.jpg': { credit: '', alt: {} } } }),
        changes,
        savingEntry,
      }),
    ).toEqual([
      {
        action: 'delete',
        path: '.sveltia/media/static/a/barn.jpg.json',
        previousSha: 'sha-static/a/barn.jpg',
      },
    ]);

    // With a file left at the new path, which is written over
    setMetadata({
      'static/a/barn.jpg': { credit: 'Photo by Jane' },
      'static/b/barn.jpg': { credit: 'Old' },
    });
    expect(getDraftAssetMetadataChanges({ draft, changes, savingEntry })).toEqual([
      {
        action: 'update',
        path: '.sveltia/media/static/b/barn.jpg.json',
        previousSha: 'sha-static/b/barn.jpg',
        data,
      },
      {
        action: 'delete',
        path: '.sveltia/media/static/a/barn.jpg.json',
        previousSha: 'sha-static/a/barn.jpg',
      },
    ]);

    // A file left at the new path of an asset without metadata of its own
    setMetadata({ 'static/b/barn.jpg': { credit: 'Old' } });
    expect(getDraftAssetMetadataChanges({ draft, changes, savingEntry })).toEqual([
      {
        action: 'update',
        path: '.sveltia/media/static/b/barn.jpg.json',
        previousSha: 'sha-static/b/barn.jpg',
        data,
      },
    ]);
  });
});
