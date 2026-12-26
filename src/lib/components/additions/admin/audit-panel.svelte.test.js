import { beforeEach, describe, expect, test, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';

import { fetchAuditEvents } from '$lib/services/additions/audit';

import AuditPanel from './audit-panel.svelte';

// The helpers are real, the requests aren’t
vi.mock('$lib/services/additions/audit', async (importOriginal) => ({
  ...(await importOriginal()),
  fetchAuditEvents: vi.fn(),
}));

/**
 * Create events with descending IDs.
 * @param {number} from ID of the first, newest event.
 * @param {number} count Number of events.
 * @returns {any[]} Events.
 */
const createEvents = (from, count) =>
  Array.from({ length: count }, (_, i) => ({
    id: from - i,
    at: '2026-12-01T12:00:00.000Z',
    actor: { id: 'u1', username: 'admin', name: 'Admin' },
    action: `user.update_${from - i}`,
    target: 'target-1',
    meta: { reason: 'because' },
  }));

describe('AuditPanel', () => {
  beforeEach(() => {
    vi.mocked(fetchAuditEvents).mockReset();
  });

  test('lists the events in a read-only table', async () => {
    vi.mocked(fetchAuditEvents).mockResolvedValue({ events: createEvents(2, 2), hasMore: false });
    await render(AuditPanel, { title: 'Audit Log' });

    await expect.element(page.getByRole('main', { name: 'Audit Log' })).toBeVisible();
    await expect.element(page.getByRole('cell', { name: 'user.update_2' })).toBeVisible();
    await expect.element(page.getByRole('cell', { name: 'user.update_1' })).toBeVisible();
    await expect
      .element(page.getByRole('cell', { name: '{"reason":"because"}' }).first())
      .toBeVisible();
    await expect.element(page.getByRole('columnheader', { name: 'Details' })).toBeVisible();
    expect(fetchAuditEvents).toHaveBeenCalledTimes(1);
  });

  test('says when nothing has been recorded', async () => {
    vi.mocked(fetchAuditEvents).mockResolvedValue({ events: [], hasMore: false });
    await render(AuditPanel, { title: 'Audit Log' });

    await expect.element(page.getByText('Nothing has been recorded yet.')).toBeVisible();
  });

  test('loads older events while the end of the list is in view', async () => {
    vi.mocked(fetchAuditEvents)
      .mockResolvedValueOnce({ events: createEvents(3, 3), hasMore: true })
      .mockResolvedValueOnce({ events: createEvents(0, 0), hasMore: false });
    await render(AuditPanel, { title: 'Audit Log' });

    await expect.element(page.getByRole('cell', { name: 'user.update_1' })).toBeVisible();
    // The few rows leave the end of the list in view, so the next page is fetched
    await vi.waitFor(() => {
      expect(fetchAuditEvents).toHaveBeenCalledTimes(2);
    });
    expect(fetchAuditEvents).toHaveBeenLastCalledWith({ before: 1 });
  });

  test('keeps loading while the end of the list stays in view', async () => {
    vi.mocked(fetchAuditEvents)
      .mockResolvedValueOnce({ events: createEvents(3, 1), hasMore: true })
      .mockResolvedValueOnce({ events: createEvents(2, 1), hasMore: true })
      .mockResolvedValueOnce({ events: createEvents(1, 1), hasMore: false });
    await render(AuditPanel, { title: 'Audit Log' });

    await expect.element(page.getByRole('cell', { name: 'user.update_1' })).toBeVisible();
    expect(fetchAuditEvents).toHaveBeenCalledTimes(3);
    expect(fetchAuditEvents).toHaveBeenLastCalledWith({ before: 2 });
  });

  test('waits for the end of a long list to come into view', async () => {
    vi.mocked(fetchAuditEvents)
      .mockResolvedValueOnce({ events: createEvents(200, 100), hasMore: true })
      .mockResolvedValueOnce({ events: createEvents(100, 1), hasMore: false });

    const { container } = await render(AuditPanel, { title: 'Audit Log' });

    await expect.element(page.getByRole('cell', { name: 'user.update_101' })).toBeInTheDocument();

    const sentinel = /** @type {HTMLElement} */ (container.querySelector('.sentinel'));

    // An observer reports where the element is as soon as it starts, so by the time this one has,
    // so has the panel’s, which was created earlier
    await new Promise((resolve) => {
      new IntersectionObserver((entries, observer) => {
        observer.disconnect();
        resolve(entries);
      }).observe(sentinel);
    });
    expect(fetchAuditEvents).toHaveBeenCalledTimes(1);

    sentinel.scrollIntoView({ behavior: 'instant' });
    await expect.element(page.getByRole('cell', { name: 'user.update_100' })).toBeInTheDocument();
    expect(fetchAuditEvents).toHaveBeenLastCalledWith({ before: 101 });
  });

  test('leaves the target empty for an event without one', async () => {
    vi.mocked(fetchAuditEvents).mockResolvedValue({
      events: [{ ...createEvents(1, 1)[0], target: null, meta: null }],
      hasMore: false,
    });
    await render(AuditPanel, { title: 'Audit Log' });

    await expect.element(page.getByRole('cell', { name: 'user.update_1' })).toBeVisible();
    expect(page.getByRole('cell', { name: 'target-1' }).elements()).toHaveLength(0);
  });

  test('shows why the log couldn’t be loaded, and stops asking', async () => {
    vi.mocked(fetchAuditEvents).mockRejectedValue(
      new Error('failed', { cause: new Error('Nope') }),
    );
    await render(AuditPanel, { title: 'Audit Log' });

    await expect.element(page.getByText('Nope')).toBeVisible();
    expect(fetchAuditEvents).toHaveBeenCalledTimes(1);
  });
});
