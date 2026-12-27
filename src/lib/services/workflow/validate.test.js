import { beforeEach, describe, expect, test, vi } from 'vitest';

import { getCollection } from '$lib/services/contents/collection';
import { buildDraft } from '$lib/services/contents/draft/create';
import { validateDraft, validateEntry } from '$lib/services/contents/draft/validate';
import { expandInvalidFields } from '$lib/services/contents/editor/fields';
import {
  canMoveToStatus,
  canPublish,
  validateWorkflowEntry,
} from '$lib/services/workflow/validate';

vi.mock('$lib/services/contents/collection');
vi.mock('$lib/services/contents/draft/create');
// The entries here have no companion files; `companion-files.integration.test.js` covers those
vi.mock('$lib/services/contents/draft/create/companion-files');
vi.mock('$lib/services/contents/draft/validate');
// The partial drafts here have no collection to read the field groups from
vi.mock('$lib/services/contents/editor/field-groups.svelte');
vi.mock('$lib/services/contents/editor/fields');

/** @type {any} */
const collection = { name: 'posts', _type: 'entry' };

/** @type {any} */
const entry = {
  id: 'entry-1',
  slug: 'my-post',
  locales: { en: { slug: 'my-post', path: 'content/posts/my-post.md', content: {} } },
  workflow: { collectionName: 'posts', status: 'draft' },
};

describe('workflow/validate', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getCollection).mockReturnValue(collection);
    vi.mocked(buildDraft).mockReturnValue(/** @type {any} */ ({ collectionName: 'posts' }));
    vi.mocked(validateDraft).mockResolvedValue({
      valid: true,
      validities: {},
      validationMessages: {},
    });
  });

  describe('with the entry open in the editor', () => {
    /** @type {any} */
    const openDraft = {
      collectionName: 'posts',
      fileName: undefined,
      currentValues: { en: { title: '' } },
      originalEntry: entry,
    };

    test('validates the values being edited rather than the saved content', async () => {
      vi.mocked(validateEntry).mockResolvedValue(true);

      await expect(validateWorkflowEntry({ entry, draft: openDraft })).resolves.toBe(true);
      expect(validateEntry).toHaveBeenCalledWith({ draft: openDraft, enforceRequired: true });
      expect(buildDraft).not.toHaveBeenCalled();
      expect(expandInvalidFields).not.toHaveBeenCalled();
    });

    test('expands the invalid fields when the entry is incomplete', async () => {
      vi.mocked(validateEntry).mockResolvedValue(false);

      await expect(validateWorkflowEntry({ entry, draft: openDraft })).resolves.toBe(false);
      expect(expandInvalidFields).toHaveBeenCalledWith({ draft: openDraft });
    });
  });

  describe('with the entry shown on the board', () => {
    test('validates a throwaway draft built from the saved content', async () => {
      await expect(validateWorkflowEntry({ entry })).resolves.toBe(true);

      expect(buildDraft).toHaveBeenCalledWith({
        collection,
        collectionFile: undefined,
        originalEntry: entry,
      });

      expect(validateEntry).not.toHaveBeenCalled();
      expect(expandInvalidFields).not.toHaveBeenCalled();
    });

    test('returns false when the entry is incomplete', async () => {
      vi.mocked(validateDraft).mockResolvedValue({
        valid: false,
        validities: {},
        validationMessages: {},
      });

      await expect(validateWorkflowEntry({ entry })).resolves.toBe(false);
    });

    test('ignores a draft open for a different entry', async () => {
      /** @type {any} */
      const draft = { originalEntry: { id: 'entry-2' }, currentValues: {} };

      await expect(validateWorkflowEntry({ entry, draft })).resolves.toBe(true);
      expect(validateEntry).not.toHaveBeenCalled();
      expect(buildDraft).toHaveBeenCalled();
    });

    test('looks the collection file up for a file collection entry', async () => {
      /** @type {any} */
      const collectionFile = { name: 'about', file: 'content/about.md' };
      /** @type {any} */
      const fileCollection = { name: 'pages', _type: 'file', _fileMap: { about: collectionFile } };

      /** @type {any} */
      const fileEntry = {
        ...entry,
        workflow: { ...entry.workflow, collectionName: 'pages', fileName: 'about' },
      };

      vi.mocked(getCollection).mockReturnValue(fileCollection);

      await expect(validateWorkflowEntry({ entry: fileEntry })).resolves.toBe(true);

      expect(buildDraft).toHaveBeenCalledWith({
        collection: fileCollection,
        collectionFile,
        originalEntry: fileEntry,
      });
    });

    test('leaves an entry alone when its collection is no longer configured', async () => {
      vi.mocked(getCollection).mockReturnValue(undefined);

      await expect(validateWorkflowEntry({ entry })).resolves.toBe(true);
      expect(buildDraft).not.toHaveBeenCalled();
    });

    test('leaves an entry alone when its collection file is no longer configured', async () => {
      /** @type {any} */
      const fileEntry = { ...entry, workflow: { ...entry.workflow, fileName: 'about' } };

      vi.mocked(getCollection).mockReturnValue(
        /** @type {any} */ ({ name: 'pages', _type: 'file', _fileMap: {} }),
      );

      await expect(validateWorkflowEntry({ entry: fileEntry })).resolves.toBe(true);
      expect(buildDraft).not.toHaveBeenCalled();
    });
  });

  describe('canMoveToStatus', () => {
    test('always lets an entry go back to the drafting stage', async () => {
      vi.mocked(validateDraft).mockResolvedValue(/** @type {any} */ ({ valid: false }));

      await expect(canMoveToStatus({ entry, status: 'draft' })).resolves.toBe(true);
      expect(validateDraft).not.toHaveBeenCalled();
    });

    test('checks the entry before it moves towards publication', async () => {
      await expect(canMoveToStatus({ entry, status: 'pending_review' })).resolves.toBe(true);

      vi.mocked(validateDraft).mockResolvedValue(/** @type {any} */ ({ valid: false }));

      await expect(canMoveToStatus({ entry, status: 'pending_publish' })).resolves.toBe(false);
    });
  });

  describe('canPublish', () => {
    test('checks the entry before it’s published', async () => {
      await expect(canPublish({ entry })).resolves.toBe(true);

      vi.mocked(validateDraft).mockResolvedValue(/** @type {any} */ ({ valid: false }));

      await expect(canPublish({ entry })).resolves.toBe(false);
    });

    test('doesn’t check a pending removal, which has no content', async () => {
      vi.mocked(validateDraft).mockResolvedValue(/** @type {any} */ ({ valid: false }));

      const removal = { ...entry, workflow: { ...entry.workflow, status: 'pending_deletion' } };

      await expect(canPublish({ entry: removal })).resolves.toBe(true);
      expect(validateDraft).not.toHaveBeenCalled();
    });
  });
});
