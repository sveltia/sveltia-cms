import { afterEach, describe, expect, test, vi } from 'vitest';

import {
  ENTRY_TEMPLATES_DIR,
  entryTemplateFiles,
  getAllEntryTemplates,
  getEntryTemplate,
  getEntryTemplates,
  isEntryTemplatePath,
  isInEntryTemplatesDir,
} from '.';

/**
 * Create a template file item.
 * @param {string} path Path under the templates folder.
 * @param {string | object} [data] File data. A non-string value is serialized to JSON.
 * @returns {any} File item.
 */
const createFile = (path, data) => ({
  path: `${ENTRY_TEMPLATES_DIR}/${path}`,
  type: 'entryTemplate',
  text: typeof data === 'object' ? JSON.stringify(data) : data,
});

describe('contents/templates', () => {
  afterEach(() => {
    entryTemplateFiles.current = [];
    vi.restoreAllMocks();
  });

  test('tells whether a path is in the templates folder', () => {
    expect(isInEntryTemplatesDir('.sveltia/templates/posts/rfc.json')).toBe(true);
    expect(isInEntryTemplatesDir('.sveltia/templates/README.md')).toBe(true);
    expect(isInEntryTemplatesDir('.sveltia/templates-old/a.json')).toBe(false);
    expect(isInEntryTemplatesDir('content/.sveltia/templates/a.json')).toBe(false);
  });

  test('tells whether a path is that of a template file', () => {
    expect(isEntryTemplatePath('.sveltia/templates/posts/rfc.json')).toBe(true);
    expect(isEntryTemplatePath('content/posts/rfc.json')).toBe(false);
    expect(isEntryTemplatePath('.sveltia/templates/rfc.json')).toBe(false);
    expect(isEntryTemplatePath('.sveltia/templates/posts/a/rfc.json')).toBe(false);
    expect(isEntryTemplatePath('.sveltia/templates//rfc.json')).toBe(false);
    expect(isEntryTemplatePath('.sveltia/templates/posts/.json')).toBe(false);
    expect(isEntryTemplatePath('.sveltia/templates/posts/.draft.json')).toBe(false);
    expect(isEntryTemplatePath('.sveltia/templates/posts/rfc.yaml')).toBe(false);
  });

  test('parses the templates of a collection, sorted by label', () => {
    entryTemplateFiles.current = [
      createFile('posts/rfc.json', {
        label: 'RFC',
        description: 'Standard proposal',
        content: { en: { title: '', body: '## Summary\n' }, fr: 'nope', ja: null, de: ['a'] },
      }),
      createFile('posts/adr.json', { label: ' ', description: 1, content: {} }),
      createFile('pages/basic.json', { content: { _default: { title: 'A' } } }),
    ];

    expect(getEntryTemplates('posts')).toEqual([
      { id: 'adr', collectionName: 'posts', label: 'adr', content: {} },
      {
        id: 'rfc',
        collectionName: 'posts',
        label: 'RFC',
        description: 'Standard proposal',
        content: { en: { title: '', body: '## Summary\n' }, de: ['a'] },
      },
    ]);
    expect(getEntryTemplate('pages', 'basic')?.content).toEqual({ _default: { title: 'A' } });
    expect(getEntryTemplate('posts', 'basic')).toBeUndefined();
    expect(getEntryTemplate('posts', 'constructor')).toBeUndefined();
    expect(getEntryTemplate('__proto__', 'rfc')).toBeUndefined();
    expect(getEntryTemplates('toString')).toEqual([]);
  });

  test('ignores invalid files with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    entryTemplateFiles.current = [
      createFile('posts/broken.json', '{'),
      createFile('posts/unread.json'),
      createFile('posts/array.json', '[]'),
      createFile('posts/null.json', 'null'),
      createFile('posts/no-content.json', { label: 'A' }),
      createFile('posts/bad-content.json', { content: [] }),
      // Not a template path, which is skipped silently
      createFile('posts.json', { content: {} }),
    ];

    expect(getEntryTemplates('posts')).toEqual([]);
    expect(warn).toHaveBeenCalledTimes(6);
    expect(warn.mock.calls[0][0]).toContain('.sveltia/templates/posts/broken.json');
  });

  test('builds the templates again only once the files are replaced', () => {
    entryTemplateFiles.current = [createFile('posts/a.json', { content: {} })];

    const list = getEntryTemplates('posts');

    expect(getEntryTemplates('posts')).toBe(list);

    entryTemplateFiles.current = [];

    expect(getEntryTemplates('posts')).toEqual([]);
  });

  test('lists the templates of all collections', () => {
    entryTemplateFiles.current = [
      createFile('posts/a.json', { content: {} }),
      createFile('gone/b.json', { content: {} }),
    ];

    expect(getAllEntryTemplates().map(({ id }) => id)).toEqual(['a', 'b']);
  });
});
