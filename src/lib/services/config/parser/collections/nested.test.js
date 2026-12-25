import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createCollectors } from '$lib/test/config-parser';

import { checkNestedFolders } from './nested';

const { mockAddMessage, mockCheckSummaryTemplate, mockCheckListViewOptions } = vi.hoisted(() => ({
  mockAddMessage: vi.fn(),
  mockCheckSummaryTemplate: vi.fn(),
  mockCheckListViewOptions: vi.fn(),
}));

vi.mock('$lib/services/config/parser/utils/validator', () => ({ addMessage: mockAddMessage }));
vi.mock('$lib/services/config/parser/collections/templates', () => ({
  checkSummaryTemplate: mockCheckSummaryTemplate,
}));
vi.mock('$lib/services/config/parser/collections/views', () => ({
  checkListViewOptions: mockCheckListViewOptions,
}));

const fields = [{ name: 'title', widget: 'string' }];

/**
 * Call {@link checkNestedFolders} with the given `nested` option.
 * @param {any} nested `nested` option.
 */
const check = (nested) => {
  checkNestedFolders(
    /** @type {any} */ ({ cmsConfig: {}, collection: { name: 'pages', fields, nested } }),
    createCollectors(),
  );
};

describe('Test checkNestedFolders()', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('should do nothing without a list of folders', () => {
    [undefined, null, true, {}, { folders: 'news' }, { folders: {} }].forEach(check);

    expect(mockAddMessage).not.toHaveBeenCalled();
    expect(mockCheckListViewOptions).not.toHaveBeenCalled();
  });

  it('should skip an item that isn’t an object or has no path, reported by the schema', () => {
    check({ folders: [null, 'news', [], {}, { path: 1 }] });

    expect(mockAddMessage).not.toHaveBeenCalled();
    expect(mockCheckListViewOptions).not.toHaveBeenCalled();
  });

  it('should check the options of each folder, located by its path', () => {
    check({
      folders: [
        { path: '/news/', summary: '{{date}}', sortable_fields: ['date'], label: 'News' },
        { path: 'news/2026', table_columns: ['title'], view_groups: [], view_filters: [] },
      ],
    });

    expect(mockAddMessage).not.toHaveBeenCalled();
    expect(mockCheckSummaryTemplate).toHaveBeenNthCalledWith(1, {
      template: '{{date}}',
      fields,
      context: expect.objectContaining({ nestedFolder: 'news' }),
      collectors: expect.anything(),
    });
    expect(mockCheckListViewOptions).toHaveBeenNthCalledWith(
      1,
      { sortable_fields: ['date'] },
      expect.objectContaining({ nestedFolder: 'news' }),
      expect.anything(),
    );
    expect(mockCheckListViewOptions).toHaveBeenNthCalledWith(
      2,
      { table_columns: ['title'], view_groups: [], view_filters: [] },
      expect.objectContaining({ nestedFolder: 'news/2026' }),
      expect.anything(),
    );
  });

  it('should report an empty path', () => {
    check({ folders: [{ path: '' }, { path: '//' }] });

    expect(mockAddMessage).toHaveBeenCalledTimes(2);
    expect(mockAddMessage).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        strKey: 'schema_missing_option',
        values: { option: 'nested.folders[1].path' },
      }),
    );
    expect(mockCheckListViewOptions).not.toHaveBeenCalled();
  });

  it('should report a path listed twice, ignoring the surrounding slashes', () => {
    check({ folders: [{ path: 'news' }, { path: '/news/' }, { path: 'docs' }] });

    expect(mockAddMessage).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ strKey: 'duplicate_nested_folder_path', values: { path: 'news' } }),
    );
  });
});
