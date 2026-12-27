import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { reviewer } from '$lib/test/review-ui';

import ReviewMessage from './review-message.svelte';

describe('ReviewMessage', () => {
  test('shows the author, verdict, notes and Markdown text without unsafe HTML', async () => {
    const { container } = await render(ReviewMessage, {
      author: reviewer,
      date: new Date('2026-12-20T10:00:00Z'),
      text: '**Bold** <img src="x" onerror="alert(1)">',
      verdict: 'approved',
      notes: ['Outdated'],
    });

    await expect.element(page.getByRole('article')).toBeVisible();
    await expect.element(page.getByText('Approved', { exact: false })).toBeVisible();
    await expect.element(page.getByText('Outdated')).toBeVisible();
    expect(container.querySelector('strong')?.textContent).toBe('Bold');
    expect(container.querySelector('[onerror]')).toBeNull();
  });

  test('tells an outsider from someone with the same display name', async () => {
    await render(ReviewMessage, {
      author: { login: 'mallory', name: 'Alice Smith' },
      text: 'Approved',
      outsider: true,
    });

    await expect.element(page.getByText('@mallory')).toBeVisible();
    await expect.element(page.getByText('No write access')).toBeVisible();
  });

  test('shows no username that says nothing more', async () => {
    const { container } = await render(ReviewMessage, {
      author: { login: 'alice', name: 'alice' },
      text: 'Hi',
    });

    expect(container.querySelector('.username')).toBeNull();
    await expect.element(page.getByText('No write access')).not.toBeInTheDocument();

    await render(ReviewMessage, { author: { login: 'jane', name: 'Jane', via: 'bot' } });
    expect(document.querySelector('.username')).toBeNull();
  });
});
