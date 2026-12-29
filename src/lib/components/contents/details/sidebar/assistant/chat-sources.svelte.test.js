import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import ChatSources from './chat-sources.svelte';

describe('ChatSources', () => {
  test('links to the pages, named by their title or else their hostname', async () => {
    await render(ChatSources, {
      sources: [
        { url: 'https://example.com/a', title: 'Page A' },
        { url: 'http://docs.example.org/b?c=1', title: '' },
      ],
    });

    await expect.element(page.getByRole('heading', { name: 'Sources' })).toBeVisible();

    const list = page.getByRole('list', { name: 'Sources' });
    const link = list.getByRole('link', { name: 'Page A' });

    await expect.element(link).toHaveAttribute('href', 'https://example.com/a');
    await expect.element(link).toHaveAttribute('target', '_blank');
    await expect.element(link).toHaveAttribute('rel', 'noopener noreferrer');
    await expect.element(list.getByRole('link', { name: 'docs.example.org' })).toBeVisible();
  });

  test('leaves out what isn’t a web page, and shows text only', async () => {
    const { container } = await render(ChatSources, {
      sources: [
        // eslint-disable-next-line no-script-url
        { url: 'javascript:alert(1)', title: 'Bad' },
        /** @type {any} */ (null),
        { url: 'https://example.com/', title: '<img src=x>' },
      ],
    });

    await expect.element(page.getByRole('link', { name: '<img src=x>' })).toBeVisible();
    expect(page.getByRole('link').elements()).toHaveLength(1);
    expect(container.querySelector('img')).toBeNull();
  });

  test('shows nothing without a usable source', async () => {
    await render(ChatSources, { sources: [{ url: 'data:text/html,x', title: 'Bad' }] });

    expect(page.getByRole('heading').elements()).toHaveLength(0);
  });
});
