import { afterEach, beforeEach, describe, expect, test } from 'vitest';

import { branchSelection, defaultBranch } from '$lib/services/backends/branch-selection';
import { cmsConfig } from '$lib/services/config';
import { ASSET_BRANCH_COLLECTION } from '$lib/services/workflow/asset-branch';
import {
  getBranchListPrefix,
  getBranchName,
  getChangeSetBranchName,
  getChangeSetId,
  getMaxSlugBytes,
  getSlugByteLength,
  isEntryBranch,
  parseBranchName,
  toUpstreamBranchName,
  truncateSlugBytes,
} from '$lib/services/workflow/branch';
import { forkedRepository } from '$lib/services/workflow/open-authoring';

/**
 * Configure the `root_dir` backend option.
 * @param {string} rootDir Option value.
 */
const setRootDir = (rootDir) => {
  // @ts-ignore Partial configuration
  cmsConfig.current = { backend: { name: 'github', repo: 'owner/repo', root_dir: rootDir } };
};

describe('workflow/branch', () => {
  afterEach(() => {
    forkedRepository.current = undefined;
    cmsConfig.current = undefined;
    branchSelection.current = { branch: undefined, overridden: false };
  });

  describe('getBranchName', () => {
    test('creates a branch name from a collection name and slug', () => {
      expect(getBranchName({ collectionName: 'posts', slug: 'hello-world' })).toBe(
        'cms/posts/hello-world',
      );
    });

    test('encodes slashes in a slug', () => {
      // Git can’t hold a branch `cms/pages/about` next to `cms/pages/about/ethos`, so a page and
      // its sub-page in a collection with nested entries couldn’t both be in draft
      expect(getBranchName({ collectionName: 'pages', slug: 'about' })).toBe('cms/pages/about');
      expect(getBranchName({ collectionName: 'pages', slug: 'about/ethos' })).toBe(
        'cms/pages/about%2Fethos',
      );
      expect(getBranchName({ collectionName: 'pages', slug: 'about/ethos/index' })).toBe(
        'cms/pages/about%2Fethos%2Findex',
      );
    });

    test('encodes a percent sign so the slug can be decoded exactly', () => {
      expect(getBranchName({ collectionName: 'posts', slug: '100%/done' })).toBe(
        'cms/posts/100%25%2Fdone',
      );
      expect(getBranchName({ collectionName: 'posts', slug: 'a%2Fb' })).toBe('cms/posts/a%252Fb');
    });

    test('encodes characters Git doesn’t allow in a branch name', () => {
      /**
       * Get the branch name for an entry in the `posts` collection.
       * @param {string} slug Entry slug.
       * @returns {string} Branch name.
       */
      const name = (slug) => getBranchName({ collectionName: 'posts', slug });

      expect(name('wait..-what')).toBe('cms/posts/wait%2E.-what');
      expect(name('a...b')).toBe('cms/posts/a%2E%2E.b');
      expect(name('rust-~-tips')).toBe('cms/posts/rust-%7E-tips');
      expect(name('poetry.lock')).toBe('cms/posts/poetry%2Elock');
      expect(name('.hidden')).toBe('cms/posts/%2Ehidden');
      expect(name('end.')).toBe('cms/posts/end%2E');
      expect(name('a b:c?d*e[f\\g^h')).toBe('cms/posts/a%20b%3Ac%3Fd%2Ae%5Bf%5Cg%5Eh');
      expect(name('tab\tnul\u0000del\u007F')).toBe('cms/posts/tab%09nul%00del%7F');
      expect(name('x@{y}')).toBe('cms/posts/x%40{y}');
    });

    test('encodes characters Git doesn’t allow in a collection name', () => {
      expect(getBranchName({ collectionName: 'tips~tricks', slug: 'hello' })).toBe(
        'cms/tips%7Etricks/hello',
      );
      expect(getBranchName({ collectionName: 'a^b?c[d]', slug: 'hello' })).toBe(
        'cms/a%5Eb%3Fc%5Bd]/hello',
      );
      expect(getBranchName({ collectionName: 'docs/api', slug: 'hello' })).toBe(
        'cms/docs%2Fapi/hello',
      );
    });

    test('leaves a percent sign in a collection name as it is', () => {
      // A draft created before collection names were encoded keeps its branch
      expect(getBranchName({ collectionName: '100%', slug: '50%' })).toBe('cms/100%/50%25');
    });

    test('keeps a slug that already makes a valid branch name as it is', () => {
      ['hello.world', 'a.lock-b', 'lock', 'user@example', '日本語', 'a{b}'].forEach((slug) => {
        expect(getBranchName({ collectionName: 'posts', slug })).toBe(`cms/posts/${slug}`);
      });
    });

    test('includes the fork path with Open Authoring', () => {
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };

      expect(getBranchName({ collectionName: 'posts', slug: 'hello-world' })).toBe(
        'cms/contributor/repo/posts/hello-world',
      );
    });
    test('includes the root directory', () => {
      setRootDir('/apps/site/');

      expect(getBranchName({ collectionName: 'posts', slug: 'hello-world' })).toBe(
        'cms/apps/site/posts/hello-world',
      );
    });

    test('includes the fork path and the root directory with Open Authoring', () => {
      setRootDir('apps/site');
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };

      expect(getBranchName({ collectionName: 'posts', slug: 'hello-world' })).toBe(
        'cms/contributor/repo/apps/site/posts/hello-world',
      );
    });
  });

  describe('with a branch other than the configured one', () => {
    beforeEach(() => {
      branchSelection.current = { branch: 'staging', overridden: true };
    });

    test('names the base branch in the branch name', () => {
      expect(getBranchName({ collectionName: 'posts', slug: 'hello-world' })).toBe(
        'cms/=staging/posts/hello-world',
      );
    });

    test('puts the base branch after the root directory', () => {
      setRootDir('apps/site');

      expect(getBranchName({ collectionName: 'posts', slug: 'hello-world' })).toBe(
        'cms/apps/site/=staging/posts/hello-world',
      );
    });

    test('encodes slashes in the base branch', () => {
      branchSelection.current = { branch: 'release/2.0', overridden: true };

      expect(getBranchName({ collectionName: 'posts', slug: 'a' })).toBe(
        'cms/=release%2F2.0/posts/a',
      );
      expect(getBranchListPrefix()).toBe('cms/=release%2F2.0/');
    });

    test('parses the branch name', () => {
      expect(parseBranchName('cms/=staging/posts/hello-world')).toEqual({
        collectionName: 'posts',
        slug: 'hello-world',
      });
    });

    test('ignores a branch named for the configured branch', () => {
      expect(parseBranchName('cms/posts/hello-world')).toBeUndefined();
    });

    test('parses the branch of an asset pull request of this base branch only', () => {
      expect(parseBranchName('cms/=staging/=assets/3f2a9c1b')).toEqual({
        collectionName: '=assets',
        slug: '3f2a9c1b',
      });
      expect(parseBranchName('cms/=assets/3f2a9c1b')).toBeUndefined();
    });
  });

  describe('with the configured branch', () => {
    test('parses the branch of an asset pull request, not that of another base branch', () => {
      expect(parseBranchName('cms/=assets/3f2a9c1b')).toEqual({
        collectionName: '=assets',
        slug: '3f2a9c1b',
      });
      expect(parseBranchName('cms/=staging/=assets/3f2a9c1b')).toBeUndefined();
      expect(parseBranchName('cms/=assets/posts/hello')).toBeUndefined();
    });

    test('ignores a branch named for another base branch', () => {
      expect(parseBranchName('cms/=staging/posts/hello-world')).toBeUndefined();
    });

    test('doesn’t change the branch name', () => {
      branchSelection.current = { branch: 'main', overridden: false };

      expect(getBranchName({ collectionName: 'posts', slug: 'a' })).toBe('cms/posts/a');
    });
  });

  describe('toUpstreamBranchName', () => {
    const fork = { owner: 'alice', repo: 'website' };

    test('takes the fork’s path off a branch named in the contributor’s session', () => {
      expect(toUpstreamBranchName('cms/alice/website/posts/hello', fork)).toBe('cms/posts/hello');
      expect(toUpstreamBranchName('cms/Alice/Website/posts/hello', fork)).toBe('cms/posts/hello');
      // The root directory stays, as it’s in the maintainers’ branch names too
      expect(toUpstreamBranchName('cms/alice/website/apps/blog/posts/hello', fork)).toBe(
        'cms/apps/blog/posts/hello',
      );
    });

    test('leaves a branch named without the fork’s path as it is', () => {
      expect(toUpstreamBranchName('cms/posts/hello', fork)).toBe('cms/posts/hello');
      expect(toUpstreamBranchName('cms/bob/website/posts/hello', fork)).toBe(
        'cms/bob/website/posts/hello',
      );
    });

    test('doesn’t depend on the signed-in user’s own fork', () => {
      forkedRepository.current = { owner: 'mona', repo: 'website' };
      expect(toUpstreamBranchName('cms/alice/website/posts/hello', fork)).toBe('cms/posts/hello');
    });
  });

  describe('parseBranchName', () => {
    test('parses a valid branch name', () => {
      expect(parseBranchName('cms/posts/hello-world')).toEqual({
        collectionName: 'posts',
        slug: 'hello-world',
      });
    });

    test('decodes an encoded slug', () => {
      expect(parseBranchName('cms/pages/about%2Fethos')).toEqual({
        collectionName: 'pages',
        slug: 'about/ethos',
      });
      expect(parseBranchName('cms/posts/100%25%2Fdone')).toEqual({
        collectionName: 'posts',
        slug: '100%/done',
      });
      expect(parseBranchName('cms/posts/a%252Fb')).toEqual({
        collectionName: 'posts',
        slug: 'a%2Fb',
      });
    });

    test('leaves a percent sequence the encoding doesn’t produce as it is', () => {
      expect(parseBranchName('cms/posts/a%41b')).toEqual({
        collectionName: 'posts',
        slug: 'a%41b',
      });
    });

    test('parses a slug containing slashes', () => {
      // A branch created by Netlify/Decap CMS, or by an earlier version, keeps the slashes
      expect(parseBranchName('cms/posts/2024/hello')).toEqual({
        collectionName: 'posts',
        slug: '2024/hello',
      });
    });

    test('decodes an encoded collection name', () => {
      ['tips~tricks', 'a^b?c[d]', 'docs/api', '100%', 'x@{y}', 'posts'].forEach(
        (collectionName) => {
          expect(parseBranchName(getBranchName({ collectionName, slug: 'x' }))).toEqual({
            collectionName,
            slug: 'x',
          });
        },
      );
      expect(parseBranchName('cms/100%25/x')).toEqual({ collectionName: '100%25', slug: 'x' });
    });

    test('round-trips a slug', () => {
      [
        'hello',
        '2024/hello',
        'a/b/c',
        '100%',
        '%2F',
        '%25/x',
        'a%252Fb',
        'wait..-what',
        'a...b',
        'rust-~-tips',
        'poetry.lock',
        '.x.',
        'x%2Ey',
        'a b@{c}',
      ].forEach((slug) => {
        expect(parseBranchName(getBranchName({ collectionName: 'posts', slug }))?.slug).toBe(slug);
      });
    });

    test('returns undefined for a branch not managed by the CMS', () => {
      expect(parseBranchName('main')).toBeUndefined();
      expect(parseBranchName('feature/foo')).toBeUndefined();
      expect(parseBranchName('cms/posts')).toBeUndefined();
      expect(parseBranchName('cms/posts/')).toBeUndefined();
      expect(parseBranchName('cms//hello')).toBeUndefined();
    });

    test('parses a fork branch with Open Authoring', () => {
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };

      expect(parseBranchName('cms/contributor/repo/posts/hello-world')).toEqual({
        collectionName: 'posts',
        slug: 'hello-world',
      });

      // A branch that belongs to another fork, or to the regular flow, isn’t the contributor’s
      expect(parseBranchName('cms/posts/hello-world')).toBeUndefined();
    });
    test('parses a branch of the root directory', () => {
      setRootDir('apps/site');

      expect(parseBranchName('cms/apps/site/posts/hello-world')).toEqual({
        collectionName: 'posts',
        slug: 'hello-world',
      });
    });

    test('marks a branch named without the root directory', () => {
      setRootDir('apps/site');

      // A branch created before the option was set, whose files tell whether it’s this site’s
      expect(parseBranchName('cms/posts/hello-world')).toEqual({
        collectionName: 'posts',
        slug: 'hello-world',
        rootDirMissing: true,
      });
      // So is another site’s, which its files outside the directory rule out
      expect(parseBranchName('cms/apps/other/posts/hello-world')).toEqual({
        collectionName: 'apps',
        slug: 'other/posts/hello-world',
        rootDirMissing: true,
      });
      expect(parseBranchName('feature/foo')).toBeUndefined();
    });

    test('marks a fork branch named without the root directory', () => {
      setRootDir('apps/site');
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };

      expect(parseBranchName('cms/contributor/repo/apps/site/posts/hello-world')).toEqual({
        collectionName: 'posts',
        slug: 'hello-world',
      });
      expect(parseBranchName('cms/contributor/repo/posts/hello-world')).toEqual({
        collectionName: 'posts',
        slug: 'hello-world',
        rootDirMissing: true,
      });
      expect(parseBranchName('cms/posts/hello-world')).toBeUndefined();
    });

    test('doesn’t mark any branch without a root directory', () => {
      expect(parseBranchName('cms/posts/hello-world')).not.toHaveProperty('rootDirMissing');
    });
  });

  describe('getBranchListPrefix', () => {
    test('leaves the root directory out', () => {
      setRootDir('apps/site');
      expect(getBranchListPrefix()).toBe('cms/');

      forkedRepository.current = { owner: 'contributor', repo: 'repo' };
      expect(getBranchListPrefix()).toBe('cms/contributor/repo/');
    });
  });

  describe('isEntryBranch', () => {
    test('matches the branch of the given entry', () => {
      expect(
        isEntryBranch({ branch: 'cms/posts/hello', collectionName: 'posts', slug: 'hello' }),
      ).toBe(true);
      expect(
        isEntryBranch({
          branch: 'cms/pages/about%2Fethos',
          collectionName: 'pages',
          slug: 'about/ethos',
        }),
      ).toBe(true);
    });

    test('matches a branch whose slug slashes weren’t encoded', () => {
      expect(
        isEntryBranch({
          branch: 'cms/pages/about/ethos',
          collectionName: 'pages',
          slug: 'about/ethos',
        }),
      ).toBe(true);
    });

    test('rejects another entry or an unmanaged branch', () => {
      expect(
        isEntryBranch({ branch: 'cms/posts/hello', collectionName: 'posts', slug: 'hi' }),
      ).toBe(false);
      expect(
        isEntryBranch({ branch: 'cms/posts/hello', collectionName: 'pages', slug: 'hello' }),
      ).toBe(false);
      expect(isEntryBranch({ branch: 'main', collectionName: 'posts', slug: 'hello' })).toBe(false);
    });
  });

  describe('getSlugByteLength', () => {
    test('counts UTF-8 bytes', () => {
      expect(getSlugByteLength('hello')).toBe(5);
      expect(getSlugByteLength('café')).toBe(5);
      expect(getSlugByteLength('日本語')).toBe(9);
      expect(getSlugByteLength('😀')).toBe(4);
    });

    test('counts an encoded character as three bytes, as in a branch name', () => {
      expect(getSlugByteLength('about/us')).toBe(10);
      expect(getSlugByteLength('100%')).toBe(6);
      expect(getSlugByteLength('wait..-what')).toBe(13);
      expect(getSlugByteLength('poetry.lock')).toBe(13);
    });
  });

  describe('getMaxSlugBytes', () => {
    const longName = 'c'.repeat(60);

    test('allows 200 bytes with a short branch name prefix', () => {
      expect(getMaxSlugBytes({ collectionName: 'posts' })).toBe(200);
    });

    test('leaves room for a long collection name in the branch name', () => {
      // 244 bytes for the branch name after `refs/heads/`, minus `cms/` and the name with a slash
      expect(getMaxSlugBytes({ collectionName: longName })).toBe(179);
      expect(getMaxSlugBytes({ collectionName: '日'.repeat(20) })).toBe(179);
      // `~` in the name is encoded in 3 bytes, but `%` is left as it is
      expect(getMaxSlugBytes({ collectionName: `${'c'.repeat(59)}~` })).toBe(177);
      expect(getMaxSlugBytes({ collectionName: `${'c'.repeat(59)}%` })).toBe(179);
    });

    test('counts the fork and the root directory in the branch name prefix', () => {
      forkedRepository.current = { owner: 'contributor', repo: 'repo' };
      expect(getMaxSlugBytes({ collectionName: longName })).toBe(162);

      forkedRepository.current = undefined;
      setRootDir('apps/site');
      expect(getMaxSlugBytes({ collectionName: longName })).toBe(169);
    });

    test('counts the folder of an entry in a collection with nested entries', () => {
      expect(getMaxSlugBytes({ collectionName: longName, dirPath: 'docs' })).toBe(172);
      expect(getMaxSlugBytes({ collectionName: longName, dirPath: 'a/b' })).toBe(171);
      expect(getMaxSlugBytes({ collectionName: longName, dirPath: '' })).toBe(179);
    });

    test('never goes below 32 bytes', () => {
      expect(getMaxSlugBytes({ collectionName: 'c'.repeat(250) })).toBe(32);
    });
  });

  describe('truncateSlugBytes', () => {
    test('returns a short slug as is', () => {
      expect(truncateSlugBytes('hello', 5)).toBe('hello');
      expect(truncateSlugBytes('', 5)).toBe('');
    });

    test('cuts an ASCII slug at the given number of bytes', () => {
      expect(truncateSlugBytes('hello-world', 7)).toBe('hello-w');
    });

    test('counts a character encoded because of the next one', () => {
      // `@` is encoded before `{`, so `x@{` takes 5 bytes in a branch name, not 3
      expect(truncateSlugBytes('x@{y', 4)).toBe('x@');
      expect(truncateSlugBytes('x@{y', 5)).toBe('x@{');
      // `ab.` takes 5 bytes, as a dot at the end is encoded, but `ab.c` takes 4
      expect(truncateSlugBytes('ab.cd', 4)).toBe('ab.c');
      // `a.lock` takes 8 bytes, but `a.loc` 5 and `a.locks` 7
      expect(truncateSlugBytes('a.locks', 6)).toBe('a.loc');
      expect(truncateSlugBytes('a.locksmith', 7)).toBe('a.locks');
    });

    test('never cuts inside a multi-byte character', () => {
      expect(truncateSlugBytes('日本語', 8)).toBe('日本');
      expect(truncateSlugBytes('日本語', 6)).toBe('日本');
      expect(truncateSlugBytes('日本語', 2)).toBe('');
    });

    test('never breaks a character made up of several code points', () => {
      // A thumbs up with a skin tone (8 bytes) and an `e` with a combining acute accent (3 bytes)
      expect(truncateSlugBytes('a👍🏽', 8)).toBe('a');
      expect(truncateSlugBytes('ae\u0301', 3)).toBe('a');
    });

    test('counts a slash as encoded in a branch name', () => {
      expect(truncateSlugBytes('a/b', 3)).toBe('a');
      expect(truncateSlugBytes('a/b', 4)).toBe('a/');
    });
  });

  test('names the branch of a change set and reads its ID back', () => {
    expect(getChangeSetBranchName('spring-3f2a9c')).toBe('cms/=changes/spring-3f2a9c');
    expect(getChangeSetId('cms/=changes/spring-3f2a9c')).toBe('spring-3f2a9c');
  });

  test('does not take other branches for a change set', () => {
    expect(getChangeSetId('cms/posts/hello')).toBeUndefined();
    expect(getChangeSetId('cms/=changes/')).toBeUndefined();
    expect(getChangeSetId('cms/=changes/a/b')).toBeUndefined();
  });

  // Cloudflare Workers Builds refuses to create a preview for a branch with any other character
  // https://github.com/sveltia/sveltia-cms/issues/1270
  test('only uses characters deployment services accept', () => {
    branchSelection.current = { branch: 'staging', overridden: true };

    [
      getBranchName({ collectionName: ASSET_BRANCH_COLLECTION, slug: '3f2a9c1b' }),
      getBranchName({ collectionName: 'posts', slug: 'hello-world' }),
      getChangeSetBranchName('spring-3f2a9c'),
    ].forEach((branch) => {
      expect(branch).toMatch(/^[a-z0-9][a-z0-9\-_/.+=]*[a-z0-9]$/i);
    });
  });

  describe('with a branch created by an earlier version', () => {
    test('parses a branch named for the default branch, if that’s being worked on', () => {
      const post = { collectionName: 'posts', slug: 'hello' };
      const asset = { collectionName: ASSET_BRANCH_COLLECTION, slug: '3f2a9c1b' };

      defaultBranch.current = 'main';
      expect(parseBranchName('cms/=main/posts/hello')).toEqual(post);
      expect(parseBranchName('cms/@main/posts/hello')).toEqual(post);
      expect(parseBranchName('cms/=main/=assets/3f2a9c1b')).toEqual(asset);
      expect(parseBranchName('cms/=staging/posts/hello')).toBeUndefined();

      // The branch of an asset pull request comes first
      defaultBranch.current = 'assets';
      expect(parseBranchName('cms/=assets/3f2a9c1b')).toEqual(asset);

      defaultBranch.current = 'main';
      branchSelection.current = { branch: 'staging', overridden: true };
      expect(parseBranchName('cms/=main/posts/hello')).toBeUndefined();

      branchSelection.current = { branch: 'main', overridden: false };
      // @ts-ignore Partial configuration
      cmsConfig.current = { backend: { name: 'github', branch: 'main' } };
      expect(parseBranchName('cms/=main/posts/hello')).toBeUndefined();
      defaultBranch.current = undefined;
    });

    test('parses the branch of an asset pull request', () => {
      expect(parseBranchName('cms/@assets/3f2a9c1b')).toEqual({
        collectionName: ASSET_BRANCH_COLLECTION,
        slug: '3f2a9c1b',
      });
      expect(parseBranchName('cms/@assets/posts/hello')).toBeUndefined();
    });

    test('ignores a branch named for another base branch', () => {
      expect(parseBranchName('cms/@staging/posts/hello-world')).toBeUndefined();
      expect(parseBranchName('cms/@staging/@assets/3f2a9c1b')).toBeUndefined();
    });

    test('parses a branch named for the selected base branch', () => {
      branchSelection.current = { branch: 'staging', overridden: true };

      expect(parseBranchName('cms/@staging/posts/hello-world')).toEqual({
        collectionName: 'posts',
        slug: 'hello-world',
      });
      expect(parseBranchName('cms/@staging/@assets/3f2a9c1b')).toEqual({
        collectionName: ASSET_BRANCH_COLLECTION,
        slug: '3f2a9c1b',
      });
      expect(parseBranchName('cms/@production/posts/hello-world')).toBeUndefined();
    });

    test('parses a branch named for the selected base branch and the root directory', () => {
      branchSelection.current = { branch: 'staging', overridden: true };
      setRootDir('apps/site');

      expect(parseBranchName('cms/apps/site/@staging/posts/hello')).toEqual({
        collectionName: 'posts',
        slug: 'hello',
      });
    });

    test.each(['cms/@changes/spring-3f2a', 'cms/@staging/@changes/spring-3f2a'])(
      'keeps the change set in “%s” on its branch',
      (branch) => {
        branchSelection.current = { branch: 'staging', overridden: branch.includes('@staging') };

        const id = /** @type {string} */ (getChangeSetId(branch));

        expect(id).toBe('spring-3f2a');
        expect(getChangeSetBranchName(id)).toBe(branch);
      },
    );

    test('does not take other branches for a change set', () => {
      expect(getChangeSetId('cms/@changes/')).toBeUndefined();
      expect(getChangeSetId('cms/@changes/a/b-3f2a')).toBeUndefined();
      expect(getChangeSetId('cms/@staging/@changes/a-3f2a')).toBeUndefined();
      // The ID wouldn’t lead back to these branches
      expect(getChangeSetId('cms/=changes/a-3f2a')).toBeUndefined();
      expect(getChangeSetId('cms/@changes/a-3f2a9c')).toBeUndefined();
    });
  });
});
