import { isAdditionsEnabled } from '$lib/services/app/additions';
import { fetchAliasedBatch } from '$lib/services/backends/git/github/graphql';
import { repository } from '$lib/services/backends/git/github/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { dataGeneration } from '$lib/services/backends/git/shared/head';
import {
  getPullRequestPath,
  getRepositoryPath,
} from '$lib/services/backends/git/shared/repository';
import { splitIntoChunks } from '$lib/services/utils/array';
import { getOrCreateAsync } from '$lib/services/utils/cache';
import { completeConnection, readNumberedPages } from '$lib/services/utils/paging';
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
 * Number of pull requests read per GraphQL query, which keeps each query well within the API’s node
 * limit.
 */
const PULL_REQUESTS_CHUNK_SIZE = 25;
/**
 * Number of users to fetch per page, the most the REST API allows.
 */
const USERS_PER_PAGE = 100;
/**
 * Most pages of users to fetch, as a guard against a server that ignores the `page` parameter.
 */
const MAX_USER_PAGES = 10;
/**
 * Values of `authorAssociation` given to someone who can write to the repository.
 */
const TRUSTED_ASSOCIATIONS = ['OWNER', 'MEMBER', 'COLLABORATOR'];
/**
 * Beginning of a text the CMS has posted a record with.
 */
const RECORD_MARKER = '<!-- sveltia-cms:';
/**
 * Pattern of a record of a review or field comment. The CMS only posts them as reviews, for which
 * GitHub tells whether the author can write to the repository, unlike for a comment.
 */
const REVIEW_RECORD_REGEX = /<!--\s*sveltia-cms:(?:review|comment)\s/;
/**
 * Login of the bot that posts for GitHub Actions workflows, which can never be the one of Sveltia
 * CMS Additions, but can repeat what someone else has written.
 */
const ACTIONS_BOT_LOGIN = 'github-actions';
/**
 * States of a review by a bot that says more than a comment.
 */
const BOT_VERDICT_STATES = ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'];

/**
 * Map of the review states of the GraphQL API to verdicts. A dismissed review has no verdict here,
 * as GitHub doesn’t tell what it was.
 * @type {Record<string, ReviewVerdict>}
 */
const VERDICTS = {
  APPROVED: 'approved',
  CHANGES_REQUESTED: 'changes_requested',
  COMMENTED: 'commented',
};

/**
 * Fields of the author of a review or comment. A bot’s `login` comes without the `[bot]` suffix the
 * REST API gives it, so its `__typename` is needed to tell it from a user of the same name.
 */
const AUTHOR_FIELDS = `
  author {
    __typename
    login
    avatarUrl
    ... on User {
      name
    }
  }
`;

/**
 * Fields shared by all kinds of review and comment.
 */
const ITEM_FIELDS = `
  id
  body
  url
  authorAssociation
  editor {
    __typename
    login
  }
  ${AUTHOR_FIELDS}
`;

/**
 * Reviews to read, with their fields. Pending reviews are left out, as only their author can see
 * them.
 */
const REVIEW_STATES = '[APPROVED, CHANGES_REQUESTED, COMMENTED, DISMISSED]';

const REVIEW_NODE_FIELDS = `
  pageInfo {
    hasPreviousPage
    startCursor
  }
  nodes {
    ${ITEM_FIELDS}
    authorCanPushToRepository
    state
    submittedAt
    commit {
      oid
    }
  }
`;

/**
 * Fields of a pull request needed to read its review state.
 */
const REVIEW_STATE_FIELDS = `
  author {
    __typename
    login
  }
  repository {
    isPrivate
  }
  reviews(last: 50, states: ${REVIEW_STATES}) {
    ${REVIEW_NODE_FIELDS}
  }
  reviewRequests(first: 20) {
    nodes {
      requestedReviewer {
        ... on User {
          login
          name
          avatarUrl
        }
      }
    }
  }
`;

/**
 * Query to read the reviews that came before those read along with the pull request. Anyone can
 * review a pull request of a public repository, so the latest ones alone could be made to leave out
 * a change request.
 */
const EARLIER_REVIEWS_QUERY = `
  query($owner: String!, $repo: String!, $number: Int!, $cursor: String!) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        reviews(last: 100, before: $cursor, states: ${REVIEW_STATES}) {
          ${REVIEW_NODE_FIELDS}
        }
      }
    }
  }
`;

/**
 * Query to read everything said about a pull request.
 */
const ACTIVITY_QUERY = `
  query($owner: String!, $repo: String!, $number: Int!) {
    repository(owner: $owner, name: $repo) {
      pullRequest(number: $number) {
        ${REVIEW_STATE_FIELDS}
        comments(last: 100) {
          nodes {
            ${ITEM_FIELDS}
            createdAt
          }
        }
        reviewThreads(last: 50) {
          nodes {
            id
            isResolved
            path
            line
            viewerCanReply
            viewerCanResolve
            viewerCanUnresolve
            comments(first: 50) {
              nodes {
                ${ITEM_FIELDS}
                state
                createdAt
              }
            }
          }
        }
      }
    }
  }
`;

/**
 * Convert a user returned by the GraphQL API.
 * @param {Record<string, any>} node User node.
 * @returns {ReviewUser} User.
 */
const toUser = ({ login, name, avatarUrl }) => ({
  login,
  name: name || login,
  avatarURL: avatarUrl,
});

/**
 * Requests for the login of the bot the user posts through, shared by the callers of one session:
 * see {@link dataGeneration}.
 * @type {Map<number, Promise<string>>}
 */
const botLoginCache = new Map();

/**
 * Get the login of the bot of Sveltia CMS Additions, which only a user who posts through it can
 * ask for.
 * @returns {Promise<string | undefined>} Login without the `[bot]` suffix, or `undefined` if it
 * isn’t known.
 */
const fetchBotLogin = async () => {
  if (!isBotSession()) {
    return undefined;
  }

  const generation = dataGeneration.current;

  if (!botLoginCache.has(generation)) {
    botLoginCache.clear();
  }

  try {
    return await getOrCreateAsync(botLoginCache, generation, async () => {
      const { viewer } = await fetchGraphQL('query { viewer { login } }');

      return /** @type {string} */ (viewer.login).replace(/\[bot\]$/, '');
    });
  } catch {
    return undefined;
  }
};

/**
 * Who a review or comment is checked against to tell whether it can be trusted.
 * @typedef {object} TrustContext
 * @property {Record<string, any> | null} [author] Author of the pull request.
 * @property {string} [botLogin] Login of the bot of Sveltia CMS Additions, if known.
 */

/**
 * Convert a review or comment returned by the GraphQL API.
 * @param {Record<string, any>} node Node.
 * @param {TrustContext} context Context.
 * @returns {ReviewItem} Item.
 */
const toItem = (node, { author: prAuthor, botLogin }) => {
  const { id, body, url, author, authorAssociation, submittedAt, createdAt, commit, state } = node;
  const { authorCanPushToRepository: canPush, editor } = node;
  const date = submittedAt ?? createdAt;
  const isBot = author?.__typename === 'Bot';

  // The bot of Sveltia CMS Additions
  const isServiceBot =
    isBot &&
    isAdditionsEnabled() &&
    (botLogin ? author.login === botLogin : author.login !== ACTIONS_BOT_LOGIN);

  // A member of the organization or a collaborator may only be able to read the repository, which
  // GitHub tells for a review
  const isWriter = canPush ?? TRUSTED_ASSOCIATIONS.includes(authorAssociation);
  const isMisplacedRecord = canPush === undefined && REVIEW_RECORD_REGEX.test(body ?? '');

  // A bot and a user can share a login, so the type has to match as well
  const isPullRequestAuthor =
    !!author &&
    !!prAuthor &&
    author.login === prAuthor.login &&
    author.__typename === prAuthor.__typename;

  return {
    id,
    author: author ? toUser(author) : undefined,
    trusted:
      !isMisplacedRecord &&
      (isWriter ||
        isPullRequestAuthor ||
        // An app isn’t a collaborator, but it can only review a pull request where it’s installed,
        // with the permission to
        (isBot && BOT_VERDICT_STATES.includes(state)) ||
        (isServiceBot && !!body?.startsWith(RECORD_MARKER))),
    isBot: isServiceBot,
    // The CMS never edits what it has posted, and a bot can be anyone with its token
    edited:
      !!editor &&
      (isBot || editor.login !== author?.login || editor.__typename !== author?.__typename),
    body: body ?? '',
    commitSHA: commit?.oid,
    date: date ? new Date(date) : undefined,
    url,
  };
};

/**
 * Get the reviews with a verdict from a pull request node. A `COMMENTED` review without a body is
 * only the container of comments on lines, which are read as threads.
 * @param {Record<string, any>} node Pull request node from {@link completeReviews}.
 * @param {string} [botLogin] See {@link TrustContext}.
 * @returns {ReviewItem[]} Reviews, oldest first.
 */
const parseReviews = ({ reviews, author }, botLogin) =>
  reviews.nodes
    .filter((/** @type {any} */ { state, body }) => state !== 'COMMENTED' || !!body?.trim())
    .map((/** @type {any} */ review) => ({
      ...toItem(review, { author, botLogin }),
      verdict: VERDICTS[review.state],
      ...(review.state === 'DISMISSED' && { dismissed: true }),
    }));

/**
 * Get the users asked for a review from a pull request node. A team has no `login` here, as only
 * the fields of a user are asked for, so it’s left out.
 * @param {Record<string, any>} node Pull request node.
 * @returns {ReviewUser[]} Users.
 */
const parseRequestedReviewers = ({ reviewRequests }) =>
  (reviewRequests?.nodes ?? []).flatMap((/** @type {any} */ { requestedReviewer }) =>
    requestedReviewer?.login ? [toUser(requestedReviewer)] : [],
  );

/**
 * Check whether anyone can read the pull request, from its node. An internal repository of an
 * enterprise is reported as private too.
 * @param {Record<string, any>} node Pull request node.
 * @returns {boolean | undefined} Result, or `undefined` if it isn’t known.
 */
const parsePublic = ({ repository: repo }) =>
  typeof repo?.isPrivate === 'boolean' ? !repo.isPrivate : undefined;

/**
 * Get the threads on lines and files from a pull request node. A comment in a review the viewer
 * hasn’t submitted yet is left out, and so is a thread that holds nothing else.
 * @param {Record<string, any>} node Pull request node.
 * @param {string} [botLogin] See {@link TrustContext}.
 * @returns {ReviewThread[]} Threads, oldest first.
 */
const parseThreads = ({ reviewThreads, author }, botLogin) =>
  (reviewThreads?.nodes ?? []).flatMap((/** @type {any} */ thread) => {
    const comments = (thread.comments?.nodes ?? [])
      .filter((/** @type {any} */ { state }) => state !== 'PENDING')
      .map((/** @type {any} */ comment) => toItem(comment, { author, botLogin }));

    if (!comments.length) {
      return [];
    }

    const { id, path, line, isResolved, viewerCanReply } = thread;

    return [
      {
        id,
        path,
        line: line ?? undefined,
        resolved: isResolved,
        canReply: viewerCanReply,
        canResolve: isResolved ? thread.viewerCanUnresolve : thread.viewerCanResolve,
        comments,
      },
    ];
  });

/**
 * Add the earlier reviews to a pull request node that only holds the latest ones.
 * @param {number} number Pull request number.
 * @param {Record<string, any>} node Pull request node.
 * @returns {Promise<Record<string, any>>} Node with all the reviews.
 */
const completeReviews = async (number, node) => {
  const nodes = await completeConnection(node.reviews, async (cursor) => {
    const { repository: repo } = await fetchGraphQL(EARLIER_REVIEWS_QUERY, { number, cursor });

    return repo.pullRequest.reviews;
  });

  return { ...node, reviews: { nodes } };
};

/**
 * Read the pull requests of a chunk. A pull request that can’t be read makes GitHub report an error
 * along with the data for the others, which is taken from the error then.
 * @param {number[]} numbers Pull request numbers.
 * @returns {Promise<any[]>} Node for each number, or a nullish value if it couldn’t be read.
 */
const fetchReviewStateNodes = async (numbers) => {
  try {
    return await fetchAliasedBatch({
      items: numbers,
      alias: 'pr',
      /**
       * Build the field selection for a pull request.
       * @param {number} number Pull request number.
       * @returns {string} Field selection.
       */
      getFragment: (number) => `pullRequest(number: ${Number(number)}) { ${REVIEW_STATE_FIELDS} }`,
      chunkSize: numbers.length,
    });
  } catch (ex) {
    const { cause } = /** @type {{ cause?: { results?: any[] } }} */ (ex);

    if (!cause?.results) {
      throw ex;
    }

    return cause.results;
  }
};

/**
 * Read the verdicts given on the pull requests.
 * @param {WorkflowPullRequest[]} pullRequests Pull requests. One without a number, such as an Open
 * Authoring draft, is skipped.
 * @returns {Promise<Map<number, ReviewState>>} Review state of each pull request that could be
 * read, keyed by number.
 * @see https://docs.github.com/en/graphql/reference/objects#pullrequestreview
 */
export const fetchReviewStates = async (pullRequests) => {
  const numbers = pullRequests.flatMap(({ number }) => (number ? [number] : []));
  /** @type {Map<number, ReviewState>} */
  const states = new Map();

  if (!numbers.length) {
    return states;
  }

  const botLogin = await fetchBotLogin();

  await runConcurrently(splitIntoChunks(numbers, PULL_REQUESTS_CHUNK_SIZE), async (chunk) => {
    const nodes = await fetchReviewStateNodes(chunk);

    await runConcurrently([...chunk.entries()], async ([index, number]) => {
      // A field that couldn’t be read is `null`, which mustn’t be taken for no review
      if (!nodes[index]?.reviews) {
        return;
      }

      try {
        const node = await completeReviews(number, nodes[index]);

        states.set(number, {
          reviews: parseReviews(node, botLogin),
          requestedReviewers: parseRequestedReviewers(node),
          isPublic: parsePublic(node),
        });
      } catch {
        // Leave it out, as part of the reviews could be missing a change request
      }
    });
  });

  return states;
};

/**
 * Read all the reviews and comments on a pull request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<ReviewActivity>} Activity.
 * @see https://docs.github.com/en/graphql/reference/objects#pullrequest
 */
export const fetchReviewActivity = async (pullRequest) => {
  const { number } = /** @type {{ number: number }} */ (pullRequest);

  const [data, botLogin] = await Promise.all([
    fetchGraphQL(ACTIVITY_QUERY, { number }),
    fetchBotLogin(),
  ]);

  const node = await completeReviews(number, data.repository.pullRequest);
  const { author } = node;

  return {
    reviews: parseReviews(node, botLogin),
    comments: node.comments.nodes.map((/** @type {any} */ c) => toItem(c, { author, botLogin })),
    threads: parseThreads(node, botLogin),
    requestedReviewers: parseRequestedReviewers(node),
    isPublic: parsePublic(node),
  };
};

/**
 * Submit a review that doesn’t approve the pull request, pinned to the head commit the entry was
 * reviewed at.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {object} review Review.
 * @param {'changes_requested' | 'commented'} review.verdict Verdict.
 * @param {string} review.body Text of the review.
 * @returns {Promise<void>}
 * @see https://docs.github.com/en/rest/pulls/reviews#create-a-review-for-a-pull-request
 */
export const submitReview = async (pullRequest, { verdict, body }) => {
  await fetchAPI(`${getPullRequestPath(repository, pullRequest.number)}/reviews`, {
    method: 'POST',
    body: {
      event: verdict === 'changes_requested' ? 'REQUEST_CHANGES' : 'COMMENT',
      commit_id: pullRequest.headSHA,
      body,
    },
  });
};

/**
 * Add a general comment to a pull request, which GitHub keeps as an issue comment.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {string} body Comment.
 * @returns {Promise<void>}
 * @see https://docs.github.com/en/rest/issues/comments#create-an-issue-comment
 */
export const addReviewComment = async (pullRequest, body) => {
  await fetchAPI(`${getRepositoryPath(repository)}/issues/${pullRequest.number}/comments`, {
    method: 'POST',
    body: { body },
  });
};

/**
 * Reply to a thread on a line or file.
 * @param {WorkflowPullRequest} _pullRequest Pull request. Not needed, as the thread ID is global.
 * @param {string} threadId Thread ID.
 * @param {string} body Reply.
 * @returns {Promise<void>}
 * @see https://docs.github.com/en/graphql/reference/mutations#addpullrequestreviewthreadreply
 */
export const replyToThread = async (_pullRequest, threadId, body) => {
  await fetchGraphQL(
    `
      mutation($threadId: ID!, $body: String!) {
        addPullRequestReviewThreadReply(
          input: { pullRequestReviewThreadId: $threadId, body: $body }
        ) {
          clientMutationId
        }
      }
    `,
    { threadId, body },
  );
};

/**
 * Resolve or reopen a thread on a line or file.
 * @param {WorkflowPullRequest} _pullRequest Pull request. Not needed, as the thread ID is global.
 * @param {string} threadId Thread ID.
 * @param {boolean} resolved Whether to resolve the thread.
 * @returns {Promise<void>}
 * @see https://docs.github.com/en/graphql/reference/mutations#resolvereviewthread
 * @see https://docs.github.com/en/graphql/reference/mutations#unresolvereviewthread
 */
export const resolveThread = async (_pullRequest, threadId, resolved) => {
  const mutation = resolved ? 'resolveReviewThread' : 'unresolveReviewThread';

  await fetchGraphQL(
    `
      mutation($threadId: ID!) {
        ${mutation}(input: { threadId: $threadId }) {
          clientMutationId
        }
      }
    `,
    { threadId },
  );
};

/**
 * List the users who can be asked to review a pull request: those who can be assigned to it, apart
 * from its author, whom GitHub refuses.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @returns {Promise<ReviewUser[]>} Users. The REST API doesn’t give their display names.
 * @see https://docs.github.com/en/rest/issues/assignees#list-assignees
 */
export const fetchReviewerCandidates = async (pullRequest) => {
  const path = `${getRepositoryPath(repository)}/assignees?per_page=${USERS_PER_PAGE}`;

  const { results } = await readNumberedPages(
    async (page) => /** @type {Record<string, any>[]} */ (await fetchAPI(`${path}&page=${page}`)),
    { pageSize: USERS_PER_PAGE, maxPages: MAX_USER_PAGES, delay: 0 },
  );

  return results
    .filter(({ login }) => login !== pullRequest.author?.login)
    .map(({ login, avatar_url: avatarUrl, id }) => ({
      ...toUser({ login, avatarUrl }),
      id,
    }));
};

/**
 * Ask a user for a review, or withdraw the request.
 * @param {WorkflowPullRequest} pullRequest Pull request.
 * @param {ReviewUser} user User.
 * @param {boolean} requested Whether to ask for the review, rather than withdraw the request.
 * @returns {Promise<void>}
 * @see https://docs.github.com/en/rest/pulls/review-requests
 */
export const setReviewerRequest = async (pullRequest, user, requested) => {
  await fetchAPI(`${getPullRequestPath(repository, pullRequest.number)}/requested_reviewers`, {
    method: requested ? 'POST' : 'DELETE',
    body: { reviewers: [user.login] },
  });
};
