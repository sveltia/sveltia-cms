import { describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import PlayVideoButton from './play-video-button.svelte';

describe('PlayVideoButton', () => {
  test('offers to play the video, showing its duration', async () => {
    const onToggle = vi.fn();

    await render(PlayVideoButton, {
      name: 'A cat',
      durationLabel: '0:24',
      playing: false,
      onToggle,
    });

    const button = page.getByRole('button', { name: /^Play .*A cat/ });

    await expect.element(button).toMatchTextContent('0:24');
    await button.click();
    expect(onToggle).toHaveBeenCalledOnce();
  });

  test('offers to stop the video while it’s played', async () => {
    await render(PlayVideoButton, {
      name: 'A cat',
      durationLabel: '',
      playing: true,
      onToggle: vi.fn(),
    });

    await expect.element(page.getByRole('button', { name: /^Stop .*A cat/ })).toBeVisible();
  });
});
