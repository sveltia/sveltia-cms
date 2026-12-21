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
    vi.mocked(validateDraft).mockReturnValue({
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

    test('validates the values being edited rather than the saved content', () => {
      vi.mocked(validateEntry).mockReturnValue(true);

      expect(validateWorkflowEntry({ entry, draft: openDraft })).toBe(true);
      expect(validateEntry).toHaveBeenCalledWith({ draft: openDraft, enforceRequired: true });
      expect(buildDraft).not.toHaveBeenCalled();
      expect(expandInvalidFields).not.toHaveBeenCalled();
    });

    test('expands the invalid fields when the entry is incomplete', () => {
      vi.mocked(validateEntry).mockReturnValue(false);

      expect(validateWorkflowEntry({ entry, draft: openDraft })).toBe(false);
      expect(expandInvalidFields).toHaveBeenCalledWith({ draft: openDraft });
    });
  });

  describe('with the entry shown on the board', () => {
    test('validates a throwaway draft built from the saved content', () => {
      expect(validateWorkflowEntry({ entry })).toBe(true);

      expect(buildDraft).toHaveBeenCalledWith({
        collection,
        collectionFile: undefined,
        originalEntry: entry,
      });

      expect(validateEntry).not.toHaveBeenCalled();
      expect(expandInvalidFields).not.toHaveBeenCalled();
    });

    test('returns false when the entry is incomplete', () => {
      vi.mocked(validateDraft).mockReturnValue({
        valid: false,
        validities: {},
        validationMessages: {},
      });

      expect(validateWorkflowEntry({ entry })).toBe(false);
    });

    test('ignores a draft open for a different entry', () => {
      /** @type {any} */
      const draft = { originalEntry: { id: 'entry-2' }, currentValues: {} };

      expect(validateWorkflowEntry({ entry, draft })).toBe(true);
      expect(validateEntry).not.toHaveBeenCalled();
      expect(buildDraft).toHaveBeenCalled();
    });

    test('looks the collection file up for a file collection entry', () => {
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

      expect(validateWorkflowEntry({ entry: fileEntry })).toBe(true);

      expect(buildDraft).toHaveBeenCalledWith({
        collection: fileCollection,
        collectionFile,
        originalEntry: fileEntry,
      });
    });

    test('leaves an entry alone when its collection is no longer configured', () => {
      vi.mocked(getCollection).mockReturnValue(undefined);

      expect(validateWorkflowEntry({ entry })).toBe(true);
      expect(buildDraft).not.toHaveBeenCalled();
    });

    test('leaves an entry alone when its collection file is no longer configured', () => {
      /** @type {any} */
      const fileEntry = { ...entry, workflow: { ...entry.workflow, fileName: 'about' } };

      vi.mocked(getCollection).mockReturnValue(
        /** @type {any} */ ({ name: 'pages', _type: 'file', _fileMap: {} }),
      );

      expect(validateWorkflowEntry({ entry: fileEntry })).toBe(true);
      expect(buildDraft).not.toHaveBeenCalled();
    });
  });

  describe('canMoveToStatus', () => {
    test('always lets an entry go back to the drafting stage', () => {
      vi.mocked(validateDraft).mockReturnValue(/** @type {any} */ ({ valid: false }));

      expect(canMoveToStatus({ entry, status: 'draft' })).toBe(true);
      expect(validateDraft).not.toHaveBeenCalled();
    });

    test('checks the entry before it moves towards publication', () => {
      expect(canMoveToStatus({ entry, status: 'pending_review' })).toBe(true);

      vi.mocked(validateDraft).mockReturnValue(/** @type {any} */ ({ valid: false }));

      expect(canMoveToStatus({ entry, status: 'pending_publish' })).toBe(false);
    });
  });

  describe('canPublish', () => {
    test('checks the entry before it’s published', () => {
      expect(canPublish({ entry })).toBe(true);

      vi.mocked(validateDraft).mockReturnValue(/** @type {any} */ ({ valid: false }));

      expect(canPublish({ entry })).toBe(false);
    });

    test('doesn’t check a pending removal, which has no content', () => {
      vi.mocked(validateDraft).mockReturnValue(/** @type {any} */ ({ valid: false }));

      const removal = { ...entry, workflow: { ...entry.workflow, status: 'pending_deletion' } };

      expect(canPublish({ entry: removal })).toBe(true);
      expect(validateDraft).not.toHaveBeenCalled();
    });
  });
});
