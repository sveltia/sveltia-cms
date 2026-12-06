import { tick } from 'svelte';
import { describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { TaskRunner } from '$lib/services/additions/task.svelte';

import DoneStatus from './done-status.svelte';

describe('DoneStatus', () => {
  test('says what the last request did, until it’s cleared', async () => {
    const runner = new TaskRunner();

    await render(DoneStatus, { runner });

    await expect.element(page.getByRole('status')).not.toBeInTheDocument();

    await runner.run(async () => {}, { doneMessageKey: 'additions.users.allowed_domains_saved' });

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent('The allowed domains have been saved.');

    runner.clearDone();

    await expect.element(page.getByRole('status')).not.toBeInTheDocument();
  });

  test('only shows its own message, with its values', async () => {
    const runner = new TaskRunner();

    await render(DoneStatus, {
      runner,
      messageKey: 'additions.users.sign_in.test_email_sent',
      values: { email: 'admin@example.com' },
    });

    await runner.run(async () => {}, { doneMessageKey: 'additions.users.allowed_domains_saved' });
    // Let the component update before checking that nothing is shown
    await tick();

    await expect.element(page.getByRole('status')).not.toBeInTheDocument();

    await runner.run(async () => {}, { doneMessageKey: 'additions.users.sign_in.test_email_sent' });

    await expect.element(page.getByRole('status')).toMatchTextContent(/admin@example\.com/);
  });
});
