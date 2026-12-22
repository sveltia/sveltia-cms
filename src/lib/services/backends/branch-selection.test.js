// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  branchSelection,
  changeSet,
  getAllowedBranches,
  getBaseBranch,
  getBranchURL,
  getChangeSetURL,
  getConfiguredBranch,
  getGoverningBranch,
  getKnownBaseBranch,
  getRequestedBranch,
  getRequestedChangeSetId,
  isBranchAllowed,
  isBranchOverridden,
  isBranchSwitchingEnabled,
  isChangeSetsEnabled,
  isValidBranchName,
  runWithoutBranchSelection,
  selectBranch,
  switchChangeSet,
} from '$lib/services/backends/branch-selection';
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

/**
 * Open the page with the given query string.
 * @param {string} search Query string.
 */
const setSearch = (search) => {
  window.history.replaceState(null, '', `/admin/${search}`);
};

describe('backends/branch-selection', () => {
  beforeEach(() => {
    setSearch('');
  });

  afterEach(() => {
    cmsConfig.current = undefined;
    branchSelection.current = { branch: undefined, overridden: false };
  });

  describe('getAllowedBranches()', () => {
    it('should be off by default', () => {
      setBackend({});

      expect(getAllowedBranches()).toBe(false);
      expect(isBranchSwitchingEnabled()).toBe(false);
    });

    it('should return the option', () => {
      setBackend({ other_branches: true });
      expect(getAllowedBranches()).toBe(true);
      setBackend({ other_branches: ['staging'] });
      expect(getAllowedBranches()).toEqual(['staging']);
      expect(isBranchSwitchingEnabled()).toBe(true);
    });

    it('should ignore other values', () => {
      setBackend({ other_branches: 'staging' });

      expect(getAllowedBranches()).toBe(false);
    });

    it('should be off with Open Authoring', () => {
      setBackend({ other_branches: true, open_authoring: true });

      expect(getAllowedBranches()).toBe(false);
    });

    it('should be off without a configuration', () => {
      expect(getAllowedBranches()).toBe(false);
    });
  });

  describe('isBranchAllowed()', () => {
    it('should allow nothing when the option is off', () => {
      setBackend({});

      expect(isBranchAllowed('staging')).toBe(false);
    });

    it('should allow any branch with `true`', () => {
      setBackend({ other_branches: true });

      expect(isBranchAllowed('anything/at-all')).toBe(true);
    });

    it('should match names and wildcard patterns as a whole', () => {
      setBackend({ other_branches: ['staging', 'release/*', 'v1.0'] });

      expect(isBranchAllowed('staging')).toBe(true);
      expect(isBranchAllowed('staging-2')).toBe(false);
      expect(isBranchAllowed('old-staging')).toBe(false);
      expect(isBranchAllowed('release/2.0')).toBe(true);
      expect(isBranchAllowed('release/2.0/rc')).toBe(true);
      expect(isBranchAllowed('release')).toBe(false);
      expect(isBranchAllowed('v1.0')).toBe(true);
      expect(isBranchAllowed('v1x0')).toBe(false);
    });

    it('should skip a pattern that is not a string', () => {
      setBackend({ other_branches: [1, 'staging'] });

      expect(isBranchAllowed('staging')).toBe(true);
      expect(isBranchAllowed('1')).toBe(false);
    });
  });

  describe('getBranchURL() with the default branch', () => {
    it('should drop the parameter without a branch', () => {
      vi.stubGlobal('location', { href: 'https://example.com/admin/?branch=x#/a' });

      expect(getBranchURL(undefined, undefined)).toBe('https://example.com/admin/');
      vi.unstubAllGlobals();
    });
  });

  describe('wildcard patterns', () => {
    it('should match a name against several wildcards without backtracking', () => {
      setBackend({ other_branches: ['a/*/*/*/*-*', '*end', 'start*', 'x*y*z'] });

      expect(isBranchAllowed('a/b/c/d/e-f')).toBe(true);
      expect(isBranchAllowed('a/b/c/d')).toBe(false);
      expect(isBranchAllowed('the-end')).toBe(true);
      expect(isBranchAllowed('start/anything')).toBe(true);
      expect(isBranchAllowed('x1y2z')).toBe(true);
      expect(isBranchAllowed('xyz')).toBe(true);
      expect(isBranchAllowed('xz')).toBe(false);
      expect(isBranchAllowed('x-y')).toBe(false);
      expect(isBranchAllowed(`a/${'/'.repeat(200)}`)).toBe(false);
    });
  });

  describe('isValidBranchName()', () => {
    it('should accept ordinary branch names', () => {
      ['main', 'staging', 'release/2.0', 'feature/a-b_c', 'v1.0', 'é/日本語', 'a@b'].forEach(
        (name) => {
          expect(isValidBranchName(name), name).toBe(true);
        },
      );
    });

    it('should refuse what Git doesn’t allow in a branch name', () => {
      [
        '',
        '@',
        'a..b',
        'a//b',
        '/a',
        'a/',
        'a.',
        '-a',
        'a b',
        'a\tb',
        'a~b',
        'a^b',
        'a:b',
        'a?b',
        'a*b',
        'a[b',
        'a\\b',
        'a@{b',
        '.hidden',
        'a/.hidden',
        'a.lock',
        'a.lock/b',
      ].forEach((name) => {
        expect(isValidBranchName(name), name).toBe(false);
      });
    });

    it('should refuse an Editorial Workflow branch and a name that is too long', () => {
      expect(isValidBranchName('cms/posts/hello')).toBe(false);
      expect(isValidBranchName('a'.repeat(255))).toBe(true);
      expect(isValidBranchName('a'.repeat(256))).toBe(false);
    });

    it('should keep a name that isn’t valid from being allowed', () => {
      setBackend({ other_branches: true });

      expect(isBranchAllowed('cms/posts/hello')).toBe(false);
      expect(isBranchAllowed('a..b')).toBe(false);
    });
  });

  describe('getRequestedBranch()', () => {
    it('should read the URL parameter', () => {
      setSearch('?branch=staging');

      expect(getRequestedBranch()).toBe('staging');
      expect(getRequestedBranch('?a=b&branch=%20dev%20')).toBe('dev');
    });

    it('should return nothing outside a page', () => {
      vi.stubGlobal('location', undefined);

      expect(getRequestedBranch()).toBeUndefined();
      vi.unstubAllGlobals();
    });

    it('should return nothing for a missing or empty parameter', () => {
      expect(getRequestedBranch()).toBeUndefined();
      expect(getRequestedBranch('?branch=')).toBeUndefined();
    });
  });

  describe('selectBranch()', () => {
    it('should use the configured branch without a URL parameter', () => {
      setBackend({ other_branches: true });

      expect(selectBranch('main')).toBe('main');
      expect(branchSelection.current).toEqual({ branch: 'main', overridden: false });
      expect(isBranchOverridden()).toBe(false);
    });

    it('should leave the default branch undetermined', () => {
      expect(selectBranch(undefined)).toBeUndefined();
      expect(branchSelection.current).toEqual({ branch: undefined, overridden: false });
    });

    it('should use an allowed branch the URL asks for', () => {
      setBackend({ other_branches: ['staging'] });
      setSearch('?branch=staging');

      expect(selectBranch('main')).toBe('staging');
      expect(branchSelection.current).toEqual({
        branch: 'staging',
        overridden: true,
        configured: 'main',
      });
      expect(isBranchOverridden()).toBe(true);
    });

    it('should not count the configured branch as another one', () => {
      setBackend({ other_branches: true });
      setSearch('?branch=main');

      expect(selectBranch('main')).toBe('main');
      expect(isBranchOverridden()).toBe(false);
    });

    it('should refuse a branch the option doesn’t allow, and say so', () => {
      setBackend({ other_branches: ['staging'] });
      setSearch('?branch=secret');

      expect(selectBranch('main')).toBe('main');
      expect(branchSelection.current).toEqual({
        branch: 'main',
        overridden: false,
        rejected: 'secret',
      });
    });

    it('should refuse an invalid branch name, and say so', () => {
      setBackend({ other_branches: true });
      setSearch('?branch=release/x%20[link](https://example.com)');

      expect(selectBranch('main')).toBe('main');
      expect(branchSelection.current.overridden).toBe(false);
      expect(branchSelection.current.rejected).toBe('release/x [link](https://example.com)');
    });

    it('should keep only the start of a long rejected name', () => {
      setBackend({ other_branches: ['staging'] });
      setSearch(`?branch=${'x'.repeat(200)}`);

      selectBranch('main');

      expect(branchSelection.current.rejected).toBe(`${'x'.repeat(59)}…`);
    });

    it('should ignore the parameter when the option is off', () => {
      setBackend({});
      setSearch('?branch=staging');

      expect(selectBranch('main')).toBe('main');
      expect(branchSelection.current).toEqual({ branch: 'main', overridden: false });
    });
  });

  describe('getGoverningBranch()', () => {
    afterEach(() => {
      changeSet.current = undefined;
    });

    it('should use the branch worked on or the base branch of a change set', () => {
      expect(getGoverningBranch({ branch: 'main' })).toBe('main');
      expect(getGoverningBranch({})).toBeUndefined();

      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };

      expect(getGoverningBranch({ branch: 'cms/=changes/a', baseBranch: 'main' })).toBe('main');
    });

    it('should never use a branch the URL asks for', () => {
      setBackend({ other_branches: true });
      setSearch('?branch=evil');
      selectBranch('main');

      expect(getGoverningBranch({ branch: 'evil' })).toBe('main');

      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };

      expect(getGoverningBranch({ branch: 'cms/=changes/a', baseBranch: 'evil' })).toBe('main');
    });

    it('should leave the default branch to be looked up with a branch from the URL', () => {
      setBackend({ other_branches: true });
      setSearch('?branch=evil');
      selectBranch(undefined);

      expect(getGoverningBranch({ branch: 'evil' })).toBeUndefined();
    });
  });

  describe('runWithoutBranchSelection()', () => {
    it('should ignore the URL parameter while the function runs', () => {
      setBackend({ other_branches: true });
      setSearch('?branch=staging');

      expect(runWithoutBranchSelection(() => selectBranch('main'))).toBe('main');
      expect(isBranchOverridden()).toBe(false);
      expect(selectBranch('main')).toBe('staging');
    });

    it('should restore the parameter even if the function throws', () => {
      setBackend({ other_branches: true });
      setSearch('?branch=staging');

      expect(() =>
        runWithoutBranchSelection(() => {
          throw new Error('failed');
        }),
      ).toThrow('failed');
      expect(selectBranch('main')).toBe('staging');
    });
  });

  describe('getBranchURL()', () => {
    it('should set the parameter and drop the hash', () => {
      window.history.replaceState(null, '', '/admin/?x=1#/collections/posts');

      const url = new URL(getBranchURL('staging', 'main'));

      expect(url.pathname).toBe('/admin/');
      expect(url.searchParams.get('branch')).toBe('staging');
      expect(url.searchParams.get('x')).toBe('1');
      expect(url.hash).toBe('');
    });

    it('should remove the parameter for the configured branch', () => {
      window.history.replaceState(null, '', '/admin/?branch=staging');

      expect(new URL(getBranchURL('main', 'main')).search).toBe('');
    });
  });

  describe('getConfiguredBranch()', () => {
    it('should return the option, if it’s a string', () => {
      setBackend({ branch: 'main' });
      expect(getConfiguredBranch()).toBe('main');
      setBackend({ branch: 1 });
      expect(getConfiguredBranch()).toBeUndefined();
      cmsConfig.current = undefined;
      expect(getConfiguredBranch()).toBeUndefined();
    });
  });

  describe('change sets', () => {
    /**
     * Configure the publish mode.
     * @param {any} publishMode Option value.
     * @param {Record<string, any>} [backend] Backend options.
     */
    const setPublishMode = (publishMode, backend = {}) => {
      // @ts-ignore Partial configuration
      cmsConfig.current = { backend, publish_mode: publishMode };
    };

    const enabled = { type: 'editorial_workflow', change_sets: true };

    afterEach(() => {
      changeSet.current = undefined;
    });

    it('should be enabled by the site-level option with a workflow', () => {
      setPublishMode(enabled);
      expect(isChangeSetsEnabled()).toBe(true);
      setPublishMode({ type: 'preview', change_sets: true });
      expect(isChangeSetsEnabled()).toBe(true);
    });

    it('should be enabled with Open Authoring', () => {
      setPublishMode(enabled, { open_authoring: true });
      expect(isChangeSetsEnabled()).toBe(true);
    });

    it('should not be enabled without the option or a workflow', () => {
      setPublishMode('editorial_workflow');
      expect(isChangeSetsEnabled()).toBe(false);
      setPublishMode({ type: 'simple', change_sets: true });
      expect(isChangeSetsEnabled()).toBe(false);
      cmsConfig.current = undefined;
      expect(isChangeSetsEnabled()).toBe(false);
    });

    it('should read a valid ID from the URL', () => {
      setPublishMode(enabled);
      expect(getRequestedChangeSetId('?changes=spring-launch-3f2a')).toBe('spring-launch-3f2a');
      expect(getRequestedChangeSetId('?changes=春-3f2a')).toBe('春-3f2a');
      expect(getRequestedChangeSetId('?changes=a/b')).toBeUndefined();
      expect(getRequestedChangeSetId('?changes=-a')).toBeUndefined();
      expect(getRequestedChangeSetId('')).toBeUndefined();
      window.history.replaceState(null, '', '/admin/?changes=a1');
      expect(getRequestedChangeSetId()).toBe('a1');
      runWithoutBranchSelection(() => expect(getRequestedChangeSetId()).toBeUndefined());
    });

    it('should not read the ID when change sets are off', () => {
      setPublishMode('editorial_workflow');
      expect(getRequestedChangeSetId('?changes=a1')).toBeUndefined();
    });

    it('should count a change set as an overridden branch', () => {
      branchSelection.current = { branch: 'main', overridden: false };
      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };
      expect(isBranchOverridden()).toBe(true);
    });

    it('should get the base branch', () => {
      expect(getBaseBranch({ branch: 'main' })).toBe('main');
      expect(getBaseBranch({ branch: 'cms/=changes/a', baseBranch: 'main' })).toBe('main');
    });

    it('should only take a branch for the base once it’s known', () => {
      expect(getKnownBaseBranch({ branch: 'main' })).toBe('main');
      expect(getKnownBaseBranch({})).toBeUndefined();

      changeSet.current = { id: 'a', branch: 'cms/=changes/a' };

      expect(getKnownBaseBranch({ branch: 'cms/=changes/a' })).toBeUndefined();
      expect(getKnownBaseBranch({ branch: 'cms/=changes/a', baseBranch: 'main' })).toBe('main');
    });

    it('should build the URL to open and to leave a change set', () => {
      window.history.replaceState(null, '', '/admin/?branch=staging#/collections/posts');

      const open = new URL(getChangeSetURL('a1'));

      expect(open.searchParams.get('changes')).toBe('a1');
      expect(open.searchParams.get('branch')).toBe('staging');
      expect(open.hash).toBe('#/workflow');

      window.history.replaceState(null, '', '/admin/?changes=a1');
      expect(new URL(getChangeSetURL()).search).toBe('');
    });

    it('should leave the change set when switching branches', () => {
      window.history.replaceState(null, '', '/admin/?changes=a1');
      expect(new URL(getBranchURL('main', 'main')).search).toBe('');
    });
  });
});

describe('switchChangeSet()', () => {
  it('loads the page of the change set', () => {
    const assign = vi.fn();

    vi.stubGlobal('location', { href: 'https://example.com/admin/', assign });
    switchChangeSet('a1');
    expect(assign).toHaveBeenCalledWith('https://example.com/admin/?changes=a1#/workflow');
    vi.unstubAllGlobals();
  });
});
