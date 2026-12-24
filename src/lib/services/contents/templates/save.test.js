// @ts-nocheck
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import { lockedBranch } from '$lib/services/backends/branch-access';
import { saveChanges } from '$lib/services/backends/save';
import { isReadonly } from '$lib/services/config/readonly';
import { getTemplateContent } from '$lib/services/contents/templates/content';
import { isContributorRestricted } from '$lib/services/workflow/write-access';

import {
  canManageEntryTemplates,
  deleteEntryTemplate,
  findEntryTemplateByLabel,
  renameEntryTemplate,
  saveEntryTemplate,
} from './save';

import { entryTemplateFiles, getEntryTemplate } from '.';

vi.mock('$lib/services/backends/branch-access', () => ({ lockedBranch: { current: undefined } }));
vi.mock('$lib/services/backends/save', () => ({ saveChanges: vi.fn() }));
vi.mock('$lib/services/config/readonly', () => ({ isReadonly: vi.fn(() => false) }));
vi.mock('$lib/services/workflow/write-access', () => ({
  isContributorRestricted: vi.fn(() => false),
}));
vi.mock('$lib/services/contents/templates/content', () => ({
  getTemplateContent: vi.fn(() => ({ _default: { title: 'New', skip: undefined } })),
  hasUnsavableTemplateAssets: vi.fn(),
}));

const DIR = '.sveltia/templates/posts';
const draft = { collectionName: 'posts' };

/**
 * Create a template file item.
 * @param {string} name File name.
 * @param {any} data Data.
 * @returns {any} File.
 */
const createFile = (name, data) => ({
  path: `${DIR}/${name}`,
  name,
  sha: 'sha',
  type: 'entryTemplate',
  text: typeof data === 'string' ? data : JSON.stringify(data),
});

/**
 * Get the change committed last.
 * @returns {any} Change.
 */
const getChange = () => vi.mocked(saveChanges).mock.lastCall[0].changes[0];

describe('contents/templates/save', () => {
  beforeEach(() => {
    entryTemplateFiles.current = [
      createFile('rfc.json', {
        label: 'RFC',
        description: 'd',
        extra: 1,
        content: { _default: { title: 'Old' } },
      }),
      createFile('broken.json', '{'),
    ];
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    entryTemplateFiles.current = [];
    lockedBranch.current = undefined;
    vi.restoreAllMocks();
  });

  test('tells whether templates can be managed', () => {
    const collection = { _type: 'entry' };

    expect(canManageEntryTemplates(collection)).toBe(true);
    expect(canManageEntryTemplates(undefined)).toBe(false);
    expect(canManageEntryTemplates({ _type: 'file' })).toBe(false);

    lockedBranch.current = 'main';
    expect(canManageEntryTemplates(collection)).toBe(false);
    lockedBranch.current = undefined;

    vi.mocked(isContributorRestricted).mockReturnValueOnce(true);
    expect(canManageEntryTemplates(collection)).toBe(false);

    vi.mocked(isReadonly).mockReturnValueOnce(true);
    expect(canManageEntryTemplates(collection)).toBe(false);
  });

  test('finds a template by its label', () => {
    expect(findEntryTemplateByLabel('posts', '  rfc ')?.id).toBe('rfc');
    expect(findEntryTemplateByLabel('posts', 'other')).toBeUndefined();
  });

  test('creates a template', async () => {
    await saveEntryTemplate({ draft, label: ' Bug Report ' });

    expect(getTemplateContent).toHaveBeenCalledWith(draft);
    expect(saveChanges).toHaveBeenCalledWith({
      changes: [
        {
          action: 'create',
          path: `${DIR}/bug-report.json`,
          data: `${JSON.stringify(
            { label: 'Bug Report', content: { _default: { title: 'New' } } },
            null,
            2,
          )}\n`,
        },
      ],
      options: { commitType: 'saveTemplate' },
    });
  });

  test.each([
    ['rfc', 'rfc-2'],
    ['Broken', 'broken-2'],
    ['BROKEN', 'broken-2'],
    ['Config', 'config-2'],
    ['../..', 'template'],
    ['???', 'template'],
    ['a/b', 'a-b'],
    ['.hidden', 'hidden'],
  ])('makes up a safe and unused ID for “%s”', async (label, id) => {
    // The label doesn’t match a template, but the file name can
    entryTemplateFiles.current = [createFile('rfc.json', '{'), createFile('broken.json', '{')];

    await saveEntryTemplate({ draft, label });

    expect(getChange().path).toBe(`${DIR}/${id}.json`);
  });

  test('counts up past every used ID and limits the length', async () => {
    entryTemplateFiles.current = [createFile('a.json', '{'), createFile('A-2.json', '{')];

    await saveEntryTemplate({ draft, label: 'a' });
    expect(getChange().path).toBe(`${DIR}/a-3.json`);

    await saveEntryTemplate({ draft, label: 'x'.repeat(100) });
    expect(getChange().path).toBe(`${DIR}/${'x'.repeat(50)}.json`);
  });

  test('replaces the template with the same label', async () => {
    await saveEntryTemplate({ draft, label: 'rfc' });

    expect(getChange()).toMatchObject({
      action: 'update',
      path: `${DIR}/rfc.json`,
      previousSha: 'sha',
    });
    expect(JSON.parse(getChange().data)).toEqual({
      label: 'rfc',
      description: 'd',
      extra: 1,
      content: { _default: { title: 'New' } },
    });
  });

  test('commits nothing if nothing changes', async () => {
    vi.mocked(getTemplateContent).mockReturnValueOnce({ _default: { title: 'Old' } });
    await saveEntryTemplate({ draft, label: 'RFC' });

    expect(saveChanges).not.toHaveBeenCalled();
  });

  test('renames a template', async () => {
    const template = getEntryTemplate('posts', 'rfc');

    await renameEntryTemplate({ template, label: ' RFC ' });
    expect(saveChanges).not.toHaveBeenCalled();

    await renameEntryTemplate({ template, label: ' Proposal ' });
    expect(getChange()).toMatchObject({ action: 'update', path: `${DIR}/rfc.json` });
    expect(JSON.parse(getChange().data)).toEqual({
      label: 'Proposal',
      description: 'd',
      extra: 1,
      content: { _default: { title: 'Old' } },
    });
  });

  test('deletes a template', async () => {
    await deleteEntryTemplate(getEntryTemplate('posts', 'rfc'));

    expect(saveChanges).toHaveBeenCalledWith({
      changes: [{ action: 'delete', path: `${DIR}/rfc.json`, previousSha: 'sha' }],
      options: { commitType: 'deleteTemplate' },
    });
  });

  test('throws on failure', async () => {
    const gone = { collectionName: 'posts', id: 'gone', label: 'Gone' };

    await expect(saveEntryTemplate({ draft, label: ' ' })).rejects.toThrow('label');
    await expect(renameEntryTemplate({ template: gone, label: '' })).rejects.toThrow('label');
    await expect(renameEntryTemplate({ template: gone, label: 'A' })).rejects.toThrow('exists');
    await expect(deleteEntryTemplate(gone)).rejects.toThrow('exists');

    vi.mocked(saveChanges).mockRejectedValueOnce(new Error('nope'));
    await expect(saveEntryTemplate({ draft, label: 'B' })).rejects.toThrow('nope');
  });
});
