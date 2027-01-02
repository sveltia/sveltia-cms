import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getAssetFolder } from '$lib/services/assets/folders';
import { assetMetadataFiles } from '$lib/services/assets/metadata';
import { allAssets } from '$lib/services/assets/state';
import { PUBLISH_REFUSED } from '$lib/services/backends/git/shared/publish-refusal';
import { allEntries, findEntryByPaths } from '$lib/services/contents';
import { getCollection } from '$lib/services/contents/collection';
import { buildNestedMoveChanges } from '$lib/services/contents/collection/nested/move';
import { getMovedFolders } from '$lib/services/contents/draft/save/moved-folders';
import { getEntryRelativeAssets } from '$lib/services/contents/entry/assets';
import { buildTargetChanges } from '$lib/services/contents/entry/cascade';
import { getRelocations } from '$lib/services/contents/entry/links/relocations';
import { collectLinkTargets, createLinkUpdater } from '$lib/services/contents/entry/links/update';
import { planCascadeDelete } from '$lib/services/contents/entry/relations/cascade/delete';
import { collectRenameTargets } from '$lib/services/contents/entry/relations/cascade/update';
import { allUnpublishedEntries } from '$lib/services/workflow';
import {
  getDisplayedAssetPaths,
  getPublishableAssetPaths,
} from '$lib/services/workflow/displayed-assets';
import {
  checkReviewedHead,
  findUnexpectedChanges,
  verifyMergeState,
} from '$lib/services/workflow/merge-checks';

/**
 * Collection folders the mocked file list knows about, by path prefix.
 */
const ENTRY_FOLDERS = {
  'content/posts/': 'posts',
  'content/pages/': 'pages',
  'content/authors/': 'authors',
  'content/tags/': 'tags',
};

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ values: true }),
);
vi.mock('$lib/services/backends/process', () => ({
  /**
   * Classify files the way the real file list does, against a fixed set of folders.
   * @param {{ path: string, name: string }[]} files Files.
   * @returns {any} File list.
   */
  createFileList: (files) => {
    const [{ path, name }] = files;

    const collectionName = Object.entries(ENTRY_FOLDERS).find(([prefix]) =>
      path.startsWith(prefix),
    )?.[1];

    return {
      entryFiles:
        collectionName && !name.startsWith('.') ? [{ path, folder: { collectionName } }] : [],
      assetFiles: !collectionName && path.startsWith('static/') ? [{ path }] : [],
    };
  },
}));
vi.mock('$lib/services/assets/folders', () => ({ getAssetFolder: vi.fn() }));
vi.mock('$lib/services/workflow/displayed-assets', () => ({
  getDisplayedAssetPaths: vi.fn(),
  getPublishableAssetPaths: vi.fn(),
}));
vi.mock('$lib/services/workflow/publishable-assets', () => ({
  /**
   * Check whether the given file suits a File field.
   * @param {any} _field Field config.
   * @param {string} path File path.
   * @returns {boolean} Result.
   */
  isSuitableAsset: (_field, path) => path.endsWith('.png'),
  /**
   * Check whether the given file is an SVG image.
   * @param {string} path File path.
   * @returns {boolean} Result.
   */
  isSVG: (path) => path.endsWith('.svg'),
}));
vi.mock('$lib/services/assets/state', () => ({ allAssets: { current: [] } }));
vi.mock('$lib/services/contents', () => ({
  allEntryFolders: { current: [] },
  allEntries: { current: [] },
  findEntryByPaths: vi.fn(),
}));
vi.mock('$lib/services/contents/collection', () => ({
  getCollection: vi.fn((name) => ({ name })),
}));
vi.mock('$lib/services/contents/collection/nested/move', () => ({
  buildNestedMoveChanges: vi.fn(async () => ({ changes: [], savingEntries: [] })),
}));
vi.mock('$lib/services/contents/draft/save/moved-folders', async (importOriginal) => ({
  .../** @type {object} */ (await importOriginal()),
  getMovedFolders: vi.fn(() => new Map()),
}));
vi.mock('$lib/services/contents/entry/assets', () => ({ getEntryRelativeAssets: vi.fn(() => []) }));
vi.mock('$lib/services/contents/entry/cascade', () => ({
  /**
   * Rewrite every file of the given targets, the way the CMS writes them.
   * @param {{ targets: any[] }} args Arguments.
   * @returns {Promise<any>} Changes.
   */
  buildTargetChanges: vi.fn(async ({ targets }) => ({
    changes: targets.flatMap((/** @type {any} */ { entry }) =>
      Object.values(entry.locales).map(({ path }) => ({
        action: 'update',
        path,
        data: `rewritten ${path}`,
      })),
    ),
    savingEntries: [],
  })),
}));
vi.mock('$lib/services/contents/collection/files', () => ({
  getCollectionFile: vi.fn((_collection, name) => (name ? { name } : undefined)),
}));
vi.mock('$lib/services/contents/entry/relations/cascade/delete', () => ({
  planCascadeDelete: vi.fn(() => ({ targets: [], blockers: [] })),
}));
vi.mock('$lib/services/contents/entry/relations/cascade/update', () => ({
  collectRenameTargets: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/entry/links/relocations', () => ({
  getRelocations: vi.fn(() => []),
}));
vi.mock('$lib/services/contents/entry/links/update', () => ({
  // No URL changes unless a test says so
  createLinkUpdater: vi.fn(() => ({
    active: false,
    /**
     * Keep an entry as is.
     * @param {any} entry Entry.
     * @returns {any} Entry.
     */
    update: (entry) => entry,
  })),
  collectLinkTargets: vi.fn(() => []),
}));

/**
 * Create a published entry.
 * @param {string} id Entry ID.
 * @param {string[]} paths Locale file paths.
 * @param {string} [subPath] Sub path.
 * @returns {any} Entry.
 */
const createPublishedEntry = (id, paths, subPath = id) => ({
  id,
  slug: id,
  subPath,
  locales: Object.fromEntries(paths.map((path, index) => [`l${index}`, { path }])),
});

/**
 * Create an unpublished entry.
 * @param {object} [args] Arguments.
 * @param {string[]} [args.paths] Locale file paths on the branch.
 * @param {string} [args.subPath] Sub path.
 * @param {string} [args.collectionName] Collection name.
 * @param {string[]} [args.previousPaths] Paths the entry occupied before the pull request.
 * @param {string} [args.headSHA] Head commit on record.
 * @param {string} [args.slug] Slug.
 * @param {string} [args.status] Workflow status.
 * @param {{ path: string, sha?: string, text?: string }[]} [args.files] Files on the branch, as
 * read at the head commit.
 * @returns {any} Entry.
 */
const createEntry = ({
  paths = ['content/posts/hello.md'],
  subPath = 'hello',
  collectionName = 'posts',
  previousPaths = [],
  headSHA = 'abc',
  slug = 'hello',
  status = 'pending_publish',
  files = [],
} = {}) => ({
  ...createPublishedEntry('draft', paths, subPath),
  slug,
  workflow: {
    collectionName,
    previousPaths,
    status,
    pullRequest: { branch: 'cms/x/y', headSHA, files },
  },
});

/**
 * Make {@link findEntryByPaths} and {@link allEntries} find the given published entries.
 * @param {any[]} entries Published entries.
 */
const mockPublishedEntries = (entries) => {
  allEntries.current = /** @type {any} */ (entries);
  vi.mocked(findEntryByPaths).mockImplementation((paths) => {
    const set = new Set(paths);

    return entries.find((entry) =>
      Object.values(entry.locales).some(({ path }) => set.has(/** @type {any} */ (path))),
    );
  });
};

/**
 * Make {@link getPublishableAssetPaths} find the given assets in the entries, as if they were
 * used in a media field or a Markdown body.
 * @param {string[]} paths Asset paths.
 */
const mockUsedAssets = (paths) => {
  vi.mocked(getPublishableAssetPaths).mockImplementation(
    async (_entry, _companions, changedPaths) =>
      new Set(changedPaths.filter((path) => paths.includes(path))),
  );
};

const mode = '100644';

describe('workflow/merge-checks', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockPublishedEntries([]);
    mockUsedAssets([]);
    vi.mocked(getAssetFolder).mockReturnValue(undefined);
    vi.mocked(getMovedFolders).mockReturnValue(new Map());
    vi.mocked(getEntryRelativeAssets).mockReturnValue([]);
    allAssets.current = [];
  });

  describe('findUnexpectedChanges', () => {
    test('allows the entry’s own files and the assets it uses, and flags anything else', async () => {
      const files = /** @type {any[]} */ ([
        { path: 'content/posts/hello.md', status: 'added', mode },
        { path: 'static/image.png', status: 'added', mode },
        { path: 'static/replaced.png', status: 'modified', mode },
        { path: 'static/moved.png', status: 'renamed', mode, previousPath: 'static/was.png' },
        // Files in a media folder that the entry doesn’t use, which nothing shows the reviewer
        { path: 'static/evil.js', status: 'added', mode },
        { path: 'static/index.html', status: 'added', mode },
        { path: 'static/logo.svg', status: 'modified', mode },
        // An asset is only removed along with an entry that is moved or deleted
        { path: 'static/old.png', status: 'removed' },
        // Code, workflows and configuration aren’t shown anywhere in the CMS
        { path: '.github/workflows/deploy.yml', status: 'added', mode },
        { path: 'src/app.js', status: 'modified', mode },
        // Nor is a Git config file, which the CMS never commits to a workflow branch
        { path: 'content/posts/.gitattributes', status: 'added', mode },
      ]);

      const entry = createEntry();

      mockUsedAssets(['static/image.png', 'static/replaced.png', 'static/moved.png']);

      expect(await findUnexpectedChanges(entry, files)).toEqual([
        'static/was.png',
        'static/evil.js',
        'static/index.html',
        'static/logo.svg',
        'static/old.png',
        '.github/workflows/deploy.yml',
        'src/app.js',
        'content/posts/.gitattributes',
      ]);

      // Looked up in one pass over the entry
      expect(getPublishableAssetPaths).toHaveBeenCalledOnce();
      expect(getPublishableAssetPaths).toHaveBeenCalledWith(
        entry,
        [],
        [
          'static/image.png',
          'static/replaced.png',
          'static/moved.png',
          'static/evil.js',
          'static/index.html',
          'static/logo.svg',
        ],
      );
    });

    test('allows the assets used by the new entries listed on the entry’s card', async () => {
      const entry = createEntry();
      const companion = createPublishedEntry('me', ['content/authors/me.md']);

      entry.workflow.companions = [{ collectionName: 'authors', entry: companion }];
      mockUsedAssets(['static/avatar.png']);

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/authors/me.md', status: 'added', mode },
          { path: 'static/avatar.png', status: 'added', mode },
        ]),
      ).toEqual([]);
      expect(getPublishableAssetPaths).toHaveBeenCalledWith(entry, entry.workflow.companions, [
        'static/avatar.png',
      ]);
    });

    test('passes no asset when the pull request adds or changes none', async () => {
      expect(
        await findUnexpectedChanges(createEntry(), [
          { path: 'content/posts/hello.md', status: 'modified', mode },
        ]),
      ).toEqual([]);
      expect(getPublishableAssetPaths).toHaveBeenCalledWith(expect.anything(), [], []);
    });

    test('flags any file in the folder the CMS is served from, even as an asset', async () => {
      // With a media folder at the root of the public folder, the admin page and its configuration
      // count as assets. Replacing them would hand the next user’s sign-in to whoever wrote them
      expect(
        await findUnexpectedChanges(createEntry({ status: 'pending_deletion' }), [
          { path: 'static/admin/index.html', status: 'modified', mode },
          { path: 'static/admin/config.yml', status: 'added', mode },
          { path: 'static/CMS/app.js', status: 'added', mode },
          { path: 'static/admin/old.js', status: 'removed' },
        ]),
      ).toEqual([
        'static/admin/index.html',
        'static/admin/config.yml',
        'static/CMS/app.js',
        'static/admin/old.js',
      ]);
    });

    test('flags the admin page or its configuration even when the entry uses them', async () => {
      // A file merely named like the folder is still an asset, and so are other assets in a
      // folder like a Hugo page bundle with the `cms` slug; only the files that would take over
      // the CMS are flagged
      const files = /** @type {any[]} */ ([
        { path: 'static/admin/config.yml', status: 'modified', mode },
        { path: 'static/docs/admin/index.html', status: 'added', mode },
        { path: 'static/docs/cms/config.yml', status: 'modified', mode },
        { path: 'static/admin.png', status: 'added', mode },
        { path: 'static/images/cms', status: 'added', mode },
        { path: 'static/docs/admin/logo.png', status: 'added', mode },
        { path: 'static/posts/cms/cover.jpg', status: 'added', mode },
      ]);

      mockUsedAssets(files.map(({ path }) => path));

      expect(await findUnexpectedChanges(createEntry(), files)).toEqual([
        'static/admin/config.yml',
        'static/docs/admin/index.html',
        'static/docs/cms/config.yml',
      ]);
    });

    test('leaves deployment configuration edited as an entry to the entry rules', async () => {
      // `_redirects` can be an entry of a file collection, edited in the CMS like any other
      expect(
        await findUnexpectedChanges(createEntry({ paths: ['static/_redirects'] }), [
          { path: 'static/_redirects', status: 'modified', mode },
        ]),
      ).toEqual([]);
    });

    test('flags a file that isn’t a regular one, whatever its path', async () => {
      const files = /** @type {any[]} */ ([
        // A symbolic link a site build would follow to a file outside the content, even when it
        // sits where the entry or an asset it uses would
        { path: 'content/posts/hello.md', status: 'modified', mode: '120000' },
        { path: 'static/secrets', status: 'added', mode: '120000' },
        // A submodule, which brings in another repository
        { path: 'static/vendor', status: 'added', mode: '160000' },
        // A file whose mode couldn’t be read
        { path: 'static/unknown.png', status: 'added' },
        // An executable file is still a regular one
        { path: 'static/run.png', status: 'added', mode: '100755' },
      ]);

      mockUsedAssets(files.map(({ path }) => path));

      expect(await findUnexpectedChanges(createEntry(), files)).toEqual([
        'content/posts/hello.md',
        'static/secrets',
        'static/vendor',
        'static/unknown.png',
      ]);
    });

    test('allows the removal of the published version’s files by a rename', async () => {
      const published = createPublishedEntry('hello', ['content/posts/hello.md']);

      mockPublishedEntries([published]);

      const entry = createEntry({
        paths: ['content/posts/hello-world.md'],
        previousPaths: ['content/posts/hello.md'],
      });

      expect(
        await findUnexpectedChanges(entry, [
          {
            path: 'content/posts/hello-world.md',
            status: 'renamed',
            mode,
            previousPath: 'content/posts/hello.md',
          },
        ]),
      ).toEqual([]);

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/posts/hello-world.md', status: 'added', mode },
          { path: 'content/posts/hello.md', status: 'removed' },
        ]),
      ).toEqual([]);
    });

    test('allows the removal of the assets stored with an entry being deleted', async () => {
      const published = createPublishedEntry('hello', ['content/posts/hello.md']);

      mockPublishedEntries([published]);
      mockUsedAssets(['static/hello/cover.png']);
      vi.mocked(getEntryRelativeAssets).mockReturnValue(
        /** @type {any} */ ([{ path: 'static/hello/cover.png' }]),
      );

      expect(
        await findUnexpectedChanges(createEntry({ status: 'pending_deletion' }), [
          { path: 'content/posts/hello.md', status: 'removed' },
          { path: 'static/hello/cover.png', status: 'removed' },
          // No other asset, nor anything a removal would add or change
          { path: 'static/other.png', status: 'removed' },
          { path: 'static/hello/new.png', status: 'added', mode },
          { path: 'static/hello/cover.png', status: 'modified', mode },
        ]),
      ).toEqual(['static/other.png', 'static/hello/new.png', 'static/hello/cover.png']);

      expect(getEntryRelativeAssets).toHaveBeenCalledWith({
        entry: published,
        collectionName: 'posts',
        fileName: undefined,
      });
      expect(getPublishableAssetPaths).not.toHaveBeenCalled();
    });

    test('allows the assets stored with a moved entry to move along, as they are', async () => {
      const published = createPublishedEntry('hello', ['content/posts/hello/index.md']);

      mockPublishedEntries([published]);
      vi.mocked(getAssetFolder).mockReturnValue(/** @type {any} */ ({ entryRelative: true }));
      vi.mocked(getMovedFolders).mockReturnValue(new Map([['static/hello', 'static/hello-world']]));
      allAssets.current = /** @type {any[]} */ ([
        { path: 'static/hello/cover.png', sha: 'cover' },
        { path: 'static/hello/sub/photo.png', sha: 'photo' },
        { path: 'static/other.png', sha: 'other' },
      ]);

      const entry = createEntry({
        slug: 'hello-world',
        subPath: 'hello-world/index',
        paths: ['content/posts/hello-world/index.md'],
        previousPaths: ['content/posts/hello/index.md'],
        files: [
          { path: 'static/hello-world/cover.png', sha: 'cover' },
          // Replaced on the way
          { path: 'static/hello-world/sub/photo.png', sha: 'tampered' },
          { path: 'static/hello-world/extra.png', sha: 'other' },
        ],
      });

      expect(
        await findUnexpectedChanges(entry, [
          {
            path: 'content/posts/hello-world/index.md',
            status: 'renamed',
            mode,
            previousPath: 'content/posts/hello/index.md',
          },
          {
            path: 'static/hello-world/cover.png',
            status: 'renamed',
            mode,
            previousPath: 'static/hello/cover.png',
          },
          { path: 'static/hello/sub/photo.png', status: 'removed' },
          { path: 'static/hello-world/sub/photo.png', status: 'added', mode },
          // Nothing outside the entry’s folder moves with it
          { path: 'static/other.png', status: 'removed' },
          { path: 'static/hello-world/extra.png', status: 'added', mode },
        ]),
      ).toEqual([
        'static/hello-world/sub/photo.png',
        'static/other.png',
        'static/hello-world/extra.png',
      ]);

      expect(getMovedFolders).toHaveBeenCalledWith({
        collection: { name: 'posts' },
        originalEntry: published,
        savingEntry: entry,
      });
    });

    test('allows the metadata files of the assets to be removed and moved along', async () => {
      const published = createPublishedEntry('hello', ['content/posts/hello/index.md']);

      mockPublishedEntries([published]);
      vi.mocked(getAssetFolder).mockReturnValue(/** @type {any} */ ({ entryRelative: true }));
      vi.mocked(getMovedFolders).mockReturnValue(new Map([['static/hello', 'static/hello-world']]));
      allAssets.current = /** @type {any[]} */ ([
        { path: 'static/hello/cover.png', sha: 'cover' },
        { path: 'static/hello/photo.png', sha: 'photo' },
        { path: 'static/other.png', sha: 'other' },
      ]);
      assetMetadataFiles.current = /** @type {any[]} */ ([
        { path: '.sveltia/media/static/hello/cover.png.json', sha: 'cover-meta' },
        { path: '.sveltia/media/static/hello/photo.png.json', sha: 'photo-meta' },
        { path: '.sveltia/media/static/other.png.json', sha: 'other-meta' },
      ]);

      const entry = createEntry({
        slug: 'hello-world',
        subPath: 'hello-world/index',
        paths: ['content/posts/hello-world/index.md'],
        previousPaths: ['content/posts/hello/index.md'],
        files: [
          { path: 'static/hello-world/cover.png', sha: 'cover' },
          { path: 'static/hello-world/photo.png', sha: 'photo' },
          { path: '.sveltia/media/static/hello-world/cover.png.json', sha: 'cover-meta' },
          // Changed on the way
          { path: '.sveltia/media/static/hello-world/photo.png.json', sha: 'tampered' },
          { path: '.sveltia/media/static/hello-world/extra.png.json', sha: 'other-meta' },
        ],
      });

      expect(
        await findUnexpectedChanges(entry, [
          {
            path: 'content/posts/hello-world/index.md',
            status: 'renamed',
            mode,
            previousPath: 'content/posts/hello/index.md',
          },
          {
            path: 'static/hello-world/cover.png',
            status: 'renamed',
            mode,
            previousPath: 'static/hello/cover.png',
          },
          {
            path: '.sveltia/media/static/hello-world/cover.png.json',
            status: 'renamed',
            mode,
            previousPath: '.sveltia/media/static/hello/cover.png.json',
          },
          {
            path: 'static/hello-world/photo.png',
            status: 'renamed',
            mode,
            previousPath: 'static/hello/photo.png',
          },
          { path: '.sveltia/media/static/hello/photo.png.json', status: 'removed' },
          { path: '.sveltia/media/static/hello-world/photo.png.json', status: 'added', mode },
          // Nothing outside the entry’s folder moves with it
          { path: '.sveltia/media/static/other.png.json', status: 'removed' },
          { path: '.sveltia/media/static/hello-world/extra.png.json', status: 'added', mode },
          // Nor is a metadata file changed in place, unless it’s written over with the metadata of
          // the asset moved there
          { path: '.sveltia/media/static/logo.png.json', status: 'modified', mode },
        ]),
      ).toEqual([
        '.sveltia/media/static/hello-world/photo.png.json',
        '.sveltia/media/static/other.png.json',
        '.sveltia/media/static/hello-world/extra.png.json',
        '.sveltia/media/static/logo.png.json',
      ]);

      // A moved asset the entry uses doesn’t get metadata of any other content
      mockUsedAssets(['static/hello-world/cover.png', 'static/hello-world/photo.png']);

      expect(
        await findUnexpectedChanges(entry, [
          {
            path: 'static/hello-world/photo.png',
            status: 'renamed',
            mode,
            previousPath: 'static/hello/photo.png',
          },
          { path: '.sveltia/media/static/hello/photo.png.json', status: 'removed' },
          { path: '.sveltia/media/static/hello-world/photo.png.json', status: 'added', mode },
        ]),
      ).toEqual(['.sveltia/media/static/hello-world/photo.png.json']);

      // A file left behind at the new path, written over
      expect(
        await findUnexpectedChanges(entry, [
          { path: '.sveltia/media/static/hello/cover.png.json', status: 'removed' },
          { path: '.sveltia/media/static/hello-world/cover.png.json', status: 'modified', mode },
        ]),
      ).toEqual([]);

      assetMetadataFiles.current = [];
    });

    test('allows the metadata of an asset the pull request uploads to be cleared', async () => {
      mockPublishedEntries([createPublishedEntry('hello', ['content/posts/hello.md'])]);
      mockUsedAssets(['static/barn.png', 'static/kite.png', 'static/logo.png']);

      expect(
        await findUnexpectedChanges(createEntry(), [
          { path: 'content/posts/hello.md', status: 'modified', mode },
          // A published photo replaced with another file, whose metadata is cleared in the entry
          { path: 'static/barn.png', status: 'modified', mode },
          { path: '.sveltia/media/static/barn.png.json', status: 'removed' },
          // The metadata of a published asset the entry uses, but the pull request doesn’t upload
          { path: '.sveltia/media/static/kite.png.json', status: 'modified', mode },
          { path: '.sveltia/media/static/logo.png.json', status: 'removed' },
        ]),
      ).toEqual(['.sveltia/media/static/kite.png.json', '.sveltia/media/static/logo.png.json']);
    });

    test('allows the metadata file left where a new asset is uploaded to be removed', async () => {
      mockPublishedEntries([createPublishedEntry('hello', ['content/posts/hello.md'])]);
      mockUsedAssets(['static/kite.png']);

      expect(
        await findUnexpectedChanges(createEntry(), [
          { path: 'content/posts/hello.md', status: 'modified', mode },
          { path: 'static/kite.png', status: 'added', mode },
          { path: '.sveltia/media/static/kite.png.json', status: 'removed' },
          // Not of an asset the pull request adds, or one the entry uses
          { path: 'static/stray.png', status: 'added', mode },
          { path: '.sveltia/media/static/stray.png.json', status: 'removed' },
          { path: '.sveltia/media/static/logo.png.json', status: 'removed' },
        ]),
      ).toEqual([
        'static/stray.png',
        '.sveltia/media/static/stray.png.json',
        '.sveltia/media/static/logo.png.json',
      ]);
    });

    test('allows the metadata file of an asset uploaded for the entry', async () => {
      mockPublishedEntries([createPublishedEntry('hello', ['content/posts/hello.md'])]);
      mockUsedAssets(['static/kite.png', 'static/logo.png']);

      expect(
        await findUnexpectedChanges(createEntry(), [
          { path: 'content/posts/hello.md', status: 'modified', mode },
          { path: 'static/kite.png', status: 'added', mode },
          { path: '.sveltia/media/static/kite.png.json', status: 'added', mode },
          // Replaced with a stock photo
          { path: 'static/logo.png', status: 'modified', mode },
          { path: '.sveltia/media/static/logo.png.json', status: 'modified', mode },
          // Not of an asset the entry uses, nor one the pull request uploads
          { path: '.sveltia/media/static/other.png.json', status: 'added', mode },
          { path: 'static/stray.png', status: 'added', mode },
          { path: '.sveltia/media/static/stray.png.json', status: 'added', mode },
        ]),
      ).toEqual([
        '.sveltia/media/static/other.png.json',
        'static/stray.png',
        '.sveltia/media/static/stray.png.json',
      ]);
    });

    test('allows the metadata files of the assets of a deleted entry to be removed', async () => {
      mockPublishedEntries([createPublishedEntry('hello', ['content/posts/hello.md'])]);
      vi.mocked(getEntryRelativeAssets).mockReturnValue(
        /** @type {any} */ ([{ path: 'static/hello/cover.png' }]),
      );

      expect(
        await findUnexpectedChanges(createEntry({ status: 'pending_deletion' }), [
          { path: 'content/posts/hello.md', status: 'removed' },
          { path: 'static/hello/cover.png', status: 'removed' },
          { path: '.sveltia/media/static/hello/cover.png.json', status: 'removed' },
          { path: '.sveltia/media/static/other.png.json', status: 'removed' },
        ]),
      ).toEqual(['.sveltia/media/static/other.png.json']);
    });

    test('moves no asset along in a collection that doesn’t store them with the entries', async () => {
      mockPublishedEntries([createPublishedEntry('hello', ['content/posts/hello.md'])]);
      vi.mocked(getMovedFolders).mockReturnValue(new Map([['static/hello', 'static/hello-world']]));
      allAssets.current = /** @type {any[]} */ ([{ path: 'static/hello/cover.png', sha: 'cover' }]);

      const entry = createEntry({
        slug: 'hello-world',
        subPath: 'hello-world',
        paths: ['content/posts/hello-world.md'],
        previousPaths: ['content/posts/hello.md'],
        files: [{ path: 'static/hello-world/cover.png', sha: 'cover' }],
      });

      expect(
        await findUnexpectedChanges(entry, [
          {
            path: 'static/hello-world/cover.png',
            status: 'renamed',
            mode,
            previousPath: 'static/hello/cover.png',
          },
        ]),
      ).toEqual(['static/hello/cover.png', 'static/hello-world/cover.png']);
      expect(getMovedFolders).not.toHaveBeenCalled();
    });

    test('flags the deletion of another entry passed off as a rename', async () => {
      // The pull request edits one entry and deletes another of the same collection. The board
      // reports the deleted file as the edited entry’s previous path, but the edited entry still
      // sits at its own path, so the deletion isn’t a rename of it
      const hello = createPublishedEntry('hello', ['content/posts/hello.md']);
      const other = createPublishedEntry('other', ['content/posts/other.md']);

      mockPublishedEntries([other, hello]);

      const entry = createEntry({ previousPaths: ['content/posts/other.md'] });

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/posts/hello.md', status: 'modified', mode },
          { path: 'content/posts/other.md', status: 'removed' },
        ]),
      ).toEqual(['content/posts/other.md']);
    });

    test('allows the files of an entry being deleted', async () => {
      const entry = createEntry({ paths: ['content/posts/hello.md', 'content/posts/ja/hello.md'] });

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/posts/hello.md', status: 'removed' },
          { path: 'content/posts/ja/hello.md', status: 'removed' },
        ]),
      ).toEqual([]);
    });

    test('allows the rewrite of the entries referencing an entry being deleted', async () => {
      const home = createPublishedEntry('home', ['content/pages/home.md']);
      const team = createPublishedEntry('team', ['content/pages/team.md']);

      const entry = createEntry({
        status: 'pending_deletion',
        files: [
          { path: 'content/pages/home.md', text: 'rewritten content/pages/home.md' },
          // An unrelated edit made along with the rewrite, which nothing shows the reviewer
          { path: 'content/pages/team.md', text: 'rewritten content/pages/team.md\nedited' },
        ],
      });

      // Another entry of the collection deleted in the same selection, and one of another
      // collection deleted in a selection of its own
      const sibling = {
        ...createEntry({ status: 'pending_deletion', paths: ['content/posts/b.md'] }),
        id: 'sibling',
      };

      const other = createEntry({ status: 'pending_deletion', collectionName: 'authors' });
      const pending = createEntry({ paths: ['content/posts/c.md'] });

      // An entry of the collection deleted on its own, whose references aren’t rewritten here
      const lone = {
        ...createEntry({ status: 'pending_deletion', paths: ['content/posts/d.md'] }),
        id: 'lone',
      };

      [entry, sibling].forEach((e) => {
        e.workflow.pullRequest.description = '<!-- sveltia-cms:deletion-group=group-1 -->';
      });
      other.workflow.pullRequest.description = '<!-- sveltia-cms:deletion-group=group-2 -->';
      allUnpublishedEntries.current = [entry, sibling, other, pending, lone];
      vi.mocked(planCascadeDelete).mockReturnValueOnce(
        /** @type {any} */ ({ targets: [{ entry: home }, { entry: team }], blockers: [] }),
      );

      expect(
        await findUnexpectedChanges(entry, [
          // A Relation reference rewritten by the deletion
          { path: 'content/pages/home.md', status: 'modified', mode },
          { path: 'content/pages/team.md', status: 'modified', mode },
          // But no other entry, even in a collection that can refer to posts
          { path: 'content/pages/about.md', status: 'modified', mode },
          { path: 'content/posts/other.md', status: 'modified', mode },
        ]),
      ).toEqual(['content/pages/team.md', 'content/pages/about.md', 'content/posts/other.md']);

      expect(planCascadeDelete).toHaveBeenCalledWith({
        collection: { name: 'posts' },
        collectionFile: undefined,
        entries: [entry, sibling],
      });
      expect(buildTargetChanges).toHaveBeenCalledWith({
        targets: [{ entry: home }, { entry: team }],
        dryRun: true,
      });
      expect(collectRenameTargets).not.toHaveBeenCalled();
      allUnpublishedEntries.current = [];
    });

    test('allows the rewrite of the entries referencing a renamed entry, as written', async () => {
      const published = createPublishedEntry('hello', ['content/posts/hello.md']);

      const home = createPublishedEntry('home', [
        'content/pages/home.md',
        'content/pages/ja/home.md',
      ]);

      mockPublishedEntries([published]);
      vi.mocked(collectRenameTargets).mockReturnValue(/** @type {any} */ ([{ entry: home }]));

      /**
       * Create the renamed entry with the given files on its branch.
       * @param {{ path: string, text?: string }[]} files Files.
       * @returns {any} Entry.
       */
      const createRenamedEntry = (files) =>
        createEntry({
          slug: 'hello-world',
          subPath: 'hello-world',
          paths: ['content/posts/hello-world.md'],
          previousPaths: ['content/posts/hello.md'],
          files,
        });

      const changes = /** @type {any[]} */ ([
        { path: 'content/pages/home.md', status: 'modified', mode },
        { path: 'content/pages/ja/home.md', status: 'modified', mode },
        { path: 'content/pages/about.md', status: 'modified', mode },
      ]);

      const entry = createRenamedEntry([
        { path: 'content/pages/home.md', text: 'rewritten content/pages/home.md' },
        { path: 'content/pages/ja/home.md', text: 'rewritten content/pages/ja/home.md' },
      ]);

      expect(await findUnexpectedChanges(entry, changes)).toEqual(['content/pages/about.md']);

      expect(collectRenameTargets).toHaveBeenCalledWith({
        collection: { name: 'posts' },
        collectionFile: undefined,
        originalEntry: published,
        savingEntry: entry,
      });

      // A file carrying more than the rewrite, or that couldn’t be read, isn’t the CMS’s
      expect(
        await findUnexpectedChanges(
          createRenamedEntry([
            { path: 'content/pages/home.md', text: 'rewritten content/pages/home.md\nedited' },
            { path: 'content/pages/ja/home.md' },
          ]),
          changes,
        ),
      ).toEqual(['content/pages/home.md', 'content/pages/ja/home.md', 'content/pages/about.md']);

      // Nor is a rewritten file removed or added rather than modified
      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/pages/home.md', status: 'removed' },
          { path: 'content/pages/ja/home.md', status: 'added', mode },
        ]),
      ).toEqual(['content/pages/home.md']);

      vi.mocked(collectRenameTargets).mockReturnValue([]);
    });

    test('accepts the rewrites with or without the redirects, and nothing else', async () => {
      const home = createPublishedEntry('home', ['content/pages/home.md']);
      const path = 'content/pages/home.md';
      const changes = /** @type {any[]} */ ([{ path, status: 'modified', mode }]);

      mockPublishedEntries([createPublishedEntry('hello', ['content/posts/hello.md'])]);
      vi.mocked(collectRenameTargets).mockReturnValue(/** @type {any} */ ([{ entry: home }]));

      const defaultMock = /** @type {any} */ (
        vi.mocked(buildTargetChanges).getMockImplementation()
      );

      vi.mocked(buildTargetChanges).mockImplementation(async ({ recordRedirects = true }) => ({
        changes: [{ action: 'update', path, data: recordRedirects ? 'with alias' : 'without' }],
        savingEntries: [],
      }));

      /**
       * Check the changes of a pull request holding the given text.
       * @param {string} text File text.
       * @returns {Promise<string[]>} Unexpected changes.
       */
      const check = (text) =>
        findUnexpectedChanges(
          createEntry({
            slug: 'hello-world',
            subPath: 'hello-world',
            paths: ['content/posts/hello-world.md'],
            previousPaths: ['content/posts/hello.md'],
            files: [{ path, text }],
          }),
          changes,
        );

      expect(await check('with alias')).toEqual([]);
      // The second form isn’t worked out when the current one matches. The one form builds the
      // referencing entries and then the linking ones
      expect(buildTargetChanges).toHaveBeenCalledTimes(2);
      expect(await check('without')).toEqual([]);
      expect(await check('edited')).toEqual([path]);

      vi.mocked(buildTargetChanges).mockImplementation(defaultMock);
      vi.mocked(collectRenameTargets).mockReturnValue([]);
    });

    test('accepts a pull request saved without the component references updated', async () => {
      const home = createPublishedEntry('home', ['content/pages/home.md']);
      const card = createPublishedEntry('card', ['content/pages/card.md']);
      const paths = ['content/pages/home.md', 'content/pages/card.md'];

      const changes = /** @type {any[]} */ (
        paths.map((path) => ({ path, status: 'modified', mode }))
      );

      mockPublishedEntries([createPublishedEntry('hello', ['content/posts/hello.md'])]);

      // The card page only holds a reference made by an editor component
      /**
       * Get the targets, leaving out the components when asked to.
       * @param {any} args Arguments.
       * @returns {any[]} Targets.
       */
      const getTargets = ({ components }) =>
        components === false
          ? [{ entry: home, form: 'plain' }]
          : [
              { entry: home, form: 'full' },
              { entry: card, form: 'full' },
            ];

      vi.mocked(collectRenameTargets).mockImplementation(getTargets);

      const defaultMock = /** @type {any} */ (
        vi.mocked(buildTargetChanges).getMockImplementation()
      );

      vi.mocked(buildTargetChanges).mockImplementation(
        async ({ targets, recordRedirects = true }) => ({
          changes: targets.map((/** @type {any} */ { entry: target, form }) => ({
            action: 'update',
            path: target.locales.l0.path,
            data: `${form} ${recordRedirects}`,
          })),
          savingEntries: [],
        }),
      );

      /**
       * Check the changes of a pull request holding the given texts.
       * @param {string[]} texts File texts.
       * @returns {Promise<string[]>} Unexpected changes.
       */
      const check = (texts) =>
        findUnexpectedChanges(
          createEntry({
            slug: 'hello-world',
            subPath: 'hello-world',
            paths: ['content/posts/hello-world.md'],
            previousPaths: ['content/posts/hello.md'],
            files: texts.map((text, index) => ({ path: paths[index], text })),
          }),
          changes.slice(0, texts.length),
        );

      expect(await check(['full true', 'full true'])).toEqual([]);
      expect(await check(['plain true'])).toEqual([]);
      expect(await check(['plain false'])).toEqual([]);
      expect(await check(['full false'])).toEqual([]);
      expect(await check(['edited'])).toEqual([paths[0]]);
      // The card page can only hold the rewrite of its component
      expect(await check(['plain true', 'plain true'])).toEqual([paths[1]]);

      vi.mocked(buildTargetChanges).mockImplementation(defaultMock);
      vi.mocked(collectRenameTargets).mockReturnValue([]);
    });

    test('looks the referencing entries up with the collection file', async () => {
      const entry = createEntry({ status: 'pending_deletion' });

      entry.workflow.fileName = 'about';

      await findUnexpectedChanges(entry, []);

      expect(planCascadeDelete).toHaveBeenCalledWith(
        expect.objectContaining({ collectionFile: { name: 'about' } }),
      );
    });

    test('rewrites no reference for a collection that is no longer configured', async () => {
      vi.mocked(getCollection).mockReturnValueOnce(undefined);
      vi.mocked(collectRenameTargets).mockReturnValueOnce(
        /** @type {any} */ ([{ entry: createPublishedEntry('home', ['content/pages/home.md']) }]),
      );

      expect(
        await findUnexpectedChanges(createEntry(), [
          { path: 'content/pages/home.md', status: 'modified', mode },
        ]),
      ).toEqual(['content/pages/home.md']);
      expect(collectRenameTargets).not.toHaveBeenCalled();
      expect(buildTargetChanges).not.toHaveBeenCalled();
    });

    test('flags a new entry in another collection the board doesn’t show', async () => {
      expect(
        await findUnexpectedChanges(createEntry(), [
          { path: 'content/authors/me.md', status: 'added', mode },
        ]),
      ).toEqual(['content/authors/me.md']);
    });

    test('allows the new entries listed on the entry’s card, as long as they’re new', async () => {
      // They were created from a Relation field of the entry and committed along with it
      // @see https://github.com/sveltia/sveltia-cms/issues/1112
      const entry = createEntry();

      entry.workflow.companions = [
        {
          collectionName: 'authors',
          entry: createPublishedEntry('me', ['content/authors/me.md', 'content/authors/ja/me.md']),
        },
      ];

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/authors/me.md', status: 'added', mode },
          { path: 'content/authors/ja/me.md', status: 'added', mode },
        ]),
      ).toEqual([]);

      // One that has appeared on the configured branch since would be overwritten
      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/authors/me.md', status: 'modified', mode },
          { path: 'content/authors/ja/me.md', status: 'removed' },
        ]),
      ).toEqual(['content/authors/me.md', 'content/authors/ja/me.md']);
    });

    test('allows the existing entries listed on the entry’s card as changed', async () => {
      // They were edited from a Relation field of the entry and committed along with it
      // @see https://github.com/sveltia/sveltia-cms/issues/1129
      const entry = createEntry();

      mockPublishedEntries([
        createPublishedEntry('ada', ['content/authors/ada.md', 'content/authors/ja/ada.md']),
      ]);

      entry.workflow.companions = [
        {
          collectionName: 'authors',
          // The Japanese locale has been turned off
          entry: createPublishedEntry('ada', [
            'content/authors/ada.md',
            'content/authors/fr/ada.md',
          ]),
          edited: true,
        },
        {
          collectionName: 'authors',
          // Not on the configured branch any more
          entry: createPublishedEntry('alan', ['content/authors/alan.md']),
          edited: true,
        },
      ];

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/authors/ada.md', status: 'modified', mode },
          { path: 'content/authors/ja/ada.md', status: 'removed' },
          { path: 'content/authors/fr/ada.md', status: 'added', mode },
          { path: 'content/authors/alan.md', status: 'modified', mode },
          // Not one of them
          { path: 'content/authors/grace.md', status: 'modified', mode },
        ]),
      ).toEqual(['content/authors/grace.md']);

      // A published file added by the pull request is an entry that has appeared on the configured
      // branch since the pull request added it, which would be overwritten
      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/authors/ada.md', status: 'added', mode },
        ]),
      ).toEqual(['content/authors/ada.md']);
    });

    test('allows a nested entry to move the entries below its folder, as moved', async () => {
      const published = createPublishedEntry(
        'about',
        ['content/pages/about/index.md'],
        'about/index',
      );

      mockPublishedEntries([published]);
      vi.mocked(buildNestedMoveChanges).mockResolvedValue(
        /** @type {any} */ ({
          changes: [
            {
              action: 'move',
              path: 'content/pages/company/team/index.md',
              previousPath: 'content/pages/about/team/index.md',
              data: 'team',
            },
            // A descendant whose canonical slug is rewritten in place
            { action: 'update', path: 'content/pages/about/history/index.md', data: 'history' },
          ],
          savingEntries: [],
        }),
      );

      /**
       * Create the moved entry with the given files on its branch.
       * @param {{ path: string, text?: string }[]} files Files.
       * @returns {any} Entry.
       */
      const createMovedEntry = (files) =>
        createEntry({
          collectionName: 'pages',
          paths: ['content/pages/company/index.md'],
          subPath: 'company/index',
          previousPaths: ['content/pages/about/index.md'],
          files,
        });

      const changes = /** @type {any[]} */ ([
        {
          path: 'content/pages/company/index.md',
          status: 'renamed',
          mode,
          previousPath: 'content/pages/about/index.md',
        },
        {
          path: 'content/pages/company/team/index.md',
          status: 'renamed',
          mode,
          previousPath: 'content/pages/about/team/index.md',
        },
        { path: 'content/pages/about/history/index.md', status: 'modified', mode },
        // An entry outside the folder isn’t moved
        { path: 'content/pages/contact/index.md', status: 'removed' },
        { path: 'content/pages/elsewhere/index.md', status: 'added', mode },
        // Nor does a new entry appear below the folder the entry moves to
        { path: 'content/pages/company/x/index.md', status: 'added', mode },
      ]);

      const entry = createMovedEntry([
        { path: 'content/pages/company/team/index.md', text: 'team' },
        { path: 'content/pages/about/history/index.md', text: 'history' },
        { path: 'content/pages/company/x/index.md', text: 'x' },
      ]);

      expect(await findUnexpectedChanges(entry, changes)).toEqual([
        'content/pages/contact/index.md',
        'content/pages/elsewhere/index.md',
        'content/pages/company/x/index.md',
      ]);

      expect(buildNestedMoveChanges).toHaveBeenCalledWith({
        collection: { name: 'pages' },
        originalEntry: published,
        savingEntry: entry,
        updateEntry: expect.any(Function),
        updatedEntries: undefined,
        dryRun: true,
      });

      // A descendant edited on the way isn’t moved as the CMS moves it
      expect(
        await findUnexpectedChanges(
          createMovedEntry([
            { path: 'content/pages/company/team/index.md', text: 'team\nedited' },
            { path: 'content/pages/about/history/index.md', text: 'history' },
          ]),
          changes.slice(0, 3),
        ),
      ).toEqual(['content/pages/company/team/index.md']);

      vi.mocked(buildNestedMoveChanges).mockResolvedValue(
        /** @type {any} */ ({ changes: [], savingEntries: [] }),
      );
    });

    test('accepts an entry moved along by an earlier version without its references updated', async () => {
      const path = 'content/pages/company/team/index.md';
      const previousPath = 'content/pages/about/team/index.md';

      mockPublishedEntries([
        createPublishedEntry('about', ['content/pages/about/index.md'], 'about/index'),
      ]);
      vi.mocked(buildNestedMoveChanges).mockImplementation(
        async ({ updatedEntries, recordRedirects = true }) => ({
          changes: /** @type {any[]} */ ([
            {
              action: 'move',
              path,
              previousPath,
              data: `${updatedEntries ? 'old' : 'new'} ${recordRedirects}`,
            },
          ]),
          savingEntries: [],
        }),
      );

      /**
       * Check the changes of a pull request holding the given text.
       * @param {string} text File text.
       * @returns {Promise<string[]>} Unexpected changes.
       */
      const check = (text) =>
        findUnexpectedChanges(
          createEntry({
            collectionName: 'pages',
            paths: ['content/pages/company/index.md'],
            subPath: 'company/index',
            previousPaths: ['content/pages/about/index.md'],
            files: [{ path, text }],
          }),
          /** @type {any[]} */ ([{ path, status: 'renamed', mode, previousPath }]),
        );

      expect(await check('new true')).toEqual([]);
      expect(await check('old true')).toEqual([]);
      expect(await check('old false')).toEqual([]);
      expect(await check('edited')).toEqual([path]);

      vi.mocked(buildNestedMoveChanges).mockResolvedValue({ changes: [], savingEntries: [] });
    });

    test('tells the moved entry from its descendants after a reload', async () => {
      const team = createPublishedEntry(
        'team',
        ['content/pages/about/team/index.md'],
        'about/team/index',
      );

      const published = createPublishedEntry(
        'about',
        ['content/pages/about/index.md'],
        'about/index',
      );

      const history = createPublishedEntry(
        'history',
        ['content/pages/about/history/index.md'],
        'about/history/index',
      );

      // A descendant comes first in the store
      mockPublishedEntries([team, published, history]);
      vi.mocked(buildNestedMoveChanges).mockResolvedValueOnce(
        /** @type {any} */ ({
          changes: ['team', 'history'].map((name) => ({
            action: 'move',
            path: `content/pages/company/${name}/index.md`,
            previousPath: `content/pages/about/${name}/index.md`,
            data: name,
          })),
          savingEntries: [],
        }),
      );

      // Read back from the pull request, every path the move vacated counts as a previous one
      const entry = createEntry({
        collectionName: 'pages',
        paths: ['content/pages/company/index.md'],
        subPath: 'company/index',
        previousPaths: [
          'content/pages/about/team/index.md',
          'content/pages/about/index.md',
          'content/pages/about/history/index.md',
        ],
        files: [
          { path: 'content/pages/company/team/index.md', text: 'team' },
          { path: 'content/pages/company/history/index.md', text: 'history' },
        ],
      });

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/pages/company/index.md', status: 'added', mode },
          { path: 'content/pages/about/index.md', status: 'removed' },
          { path: 'content/pages/company/team/index.md', status: 'added', mode },
          { path: 'content/pages/about/team/index.md', status: 'removed' },
          { path: 'content/pages/company/history/index.md', status: 'added', mode },
          { path: 'content/pages/about/history/index.md', status: 'removed' },
        ]),
      ).toEqual([]);

      expect(buildNestedMoveChanges).toHaveBeenCalledWith(
        expect.objectContaining({ originalEntry: published }),
      );
    });

    test('moves nothing along in a collection that is no longer configured', async () => {
      vi.mocked(getCollection).mockReturnValue(undefined);
      mockPublishedEntries([
        createPublishedEntry('about', ['content/pages/about/index.md'], 'about/index'),
      ]);

      const entry = createEntry({
        collectionName: 'gone',
        paths: ['content/pages/company/index.md'],
        subPath: 'company/index',
        previousPaths: ['content/pages/about/index.md'],
      });

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/pages/about/team/index.md', status: 'removed' },
          { path: 'content/pages/company/x/index.md', status: 'added', mode },
          { path: 'static/about/cover.png', status: 'removed' },
        ]),
      ).toEqual([
        'content/pages/about/team/index.md',
        'content/pages/company/x/index.md',
        'static/about/cover.png',
      ]);
      expect(buildNestedMoveChanges).not.toHaveBeenCalled();
      expect(getMovedFolders).not.toHaveBeenCalled();
      vi.mocked(getCollection).mockImplementation((name) => /** @type {any} */ ({ name }));
    });

    test('moves nothing along with an entry that only drops a locale’s file', async () => {
      const published = createPublishedEntry(
        'about',
        ['content/pages/about/index.en.md', 'content/pages/about/index.fr.md'],
        'about/index',
      );

      mockPublishedEntries([published]);

      const entry = createEntry({
        collectionName: 'pages',
        paths: ['content/pages/about/index.en.md'],
        subPath: 'about/index',
      });

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/pages/about/index.fr.md', status: 'removed' },
          { path: 'content/pages/about/team/index.en.md', status: 'removed' },
          { path: 'static/logo.png', status: 'removed' },
        ]),
      ).toEqual(['content/pages/about/team/index.en.md', 'static/logo.png']);
      expect(buildNestedMoveChanges).not.toHaveBeenCalled();
    });

    test.each([
      ['edited in place', 'pending_publish', []],
      // A removal only removes its own files
      ['being deleted', 'pending_deletion', ['content/pages/about/index.md']],
    ])('moves nothing along with a nested entry %s', async (_label, status, refused) => {
      const published = createPublishedEntry(
        'about',
        ['content/pages/about/index.md'],
        'about/index',
      );

      mockPublishedEntries([published]);

      // Deleting a page leaves the pages below it alone, as does editing it, so a pull request
      // that removes or rewrites one of them is doing something the CMS hasn’t shown
      const entry = createEntry({
        collectionName: 'pages',
        paths: ['content/pages/about/index.md'],
        subPath: 'about/index',
        status,
      });

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/pages/about/index.md', status: 'modified', mode },
          { path: 'content/pages/about/team/index.md', status: 'removed' },
          { path: 'content/pages/about/team/index.md', status: 'modified', mode },
          { path: 'content/pages/about/x/index.md', status: 'added', mode },
        ]),
      ).toEqual([
        ...refused,
        'content/pages/about/team/index.md',
        'content/pages/about/x/index.md',
      ]);
      expect(buildNestedMoveChanges).not.toHaveBeenCalled();
    });

    test('reports each path once, and copes with a rename without a previous path', async () => {
      expect(
        await findUnexpectedChanges(createEntry(), [
          { path: 'src/app.js', status: 'renamed', mode },
          { path: 'src/app.js', status: 'modified', mode },
        ]),
      ).toEqual(['src/app.js']);
    });

    test('copes with an entry without previous paths on record', async () => {
      const entry = createEntry();

      delete entry.workflow.previousPaths;

      expect(
        await findUnexpectedChanges(entry, [
          { path: 'content/posts/hello.md', status: 'modified', mode },
        ]),
      ).toEqual([]);
    });
  });

  describe('links to a page whose URL changes', () => {
    const published = createPublishedEntry('hello', ['content/posts/hello.md']);
    const home = createPublishedEntry('home', ['content/pages/home.md']);
    const path = 'content/pages/home.md';
    const changes = /** @type {any[]} */ ([{ path, status: 'modified', mode }]);

    /**
     * Create the entry with the linking file on its branch.
     * @param {object} [args] Arguments for `createEntry()`.
     * @returns {any} Entry.
     */
    const createRenamedEntry = (args = {}) =>
      createEntry({
        previousPaths: ['content/posts/hello.md'],
        files: [{ path, text: `rewritten ${path}` }],
        ...args,
      });

    test('allows the files of the entries with their links updated', async () => {
      mockPublishedEntries([published]);
      vi.mocked(collectLinkTargets).mockReturnValueOnce(/** @type {any} */ ([{ entry: home }]));

      const entry = createRenamedEntry();

      expect(await findUnexpectedChanges(entry, changes)).toEqual([]);
      expect(getRelocations).toHaveBeenCalledExactlyOnceWith({
        collection: { name: 'posts' },
        collectionFile: undefined,
        originalEntry: published,
        savingEntry: entry,
      });
      expect(collectLinkTargets).toHaveBeenCalledExactlyOnceWith({
        links: expect.anything(),
        collection: { name: 'posts' },
        originalEntry: published,
        excludeIds: [],
      });
    });

    test('updates the links in the entries written for another reason', async () => {
      const referrer = createPublishedEntry('referrer', ['content/pages/referrer.md']);
      const moved = createPublishedEntry('moved', ['content/pages/moved.md']);
      const update = vi.fn((/** @type {any} */ entry) => ({ ...entry, linked: true }));

      mockPublishedEntries([published]);
      vi.mocked(createLinkUpdater).mockReturnValueOnce(
        /** @type {any} */ ({ active: true, update }),
      );
      vi.mocked(collectRenameTargets).mockReturnValueOnce(
        /** @type {any} */ ([{ entry: referrer }]),
      );
      vi.mocked(buildNestedMoveChanges).mockImplementationOnce(async ({ updateEntry }) => ({
        changes: [],
        savingEntries: [await /** @type {any} */ (updateEntry)(moved)],
      }));

      await findUnexpectedChanges(
        createEntry({
          collectionName: 'pages',
          paths: ['content/pages/company/index.md'],
          subPath: 'company/index',
          previousPaths: ['content/posts/hello.md'],
        }),
        [],
      );

      expect(update).toHaveBeenCalledWith(referrer);
      expect(update).toHaveBeenCalledWith(moved);
      expect(buildTargetChanges).toHaveBeenCalledWith(
        expect.objectContaining({ targets: [{ entry: { ...referrer, linked: true } }] }),
      );
      // Neither is written twice
      expect(collectLinkTargets).toHaveBeenCalledWith(
        expect.objectContaining({ excludeIds: ['referrer', 'moved'] }),
      );
    });

    test('accepts a pull request saved without the links updated', async () => {
      mockPublishedEntries([published]);
      vi.mocked(collectLinkTargets).mockReturnValueOnce(/** @type {any} */ ([{ entry: home }]));

      const entry = createRenamedEntry({ files: [{ path, text: 'old' }] });

      // Neither form matches the file, so all of them are built, all but the first without links
      expect(await findUnexpectedChanges(entry, changes)).toEqual([path]);
      expect(getRelocations).toHaveBeenCalledTimes(1);
      expect(vi.mocked(createLinkUpdater).mock.calls).toEqual([[[]], [[]], [[]], [[]], [[]]]);
    });

    test('looks for no link with a deletion', async () => {
      mockPublishedEntries([published]);

      await findUnexpectedChanges(createRenamedEntry({ status: 'pending_deletion' }), changes);

      expect(getRelocations).not.toHaveBeenCalled();
    });

    test('looks for no link without a published version', async () => {
      mockPublishedEntries([]);

      await findUnexpectedChanges(createEntry(), changes);

      expect(collectLinkTargets).not.toHaveBeenCalled();
    });
  });

  describe('verifyMergeState', () => {
    const state = /** @type {any} */ ({
      headSHA: 'abc',
      onConfiguredBranches: true,
      files: [{ path: 'content/posts/hello.md', status: 'modified', mode: '100644' }],
      complete: true,
    });

    /** Function to find the files the merge leaves as they are; none by default. */
    const fetchUnchangedPaths = vi.fn(async () => ({
      identical: /** @type {string[]} */ ([]),
      missing: /** @type {string[]} */ ([]),
    }));

    /**
     * Get the error the check throws, if any.
     * @param {any} entry Entry.
     * @param {any} mergeState Merge state.
     * @returns {Promise<any>} Error.
     */
    const getError = async (entry, mergeState) => {
      try {
        await verifyMergeState(entry, mergeState, fetchUnchangedPaths);
      } catch (ex) {
        return ex;
      }

      return undefined;
    };

    test('lets a pull request that holds the entry alone through', async () => {
      expect(await getError(createEntry(), state)).toBeUndefined();
      // Nothing to look up when every file is accounted for
      expect(fetchUnchangedPaths).not.toHaveBeenCalled();
    });

    test.each([
      ['goes somewhere other than the configured branch', { onConfiguredBranches: false }],
      ['has too many files to check', { complete: false }],
    ])('refuses a pull request that %s', async (_label, overrides) => {
      const error = await getError(createEntry(), { ...state, ...overrides });

      expect(error.message).toBe(PUBLISH_REFUSED);
      expect(error.cause).toEqual({ reason: 'other_changes', paths: [] });
    });

    test('refuses a pull request whose branch has moved on since the entry was loaded', async () => {
      const error = await getError(createEntry(), { ...state, headSHA: 'def' });

      expect(error.message).toBe(PUBLISH_REFUSED);
      expect(error.cause).toEqual({ reason: 'entry_changed', paths: [] });
    });

    test('refuses an entry with no head on record to compare', async () => {
      const error = await getError(createEntry({ headSHA: '' }), state);

      expect(error.cause).toEqual({ reason: 'entry_changed', paths: [] });
    });

    test('refuses a pull request with changes the CMS doesn’t show, naming them', async () => {
      const error = await getError(createEntry(), {
        ...state,
        files: [...state.files, { path: 'src/app.js', status: 'modified', mode: '100644' }],
      });

      expect(error.cause).toEqual({ reason: 'other_changes', paths: ['src/app.js'] });
      expect(fetchUnchangedPaths).toHaveBeenCalledWith({ headSHA: 'abc', paths: ['src/app.js'] });
    });

    test('refuses SVG images the entry displays for a reason of their own', async () => {
      const files = [
        ...state.files,
        { path: 'static/logo.svg', status: 'added', mode: '100644' },
        { path: '.sveltia/media/static/logo.svg.json', status: 'added', mode: '100644' },
      ];

      vi.mocked(getDisplayedAssetPaths).mockResolvedValueOnce(new Set(['static/logo.svg']));

      expect((await getError(createEntry(), { ...state, files })).cause).toEqual({
        reason: 'svg_images',
        paths: ['static/logo.svg', '.sveltia/media/static/logo.svg.json'],
      });
      // A metadata file stands for its asset, which is looked up once
      expect(getDisplayedAssetPaths).toHaveBeenCalledWith(
        expect.anything(),
        [],
        ['static/logo.svg'],
      );

      // One the entry doesn’t display, or anything else, needs a developer
      vi.mocked(getDisplayedAssetPaths).mockResolvedValueOnce(new Set());

      expect((await getError(createEntry(), { ...state, files })).cause.reason).toBe(
        'other_changes',
      );
    });

    test.each([
      ['along with other changes', [{ path: 'src/app.js', status: 'added', mode: '100644' }]],
      ['as a symbolic link', [{ path: 'static/logo.svg', status: 'added', mode: '120000' }]],
      ['in the folder the CMS is served from', [{ path: 'admin/logo.svg', status: 'added' }]],
      ['when one is removed', [{ path: 'static/logo.svg', status: 'removed' }]],
      [
        'outside the media folders',
        [{ path: 'src/icons/logo.svg', status: 'added', mode: '100644' }],
      ],
      [
        'when its metadata file is a symbolic link',
        [{ path: '.sveltia/media/static/icon.svg.json', status: 'added', mode: '120000' }],
      ],
      [
        'when only its metadata changes',
        [{ path: '.sveltia/media/static/logo.svg.json', status: 'modified', mode: '100644' }],
      ],
    ])(
      'gives the SVG reason only when allowing SVG images would help: not %s',
      async (_label, extraFiles) => {
        // As if the entry displayed every file, so only the changes themselves tell
        vi.mocked(getDisplayedAssetPaths).mockImplementationOnce(
          async (_e, _c, paths) => new Set(paths),
        );

        const error = await getError(createEntry(), {
          ...state,
          files: [
            ...state.files,
            { path: 'static/icon.svg', status: 'added', mode: '100644' },
            ...extraFiles.map((file) => ({ mode: '100644', ...file })),
          ],
        });

        expect(error.cause.reason).toBe('other_changes');
      },
    );

    test('refuses a submodule that isn’t reported as unchanged', async () => {
      const error = await getError(createEntry(), {
        ...state,
        files: [...state.files, { path: 'vendor/theme', status: 'modified', mode: '160000' }],
      });

      expect(error.cause).toEqual({ reason: 'other_changes', paths: ['vendor/theme'] });
      expect(fetchUnchangedPaths).toHaveBeenCalledWith({
        headSHA: 'abc',
        paths: ['vendor/theme'],
      });
    });

    test('lets through a removed file that is missing from both sides', async () => {
      fetchUnchangedPaths.mockResolvedValueOnce({ identical: [], missing: ['src/app.js'] });

      expect(
        await getError(createEntry(), {
          ...state,
          files: [...state.files, { path: 'src/app.js', status: 'removed' }],
        }),
      ).toBeUndefined();
    });

    test.each([
      ['added', { path: 'src/app.js', status: 'added' }],
      ['modified', { path: 'src/app.js', status: 'modified' }],
      ['renamed to', { path: 'src/app.js', status: 'renamed', previousPath: 'src/old.js' }],
    ])('refuses a file that is %s but missing from both sides', async (_label, file) => {
      fetchUnchangedPaths.mockResolvedValueOnce({
        identical: [],
        missing: ['src/app.js', 'src/old.js'],
      });

      const error = await getError(createEntry(), {
        ...state,
        files: [...state.files, { ...file, mode: '100644' }],
      });

      expect(error.cause).toEqual({ reason: 'other_changes', paths: ['src/app.js'] });
    });

    test.each(['added', 'removed'])(
      'refuses a file that is %s with a name that can’t be read, whatever the lookup finds',
      async (status) => {
        const path = 'content/\uFFFD.txt';
        const files = [...state.files, { path, status, mode: '100644' }];

        fetchUnchangedPaths.mockResolvedValueOnce({ identical: [path], missing: [] });
        expect((await getError(createEntry(), { ...state, files })).cause.paths).toEqual([path]);

        fetchUnchangedPaths.mockResolvedValueOnce({ identical: [], missing: [path] });
        expect((await getError(createEntry(), { ...state, files })).cause.paths).toEqual([path]);
      },
    );

    test('lets through a change the configured branch already has', async () => {
      // The reference rewrite every pull request of a selection deleted at once carries, once the
      // first of them has been published: the merge leaves the file as it is
      fetchUnchangedPaths.mockResolvedValueOnce({
        identical: ['content/pages/home.md'],
        missing: [],
      });

      const error = await getError(createEntry(), {
        ...state,
        files: [
          ...state.files,
          { path: 'content/pages/home.md', status: 'modified', mode: '100644' },
          { path: 'src/app.js', status: 'modified', mode: '100644' },
        ],
      });

      expect(error.cause).toEqual({ reason: 'other_changes', paths: ['src/app.js'] });

      fetchUnchangedPaths.mockResolvedValueOnce({
        identical: ['content/pages/home.md'],
        missing: [],
      });

      expect(
        await getError(createEntry(), {
          ...state,
          files: [
            ...state.files,
            { path: 'content/pages/home.md', status: 'modified', mode: '100644' },
          ],
        }),
      ).toBeUndefined();
    });
  });

  describe('checkReviewedHead', () => {
    const entry = /** @type {any} */ ({
      id: 'hello',
      workflow: {
        status: 'pending_publish',
        pullRequest: { branch: 'cms/posts/hello', headSHA: 'new' },
      },
    });

    test('lets the reviewed version through', () => {
      expect(() => checkReviewedHead(entry, 'new')).not.toThrow();
    });

    test.each([
      ['a reload has moved the entry on since it was reviewed', 'old'],
      ['the user hasn’t seen any version of the entry', undefined],
    ])('refuses the publish when %s', (_label, headSHA) => {
      try {
        checkReviewedHead(entry, headSHA);
        expect.unreachable();
      } catch (/** @type {any} */ ex) {
        expect(ex.message).toBe(PUBLISH_REFUSED);
        expect(ex.cause).toEqual({ reason: 'entry_changed', paths: [] });
      }
    });
  });
});
