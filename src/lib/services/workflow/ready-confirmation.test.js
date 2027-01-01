import { describe, expect, test, vi } from 'vitest';

import { createEntry } from '$lib/test/workflow';

import { needsReadyConfirmation } from './ready-confirmation';
import { getUndescribedChanges } from './undescribed-values';

vi.mock('$lib/services/workflow/undescribed-values', () => ({
  getUndescribedChanges: vi.fn(() => ({ changes: [], failed: false })),
}));
vi.mock('$lib/services/backends/process', () => ({
  /**
   * List the files in the `static` folder as assets.
   * @param {{ path: string }[]} files Files.
   * @returns {any} File list.
   */
  createFileList: (files) => ({
    assetFiles: files.filter(({ path }) => path.startsWith('static/')),
    assetMetadataFiles: [],
  }),
}));

describe('needsReadyConfirmation', () => {
  test('asks before marking an entry with companion entries or files ready', () => {
    const plain = createEntry('plain');
    const withCompanion = createEntry('companion');
    const withFile = createEntry('file');

    withCompanion.workflow.companions = [{}];
    withFile.workflow.pullRequest.files = [{ path: 'static/uploads/photo.png' }];

    expect(needsReadyConfirmation(plain, 'pending_publish')).toBe(false);
    expect(needsReadyConfirmation(withCompanion, 'pending_publish')).toBe(true);
    expect(needsReadyConfirmation(withFile, 'pending_publish')).toBe(true);
    expect(needsReadyConfirmation(withCompanion, 'pending_review')).toBe(false);
  });

  test('doesn’t ask about an entry file or a deleted asset', () => {
    const entry = createEntry('file');

    entry.workflow.pullRequest.files = [
      { path: 'content/posts/hello.md' },
      { path: 'static/uploads/old.png', deleted: true },
    ];

    expect(needsReadyConfirmation(entry, 'pending_publish')).toBe(false);
  });

  test('asks about changes to values no field describes, or ones that couldn’t be checked', () => {
    const entry = createEntry('plain');

    vi.mocked(getUndescribedChanges).mockReturnValueOnce({
      changes: [
        { source: '', locale: '', key: 'layout', partial: false, unseen: false, value: '"x"' },
      ],
      failed: false,
    });
    expect(needsReadyConfirmation(entry, 'pending_publish')).toBe(true);

    vi.mocked(getUndescribedChanges).mockReturnValueOnce({ changes: [], failed: true });
    expect(needsReadyConfirmation(entry, 'pending_publish')).toBe(true);
    expect(needsReadyConfirmation(entry, 'pending_review')).toBe(false);
  });
});
