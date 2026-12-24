import { afterEach, describe, expect, test } from 'vitest';

import { applyEntryTemplateChanges } from './changes';

import { entryTemplateFiles, getEntryTemplate } from '.';

const PATH = '.sveltia/templates/posts/rfc.json';
const text = JSON.stringify({ label: 'RFC', content: {} });

describe('contents/templates/changes', () => {
  afterEach(() => {
    entryTemplateFiles.current = [];
  });

  test('adds, updates, moves and removes template files', () => {
    applyEntryTemplateChanges([{ action: 'create', path: PATH, data: text }], {
      [PATH]: { sha: 'aaa' },
    });

    expect(entryTemplateFiles.current).toEqual([
      {
        path: PATH,
        name: 'rfc.json',
        sha: 'aaa',
        size: new Blob([text]).size,
        text,
        type: 'entryTemplate',
      },
    ]);
    expect(getEntryTemplate('posts', 'rfc')?.label).toBe('RFC');

    applyEntryTemplateChanges(
      [{ action: 'update', path: PATH, data: JSON.stringify({ label: 'New', content: {} }) }],
      {},
    );
    expect(getEntryTemplate('posts', 'rfc')?.label).toBe('New');
    expect(entryTemplateFiles.current[0].sha).toBe('');

    const newPath = '.sveltia/templates/posts/adr.json';

    applyEntryTemplateChanges(
      [{ action: 'move', previousPath: PATH, path: newPath, data: text }],
      {},
    );
    expect(entryTemplateFiles.current.map(({ path }) => path)).toEqual([newPath]);

    // A file moved out of the folder is gone from the list
    applyEntryTemplateChanges(
      [{ action: 'move', previousPath: newPath, path: 'content/adr.json', data: text }],
      {},
    );
    expect(entryTemplateFiles.current).toEqual([]);

    applyEntryTemplateChanges([{ action: 'create', path: PATH, data: text }], {});
    applyEntryTemplateChanges([{ action: 'delete', path: PATH }], {});
    expect(entryTemplateFiles.current).toEqual([]);
  });

  test('ignores other files', () => {
    const before = entryTemplateFiles.current;

    applyEntryTemplateChanges([{ action: 'create', path: 'content/a.json', data: text }], {});

    expect(entryTemplateFiles.current).toBe(before);
  });
});
