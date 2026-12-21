import { describe, expect, test, vi } from 'vitest';

import {
  fetchAuditEvents,
  getAuditActorLabel,
  getAuditDetails,
  getAuditTargetLabel,
} from '$lib/services/additions/audit';
import { fetchWithSession } from '$lib/services/additions/session-api';

vi.mock('$lib/services/additions/session-api', () => ({ fetchWithSession: vi.fn() }));

/**
 * Create an event.
 * @param {Record<string, any>} [fields] Fields to override.
 * @returns {any} Event.
 */
const createEvent = (fields = {}) => ({
  id: 1,
  at: '2026-12-01T00:00:00.000Z',
  actor: null,
  action: 'user.update',
  target: null,
  meta: null,
  ...fields,
});

describe('fetchAuditEvents', () => {
  test('fetches the newest page, then the one before an event', async () => {
    vi.mocked(fetchWithSession).mockResolvedValue({ events: [createEvent()], has_more: true });

    await expect(fetchAuditEvents()).resolves.toEqual({ events: [createEvent()], hasMore: true });
    expect(fetchWithSession).toHaveBeenLastCalledWith('/v1/audit');

    await fetchAuditEvents({ before: 42 });
    expect(fetchWithSession).toHaveBeenLastCalledWith('/v1/audit?before=42');
  });
});

describe('getAuditActorLabel', () => {
  test('returns the username, the ID of a deleted user, or nothing', () => {
    expect(
      getAuditActorLabel(createEvent({ actor: { id: 'a', username: 'admin', name: 'Admin' } })),
    ).toBe('admin');
    expect(getAuditActorLabel(createEvent())).toBe('');
    expect(
      getAuditActorLabel(createEvent({ actor: { id: 'gone', username: null, name: null } })),
    ).toBe('gone');
  });
});

describe('getAuditDetails', () => {
  test('returns the details as JSON, or nothing', () => {
    expect(getAuditDetails(createEvent({ meta: { reason: 'x' } }))).toBe('{"reason":"x"}');
    expect(getAuditDetails(createEvent({ meta: {} }))).toBe('');
    expect(getAuditDetails(createEvent())).toBe('');
  });
});

describe('getAuditTargetLabel', () => {
  test('returns the username of a user, otherwise the target, or nothing', () => {
    expect(getAuditTargetLabel(createEvent({ target: 'u1', target_username: 'kohei' }))).toBe(
      'kohei',
    );
    expect(getAuditTargetLabel(createEvent({ target: 'u1', target_username: null }))).toBe('u1');
    expect(getAuditTargetLabel(createEvent({ target: 'u1' }))).toBe('u1');
    expect(getAuditTargetLabel(createEvent())).toBe('');
  });
});
