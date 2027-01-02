import { describe, expect, test, vi } from 'vitest';

import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { PUBLISH_REFUSED } from '$lib/services/backends/git/shared/publish-refusal';
import {
  getAssetRequestErrorMessage,
  getChangeSetErrorMessage,
  getWorkflowErrorMessage,
} from '$lib/services/workflow/errors';

vi.mock('@sveltia/i18n', async () =>
  (await import('$lib/test/i18n')).createI18nMock({ values: true }),
);

describe('workflow/errors', () => {
  describe('getWorkflowErrorMessage', () => {
    test('shows what a localized error says', () => {
      expect(
        getWorkflowErrorMessage(
          createLocalizedError('The workflow branch is in use.', 'workflow.branch_in_use', {
            number: '!3',
          }),
          'fallback',
        ),
      ).toBe('workflow.branch_in_use:{"number":"!3"}');
    });

    test('says why a publish was refused', () => {
      expect(
        getWorkflowErrorMessage(
          new Error(PUBLISH_REFUSED, { cause: { reason: 'entry_changed', paths: [] } }),
          'fallback',
        ),
      ).toBe('workflow.publish_refused_entry_changed');

      expect(
        getWorkflowErrorMessage(
          new Error(PUBLISH_REFUSED, { cause: { reason: 'other_changes', paths: ['a'] } }),
          'fallback',
        ),
      ).toBe('workflow.publish_refused_other_changes');

      expect(
        getWorkflowErrorMessage(
          new Error(PUBLISH_REFUSED, { cause: { reason: 'svg_images', paths: ['a.svg'] } }),
          'fallback',
        ),
      ).toBe('workflow.publish_refused_svg_images');
    });

    test('falls back for any other failure', () => {
      expect(getWorkflowErrorMessage(new Error('Merge failed'), 'fallback')).toBe('fallback');
      expect(getWorkflowErrorMessage(undefined, 'fallback')).toBe('fallback');
    });

    test('doesn’t show an API error’s own message', () => {
      expect(
        getWorkflowErrorMessage(
          new Error('Server responded with an error', {
            cause: { status: 409, message: 'Another open merge request already exists' },
          }),
          'fallback',
        ),
      ).toBe('fallback');

      expect(
        getWorkflowErrorMessage(
          new Error('Failed to send the request', { cause: new TypeError('Failed to fetch') }),
          'fallback',
        ),
      ).toBe('fallback');
    });
  });
});

describe('getChangeSetErrorMessage', () => {
  test('says why a set can’t be published', () => {
    /**
     * @param reason
     */
    /**
     * Create the error of a refused publish.
     * @param {string} reason Why it’s refused.
     * @returns {Error} Error.
     */
    const refusal = (reason) => new Error(PUBLISH_REFUSED, { cause: { reason } });

    expect(getChangeSetErrorMessage(refusal('entry_changed'), 'fallback')).toBe(
      'change_set.publish_refused_changed',
    );
    expect(getChangeSetErrorMessage(refusal('other_changes'), 'fallback')).toBe(
      'change_set.publish_refused_other',
    );
    // A reason with no message of its own for sets gets the general one
    expect(getChangeSetErrorMessage(refusal('svg_images'), 'fallback')).toBe(
      'change_set.publish_refused_other',
    );
    expect(getChangeSetErrorMessage(new Error('Merge failed'), 'fallback')).toBe('fallback');
  });
});

describe('getAssetRequestErrorMessage', () => {
  test('says why the files can’t be published', () => {
    /**
     * Create the error of a refused publish.
     * @param {string} reason Why it’s refused.
     * @returns {Error} Error.
     */
    const refusal = (reason) => new Error(PUBLISH_REFUSED, { cause: { reason } });

    expect(getAssetRequestErrorMessage(refusal('entry_changed'), 'fallback')).toBe(
      'assets_publish_refused_changed',
    );
    expect(getAssetRequestErrorMessage(refusal('other_changes'), 'fallback')).toBe(
      'assets_publish_refused_other',
    );
    // A reason with no message of its own for files gets the general one
    expect(getAssetRequestErrorMessage(refusal('svg_images'), 'fallback')).toBe(
      'assets_publish_refused_other',
    );
    expect(getAssetRequestErrorMessage(new Error('Merge failed'), 'fallback')).toBe('fallback');
  });
});

describe('tag conflict', () => {
  test.each([
    ['an entry', getWorkflowErrorMessage],
    ['a change set', getChangeSetErrorMessage],
    ['assets', getAssetRequestErrorMessage],
  ])('names the tag when it keeps %s from being published', (_label, getMessage) => {
    expect(
      getMessage(
        new Error(PUBLISH_REFUSED, { cause: { reason: 'tag_conflict', paths: [], tag: 'main' } }),
        'fallback',
      ),
    ).toBe('workflow.publish_refused_tag_conflict:{"tag":"main"}');
  });
});
