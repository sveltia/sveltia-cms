import { beforeEach, describe, expect, test, vi } from 'vitest';

import { backend } from '$lib/services/backends';
import { listSelectableBranches } from '$lib/services/backends/branch-list';
import { branchSelection, isBranchSwitchingEnabled } from '$lib/services/backends/branch-selection';

import { createBranchListState } from './branch-list-state.svelte';

vi.mock('$lib/services/backends', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return { backend: createRawState() };
});
vi.mock('$lib/services/backends/branch-list', () => ({ listSelectableBranches: vi.fn() }));
vi.mock('$lib/services/backends/branch-selection', async () => {
  const { createRawState } = await import('$lib/services/utils/state.svelte');

  return {
    branchSelection: createRawState({ branch: undefined, overridden: false }),
    isBranchSwitchingEnabled: vi.fn(),
  };
});

const fetchBranches = vi.fn();
// The mocked store is writable
const mockBackend = /** @type {{ current: any }} */ (backend);

describe('createBranchListState', () => {
  beforeEach(() => {
    mockBackend.current = { fetchBranches, repository: { branch: 'main' } };
    branchSelection.current = { branch: undefined, overridden: false };
    vi.mocked(isBranchSwitchingEnabled).mockReturnValue(true);
    vi.mocked(listSelectableBranches).mockReset().mockResolvedValue(['main', 'dev']);
  });

  test('is available only when branches can be listed and switched', () => {
    expect(createBranchListState().available).toBe(true);

    vi.mocked(isBranchSwitchingEnabled).mockReturnValue(false);
    expect(createBranchListState().available).toBe(false);

    vi.mocked(isBranchSwitchingEnabled).mockReturnValue(true);
    mockBackend.current = undefined;
    expect(createBranchListState().available).toBe(false);
  });

  test('prefers the selected branch to the repository’s as the current one', () => {
    const state = createBranchListState();

    expect(state.currentBranch).toBe('main');

    branchSelection.current = { branch: 'dev', overridden: true };
    expect(state.currentBranch).toBe('dev');

    branchSelection.current = { branch: undefined, overridden: false };
    mockBackend.current = undefined;
    expect(state.currentBranch).toBeUndefined();
  });

  test('loads the list once', async () => {
    const state = createBranchListState();

    expect(state.branches).toBeUndefined();

    const first = state.load();

    await state.load();
    await first;
    await state.load();

    expect(state.branches).toEqual(['main', 'dev']);
    expect(state.failed).toBe(false);
    expect(listSelectableBranches).toHaveBeenCalledExactlyOnceWith(fetchBranches);
  });

  test('retries after a failure', async () => {
    vi.mocked(listSelectableBranches).mockRejectedValueOnce(new Error('offline'));

    const state = createBranchListState();

    await state.load();
    expect(state.failed).toBe(true);
    expect(state.branches).toBeUndefined();

    await state.load();
    expect(state.failed).toBe(false);
    expect(state.branches).toEqual(['main', 'dev']);
  });

  test('does nothing without a backend that lists branches', async () => {
    mockBackend.current = undefined;

    await createBranchListState().load();

    expect(listSelectableBranches).not.toHaveBeenCalled();
  });

  test('keeps a separate state for each instance', async () => {
    const loaded = createBranchListState();
    const other = createBranchListState();

    await loaded.load();

    expect(loaded.branches).toEqual(['main', 'dev']);
    expect(other.branches).toBeUndefined();
  });
});
