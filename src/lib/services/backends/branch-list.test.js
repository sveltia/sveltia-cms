// @vitest-environment happy-dom

import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  fetchBranchPages,
  filterSelectableBranches,
  listSelectableBranches,
  switchBranch,
  switchToConfiguredBranch,
} from '$lib/services/backends/branch-list';
import { branchSelection } from '$lib/services/backends/branch-selection';
import { cmsConfig } from '$lib/services/config';

vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));

/**
 * Configure the backend options.
 * @param {Record<string, any>} options Options.
 */
const setBackend = (options) => {
  // @ts-ignore Partial configuration
  cmsConfig.current = { backend: { name: 'github', repo: 'owner/repo', ...options } };
};

describe('backends/branch-list', () => {
  afterEach(() => {
    cmsConfig.current = undefined;
    branchSelection.current = { branch: undefined, overridden: false };
  });

  describe('filterSelectableBranches()', () => {
    it('should put the configured branch first and drop the workflow branches', () => {
      setBackend({ other_branches: true });

      expect(
        filterSelectableBranches(['zeta', 'main', 'cms/posts/a', 'alpha', 'alpha'], 'main'),
      ).toEqual(['main', 'alpha', 'zeta']);
    });

    it('should keep the configured branch the option doesn’t list', () => {
      setBackend({ other_branches: ['staging'] });

      expect(filterSelectableBranches(['dev', 'staging', 'main'], 'main')).toEqual([
        'main',
        'staging',
      ]);
    });

    it('should list nothing but the allowed branches without a configured one', () => {
      setBackend({ other_branches: ['staging'] });

      expect(filterSelectableBranches(['dev', 'staging'], undefined)).toEqual(['staging']);
    });
  });

  describe('fetchBranchPages()', () => {
    it('should read pages until one comes up short', async () => {
      const full = Array.from({ length: 100 }, (_, index) => `b${index}`);
      const fetchPage = vi.fn(async (/** @type {number} */ page) => (page === 1 ? full : ['x']));

      expect(await fetchBranchPages(fetchPage)).toHaveLength(101);
      expect(fetchPage).toHaveBeenCalledTimes(2);
    });
  });

  describe('listSelectableBranches()', () => {
    it('should filter the branches and keep the current one on the list', async () => {
      setBackend({ branch: 'main', other_branches: ['staging'] });
      branchSelection.current = { branch: 'release', overridden: true };

      const fetchBranches = vi.fn(async () => ['main', 'staging', 'dev', 'cms/posts/a']);

      expect(await listSelectableBranches(fetchBranches)).toEqual(['main', 'staging', 'release']);
    });

    it('should not list the current branch twice', async () => {
      setBackend({ branch: 'main', other_branches: true });
      branchSelection.current = { branch: 'dev', overridden: true };

      expect(await listSelectableBranches(async () => ['main', 'dev'])).toEqual(['main', 'dev']);
    });

    it('should work without a current branch', async () => {
      setBackend({ other_branches: true });

      expect(await listSelectableBranches(async () => ['b', 'a'])).toEqual(['a', 'b']);
    });
  });

  describe('switchBranch()', () => {
    it('should open the page for the branch', () => {
      const assign = vi.fn();

      vi.stubGlobal('location', { href: 'https://example.com/admin/?x=1#/a', assign });
      setBackend({ branch: 'main' });
      branchSelection.current = { branch: 'main', overridden: false };

      switchBranch('staging');

      expect(assign).toHaveBeenCalledWith('https://example.com/admin/?x=1&branch=staging');
      vi.unstubAllGlobals();
    });

    it('should do nothing for the current branch', () => {
      const assign = vi.fn();

      vi.stubGlobal('location', { href: 'https://example.com/admin/', assign });
      branchSelection.current = { branch: 'staging', overridden: true };

      switchBranch('staging');

      expect(assign).not.toHaveBeenCalled();
      vi.unstubAllGlobals();
    });
  });

  describe('switchToConfiguredBranch()', () => {
    it('should drop the parameter when a branch is configured', () => {
      const assign = vi.fn();

      vi.stubGlobal('location', { href: 'https://example.com/admin/?branch=typo#/a', assign });
      setBackend({ branch: 'main' });

      switchToConfiguredBranch();

      expect(assign).toHaveBeenCalledWith('https://example.com/admin/');
      vi.unstubAllGlobals();
    });

    it('should drop the parameter when no branch is configured', () => {
      const assign = vi.fn();

      vi.stubGlobal('location', { href: 'https://example.com/admin/?branch=typo', assign });
      setBackend({});

      switchToConfiguredBranch();

      expect(assign).toHaveBeenCalledWith('https://example.com/admin/');
      vi.unstubAllGlobals();
    });
  });
});
