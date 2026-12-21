import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import NotFoundPage from '$lib/components/global/not-found-page.svelte';
import { loadChunk } from '$lib/services/app/dependencies';
import { aiServices } from '$lib/services/integrations/ai/chunk';

import AssistantPanel from './assistant-panel.svelte';

vi.mock('$lib/services/app/dependencies', { spy: true });

describe('AssistantPanel', () => {
  beforeEach(() => {
    aiServices.reset();
  });

  test('loads the chat from the `ai` chunk', async () => {
    const { promise, resolve } = Promise.withResolvers();

    vi.mocked(loadChunk).mockReturnValueOnce(promise);
    await render(AssistantPanel);

    const panel = page.getByRole('group', { name: 'AI Assistant' });

    await expect.element(panel).toHaveTextContent('AI Assistant Loading…');
    expect(loadChunk).toHaveBeenCalledExactlyOnceWith('ai');

    // Any component will do to tell that the one from the chunk is rendered
    resolve({ AssistantChat: NotFoundPage });
    await expect.element(panel.getByText('Page not found.')).toBeVisible();
  });

  test('tells why the chunk couldn’t be loaded', async () => {
    vi.mocked(loadChunk).mockRejectedValueOnce(new Error('Failed to fetch'));
    await render(AssistantPanel);

    await expect.element(page.getByRole('alert')).toHaveTextContent('Failed to fetch');
  });
});
