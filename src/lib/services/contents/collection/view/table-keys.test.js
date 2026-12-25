import { describe, expect, test } from 'vitest';

import { getConfiguredTableColumns, METADATA_KEYS, SUMMARY_COLUMN_KEY } from './table-keys';

describe('Test constants', () => {
  test('exports the column keys', () => {
    expect(SUMMARY_COLUMN_KEY).toBe('_summary');
    expect(METADATA_KEYS).toEqual(['slug', 'commit_author', 'commit_date']);
  });
});

describe('Test getConfiguredTableColumns()', () => {
  test('reads `table_columns` given as strings and objects', () => {
    expect(
      getConfiguredTableColumns({
        table_columns: ['title', { field: 'date', label: 'Published' }, { field: 'draft' }],
      }),
    ).toEqual([
      { key: 'title' },
      { key: 'date', label: 'Published' },
      { key: 'draft', label: undefined },
    ]);
  });

  test('reads `summary_fields`, where `summary` stands for the entry summary', () => {
    expect(getConfiguredTableColumns({ summary_fields: ['summary', 'title', 'date'] })).toEqual([
      { key: '_summary' },
      { key: 'title' },
      { key: 'date' },
    ]);
  });

  test('prefers `table_columns` over `summary_fields`', () => {
    expect(
      getConfiguredTableColumns({ table_columns: ['date'], summary_fields: ['summary', 'title'] }),
    ).toEqual([{ key: 'date' }]);
  });

  test('returns `undefined` if neither option is defined', () => {
    expect(getConfiguredTableColumns({})).toBeUndefined();
    expect(
      getConfiguredTableColumns(
        /** @type {any} */ ({ table_columns: 'title', summary_fields: 'x' }),
      ),
    ).toBeUndefined();
  });
});
