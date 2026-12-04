import { describe, expect, it } from 'vitest';

import { getBackupDatabaseName } from '$lib/services/backends/fs/test-constants';

describe('getBackupDatabaseName()', () => {
  it('names a database of its own for the test backend, which has no repository', () => {
    expect(getBackupDatabaseName(/** @type {any} */ ({ name: 'test-repo' }))).toBe(
      'test-repo:sveltia-cms-test',
    );
  });

  it('uses the repository’s database for another backend', () => {
    expect(
      getBackupDatabaseName(
        /** @type {any} */ ({ name: 'github', repository: { databaseName: 'github:a/b' } }),
      ),
    ).toBe('github:a/b');
    expect(getBackupDatabaseName(/** @type {any} */ ({ name: 'local' }))).toBeUndefined();
    expect(getBackupDatabaseName(undefined)).toBeUndefined();
  });
});
