import { describe, expect, test, vi } from 'vitest';

import {
  canDuplicateEntry,
  getEntryToolbarState,
  getRemovalMenuItems,
  getSaveControlState,
  getSaveFailure,
} from '$lib/services/contents/editor/toolbar';
import { NetworkError } from '$lib/services/utils/networking';

vi.mock('@sveltia/i18n', () => ({ _: vi.fn((key) => key) }));

describe('canDuplicateEntry', () => {
  /** @type {any} */
  const collection = { _type: 'entry', name: 'posts' };

  const args = {
    collection,
    collectionFile: undefined,
    isIndexFile: false,
    readonly: false,
    creationDisabled: false,
  };

  test('allows duplicating an entry', () => {
    expect(canDuplicateEntry(args)).toBe(true);
    expect(canDuplicateEntry({ ...args, collection: undefined })).toBe(true);
    expect(canDuplicateEntry({ ...args, collection: { ...collection, duplicate: true } })).toBe(
      true,
    );
  });

  test('disallows duplicating an entry that can’t be', () => {
    expect(canDuplicateEntry({ ...args, readonly: true })).toBe(false);
    expect(canDuplicateEntry({ ...args, collectionFile: /** @type {any} */ ({ name: 'a' }) })).toBe(
      false,
    );
    expect(canDuplicateEntry({ ...args, isIndexFile: true })).toBe(false);
    expect(canDuplicateEntry({ ...args, creationDisabled: true })).toBe(false);
    expect(canDuplicateEntry({ ...args, collection: { ...collection, duplicate: false } })).toBe(
      false,
    );
  });

  test('ignores the `duplicate` option of a file collection', () => {
    expect(
      canDuplicateEntry({
        ...args,
        collection: /** @type {any} */ ({ _type: 'file', name: 'pages', duplicate: false }),
      }),
    ).toBe(true);
  });
});

describe('getRemovalMenuItems', () => {
  const args = {
    publishedVersionExists: false,
    canDeleteEntry: true,
    isCollectionFile: false,
    readonly: false,
    locked: false,
  };

  test('offers deleting an entry that has no pull request, or has never been published', () => {
    expect(getRemovalMenuItems(args)).toEqual({ discard: true, delete: false });
  });

  test('offers discarding the changes to, and deleting, a published entry under review', () => {
    expect(getRemovalMenuItems({ ...args, publishedVersionExists: true })).toEqual({
      discard: true,
      delete: true,
    });
  });

  test('only offers discarding the changes when the entry can’t be deleted', () => {
    const published = { ...args, publishedVersionExists: true };

    expect(getRemovalMenuItems({ ...published, canDeleteEntry: false })).toEqual({
      discard: true,
      delete: false,
    });
    expect(getRemovalMenuItems({ ...published, isCollectionFile: true })).toEqual({
      discard: true,
      delete: false,
    });
    expect(getRemovalMenuItems({ ...published, locked: true })).toEqual({
      discard: true,
      delete: false,
    });
  });

  test('offers nothing for an entry that can’t be deleted or discarded', () => {
    expect(getRemovalMenuItems({ ...args, canDeleteEntry: false })).toEqual({
      discard: false,
      delete: false,
    });
    expect(getRemovalMenuItems({ ...args, isCollectionFile: true })).toEqual({
      discard: false,
      delete: false,
    });
    expect(
      getRemovalMenuItems({ ...args, publishedVersionExists: true, readonly: true, locked: true }),
    ).toEqual({ discard: false, delete: false });
  });
});

describe('getSaveFailure', () => {
  test('points out invalid fields', () => {
    expect(getSaveFailure(new Error('validation_failed'))).toEqual({ type: 'validation' });
  });

  test('passes on a conflicting change', () => {
    const conflict = { type: 'modified', canOverwrite: true };

    expect(getSaveFailure(new Error('save_conflict', { cause: conflict }))).toEqual({
      type: 'conflict',
      conflict,
    });
  });

  test('says the changes are kept when the server couldn’t be reached', () => {
    const failure = {
      type: 'error',
      message: 'saving_entry.connection_error.unreachable',
      unexpected: false,
    };

    const error = new NetworkError('No answer');

    expect(getSaveFailure(new Error('saving_failed', { cause: error }))).toEqual(failure);
    // Thrown before the changes are committed, e.g. while checking the workflow branch
    expect(getSaveFailure(error)).toEqual(failure);
  });

  test('reports the backend’s message', () => {
    expect(getSaveFailure(new Error('saving_failed', { cause: new Error('Not Found') }))).toEqual({
      type: 'error',
      message: 'Not Found',
      unexpected: false,
    });
  });

  test('reports an error without a message, not the `saving_failed` key', () => {
    expect(getSaveFailure(new Error('saving_failed'))).toEqual({
      type: 'error',
      message: '',
      unexpected: false,
    });
    // The cause of a server error without a JSON body, e.g. a gateway’s HTML error page
    expect(getSaveFailure(new Error('saving_failed', { cause: { status: 500 } }))).toEqual({
      type: 'error',
      message: '',
      unexpected: false,
    });
  });

  test('reports an unexpected error without a message', () => {
    expect(getSaveFailure(new Error('Boom'))).toEqual({
      type: 'error',
      message: '',
      unexpected: true,
    });
  });
});

describe('getEntryToolbarState', () => {
  /** @type {any} */
  const collection = { _type: 'entry', name: 'posts' };

  const args = {
    collection,
    collectionFile: undefined,
    isIndexFile: false,
    hasPullRequest: false,
    workflowEnabled: false,
    publishedVersionExists: false,
    discardsDraft: false,
    pendingDeletion: false,
    readonly: false,
    contributorRestricted: false,
    creationDisabled: false,
  };

  test('offers everything for an ordinary entry', () => {
    expect(getEntryToolbarState(args)).toEqual({
      useWorkflow: false,
      discardsDraft: false,
      locked: false,
      canDuplicate: true,
      removalMenuItems: { discard: true, delete: false },
      showPublishControl: false,
    });
  });

  test('gives the publish control a place for an entry with a pull request', () => {
    const withPullRequest = { ...args, hasPullRequest: true };

    expect(getEntryToolbarState(withPullRequest).showPublishControl).toBe(true);
    expect(getEntryToolbarState({ ...withPullRequest, readonly: true }).showPublishControl).toBe(
      false,
    );
    // A contributor’s pull request that maintainers can’t push to is read-only, but it still gets
    // the link to review it on the Git service
    expect(
      getEntryToolbarState({
        ...withPullRequest,
        readonly: true,
        fork: { owner: 'alice', repo: 'website', editable: false },
      }).showPublishControl,
    ).toBe(true);
  });

  test('uses Editorial Workflow for a collection that has it or an entry with a pull request', () => {
    expect(getEntryToolbarState({ ...args, workflowEnabled: true }).useWorkflow).toBe(true);
    expect(
      getEntryToolbarState({ ...args, hasPullRequest: true, discardsDraft: true }),
    ).toMatchObject({ useWorkflow: true, discardsDraft: true });
    expect(
      getEntryToolbarState({ ...args, hasPullRequest: true, publishedVersionExists: true }),
    ).toMatchObject({ discardsDraft: false, removalMenuItems: { discard: true, delete: true } });
  });

  test('locks an entry awaiting deletion or a read-only one', () => {
    expect(getEntryToolbarState({ ...args, pendingDeletion: true }).locked).toBe(true);
    expect(getEntryToolbarState({ ...args, readonly: true })).toMatchObject({
      locked: true,
      canDuplicate: false,
      removalMenuItems: { discard: false, delete: false },
    });
  });

  test('withholds deletion when the collection disallows it', () => {
    expect(
      getEntryToolbarState({ ...args, collection: { ...collection, delete: false } })
        .removalMenuItems,
    ).toEqual({ discard: false, delete: false });
    expect(
      getEntryToolbarState({
        ...args,
        collection: /** @type {any} */ ({ _type: 'file', name: 'pages', delete: false }),
      }).removalMenuItems,
    ).toEqual({ discard: true, delete: false });
    expect(getEntryToolbarState({ ...args, collection: undefined }).removalMenuItems).toEqual({
      discard: true,
      delete: false,
    });
  });

  test('lets a maintainer only close a contributor’s pull request', () => {
    expect(
      getEntryToolbarState({
        ...args,
        fork: { owner: 'alice', repo: 'website', editable: true },
        hasPullRequest: true,
      }).removalMenuItems,
    ).toEqual({ discard: false, delete: false });
    expect(
      getEntryToolbarState({
        ...args,
        fork: { owner: 'alice', repo: 'website', editable: true },
        hasPullRequest: true,
        discardsDraft: true,
      }).removalMenuItems,
    ).toEqual({ discard: true, delete: false });
    expect(
      getEntryToolbarState({
        ...args,
        fork: { owner: 'alice', repo: 'website', editable: true },
        hasPullRequest: true,
        publishedVersionExists: true,
      }).removalMenuItems,
    ).toEqual({ discard: true, delete: false });
  });

  test('lets an Open Authoring contributor delete only their own draft', () => {
    expect(getEntryToolbarState({ ...args, contributorRestricted: true }).removalMenuItems).toEqual(
      {
        discard: false,
        delete: false,
      },
    );
    expect(
      getEntryToolbarState({
        ...args,
        contributorRestricted: true,
        hasPullRequest: true,
        discardsDraft: true,
      }).removalMenuItems,
    ).toEqual({ discard: true, delete: false });
  });
});

describe('getSaveControlState', () => {
  const args = /** @type {any} */ ({
    publishMode: 'preview',
    useWorkflow: true,
    directPublish: true,
    directPublishBlocked: false,
    locked: false,
    isSmallScreen: false,
    hasPullRequest: true,
    modified: false,
    merging: false,
    saving: false,
    publishing: false,
  });

  test('gives publishing a button of its own with Preview Workflow', () => {
    expect(getSaveControlState(args)).toEqual({
      separatePublishButton: true,
      saveBeforePublish: false,
      saveLabelKey: 'save_draft',
      nextStepStage: undefined,
    });
  });

  const savedDraft = {
    ...args,
    publishMode: 'editorial_workflow',
    stage: 'draft',
    nextStage: 'pending_review',
  };

  test.each(['pending_review', 'pending_publish'])(
    'offers to move a saved draft on to %s in place of the Save button',
    (nextStage) => {
      expect(getSaveControlState({ ...savedDraft, nextStage }).nextStepStage).toBe(nextStage);
    },
  );

  test.each([
    { stage: undefined },
    { stage: 'pending_review' },
    { nextStage: undefined },
    { locked: true },
    { modified: true },
    { saving: true },
    { merging: true },
    { isSmallScreen: true },
  ])('keeps the Save button with %o', (override) => {
    expect(getSaveControlState({ ...savedDraft, ...override }).nextStepStage).toBeUndefined();
  });

  test.each([
    { directPublish: false },
    { directPublishBlocked: true },
    { locked: true },
    { isSmallScreen: true },
  ])('keeps the one control with %o', (override) => {
    expect(getSaveControlState({ ...args, ...override }).separatePublishButton).toBe(false);
  });

  test.each([{ publishMode: 'editorial_workflow' }, { useWorkflow: false }])(
    'says Save outside Preview Workflow with %o',
    (override) => {
      expect(getSaveControlState({ ...args, ...override })).toMatchObject({
        separatePublishButton: false,
        saveLabelKey: 'save',
      });
    },
  );

  test.each([
    [{ hasPullRequest: false }, true],
    [{ modified: true }, true],
    [{ modified: true, merging: true }, false],
    [{ publishing: true, merging: true }, true],
    [{}, false],
  ])('saves before publishing with %o: %s', (override, result) => {
    expect(getSaveControlState({ ...args, ...override }).saveBeforePublish).toBe(result);
  });

  test('shows the progress on the button that was clicked', () => {
    const saving = { ...args, saving: true };

    expect(getSaveControlState(saving).saveLabelKey).toBe('saving');
    expect(getSaveControlState({ ...saving, publishing: true }).saveLabelKey).toBe('save_draft');
    expect(
      getSaveControlState({ ...saving, publishing: true, isSmallScreen: true }).saveLabelKey,
    ).toBe('publishing');
  });
});
