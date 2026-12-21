import { describe, expect, test, vi } from 'vitest';

import { createLocalizedError } from '$lib/services/backends/git/shared/errors';
import { getWorkflowErrorMessage, PUBLISH_REFUSED } from '$lib/services/workflow/errors';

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
