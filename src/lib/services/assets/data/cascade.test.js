// @vitest-environment happy-dom
// @ts-nocheck

import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  _resetAssetDeletionPlan,
  getReferenceTargets,
  planAssetDeletion,
  removeAssetReferences,
  removeEmbeddedMedia,
} from '$lib/services/assets/data/cascade';

// Imported along the way; its initialization would run against the happy-dom globals
vi.mock('$lib/services/user/env.svelte', () => ({ env: {} }));

vi.mock('$lib/services/assets/state', () => ({
  allAssets: { current: [] },
}));

vi.mock('$lib/services/assets/info', () => ({
  getAssetPublicURL: vi.fn((asset) => `/${asset.path}`),
}));

vi.mock('$lib/services/assets/media-field', () => ({
  getMediaFieldSource: vi.fn(() => undefined),
}));

vi.mock('$lib/services/contents', () => ({
  allEntries: { current: [] },
}));

vi.mock('$lib/services/config', () => ({
  cmsConfig: { current: {} },
}));

vi.mock('$lib/services/assets/references', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  getAssetReferences: vi.fn(async () => []),
}));

vi.mock('$lib/services/assets/reference-url', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  getComparableAssetURL: vi.fn((url) => url.replace('https://example.com', '')),
}));

vi.mock('$lib/services/assets/reference-source', async () => {
  const mediaField = await import('$lib/services/assets/media-field');

  return {
    // Resolve a media URL with the mocked `getMediaFieldSource()`, given the context as is
    createMediaSourceResolver: vi.fn(
      (context) => (src) => mediaField.getMediaFieldSource({ ...context, value: src }),
    ),
  };
});

vi.mock('$lib/services/contents/collection/entries/index-file', () => ({
  isCollectionIndexFile: vi.fn(() => false),
}));

vi.mock('$lib/services/contents/draft/validate/fields', () => ({
  validateAnyField: vi.fn(() => ({ valid: true })),
}));

vi.mock('$lib/services/contents/draft/validate/messages', () => ({
  getFieldValidationMessages: vi.fn(() => ['This field is required.']),
}));

vi.mock('$lib/services/contents/entry/changes', () => ({
  createSyntheticDraft: vi.fn((args) => ({ synthetic: true, ...args })),
  buildEntryUpdateChanges: vi.fn(),
}));

vi.mock('$lib/services/contents/draft/save/file-changes', async (importOriginal) => ({
  .../** @type {Record<string, any>} */ (await importOriginal()),
  resolveCacheDB: vi.fn(),
}));

vi.mock('$lib/services/contents/entry/readonly', () => ({
  isEntryReadonly: vi.fn(() => false),
}));

vi.mock('$lib/services/contents/entry/summary', () => ({
  getEntrySummary: vi.fn((collection, entry) => entry.locales._default?.content?.title ?? ''),
}));

const { allAssets } = await import('$lib/services/assets/state');
const { getAssetPublicURL } = await import('$lib/services/assets/info');
const { getMediaFieldSource } = await import('$lib/services/assets/media-field');
const { cmsConfig } = await import('$lib/services/config');
const { allEntries } = await import('$lib/services/contents');
const { createMediaSourceResolver } = await import('$lib/services/assets/reference-source');
const { getAssetReferences } = await import('$lib/services/assets/references');

const { isCollectionIndexFile } =
  await import('$lib/services/contents/collection/entries/index-file');

const { validateAnyField } = await import('$lib/services/contents/draft/validate/fields');
const { createSyntheticDraft } = await import('$lib/services/contents/entry/changes');

const postsCollection = {
  name: 'posts',
  label: 'Blog Posts',
  _type: 'entry',
  _i18n: { defaultLocale: '_default', allLocales: ['_default'] },
};

const imageField = { name: 'image', label: 'Image', widget: 'image' };
const galleryField = { name: 'gallery', label: 'Gallery', widget: 'image', multiple: true };
const bodyField = { name: 'body', label: 'Body', widget: 'markdown' };

/**
 * Create an asset.
 * @param {string} name File name.
 * @returns {object} Asset.
 */
const createAsset = (name) => ({
  name,
  path: `static/uploads/${name}`,
  sha: name,
  folder: { internalPath: 'static/uploads', entryRelative: false },
});

/**
 * Create a blog post entry.
 * @param {string} id Entry ID and slug.
 * @param {Record<string, any>} content Flattened content.
 * @returns {object} Entry.
 */
const createPost = (id, content) => ({
  id,
  slug: id,
  subPath: id,
  locales: { _default: { slug: id, path: `content/posts/${id}.md`, content } },
});

/**
 * Create a reference.
 * @param {object} entry Entry.
 * @param {string} keyPath Key path.
 * @param {object} fieldConfig Field config.
 * @param {object} [props] Other properties.
 * @returns {object} Reference.
 */
const createReference = (entry, keyPath, fieldConfig, props = {}) => ({
  entry,
  collection: postsCollection,
  collectionFile: undefined,
  locale: '_default',
  keyPath,
  fieldConfig,
  ...props,
});

beforeEach(() => {
  vi.clearAllMocks();
  cmsConfig.current = {};
  _resetAssetDeletionPlan();
  getAssetPublicURL.mockImplementation((asset) => `/${asset.path}`);
  getMediaFieldSource.mockReturnValue(undefined);
  getAssetReferences.mockResolvedValue([]);
  isCollectionIndexFile.mockReturnValue(false);
  validateAnyField.mockReturnValue({ valid: true });
});

describe('getReferenceTargets()', () => {
  test('returns the public path of each asset', () => {
    expect(getReferenceTargets([createAsset('a.png'), createAsset('b.png')])).toEqual([
      { url: '/static/uploads/a.png' },
      { url: '/static/uploads/b.png' },
    ]);
    expect(getAssetPublicURL).toHaveBeenCalledWith(createAsset('a.png'), {
      allowSpecial: true,
      pathOnly: true,
    });
  });

  test('drops the site’s base URL, as a stored value does', () => {
    getAssetPublicURL.mockReturnValueOnce('https://example.com/uploads/a.png');

    expect(getReferenceTargets([createAsset('a.png')])).toEqual([{ url: '/uploads/a.png' }]);
  });

  test('lists a URL shared by several assets once', () => {
    getAssetPublicURL.mockReturnValue('/uploads/a.png');

    expect(getReferenceTargets([createAsset('a.png'), createAsset('b.png')])).toEqual([
      { url: '/uploads/a.png' },
    ]);
  });

  test('matches an asset without a public path by the asset itself, without loading it', () => {
    const asset = createAsset('b.png');

    getAssetPublicURL.mockImplementation((a) => (a === asset ? undefined : `/${a.path}`));

    expect(getReferenceTargets([createAsset('a.png'), asset])).toEqual([
      { url: '/static/uploads/a.png' },
      { asset },
    ]);
  });

  test('matches an asset in an entry-relative folder by the asset itself', () => {
    // A path relative to the entry, like `images/a.png`, would match the same path in any entry,
    // which refers to a different file in that entry’s own folder
    const asset = {
      ...createAsset('a.png'),
      path: 'content/posts/images/a.png',
      folder: { internalPath: 'content/posts', entryRelative: true },
    };

    getAssetPublicURL.mockReturnValue('images/a.png');

    expect(getReferenceTargets([asset])).toEqual([{ asset }]);
    expect(getAssetPublicURL).not.toHaveBeenCalled();
  });
});

describe('removeEmbeddedMedia()', () => {
  const entry = createPost('a', {});
  const baseArgs = { entry, collectionName: 'posts', fileName: undefined, format: 'markdown' };

  test('removes the images pointing at the deleted assets', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: 'Hi ![a](/uploads/a.png) and ![b](/uploads/b.png "B") and ![c](/uploads/c.png)',
        urls: new Set(['/uploads/a.png', '/uploads/b.png']),
      }),
    ).toBe('Hi  and  and ![c](/uploads/c.png)');
  });

  test('takes the empty paragraph with the image', async () => {
    const urls = new Set(['/uploads/a.png']);

    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: 'Hello\n\n![a](/uploads/a.png)\n\nBye\n',
        urls,
      }),
    ).toBe('Hello\n\nBye\n');

    // At the start, at the end, and with nothing else
    expect(
      await removeEmbeddedMedia({ ...baseArgs, value: '![a](/uploads/a.png)\n\nBye', urls }),
    ).toBe('Bye');
    expect(
      await removeEmbeddedMedia({ ...baseArgs, value: 'Hello\n\n![a](/uploads/a.png)', urls }),
    ).toBe('Hello\n');
    expect(await removeEmbeddedMedia({ ...baseArgs, value: '![a](/uploads/a.png)', urls })).toBe(
      '',
    );

    // Consecutive images each on a line of their own
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: 'Hello\n\n![a](/uploads/a.png)\n![a](/uploads/a.png)\n\nBye',
        urls,
      }),
    ).toBe('Hello\n\nBye');
  });

  test('cuts an image sharing its line with text', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: 'Hello\n![a](/uploads/a.png) there\nBye',
        urls: new Set(['/uploads/a.png']),
      }),
    ).toBe('Hello\n there\nBye');
  });

  test('cuts an image on a line of its own between paragraphs without blank lines', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: 'Hello\n![a](/uploads/a.png)\nBye',
        urls: new Set(['/uploads/a.png']),
      }),
    ).toBe('Hello\nBye');

    // On the last line
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: 'Hello\n![a](/uploads/a.png)',
        urls: new Set(['/uploads/a.png']),
      }),
    ).toBe('Hello');
  });

  test('removes an image whose source is encoded, wrapped or has a fragment', async () => {
    // Matched the same way as the references are found: the CMS writes a space as `%20` in a body
    const urls = new Set(['/uploads/My Photo.jpg', '/uploads/café.jpg']);

    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: [
          'Hello',
          '![a](/uploads/My%20Photo.jpg)',
          '![b](</uploads/My Photo.jpg>) ![c](/uploads/caf%C3%A9.jpg#center)',
          '<img src="/uploads/My%20Photo.jpg">',
          'Bye',
        ].join('\n\n'),
        urls,
      }),
    ).toBe('Hello\n\nBye');
  });

  test('removes a linked image along with its link', async () => {
    const urls = new Set(['/uploads/a.png']);

    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: 'Hello\n\n[![A](/uploads/a.png)](/uploads/a.png)\n\nBye',
        urls,
      }),
    ).toBe('Hello\n\nBye');

    // Linking elsewhere, with a title, sharing a line, or next to a linked image left alone
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: [
          'See [![A](/uploads/a.png "A")](https://example.com) here',
          '[![B](/uploads/b.png)](/uploads/a.png) [x] ![A](/uploads/a.png)',
        ].join('\n\n'),
        urls,
      }),
    ).toBe('See  here\n\n[![B](/uploads/b.png)](/uploads/a.png) [x] ');

    // An image in brackets that aren’t a link
    expect(
      await removeEmbeddedMedia({ ...baseArgs, value: '[![A](/uploads/a.png)] x', urls }),
    ).toBe('[] x');
  });

  test('leaves the author’s blank lines alone', async () => {
    const value = 'Hello\n\n\n\n![a](/uploads/a.png)\n\n```\nfoo\n\n\nbar\n```\n';

    expect(
      await removeEmbeddedMedia({ ...baseArgs, value, urls: new Set(['/uploads/a.png']) }),
    ).toBe('Hello\n\n\n\n```\nfoo\n\n\nbar\n```\n');
  });

  test('leaves the text alone when no image points at them', async () => {
    const value = '![c](/uploads/c.png)';

    expect(
      await removeEmbeddedMedia({ ...baseArgs, value, urls: new Set(['/uploads/a.png']) }),
    ).toBe(value);
    expect(getMediaFieldSource).not.toHaveBeenCalled();
  });

  test('matches an asset without a public path by the asset its images resolve to', async () => {
    getMediaFieldSource.mockImplementation(({ value }) =>
      value === 'a.png' ? { asset: { path: 'content/posts/a/a.png' } } : { url: value },
    );

    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: '![a](a.png) ![b](b.png)',
        urls: new Set(),
        paths: new Set(['content/posts/a/a.png']),
        locale: 'fr',
      }),
    ).toBe(' ![b](b.png)');
    // The image is resolved relative to the locale’s entry file
    expect(getMediaFieldSource).toHaveBeenCalledWith(
      expect.objectContaining({
        entry,
        collectionName: 'posts',
        fileName: undefined,
        locale: 'fr',
        value: 'a.png',
      }),
    );
  });

  test('leaves an image alone that resolves to nothing', async () => {
    const value = '![a](a.png)';

    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value,
        urls: new Set(),
        paths: new Set(['content/posts/a/a.png']),
      }),
    ).toBe(value);
  });
});

describe('removeEmbeddedMedia() with raw HTML in Markdown', () => {
  const entry = createPost('a', {});
  const baseArgs = { entry, collectionName: 'posts', fileName: undefined, format: 'markdown' };
  const urls = new Set(['/uploads/a.png', '/uploads/a.mp4']);

  test('cuts an image or a `<source>` left with nothing to display', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: 'Hello\n\n<img src="/uploads/a.png" alt="A" />\n\nBye <IMG SRC=/uploads/a.png>!',
        urls,
      }),
    ).toBe('Hello\n\nBye !');
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: '<video controls>\n<source src="/uploads/a.mp4">\n<source src="b.webm">\n</video>',
        urls,
      }),
    ).toBe('<video controls>\n<source src="b.webm">\n</video>');
  });

  test('removes only the URLs pointing at the deleted assets from other tags', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: [
          '<img src="/uploads/a.png" srcset="/uploads/a.png 1x, b.png 2x">',
          "<video src='/uploads/a.mp4' poster='/uploads/a.png' controls></video>",
          '<audio src="/uploads/a.mp4"></audio>',
          '<img src="c.png"> ![c](c.png)',
        ].join('\n'),
        urls,
      }),
    ).toBe(
      [
        '<img srcset="b.png 2x">',
        '<video controls></video>',
        '<audio></audio>',
        '<img src="c.png"> ![c](c.png)',
      ].join('\n'),
    );
  });

  test('leaves a raw tag inside another tag alone', async () => {
    const value = '<a title=\'<img src="/uploads/a.png">\'>x</a>';

    expect(await removeEmbeddedMedia({ ...baseArgs, value, urls })).toBe(value);
  });

  test('matches an asset without a public path by the asset a tag’s URL resolves to', async () => {
    getMediaFieldSource.mockImplementation(({ value }) =>
      value === 'a.png' ? { asset: { path: 'content/posts/a/a.png' } } : { url: value },
    );

    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: '<img src="a.png"> <img src="b.png">',
        urls: new Set(),
        paths: new Set(['content/posts/a/a.png']),
      }),
    ).toBe(' <img src="b.png">');
  });
});

describe('removeEmbeddedMedia() with HTML', () => {
  const entry = createPost('a', {});
  const baseArgs = { entry, collectionName: 'posts', fileName: undefined, format: 'html' };
  const urls = new Set(['/uploads/a.png', '/uploads/a.mp4']);

  test('removes an element left with nothing to display, along with empty wrappers', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: [
          '<p>Hello</p><p><a href="/x"><img src="/uploads/a.png"></a></p>',
          '<figure><img src="/uploads/a.png"><figcaption>A</figcaption></figure>',
          '<ul><li><img src="/uploads/a.png"></li></ul>',
          '<p>Text <img src="/uploads/a.png"></p>',
        ].join(''),
        urls,
      }),
    ).toBe('<p>Hello</p><figure><figcaption>A</figcaption></figure><ul><li></li></ul><p>Text </p>');
  });

  test('removes an image whose source is encoded or has a fragment', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: '<p><img src="/uploads/My%20Photo.jpg"></p><p><img src="/uploads/a.png#x"></p>',
        urls: new Set(['/uploads/My Photo.jpg', '/uploads/a.png']),
      }),
    ).toBe('');
  });

  test('removes a picture along with its image', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: '<p><picture><source srcset="b.avif"><img src="/uploads/a.png"></picture></p>Bye',
        urls,
      }),
    ).toBe('Bye');
  });

  test('removes only the URLs pointing at the deleted assets from other elements', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: [
          '<img src="/uploads/a.png" srcset="/uploads/a.png 1x, b.png 2x">',
          '<img srcset="/uploads/a.png 1x" src="c.png">',
          '<video poster="/uploads/a.png" src="b.mp4"></video>',
        ].join(''),
        urls,
      }),
    ).toBe('<img srcset="b.png 2x"><img src="c.png"><video src="b.mp4"></video>');
  });

  test('removes a video or audio once it has no source left', async () => {
    expect(
      await removeEmbeddedMedia({
        ...baseArgs,
        value: [
          '<video controls><source src="/uploads/a.mp4"><source src="b.webm"></video>',
          '<audio><source src="/uploads/a.mp4"></audio>',
          '<video src="/uploads/a.mp4" poster="b.png"></video>',
          '<video poster="/uploads/a.png"></video>',
        ].join(''),
        urls,
      }),
    ).toBe('<video controls=""><source src="b.webm"></video>');
  });

  test('leaves the HTML alone when no media points at the deleted assets', async () => {
    const value = "<p class='a'><img src='c.png'><video></video><img></p>";

    expect(await removeEmbeddedMedia({ ...baseArgs, value, urls })).toBe(value);
  });
});

describe('removeAssetReferences()', () => {
  const urls = new Set(['/static/uploads/a.png']);

  test('empties a single-file field', async () => {
    const entry = createPost('a', { title: 'A', image: '/static/uploads/a.png' });

    expect(
      await removeAssetReferences({
        content: entry.locales._default.content,
        references: [createReference(entry, 'image', imageField)],
        urls,
      }),
    ).toEqual({
      content: { title: 'A', image: '' },
      fields: new Map([['image', imageField]]),
    });
    // The original is left alone
    expect(entry.locales._default.content.image).toBe('/static/uploads/a.png');
  });

  test('removes the items of a multi-file field and renumbers the rest', async () => {
    const content = {
      'gallery.0': '/static/uploads/a.png',
      'gallery.1': '/static/uploads/b.png',
      'gallery.2': '/static/uploads/a.png',
    };

    const entry = createPost('a', content);

    expect(
      await removeAssetReferences({
        content,
        references: [
          createReference(entry, 'gallery.0', galleryField),
          createReference(entry, 'gallery.2', galleryField),
        ],
        urls,
      }),
    ).toEqual({
      content: { 'gallery.0': '/static/uploads/b.png' },
      fields: new Map([['gallery', galleryField]]),
    });
  });

  test('removes the images from a Markdown field', async () => {
    const content = { body: 'Hi ![a](/static/uploads/a.png) there' };
    const entry = createPost('a', content);

    expect(
      await removeAssetReferences({
        content,
        references: [createReference(entry, 'body', bodyField)],
        urls,
      }),
    ).toEqual({
      content: { body: 'Hi  there' },
      fields: new Map([['body', bodyField]]),
    });
  });

  test('removes the media from an HTML RichText field', async () => {
    const htmlField = { name: 'body', widget: 'richtext', format: 'html' };
    const content = { body: '<p>Hi</p><p><img src="/static/uploads/a.png"></p>' };
    const entry = createPost('a', content);

    expect(
      await removeAssetReferences({
        content,
        references: [createReference(entry, 'body', htmlField)],
        urls,
      }),
    ).toEqual({
      content: { body: '<p>Hi</p>' },
      fields: new Map([['body', htmlField]]),
    });
  });

  test('resolves the images of a reference relative to its locale’s entry file', async () => {
    getMediaFieldSource.mockImplementation(({ locale }) =>
      locale === 'fr' ? { asset: { path: 'content/posts/fr/a/a.png' } } : undefined,
    );

    const content = { body: '![a](a.png)' };
    const post = createPost('a', content);

    expect(
      await removeAssetReferences({
        content,
        references: [createReference(post, 'body', bodyField, { locale: 'fr' })],
        urls: new Set(),
        paths: new Set(['content/posts/fr/a/a.png']),
      }),
    ).toEqual({ content: { body: '' }, fields: new Map([['body', bodyField]]) });
  });

  test('resolves the images of a reference against the field’s own media folder', async () => {
    const field = { ...bodyField, media_folder: 'images1' };
    const content = { 'sections.0.body': '![a](a.png)', 'sections.0.type': 'text' };
    const post = createPost('a', content);

    isCollectionIndexFile.mockReturnValue(true);
    getMediaFieldSource.mockImplementation(({ fieldConfig }) =>
      fieldConfig === field ? { asset: { path: 'content/posts/a/images1/a.png' } } : undefined,
    );

    expect(
      await removeAssetReferences({
        content,
        references: [createReference(post, 'sections.0.body', field)],
        urls: new Set(),
        paths: new Set(['content/posts/a/images1/a.png']),
      }),
    ).toEqual({
      content: { 'sections.0.body': '', 'sections.0.type': 'text' },
      fields: new Map([['sections.0.body', field]]),
    });
    // The key path and the content tell the typed key path the field’s folder is registered under
    expect(createMediaSourceResolver).toHaveBeenCalledWith({
      entry: post,
      collectionName: 'posts',
      fileName: undefined,
      locale: '_default',
      keyPath: 'sections.0.body',
      valueMap: content,
      isIndexFile: true,
      fieldConfig: field,
    });
  });

  test('handles several fields at once', async () => {
    const content = {
      image: '/static/uploads/a.png',
      'gallery.0': '/static/uploads/a.png',
      body: '![a](/static/uploads/a.png)',
    };

    const entry = createPost('a', content);

    const { content: updated, fields } = await removeAssetReferences({
      content,
      references: [
        createReference(entry, 'image', imageField),
        createReference(entry, 'gallery.0', galleryField),
        createReference(entry, 'body', bodyField),
      ],
      urls,
    });

    expect(updated).toEqual({ image: '', gallery: [], body: '' });
    expect([...fields.keys()].sort()).toEqual(['body', 'gallery', 'image']);
  });
});

describe('planAssetDeletion()', () => {
  const asset = createAsset('a.png');

  test('does nothing when no entry uses the assets', async () => {
    expect(await planAssetDeletion([asset])).toEqual({ targets: [], blockers: [] });
    expect(getAssetReferences).toHaveBeenCalledWith([{ url: '/static/uploads/a.png' }]);
  });

  test('looks every asset up in one pass over the entries', async () => {
    await planAssetDeletion([asset, createAsset('b.png')]);

    expect(getAssetReferences).toHaveBeenCalledOnce();
    expect(getAssetReferences).toHaveBeenCalledWith([
      { url: '/static/uploads/a.png' },
      { url: '/static/uploads/b.png' },
    ]);
  });

  test('rewrites the entries using the assets', async () => {
    const post = createPost('a', { title: 'A', image: '/static/uploads/a.png' });

    getAssetReferences.mockResolvedValue([createReference(post, 'image', imageField)]);

    const { targets, blockers } = await planAssetDeletion([asset]);

    expect(blockers).toEqual([]);
    expect(targets).toEqual([
      {
        entry: createPost('a', { title: 'A', image: '' }),
        collection: postsCollection,
        collectionFile: undefined,
      },
    ]);
    expect(createSyntheticDraft).toHaveBeenCalledWith({
      collection: postsCollection,
      collectionFile: undefined,
      isIndexFile: false,
    });
  });

  test('writes an entry using several of the assets once', async () => {
    const post = createPost('a', {
      image: '/static/uploads/a.png',
      'gallery.0': '/static/uploads/b.png',
    });

    getAssetReferences.mockResolvedValue([
      createReference(post, 'image', imageField),
      createReference(post, 'gallery.0', galleryField),
    ]);

    const { targets } = await planAssetDeletion([asset, createAsset('b.png')]);

    expect(targets).toHaveLength(1);
    expect(targets[0].entry.locales._default.content).toEqual({ image: '', gallery: [] });
  });

  test('rewrites every locale using the assets', async () => {
    const post = {
      ...createPost('a', {}),
      locales: {
        en: { slug: 'a', path: 'en/a.md', content: { image: '/static/uploads/a.png' } },
        fr: { slug: 'a', path: 'fr/a.md', content: { image: '/static/uploads/a.png' } },
        de: { slug: 'a', path: 'de/a.md', content: { image: '/static/uploads/b.png' } },
      },
    };

    getAssetReferences.mockResolvedValue([
      createReference(post, 'image', imageField, { locale: 'en' }),
      createReference(post, 'image', imageField, { locale: 'fr' }),
    ]);

    const { targets } = await planAssetDeletion([asset]);

    expect(targets[0].entry.locales).toEqual({
      en: { slug: 'a', path: 'en/a.md', content: { image: '' } },
      fr: { slug: 'a', path: 'fr/a.md', content: { image: '' } },
      de: { slug: 'a', path: 'de/a.md', content: { image: '/static/uploads/b.png' } },
    });
  });

  test('reports a field that would be left invalid', async () => {
    const post = createPost('a', { title: 'Post A', image: '/static/uploads/a.png' });

    getAssetReferences.mockResolvedValue([createReference(post, 'image', imageField)]);
    validateAnyField.mockReturnValue({ valid: false, valueMissing: true });

    const { targets, blockers } = await planAssetDeletion([asset]);

    expect(targets).toHaveLength(1);
    expect(blockers).toEqual([
      {
        collectionName: 'posts',
        collectionLabel: 'Blog Posts',
        fieldLabel: 'Image',
        entry: post,
        summary: 'Post A',
        locale: '_default',
        keyPath: 'image',
        messages: ['This field is required.'],
      },
    ]);
    expect(validateAnyField).toHaveBeenCalledWith(
      expect.objectContaining({
        draft: expect.objectContaining({ synthetic: true }),
        keyPath: 'image',
        value: '',
        valueMap: { title: 'Post A', image: '' },
      }),
    );
  });

  test('reports a field invalid in several locales once', async () => {
    const post = {
      ...createPost('a', {}),
      locales: {
        en: { slug: 'a', path: 'en/a.md', content: { image: '/static/uploads/a.png' } },
        fr: { slug: 'a', path: 'fr/a.md', content: { image: '/static/uploads/a.png' } },
      },
    };

    getAssetReferences.mockResolvedValue([
      createReference(post, 'image', imageField, { locale: 'en' }),
      createReference(post, 'image', imageField, { locale: 'fr' }),
    ]);
    validateAnyField.mockReturnValue({ valid: false });

    const { blockers } = await planAssetDeletion([asset]);

    expect(blockers).toHaveLength(1);
  });

  test('writes an entry belonging to several collections under the first one', async () => {
    const post = createPost('a', { image: '/static/uploads/a.png' });
    const otherCollection = { ...postsCollection, name: 'articles' };

    getAssetReferences.mockResolvedValue([
      createReference(post, 'image', imageField),
      createReference(post, 'image', imageField, { collection: otherCollection }),
    ]);

    const { targets } = await planAssetDeletion([asset]);

    expect(targets).toHaveLength(1);
    expect(targets[0].collection).toBe(postsCollection);
    expect(validateAnyField).toHaveBeenCalledTimes(1);
  });

  test('passes the collection file and index file along', async () => {
    const collectionFile = { name: 'general' };
    const post = createPost('general', { image: '/static/uploads/a.png' });

    isCollectionIndexFile.mockReturnValue(true);
    getAssetReferences.mockResolvedValue([
      createReference(post, 'image', imageField, { collectionFile }),
    ]);

    const { targets } = await planAssetDeletion([asset]);

    expect(targets[0].collectionFile).toBe(collectionFile);
    expect(createSyntheticDraft).toHaveBeenCalledWith({
      collection: postsCollection,
      collectionFile,
      isIndexFile: true,
    });
  });
});

describe('planAssetDeletion() with read-only entries', () => {
  const asset = createAsset('a.png');

  test('blocks the deletion of an asset used by a read-only file', async () => {
    const collectionFile = { name: 'general', readonly: true };
    const post = createPost('general', { image: '/static/uploads/a.png' });

    getAssetReferences.mockResolvedValue([
      createReference(post, 'image', imageField, { collectionFile }),
    ]);

    const { blockers } = await planAssetDeletion([asset]);

    expect(blockers).toEqual([
      expect.objectContaining({ keyPath: 'image', messages: ['readonly_reference'] }),
    ]);
  });
});

describe('planAssetDeletion() with assets without a public path', () => {
  test('removes the images resolving to the assets, without loading them', async () => {
    const asset = {
      name: 'a.png',
      path: 'content/posts/a/a.png',
      sha: 'a',
      folder: { internalPath: 'content/posts', entryRelative: true },
    };

    const post = createPost('a', { body: 'Hi ![a](a.png) ![b](b.png)' });

    getMediaFieldSource.mockImplementation(({ value }) =>
      value === 'a.png' ? { asset } : undefined,
    );
    getAssetReferences.mockResolvedValue([createReference(post, 'body', bodyField)]);

    const { targets } = await planAssetDeletion([asset]);

    expect(getAssetReferences).toHaveBeenCalledWith([{ asset }]);
    expect(targets[0].entry.locales._default.content).toEqual({ body: 'Hi  ![b](b.png)' });
  });
});

describe('planAssetDeletion() reuse', () => {
  const asset = createAsset('a.png');

  test('hands out the same plan again while nothing has changed', async () => {
    const plan = planAssetDeletion([asset]);

    // The selection may be a new list of the same assets, as for a folder
    expect(planAssetDeletion([createAsset('a.png')])).toBe(plan);
    await plan;
    expect(getAssetReferences).toHaveBeenCalledOnce();
  });

  test('works the plan out again once anything it depends on has changed', async () => {
    const plan = planAssetDeletion([asset]);
    const otherPlan = planAssetDeletion([asset, createAsset('b.png')]);

    expect(otherPlan).not.toBe(plan);

    allEntries.current = [];
    expect(planAssetDeletion([asset, createAsset('b.png')])).not.toBe(otherPlan);

    const plan3 = planAssetDeletion([asset]);

    allAssets.current = [];
    expect(planAssetDeletion([asset])).not.toBe(plan3);

    const plan4 = planAssetDeletion([asset]);

    cmsConfig.current = {};
    expect(planAssetDeletion([asset])).not.toBe(plan4);
  });

  test('doesn’t hand out a failed plan again', async () => {
    getAssetReferences.mockRejectedValueOnce(new Error('Failed'));

    await expect(planAssetDeletion([asset])).rejects.toThrow('Failed');
    expect(await planAssetDeletion([asset])).toEqual({ targets: [], blockers: [] });
    expect(getAssetReferences).toHaveBeenCalledTimes(2);
  });

  test('keeps a newer plan when an older one fails', async () => {
    getAssetReferences.mockRejectedValueOnce(new Error('Failed'));

    const failing = planAssetDeletion([asset]);
    const plan = planAssetDeletion([createAsset('b.png')]);

    await expect(failing).rejects.toThrow('Failed');
    expect(planAssetDeletion([createAsset('b.png')])).toBe(plan);
  });
});
