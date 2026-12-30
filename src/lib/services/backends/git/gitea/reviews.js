import { fetchPages } from '$lib/services/backends/git/gitea/api';
import { instance } from '$lib/services/backends/git/gitea/instance';
import { getRepositoryInfo, repository } from '$lib/services/backends/git/gitea/repository';
import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import {
  getPullRequestPath,
  getRepositoryPath,
} from '$lib/services/backends/git/shared/repository';
import {
  forgetReviews,
  forgettingReviews,
  getListedRevision,
  readReviewsOnce,
} from '$lib/services/backends/git/shared/workflow-reads';
import { user } from '$lib/services/user/account.svelte';
import { getOrCreateAsync } from '$lib/services/utils/cache';
import { runConcurrently } from '$lib/services/utils/scheduling';
import { isBotSession } from '$lib/services/workflow/reviews/session';

/**
 * @import {
 * ReviewActivity,
 * ReviewItem,
 * ReviewState,
 * ReviewThread,
 * ReviewUser,
 * ReviewVerdict,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 */

/**
 * Review states of the REST API that make up a review, mapped to the outcome. A pending review is a
 * draft only its author sees, and a requested review is not a review yet, so neither is listed.
 * @type {Record<string, ReviewVerdict>}
 */
const VERDICTS = {
  APPROVED: 'approved',
  REQUEST_CHANGES: 'changes_requested',
  COMMENT: 'commented',
};

/**
 * First releases that can reply to a thread and resolve it through the API, as major and minor
 * numbers. Gitea jumped from 1.27 to 28, and Forgejo has its own major versions, so the numbers
 * are compared as integers: as a decimal, 1.3 and 1.30 would be the same.
 * @see https://github.com/go-gitea/gitea
 * @see https://codeberg.org/forgejo/forgejo
 */
const MIN_VERSIONS = {
  reply: { gitea: [1, 27], forgejo: [18, 0] },
  resolve: { gitea: [1, 26], forgejo: [18, 0] },
};

/**
 * Check if the instance is new enough for the given thread action.
 * @param {'reply' | 'resolve'} action Action.
 * @returns {boolean} Result. `false` if the version is unknown.
 */
const supports = (action) => {
  const [major = 0, minor = 0] = instance.version.split('.').map((part) => parseInt(part, 10));
  const [minMajor, minMinor] = MIN_VERSIONS[action][instance.isForgejo ? 'forgejo' : 'gitea'];

  return major > minMajor || (major === minMajor && minor >= minMinor);
};

/**
 * Convert a user returned by the REST API.
 * @param {Record<string, any> | null | undefined} apiUser User object. A deleted account comes back
 * as the “Ghost” user with a negative ID.
 * @returns {ReviewUser | undefined} User, or `undefined` if the account doesn’t exist.
 */
const toReviewUser = (apiUser) => {
  if (!apiUser?.login || apiUser.id < 0) {
    return undefined;
  }

  const { id, login, full_name: fullName, avatar_url: avatarURL } = apiUser;

  return { login, name: fullName || login, avatarURL, id };
};

/**
 * Get the signed-in user’s username on the instance. Someone who posts through the bot account of
 * Sveltia CMS Additions has none: theirs on that service can be someone else’s here.
 * @returns {string | undefined} Username.
 */
const getOwnLogin = () => (isBotSession() ? undefined : user.account?.login);
/**
 * Requests for the people who can be assigned in the repository, shared by the callers of one
 * session: see {@link dataGeneration}.
 * @type {Map<number, Promise<ReviewUser[]>>}
 */
const assigneeCache = new Map();

/**
 * Fetch the people who can be assigned to issues and pull requests, which are those who can write
 * to the repository. On a repository owned by an organization, the list also has the members of
 * teams with read access to pull requests or issues. The list isn’t paginated.
 * @returns {Promise<ReviewUser[]>} Users.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetAssignees
 */
const fetchAssignees = () => {
  const generation = dataGeneration.current;

  if (!assigneeCache.has(generation)) {
    assigneeCache.clear();
  }

  // A failure isn’t remembered, so a later call can try again
  return getOrCreateAsync(assigneeCache, generation, async () => {
    const users = /** @type {Record<string, any>[]} */ (
      await fetchAPI(`${getRepositoryPath(repository)}/assignees`)
    );

    return users.flatMap((apiUser) => toReviewUser(apiUser) ?? []);
  });
};

/**
 * Read what is needed to tell whose reviews and comments can be trusted.
 * @returns {Promise<(args: { pullRequest: WorkflowPullRequest, apiUser?: Record<string, any>,
 * official?: boolean }) => boolean>} Function telling whether an item of the pull request can be
 * trusted. Without the list of people who can write to the repository, the instance’s own
 * `official` flag, only set on approvals and change requests, is the next best thing.
 */
const createTrustCheck = async () => {
  const [assignees, canPush] = await Promise.all([
    fetchAssignees().catch(() => undefined),
    getRepositoryInfo()
      .then((info) => !!info.permissions?.push)
      .catch(() => false),
  ]);

  const logins = assignees && new Set(assignees.map(({ login }) => login));
  const self = canPush ? getOwnLogin() : undefined;

  return ({ pullRequest, apiUser, official }) => {
    const login = toReviewUser(apiUser)?.login;

    if (!login) {
      return false;
    }

    return (
      login === pullRequest.author?.login ||
      login === self ||
      (logins ? logins.has(login) : official === true)
    );
  };
};

/**
 * Most pages of reviews to read. The oldest come first, so stopping early leaves out the latest
 * verdicts, which anyone could bring about on a public repository by adding comments.
 */
const MAX_REVIEW_PAGES = 40;

/**
 * Get the reviews of a pull request, across all pages.
 * @param {number} number Pull request number.
 * @returns {Promise<Record<string, any>[]>} Reviews.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoListPullReviews
 */
const fetchReviews = async (number) => {
  const { items } = await fetchPages(`${getPullRequestPath(repository, number)}/reviews`, {
    maxPages: MAX_REVIEW_PAGES,
  });

  return items;
};

/**
 * Parse the date of an item.
 * @param {string | undefined} date Date string.
 * @returns {Date | undefined} Date.
 */
const toDate = (date) => (date ? new Date(date) : undefined);
/**
 * Compare two items by date.
 * @param {ReviewItem} a Item.
 * @param {ReviewItem} b Item.
 * @returns {number} Sort order.
 */
const byDate = (a, b) => (a.date?.getTime() ?? 0) - (b.date?.getTime() ?? 0);

/**
 * Convert the reviews returned by the REST API.
 * @param {Record<string, any>[]} apiReviews Reviews.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {Awaited<ReturnType<typeof createTrustCheck>>} isTrusted Trust check.
 * @returns {ReviewState} Reviews with a verdict, oldest first, and the pending review requests.
 */
const parseReviews = (apiReviews, pullRequest, isTrusted) => {
  const reviews = apiReviews
    // A comment review without a body only holds inline comments, which make up the threads
    .filter(({ state, body }) => state in VERDICTS && (state !== 'COMMENT' || !!body))
    .map(
      (review) =>
        /** @type {ReviewItem} */ ({
          id: `review-${review.id}`,
          author: toReviewUser(review.user),
          trusted: isTrusted({ pullRequest, apiUser: review.user, official: review.official }),
          body: review.body ?? '',
          verdict: VERDICTS[review.state],
          dismissed: !!review.dismissed,
          // The instance only counts an approval by someone who can write to the repository, or who
          // the branch protection names. Only the latest review of a user keeps the mark.
          nonBinding: review.state === 'APPROVED' && review.official !== true,
          commitSHA: review.commit_id || undefined,
          date: toDate(review.submitted_at),
          url: review.html_url,
        }),
    )
    .sort(byDate);

  /** @type {Map<string, ReviewUser>} */
  const requested = new Map();

  apiReviews
    .filter(({ state }) => state === 'REQUEST_REVIEW')
    .forEach((request) => {
      // A request for a team has no user
      const reviewer = toReviewUser(request.user);

      if (
        reviewer &&
        !apiReviews.some(
          ({ state, user: author, submitted_at: date }) =>
            state in VERDICTS &&
            author?.login === reviewer.login &&
            new Date(date) >= new Date(request.submitted_at),
        )
      ) {
        requested.set(reviewer.login, reviewer);
      }
    });

  return { reviews, requestedReviewers: [...requested.values()] };
};

/**
 * Check whether anyone can read the pull requests of the repository. The repository of an owner who
 * isn’t visible to everyone isn’t either, even if it’s not private itself.
 * @param {Record<string, any> | undefined} info Repository information.
 * @returns {boolean | undefined} Result, or `undefined` if it isn’t known.
 */
const parsePublic = (info) =>
  typeof info?.private === 'boolean'
    ? !info.private && !info.internal && (info.owner?.visibility ?? 'public') === 'public'
    : undefined;

/**
 * Get the reviews of a pull request, reusing those read before while its head commit and the date
 * it was updated at stay the same: see {@link readReviewsOnce}. Submitting and dismissing a review,
 * asking for one and withdrawing the request, and pushing a commit all move the date, as they add
 * to the timeline. Deleting a review, restoring a dismissed one and editing its text don’t, so
 * those made elsewhere show up once the reading has expired. Only what the service returned is
 * kept; whom to trust is worked out each time.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<Record<string, any>[]>} Reviews.
 */
const fetchCurrentReviews = (pullRequest) => {
  const { number, headSHA, updatedDate } = /** @type {WorkflowPullRequest & { number: number }} */ (
    pullRequest
  );

  return readReviewsOnce({
    number,
    key: `${headSHA} ${updatedDate?.getTime()} ${getListedRevision(number)}`,
    updatedDate,
    /**
     * Read the reviews.
     * @returns {Promise<Record<string, any>[]>} Reviews.
     */
    read: () => fetchReviews(number),
  });
};

/**
 * Read the verdicts given on the pull requests. There’s no batch API, so the reviews of each are
 * listed, unless they’re known to be the same as before: see {@link fetchCurrentReviews}.
 * @param {WorkflowPullRequest[]} pullRequests Pull requests.
 * @returns {Promise<Map<number, ReviewState>>} States by pull request number. A pull request that
 * can’t be read is left out.
 */
export const fetchReviewStates = async (pullRequests) => {
  /** @type {Map<number, ReviewState>} */
  const states = new Map();
  const listed = pullRequests.filter(({ number }) => !!number);

  if (!listed.length) {
    return states;
  }

  const [isTrusted, info] = await Promise.all([
    createTrustCheck(),
    getRepositoryInfo().catch(() => undefined),
  ]);

  const isPublic = parsePublic(info);

  await runConcurrently(listed, async (pullRequest) => {
    const { number } = /** @type {{ number: number }} */ (pullRequest);

    try {
      states.set(number, {
        ...parseReviews(await fetchCurrentReviews(pullRequest), pullRequest, isTrusted),
        isPublic,
      });
    } catch {
      // Leave it out
    }
  });

  return states;
};

/**
 * Group the inline comments into threads the way the web UI does: by file and line, the old side of
 * the diff being told apart from the new one. A thread is resolved, and replied to, through its
 * first comment.
 * @param {Record<string, any>[]} apiComments Comments of the reviews.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {Awaited<ReturnType<typeof createTrustCheck>>} isTrusted Trust check.
 * @param {boolean} canResolveThreads Whether the user is allowed to resolve threads.
 * @returns {ReviewThread[]} Threads, oldest first.
 */
const parseThreads = (apiComments, pullRequest, isTrusted, canResolveThreads) => {
  /** @type {Map<string, Record<string, any>[]>} */
  const groups = new Map();

  [...apiComments]
    .sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at) || a.id - b.id)
    .forEach((comment) => {
      const key = `${comment.path}\n${comment.position || -comment.original_position}`;

      groups.set(key, [...(groups.get(key) ?? []), comment]);
    });

  const canReply = supports('reply');
  const canResolve = supports('resolve') && canResolveThreads;

  return [...groups.values()].map((comments) => {
    const [first] = comments;

    return {
      id: String(first.id),
      path: first.path,
      // A comment on a removed line has no line number in the current file
      line: first.position || undefined,
      resolved: !!first.resolver,
      canReply,
      canResolve,
      comments: comments.map((comment) => ({
        id: `comment-${comment.id}`,
        author: toReviewUser(comment.user),
        trusted: isTrusted({ pullRequest, apiUser: comment.user }),
        body: comment.body ?? '',
        date: toDate(comment.created_at),
        url: comment.html_url,
      })),
    };
  });
};

/**
 * Read all the reviews and comments on a pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<ReviewActivity>} Activity.
 * @see https://docs.gitea.com/api/next/#tag/issue/operation/issueGetComments
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetPullReviewComments
 */
export const fetchReviewActivity = async (pullRequest) => {
  const { number } = /** @type {{ number: number }} */ (pullRequest);
  const path = getPullRequestPath(repository, number);

  // This is read when something may have changed, so the states are read again as well
  forgetReviews(number);

  const [isTrusted, apiReviews, apiGeneralComments, info] = await Promise.all([
    createTrustCheck(),
    fetchReviews(number),
    // The general comments and the comments of a review aren’t paginated by the API
    /** @type {Promise<Record<string, any>[]>} */ (
      fetchAPI(`${getRepositoryPath(repository)}/issues/${number}/comments`)
    ),
    getRepositoryInfo().catch(() => undefined),
  ]);

  /** @type {Record<string, any>[]} */
  const apiInlineComments = [];

  await runConcurrently(
    apiReviews.filter(({ state, comments_count: count }) => state !== 'PENDING' && count > 0),
    async ({ id }) => {
      apiInlineComments.push(
        .../** @type {Record<string, any>[]} */ (await fetchAPI(`${path}/reviews/${id}/comments`)),
      );
    },
  );

  // The author of the pull request can resolve its conversations, and so can a writer
  const ownLogin = getOwnLogin();

  const canResolve =
    !!info?.permissions?.push || (!!ownLogin && ownLogin === pullRequest.author?.login);

  const { reviews, requestedReviewers } = parseReviews(apiReviews, pullRequest, isTrusted);

  return {
    reviews,
    comments: apiGeneralComments
      .map((comment) => ({
        id: `comment-${comment.id}`,
        author: toReviewUser(comment.user),
        trusted: isTrusted({ pullRequest, apiUser: comment.user }),
        body: comment.body ?? '',
        date: toDate(comment.created_at),
        url: comment.html_url,
      }))
      .sort(byDate),
    threads: parseThreads(apiInlineComments, pullRequest, isTrusted, canResolve),
    requestedReviewers,
    isPublic: parsePublic(info),
  };
};

/**
 * Submit a review that doesn’t approve the pull request, pinned to the commit that was reviewed.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {object} review Review.
 * @param {'changes_requested' | 'commented'} review.verdict Outcome.
 * @param {string} review.body Text of the review.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoCreatePullReview
 */
export const submitReview = forgettingReviews(async (pullRequest, { verdict, body }) => {
  await fetchAPI(
    `${getPullRequestPath(repository, /** @type {number} */ (pullRequest.number))}/reviews`,
    {
      method: 'POST',
      body: {
        event: verdict === 'changes_requested' ? 'REQUEST_CHANGES' : 'COMMENT',
        commit_id: pullRequest.headSHA,
        body,
      },
    },
  );
});

/**
 * Add a general comment to a pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} body Comment.
 * @see https://docs.gitea.com/api/next/#tag/issue/operation/issueCreateComment
 */
export const addReviewComment = async (pullRequest, body) => {
  await fetchAPI(`${getRepositoryPath(repository)}/issues/${pullRequest.number}/comments`, {
    method: 'POST',
    body: { body },
  });
};

/**
 * Reply to a thread. Only offered on instances that have the endpoint: see {@link supports}.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} threadId ID of the first comment of the thread.
 * @param {string} body Reply.
 */
export const replyToThread = async (pullRequest, threadId, body) => {
  await fetchAPI(
    `${getPullRequestPath(repository, /** @type {number} */ (pullRequest.number))}` +
      `/comments/${threadId}/replies`,
    { method: 'POST', body: { body } },
  );
};

/**
 * Resolve or reopen a thread. Only offered on instances that have the endpoints: see
 * {@link supports}.
 * @param {WorkflowPullRequest} _pullRequest Pull request. The comment ID is enough for the API.
 * @param {string} threadId ID of the first comment of the thread.
 * @param {boolean} resolved Whether to resolve the thread.
 */
export const resolveThread = async (_pullRequest, threadId, resolved) => {
  // cSpell:ignore unresolve
  // The response is `204 No Content`, which can’t be parsed as JSON
  await fetchAPI(
    `${getRepositoryPath(repository)}/pulls/comments/${threadId}/` +
      `${resolved ? 'resolve' : 'unresolve'}`,
    { method: 'POST', responseType: 'text' },
  );
};

/**
 * List the users who can be asked to review a pull request. Someone who can’t change the review
 * requests is refused the list of reviewers, so the assignees stand in for it.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<ReviewUser[]>} Users, without the author of the pull request.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoGetReviewers
 */
export const fetchReviewerCandidates = async (pullRequest) => {
  /** @type {ReviewUser[]} */
  let users;

  try {
    const apiUsers = /** @type {Record<string, any>[]} */ (
      await fetchAPI(`${getRepositoryPath(repository)}/reviewers`)
    );

    users = apiUsers.flatMap((apiUser) => toReviewUser(apiUser) ?? []);
  } catch (/** @type {any} */ ex) {
    if (![403, 404].includes(ex.cause?.status)) {
      throw ex;
    }

    users = await fetchAssignees();
  }

  return users.filter(({ login }) => login !== pullRequest.author?.login);
};

/**
 * Ask a user for a review, or withdraw the request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {ReviewUser} reviewer User.
 * @param {boolean} requested Whether to ask for a review.
 * @see https://docs.gitea.com/api/next/#tag/repository/operation/repoCreatePullReviewRequests
 */
export const setReviewerRequest = forgettingReviews(async (pullRequest, reviewer, requested) => {
  // A withdrawal is answered with `204 No Content`, which can’t be parsed as JSON
  await fetchAPI(
    `${getPullRequestPath(repository, /** @type {number} */ (pullRequest.number))}` +
      '/requested_reviewers',
    {
      method: requested ? 'POST' : 'DELETE',
      responseType: 'text',
      body: { reviewers: [reviewer.login] },
    },
  );
});
