import { afterEach, describe, expect, test } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { additionsSchedules } from '$lib/services/additions/schedules.svelte';
import { createEntry, SHA, storeSchedule } from '$lib/test/schedules';

import ScheduleBadge from './schedule-badge.svelte';

afterEach(() => {
  additionsSchedules.items = {};
});

describe('ScheduleBadge', () => {
  test('shows nothing for an entry that isn’t scheduled', async () => {
    const { container } = await render(ScheduleBadge, { entry: createEntry() });

    expect(container.querySelector('.schedule-badge')).toBeNull();
  });

  test('shows that the entry is scheduled, with the time as a tooltip', async () => {
    storeSchedule();
    await render(ScheduleBadge, { entry: createEntry() });

    const badge = page.getByText('Scheduled', { exact: true });

    await expect.element(badge).toBeVisible();
    await expect.element(badge).toHaveAttribute('title', expect.stringMatching(/^Scheduled for /));
  });

  test.each([
    ['Schedule Out of Date', {}, 'b'.repeat(40)],
    ['Schedule Failed', { status: 'failed' }, SHA],
    ['Schedule on Hold', { status: 'held' }, SHA],
  ])('shows %s', async (label, overrides, headSHA) => {
    storeSchedule(overrides);
    await render(ScheduleBadge, { entry: createEntry({ headSHA }) });

    await expect.element(page.getByText(label)).toBeVisible();
  });

  test('shows that a deletion is scheduled', async () => {
    storeSchedule({ action: 'delete' });
    await render(ScheduleBadge, { entry: createEntry({}, 'pending_deletion') });

    await expect.element(page.getByText('Deletion Scheduled')).toBeVisible();
  });
});
