import { describe, expect, test, vi } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { highlightEditorField } from '$lib/services/contents/editor/fields';
import {
  fullscreenPaneId,
  togglePreviewFullscreen,
} from '$lib/services/contents/editor/preview-fullscreen.svelte';

import LivePreviewErrors from './live-preview-errors.svelte';

vi.mock('$lib/services/contents/editor/fields', () => ({ highlightEditorField: vi.fn() }));

describe('LivePreviewErrors', () => {
  test('lists the invalid fields, linking the ones of the entry being edited', async () => {
    await render(LivePreviewErrors, {
      locale: 'en',
      error: {
        code: 'invalid-entry',
        message: 'Bad entry',
        path: 'a.md',
        issues: [
          { path: 'a.md', keyPath: 'title', message: 'Required' },
          { path: 'b.md', keyPath: 'name', message: 'Too long' },
        ],
      },
    });

    await expect
      .element(page.getByRole('alert'))
      .toMatchTextContent('The entry has invalid values, so the page can’t be rendered.');
    await expect.element(page.getByText('Bad entry')).toBeVisible();
    await expect.element(page.getByText('b.md name: Too long')).toBeVisible();
    // The field can only be shown once fullscreen mode is left
    togglePreviewFullscreen('a');
    await userEvent.click(page.getByRole('button', { name: 'title: Required' }));
    expect(highlightEditorField).toHaveBeenCalledWith({ locale: 'en', keyPath: 'title' });
    expect(fullscreenPaneId.current).toBeUndefined();
  });

  test.each([
    ['not-found', 'The site has no page for this entry.'],
    ['render-failed', 'The page couldn’t be rendered.'],
    ['something', 'The page couldn’t be rendered.'],
    ['no-url', 'The page address can’t be worked out yet.'],
  ])('explains %s', async (code, text) => {
    await render(LivePreviewErrors, { locale: 'en', error: { code } });

    await expect.element(page.getByText(text, { exact: false })).toBeVisible();
  });
});
