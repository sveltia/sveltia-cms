import { matchesShortcuts } from '@sveltia/utils/events';
import { describe, expect, test, vi } from 'vitest';

import { preventBrowserSave, SAVE_SHORTCUT } from '$lib/services/app/shortcuts';

vi.mock('@sveltia/utils/events', () => ({ matchesShortcuts: vi.fn() }));

describe('preventBrowserSave', () => {
  test.each([true, false])('prevents the default only for the shortcut: %s', (matched) => {
    const event = /** @type {any} */ ({ preventDefault: vi.fn() });

    vi.mocked(matchesShortcuts).mockReturnValue(matched);
    preventBrowserSave(event);

    expect(matchesShortcuts).toHaveBeenCalledWith(event, SAVE_SHORTCUT);
    expect(event.preventDefault).toHaveBeenCalledTimes(matched ? 1 : 0);
  });
});
