/*
 * The requests a reload of the open pull requests makes on each service, with a mocked API.
 */

import { beforeEach, describe, expect, test, vi } from 'vitest';

import { changeSet } from '$lib/services/backends/branch-selection';
import { _resetApiSettings } from '$lib/services/backends/git/gitea/api';
import { repository as giteaRepository } from '$lib/services/backends/git/gitea/repository';
import { fetchReviewStates as fetchGiteaReviews } from '$lib/services/backends/git/gitea/reviews';
import {
  fetchPullRequests as fetchGiteaRequests,
  withdrawApproval as withdrawGiteaApproval,
} from '$lib/services/backends/git/gitea/workflow';
import { repository as githubRepository } from '$lib/services/backends/git/github/repository';
import { fetchPullRequests as fetchGitHubRequests } from '$lib/services/backends/git/github/workflow';
import { repository as gitlabRepository } from '$lib/services/backends/git/gitlab/repository';
import { fetchReviewStates as fetchGitLabReviews } from '$lib/services/backends/git/gitlab/reviews';
import { fetchPullRequests as fetchGitLabRequests } from '$lib/services/backends/git/gitlab/workflow';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import { cmsConfig } from '$lib/services/config';
import { getChangeSetBranchName } from '$lib/services/workflow/branch';
import { getAllStatusLabels } from '$lib/services/workflow/labels';

vi.mock('$lib/services/backends/git/shared/api');

const SET_BRANCH = getChangeSetBranchName('launch-123456');
/**
 * What the mocked service holds. Changed by the tests between reloads.
 * @type {{ requests: { number: number, branch: string, head: string }[], base: string,
 * missing: Set<string>, fail: boolean }}
 */
let server;
/**
 * Get the files the pull request of the given number changes.
 * @param {number} number Pull request number.
 * @returns {string[]} Paths.
 */
const getPaths = (number) => [1, 2, 3].map((i) => `content/posts/${number}-${i}.md`);
/**
 * Get the blob of a file at a commit.
 * @param {string} ref Commit.
 * @param {string} path File path.
 * @returns {string} Text.
 */
const getText = (ref, path) => `${ref} ${path}`;

/**
 * Answer a GitHub GraphQL query.
 * @param {string} query Query.
 * @returns {any} Response data.
 * @throws {Error} When told to fail.
 */
const answerGitHub = (query) => {
  const files = [...query.matchAll(/(file_\d+): \s*object\(expression: "([^:]+):([^"]+)"\)/g)];

  if (files.length) {
    if (server.fail) {
      throw new Error('Failed');
    }

    return {
      repository: Object.fromEntries(
        files.map(([, alias, ref, path]) => [
          alias,
          server.missing.has(path)
            ? null
            : { oid: `oid ${path}`, byteSize: 1, isBinary: false, text: getText(ref, path) },
        ]),
      ),
    };
  }

  return {
    repository: {
      pullRequests: {
        nodes: server.requests.map(({ number, branch, head }) => ({
          number,
          id: `id${number}`,
          title: `Title ${number}`,
          baseRefName: 'main',
          headRefName: branch,
          headRefOid: head,
          labels: { nodes: [{ name: getAllStatusLabels()[0] }] },
          files: { nodes: getPaths(number).map((path) => ({ path, changeType: 'ADDED' })) },
        })),
      },
    },
  };
};

/**
 * Answer a GitLab GraphQL query.
 * @param {string} query Query.
 * @param {any} variables Variables.
 * @returns {any} Response data.
 * @throws {Error} When told to fail.
 */
const answerGitLab = (query, variables) => {
  if (!variables.paths) {
    return { project: { mergeRequests: { nodes: [] } } };
  }

  if (server.fail) {
    throw new Error('Failed');
  }

  return {
    project: {
      repository: {
        blobs: {
          nodes: variables.paths
            .filter((/** @type {string} */ path) => !server.missing.has(path))
            .map((/** @type {string} */ path) => ({
              path,
              oid: `oid ${path}`,
              size: '1',
              rawTextBlob: getText(variables.branch, path),
            })),
        },
      },
    },
  };
};

/**
 * Answer a GitLab REST request.
 * @param {string} path API path.
 * @returns {any} Response.
 */
const answerGitLabREST = (path) => {
  const diffs = path.match(/merge_requests\/(\d+)\/diffs/);

  if (diffs) {
    return getPaths(Number(diffs[1])).map((p) => ({ new_path: p, old_path: p }));
  }

  const branch = path.match(/repository\/branches\/([^?]+)/);

  if (branch) {
    const name = decodeURIComponent(branch[1]);

    return { commit: { id: server.requests.find((r) => r.branch === name)?.head } };
  }

  // Every merge request carries the first status label
  return path.includes(`labels=${encodeURIComponent(getAllStatusLabels()[0])}`)
    ? server.requests.map(({ number, branch: name, head }) => ({
        iid: number,
        updated_at: '2026-01-01T00:00:00Z',
        source_branch: name,
        target_branch: 'main',
        sha: head,
        title: `Title ${number}`,
        labels: [getAllStatusLabels()[0]],
      }))
    : [];
};

/**
 * Get a Gitea pull request.
 * @param {{ number: number, branch: string, head: string }} request Request on the server.
 * @returns {any} Pull request.
 */
const toGiteaItem = ({ number, branch, head }) => ({
  number,
  title: `Title ${number}`,
  updated_at: '2026-01-01T00:00:00Z',
  head: { ref: branch, sha: head, repo_id: 1 },
  base: { ref: 'main', sha: server.base, repo_id: 1 },
  labels: [{ name: getAllStatusLabels()[0] }],
});

/**
 * Answer a Gitea REST request.
 * @param {string} path API path.
 * @returns {any} Response.
 * @throws {Error} When told to fail, or the file is missing.
 */
const answerGitea = (path) => {
  const [pathname, search] = path.split('?');
  const page = Number(new URLSearchParams(search).get('page') ?? 1);
  /**
   * Cut a page out of the list.
   * @param {any[]} list List.
   * @returns {any[]} Page.
   */
  const paginate = (list) => list.slice((page - 1) * 1000, page * 1000);

  if (pathname === '/settings/api') {
    return { max_response_items: 1000 };
  }

  if (pathname.endsWith('/labels')) {
    return paginate([{ id: 1, name: getAllStatusLabels()[0] }]);
  }

  if (pathname.endsWith('/pulls')) {
    return paginate(server.requests.map(toGiteaItem));
  }

  const files = pathname.match(/pulls\/(\d+)\/files$/);

  if (files) {
    const number = Number(files[1]);
    const { head } = /** @type {any} */ (server.requests.find((r) => r.number === number));

    return paginate(
      getPaths(number).map((filename) => ({
        filename,
        status: 'added',
        contents_url: `https://example.com/x?ref=${head}`,
      })),
    );
  }

  const single = pathname.match(/pulls\/(\d+)$/);

  if (single) {
    return toGiteaItem(
      /** @type {any} */ (server.requests.find((r) => r.number === Number(single[1]))),
    );
  }

  const content = pathname.match(/contents\/(.+)$/);
  const file = decodeURIComponent(/** @type {any} */ (content)[1]);

  if (server.fail) {
    throw new Error('Failed');
  }

  if (server.missing.has(file)) {
    throw new Error('Not found', { cause: { status: 404 } });
  }

  return {
    sha: `oid ${file}`,
    size: 1,
    encoding: 'base64',
    content: btoa(getText(/** @type {string} */ (new URLSearchParams(search).get('ref')), file)),
  };
};

const services = [
  {
    name: 'github',
    fetchPullRequests: fetchGitHubRequests,
    repository: githubRepository,
    graphQL: answerGitHub,
    // eslint-disable-next-line jsdoc/require-jsdoc
    rest: () => ({}),
    // 1 listing and 3 queries of 100 files; then the listing alone
    counts: { cold: 4, reload: 1, changed: 2, set: 1 },
  },
  {
    name: 'gitlab',
    fetchPullRequests: fetchGitLabRequests,
    repository: gitlabRepository,
    graphQL: answerGitLab,
    rest: answerGitLabREST,
    // 12 labels and the permissions, then the branch head, the diffs and the contents of each; then
    // the branch head alone
    counts: { cold: 313, reload: 113, changed: 115, set: 16 },
  },
  {
    name: 'gitea',
    fetchPullRequests: fetchGiteaRequests,
    repository: giteaRepository,
    // eslint-disable-next-line jsdoc/require-jsdoc
    graphQL: () => ({}),
    rest: answerGitea,
    // Labels, list, each pull request, its file list and 3 files; then neither of the last two.
    // The API settings are asked for on top of these, once a session
    counts: { cold: 502, reload: 102, changed: 106, set: 104 },
  },
];

/**
 * Count the requests made since the last call, leaving out the one for the Gitea API settings.
 * @returns {number} Number of requests.
 */
const countRequests = () => {
  const count =
    vi.mocked(fetchGraphQL).mock.calls.length +
    vi.mocked(fetchAPI).mock.calls.filter(([path]) => path !== '/settings/api').length;

  vi.mocked(fetchGraphQL).mockClear();
  vi.mocked(fetchAPI).mockClear();

  return count;
};

/**
 * Get what has been read of the given pull request.
 * @param {any[]} pullRequests Pull requests.
 * @param {number} number Number.
 * @returns {(string | undefined)[]} Text of each file.
 */
const getTexts = (pullRequests, number) =>
  pullRequests.find((r) => r.number === number).files.map((/** @type {any} */ f) => f.text);

describe.each(services)('$name pull request reload', (service) => {
  const { fetchPullRequests, repository, graphQL, rest, counts } = service;
  const expected = getPaths(1).map((path) => getText('head1', path));

  beforeEach(() => {
    vi.resetAllMocks();
    _resetApiSettings();
    dataGeneration.current += 1;
    changeSet.current = undefined;
    cmsConfig.current = /** @type {any} */ ({ backend: { name: service.name } });
    Object.assign(repository, { owner: 'owner', repo: 'repo', branch: 'main' });
    server = {
      requests: Array.from({ length: 100 }, (_, i) => ({
        number: i + 1,
        branch: `cms/posts/entry-${i + 1}`,
        head: `head${i + 1}`,
      })),
      base: 'base1',
      missing: new Set(),
      fail: false,
    };
    vi.mocked(fetchGraphQL).mockImplementation(/** @type {any} */ (graphQL));
    vi.mocked(fetchAPI).mockImplementation(/** @type {any} */ (rest));
  });

  test('reads only what has not been read at the same commit', async () => {
    const first = await fetchPullRequests();

    expect(countRequests()).toBe(counts.cold);
    expect(first).toHaveLength(100);
    expect(getTexts(first, 1)).toEqual(expected);

    const second = await fetchPullRequests();

    expect(countRequests()).toBe(counts.reload);
    expect(second.map(({ files }) => files)).toEqual(first.map(({ files }) => files));
    // New objects each time, so nothing done to the earlier ones carries over
    expect(second[0].files[0]).not.toBe(first[0].files[0]);
  });

  test('reads a moved head and a new pull request, and everything else is fresh', async () => {
    await fetchPullRequests();
    countRequests();
    server.requests[0].head = 'moved';

    const moved = await fetchPullRequests();

    expect(countRequests()).toBe(counts.changed);
    expect(getTexts(moved, 1)).toEqual(getPaths(1).map((path) => getText('moved', path)));

    server.requests.push({ number: 101, branch: 'cms/posts/new', head: 'head101' });

    const added = await fetchPullRequests();

    expect(getTexts(added, 101)).toEqual(getPaths(101).map((path) => getText('head101', path)));
  });

  test('reads again after a failure', async () => {
    server.fail = true;
    await expect(fetchPullRequests()).rejects.toThrow('Failed');
    server.fail = false;

    expect(getTexts(await fetchPullRequests(), 1)).toEqual(expected);
  });

  test('reads a file found to be missing again', async () => {
    const [path] = getPaths(1);

    server.missing.add(path);

    const first = await fetchPullRequests();

    expect(first.find((r) => r.number === 1)?.files[0].deleted).toBe(true);
    server.missing.clear();

    expect(getTexts(await fetchPullRequests(), 1)).toEqual(expected);
  });

  test('reads everything again in another session', async () => {
    await fetchPullRequests();
    countRequests();
    dataGeneration.current += 1;
    _resetApiSettings();
    await fetchPullRequests();

    expect(countRequests()).toBe(counts.cold);
  });

  test('reads no contents while a change set is open', async () => {
    server.requests.push({ number: 101, branch: SET_BRANCH, head: 'head101' });
    changeSet.current = { id: 'launch-123456', branch: SET_BRANCH };

    const requests = await fetchPullRequests();
    const set = requests.find((r) => r.number === 101);

    expect(countRequests()).toBe(counts.set);
    expect(requests).toHaveLength(101);
    expect(set?.files.map(({ path }) => path)).toEqual(getPaths(101));
    expect(set?.files.every(({ text }) => text === undefined)).toBe(true);

    // What was left out isn’t taken as read
    changeSet.current = undefined;

    expect(getTexts(await fetchPullRequests(), 101)).toEqual(
      getPaths(101).map((path) => getText('head101', path)),
    );
  });
});

describe('gitea file list reuse', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    _resetApiSettings();
    dataGeneration.current += 1;
    changeSet.current = undefined;
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitea' } });
    Object.assign(giteaRepository, { owner: 'owner', repo: 'repo', branch: 'main' });
    server = {
      requests: [{ number: 1, branch: 'cms/posts/one', head: 'head1' }],
      base: 'base1',
      missing: new Set(),
      fail: false,
    };
    vi.mocked(fetchAPI).mockImplementation(/** @type {any} */ (answerGitea));
  });

  test('lists the files again once the base branch has moved', async () => {
    await fetchGiteaRequests();
    countRequests();
    server.base = 'base2';
    await fetchGiteaRequests();

    // Labels, list, pull request and file list; the contents are those of the same commit
    expect(countRequests()).toBe(4);
  });
});

describe('review reload of 30 pull requests with 100 comments each', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    _resetApiSettings();
    dataGeneration.current += 1;
    changeSet.current = undefined;
    server = {
      requests: Array.from({ length: 30 }, (_, i) => ({
        number: i + 1,
        branch: `cms/posts/entry-${i + 1}`,
        head: `head${i + 1}`,
      })),
      base: 'base1',
      missing: new Set(),
      fail: false,
    };
  });

  test('gitea lists the reviews once', async () => {
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitea' } });
    Object.assign(giteaRepository, { owner: 'owner', repo: 'repo', branch: 'main' });

    /**
     * Answer a REST request, with no reviews, assignees or permissions.
     * @param {string} path API path.
     * @returns {Promise<any>} Response.
     */
    const answer = async (path) => {
      if (/\/(reviews|assignees)/.test(path)) {
        return [];
      }

      return path === '/repos/owner/repo' ? { permissions: {} } : answerGitea(path);
    };

    vi.mocked(fetchAPI).mockImplementation(/** @type {any} */ (answer));

    /**
     * List the pull requests and read their reviews.
     * @returns {Promise<{ pullRequests: any[], reviews: number }>} Result.
     */
    const reload = async () => {
      vi.mocked(fetchAPI).mockClear();

      const pullRequests = await fetchGiteaRequests();

      await fetchGiteaReviews(pullRequests);

      return {
        pullRequests,
        reviews: vi.mocked(fetchAPI).mock.calls.filter(([path]) => path.includes('/reviews'))
          .length,
      };
    };

    expect((await reload()).reviews).toBe(30);

    const { pullRequests, reviews } = await reload();

    expect(reviews).toBe(0);

    // Deleting a review leaves the date as it is, so it has to be forgotten
    await withdrawGiteaApproval(pullRequests[0]);
    expect((await reload()).reviews).toBe(1);
  });

  test('gitlab reads the earlier notes once', async () => {
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'gitlab' } });
    Object.assign(gitlabRepository, { owner: 'owner', repo: 'repo', branch: 'main' });
    vi.mocked(fetchAPI).mockImplementation(/** @type {any} */ (answerGitLabREST));

    /**
     * Answer a GraphQL query, with earlier notes to read for every merge request.
     * @param {string} query Query.
     * @param {any} variables Variables.
     * @returns {Promise<any>} Response data.
     */
    const answer = async (query, variables) => {
      if (variables.cursor) {
        return { project: { mergeRequest: { notes: { nodes: [] } } } };
      }

      if (!query.includes('notes(')) {
        return answerGitLab(query, variables);
      }

      const nodes = variables.iids.map((/** @type {string} */ iid) => ({
        iid,
        updatedAt: '2026-01-01T00:00:00Z',
        notes: { nodes: [], pageInfo: { hasPreviousPage: true, startCursor: iid } },
      }));

      return { project: { mergeRequests: { nodes } } };
    };

    vi.mocked(fetchGraphQL).mockImplementation(/** @type {any} */ (answer));

    /**
     * List the merge requests and read their reviews.
     * @returns {Promise<number>} Number of requests.
     */
    const reload = async () => {
      countRequests();
      await fetchGitLabReviews(await fetchGitLabRequests());

      return countRequests();
    };

    // 12 labels, the permissions and 2 of verdicts, then 30 branch heads, along with the diffs,
    // contents and earlier notes of each the first time only
    expect(await reload()).toBe(135);
    expect(await reload()).toBe(45);
  });
});
