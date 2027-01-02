// @ts-nocheck
import { beforeEach, describe, expect, test, vi } from 'vitest';

import { allEntries } from '$lib/services/contents';
import { getPreviewPath } from '$lib/services/contents/entry';
import { addRedirectAliases, hasRandomTemplateTag } from '$lib/services/contents/entry/redirects';
import {
  getCompanionEntries,
  getEditedCompanionEntries,
  getPublishedVersion,
} from '$lib/services/workflow';

vi.mock('$lib/services/contents/entry', () => ({ getPreviewPath: vi.fn() }));
vi.mock('$lib/services/contents', () => ({ allEntries: { current: [] } }));
vi.mock('$lib/services/workflow', () => ({
  getCompanionEntries: vi.fn(() => []),
  getEditedCompanionEntries: vi.fn(() => []),
  getPublishedVersion: vi.fn(),
}));

/**
 * Create a collection.
 * @param {object} [overrides] Properties to override the defaults.
 * @returns {object} Collection.
 */
const createCollection = (overrides = {}) => ({
  name: 'posts',
  _type: 'entry',
  preview_path: '/posts/{{slug}}',
  fields: [{ name: 'title' }],
  _i18n: { defaultLocale: 'en' },
  ...overrides,
});

/**
 * Create an entry whose English file has the given slug.
 * @param {string} slug Slug.
 * @param {object} [content] English content.
 * @param {object} [props] Extra entry properties.
 * @returns {object} Entry.
 */
const createEntry = (slug, content = { title: 'Title' }, props = {}) => ({
  id: 'id-1',
  slug,
  subPath: slug,
  locales: { en: { slug, path: `content/posts/${slug}.md`, content } },
  ...props,
});

/**
 * Add the aliases to an entry saved under another slug, and get its English content.
 * @param {object} [options] Options.
 * @param {object} [options.collection] Collection.
 * @param {object} [options.content] New content.
 * @param {object} [options.originalEntry] Original entry.
 * @param {string} [options.slug] New slug.
 * @returns {object} Content.
 */
const rename = ({
  collection = createCollection(),
  content = { title: 'New Title' },
  originalEntry = createEntry('old-slug'),
  slug = 'new-slug',
} = {}) =>
  addRedirectAliases({ collection, originalEntry, entry: createEntry(slug, content) }).locales.en
    .content;

beforeEach(() => {
  vi.clearAllMocks();
  allEntries.current = [];
  vi.mocked(getCompanionEntries).mockReturnValue([]);
  vi.mocked(getEditedCompanionEntries).mockReturnValue([]);
  vi.mocked(getPublishedVersion).mockReturnValue(undefined);
  vi.mocked(getPreviewPath).mockImplementation(({ slug }) => `/posts/${slug}`);
});

describe('Test hasRandomTemplateTag()', () => {
  test('should find a UUID tag, including a nested one', () => {
    [
      '{{uuid}}',
      '/{{ uuid_short }}/',
      '{{uuid_shorter | upper}}',
      "{{fields.slug | default('{{uuid}}')}}",
      "{{fields.draft | ternary('a', '{{uuid_short}}')}}",
    ].forEach((template) => {
      expect(hasRandomTemplateTag(template), template).toBe(true);
    });
  });

  test('should not find one elsewhere', () => {
    ['{{slug}}', '{{fields.uuid}}', '\\{{uuid}}', 'uuid', "{{a | default('{{title}}')}}"].forEach(
      (template) => {
        expect(hasRandomTemplateTag(template), template).toBe(false);
      },
    );
  });
});

describe('Test addRedirectAliases()', () => {
  test('should add the previous path when the property doesn’t exist', () => {
    expect(rename()).toEqual({ title: 'New Title', 'aliases.0': '/posts/old-slug' });
  });

  test('should not mutate the given content', () => {
    const content = { title: 'New Title' };

    rename({ content });

    expect(content).toEqual({ title: 'New Title' });
  });

  test('should append the previous path, dropping duplicates, self aliases and blanks', () => {
    expect(
      rename({
        content: {
          'aliases.0': '/posts/old-slug',
          'aliases.1': '  ',
          'aliases.2': 123,
          'aliases.3': '/posts/new-slug',
          'aliases.4': '/posts/a',
        },
      }),
    ).toEqual({ 'aliases.0': '/posts/a', 'aliases.1': '/posts/old-slug' });
  });

  test('should treat an empty list or object, `null` and an empty string as missing', () => {
    [[], {}, null, ''].forEach((aliases) => {
      expect(rename({ content: { aliases } })).toEqual({ 'aliases.0': '/posts/old-slug' });
    });
  });

  test('should leave an unsupported property shape untouched', () => {
    const content = { aliases: '/posts/older-slug' };

    expect(rename({ content })).toBe(content);
  });

  test('should make the path site-relative', () => {
    vi.mocked(getPreviewPath).mockImplementation(({ slug }) => `posts/${slug}`);

    expect(rename()).toMatchObject({ 'aliases.0': '/posts/old-slug' });
  });

  test('should use the `aliases_field` option to name the property', () => {
    expect(
      rename({
        collection: createCollection({ aliases_field: 'redirect_from' }),
        content: { 'redirect_from.0': '/a' },
      }),
    ).toEqual({ 'redirect_from.0': '/a', 'redirect_from.1': '/posts/old-slug' });
  });

  test('should pass each side’s own default locale content', () => {
    const originalEntry = createEntry('old', { date: '2024' });

    originalEntry.locales.fr = { slug: 'ancien', path: 'fr/ancien.md', content: {} };

    const entry = createEntry('new', { date: '2025' });

    entry.locales.fr = { slug: 'nouveau', path: 'fr/nouveau.md', content: {} };
    addRedirectAliases({ collection: createCollection(), originalEntry, entry });

    expect(getPreviewPath).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'ancien', defaultContent: { date: '2024' } }),
    );
    expect(getPreviewPath).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'nouveau', defaultContent: { date: '2025' } }),
    );
  });

  test('should fall back to the given default locale content for a disabled locale', () => {
    const originalEntry = createEntry('old');
    const entry = createEntry('new');

    originalEntry.locales.fr = { slug: 'ancien', path: 'fr/ancien.md', content: {} };
    entry.locales = {
      en: { path: 'content/posts/new.md' },
      fr: { slug: 'nouveau', path: 'fr/nouveau.md', content: {} },
    };

    const result = addRedirectAliases({
      collection: createCollection(),
      originalEntry,
      entry,
      defaultContent: { date: '2025' },
    });

    expect(getPreviewPath).toHaveBeenCalledWith(
      expect.objectContaining({ slug: 'nouveau', defaultContent: { date: '2025' } }),
    );
    expect(result.locales.en).toBe(entry.locales.en);
    expect(result.locales.fr.content).toEqual({ 'aliases.0': '/posts/ancien' });
  });

  test('should do nothing for a locale that has just been enabled', () => {
    const entry = createEntry('new');

    entry.locales.fr = { slug: 'nouveau', path: 'fr/nouveau.md', content: {} };

    const result = addRedirectAliases({
      collection: createCollection(),
      originalEntry: createEntry('old'),
      entry,
    });

    expect(result.locales.fr.content).toEqual({});
  });

  test('should return the entry as is when there’s nothing to manage', () => {
    const entry = createEntry('new');
    const originalEntry = createEntry('old');

    [
      { isIndexFile: true },
      { originalEntry: undefined },
      { collection: createCollection({ preview_path: undefined }) },
      { collection: createCollection({ aliases_field: false }) },
      { collection: createCollection({ fields: [{ name: 'aliases' }] }) },
      { collection: createCollection({ _type: 'file' }) },
      { collection: createCollection({ preview_path: '/{{uuid}}/{{slug}}' }) },
    ].forEach((overrides) => {
      const collection = createCollection();

      expect(addRedirectAliases({ collection, originalEntry, entry, ...overrides })).toBe(entry);
    });

    expect(getPreviewPath).not.toHaveBeenCalled();
  });

  test('should do nothing when the path is unchanged', () => {
    vi.mocked(getPreviewPath).mockReturnValue('/posts');

    const content = { 'aliases.0': '/posts' };

    expect(rename({ content })).toBe(content);
  });

  test('should ignore whitespace a save trims off a value', () => {
    vi.mocked(getPreviewPath).mockImplementation(({ content }) => `/${content.title}/x`);

    const content = { title: 'a' };

    expect(rename({ content, originalEntry: createEntry('new-slug', { title: 'a ' }) })).toBe(
      content,
    );
  });

  test('should do nothing when the previous path cannot be determined', () => {
    vi.mocked(getPreviewPath).mockImplementation(({ slug }) =>
      slug === 'old-slug' ? undefined : `/${slug}`,
    );

    expect(rename()).toEqual({ title: 'New Title' });
  });

  test('should ignore an undetermined new path unless the file has moved', () => {
    vi.mocked(getPreviewPath).mockImplementation(({ content }) => content.date);

    const originalEntry = createEntry('old-slug', { date: 'a' });

    expect(rename({ originalEntry, content: {}, slug: 'old-slug' })).toEqual({});
    expect(rename({ originalEntry, content: {} })).toEqual({ 'aliases.0': '/a' });
  });

  describe('Editorial Workflow', () => {
    const draftEntry = createEntry(
      'draft',
      { 'aliases.0': '/posts/live' },
      { workflow: { pullRequest: {} } },
    );

    test('should record the published path rather than the draft one', () => {
      vi.mocked(getPublishedVersion).mockReturnValue(createEntry('live'));

      expect(
        rename({ originalEntry: draftEntry, content: { 'aliases.0': '/posts/live' } }),
      ).toEqual({ 'aliases.0': '/posts/live' });
    });

    test('should record nothing for an entry never published', () => {
      const content = { title: 'New Title' };

      expect(rename({ originalEntry: draftEntry, content })).toBe(content);
    });

    test('should drop the alias of the published path a draft goes back to', () => {
      vi.mocked(getPublishedVersion).mockReturnValue(createEntry('live'));

      expect(
        rename({
          originalEntry: draftEntry,
          content: { 'aliases.0': '/posts/live', 'aliases.1': '/posts/x' },
          slug: 'live',
        }),
      ).toEqual({ 'aliases.0': '/posts/x' });
    });

    test('should leave the list alone for a draft that doesn’t have such an alias', () => {
      vi.mocked(getPublishedVersion).mockReturnValue(createEntry('live'));

      const content = { 'aliases.0': '/posts/x' };

      expect(rename({ originalEntry: draftEntry, content, slug: 'live' })).toBe(content);
    });

    test('should not rewrite a draft that never changed the path', () => {
      vi.mocked(getPublishedVersion).mockReturnValue(createEntry('live'));

      const content = { 'aliases.0': '/posts/live' };
      const originalEntry = createEntry('live', content, { workflow: { pullRequest: {} } });

      expect(rename({ originalEntry, content, slug: 'live' })).toBe(content);
    });

    test('should drop a self alias in a locale the pull request had turned off', () => {
      vi.mocked(getPublishedVersion).mockReturnValue(createEntry('live'));

      const originalEntry = createEntry('live', {}, { workflow: { pullRequest: {} } });

      originalEntry.locales = {};

      expect(
        rename({ originalEntry, content: { 'aliases.0': '/posts/live' }, slug: 'live' }),
      ).toEqual({});
    });

    test('should record nothing for a new entry riding along in a pull request', () => {
      vi.mocked(getCompanionEntries).mockReturnValue([{ id: 'id-1' }]);

      expect(rename()).toEqual({ title: 'New Title' });
    });

    test('should record the published path of an edited companion entry', () => {
      vi.mocked(getEditedCompanionEntries).mockReturnValue([{ id: 'id-1' }]);
      allEntries.current = [createEntry('live')];

      expect(rename()).toMatchObject({ 'aliases.0': '/posts/live' });
    });
  });
});
