import { isAdditionsEnabled } from '$lib/services/app/additions';
import { getMergeRequestPath } from '$lib/services/backends/git/gitlab/merge-requests';
import { getProjectId, repository } from '$lib/services/backends/git/gitlab/repository';
import { fetchAPI, fetchGraphQL } from '$lib/services/backends/git/shared/api';
import { fetchAllListPages } from '$lib/services/backends/git/shared/workflow';
import {
  forgetReviews,
  forgettingReviews,
  readReviewsOnce,
} from '$lib/services/backends/git/shared/workflow-reads';
import { splitIntoChunks } from '$lib/services/utils/array';
import { completeConnection, fetchPagesBackward } from '$lib/services/utils/paging';
import { runConcurrently } from '$lib/services/utils/scheduling';

/**
 * @import {
 * ReviewActivity,
 * ReviewItem,
 * ReviewState,
 * ReviewThread,
 * ReviewUser,
 * WorkflowPullRequest,
 * } from '$lib/types/private';
 */

/**
 * Beginning of the note the CMS keeps a review in. GitLab has no verdict that can be given without
 * being a reviewer, so such a note is what tells that changes have been requested. Only the prefix
 * is matched here: what follows it is for the service layer to read.
 */
const REVIEW_MARKER = '<!-- sveltia-cms:review ';
/**
 * Roles, as `maxAccessLevelOfAuthor` names them, that can write to the repository. Anything else,
 * including a role that can’t be ranked, is taken as unable to.
 * @see https://docs.gitlab.com/user/permissions/
 */
const WRITE_ROLES = ['Developer', 'Maintainer', 'Owner'];
/**
 * Access level of the Developer role, the lowest one that can write to the repository.
 */
const DEVELOPER_ACCESS_LEVEL = 30;
/**
 * States of a reviewer who has been asked for a review and hasn’t given it.
 */
const PENDING_REVIEW_STATES = ['UNREVIEWED', 'REVIEW_STARTED', 'UNAPPROVED', 'REVIEW_FAILED'];
/**
 * How many merge requests are read by one request, which keeps the query within GitLab’s
 * complexity limit of 250 for a signed-in user.
 */
const STATE_CHUNK_SIZE = 20;
/**
 * How many discussions are read at a time, and how many such pages at most, so a very long
 * conversation can’t keep the CMS loading. The latest are read first.
 */
const DISCUSSION_PAGE_SIZE = 50;
const MAX_DISCUSSION_PAGES = 20;
/**
 * How many project members are read by one request.
 */
const MEMBER_PAGE_SIZE = 100;
const USER_FIELDS = 'id username name avatarUrl';

const NOTE_FIELDS = `
  id
  body
  url
  createdAt
  system
  internal
  maxAccessLevelOfAuthor
  author {
    ${USER_FIELDS}
    bot
  }
  lastEditedBy {
    username
  }
`;

const MERGE_REQUEST_FIELDS = `
  iid
  author {
    username
  }
  approvedBy {
    nodes {
      ${USER_FIELDS}
      bot
    }
  }
  reviewers {
    nodes {
      ${USER_FIELDS}
      mergeRequestInteraction {
        reviewState
      }
    }
  }
`;

const FETCH_REVIEW_STATES_QUERY = `
  query($fullPath: ID!, $iids: [String!]) {
    project(fullPath: $fullPath) {
      visibility
      mergeRequests(iids: $iids, first: ${STATE_CHUNK_SIZE}) {
        nodes {
          ${MERGE_REQUEST_FIELDS}
          updatedAt
          notes(filter: ONLY_COMMENTS, last: 30) {
            pageInfo {
              hasPreviousPage
              startCursor
            }
            nodes {
              ${NOTE_FIELDS}
            }
          }
        }
      }
    }
  }
`;

/**
 * Query to read the notes that came before those read along with the merge request. A change
 * request can be a note, which newer ones, by anyone on a public project, mustn’t push out of
 * sight.
 */
const FETCH_EARLIER_NOTES_QUERY = `
  query($fullPath: ID!, $iid: String!, $cursor: String) {
    project(fullPath: $fullPath) {
      mergeRequest(iid: $iid) {
        notes(filter: ONLY_COMMENTS, last: 100, before: $cursor) {
          pageInfo {
            hasPreviousPage
            startCursor
          }
          nodes {
            ${NOTE_FIELDS}
          }
        }
      }
    }
  }
`;

const FETCH_REVIEW_ACTIVITY_QUERY = `
  query($fullPath: ID!, $iid: String!, $cursor: String) {
    project(fullPath: $fullPath) {
      visibility
      mergeRequest(iid: $iid) {
        ${MERGE_REQUEST_FIELDS}
        discussions(last: ${DISCUSSION_PAGE_SIZE}, before: $cursor) {
          pageInfo {
            hasPreviousPage
            startCursor
          }
          nodes {
            id
            resolvable
            resolved
            userPermissions {
              resolveNote
            }
            notes {
              nodes {
                ${NOTE_FIELDS}
                position {
                  filePath
                  newPath
                  newLine
                }
              }
            }
          }
        }
      }
    }
  }
`;

const FETCH_REVIEWERS_QUERY = `
  query($fullPath: ID!, $iid: String!) {
    project(fullPath: $fullPath) {
      mergeRequest(iid: $iid) {
        allowsMultipleReviewers
        reviewers {
          nodes {
            id
          }
        }
      }
    }
  }
`;

const REQUEST_CHANGES_MUTATION = `
  mutation($fullPath: ID!, $iid: String!) {
    mergeRequestRequestChanges(input: { projectPath: $fullPath, iid: $iid }) {
      errors
    }
  }
`;

/**
 * Get the last part of a GraphQL global ID, e.g. `123` of `gid://gitlab/Note/123`, which is what
 * the REST API takes.
 * @param {string} gid Global ID.
 * @returns {string} ID.
 */
const getLocalId = (gid) => gid.slice(gid.lastIndexOf('/') + 1);

/**
 * Convert a user returned by the GraphQL API. GitLab gives the path of an uploaded avatar without
 * the origin, which the browser would otherwise look up on the CMS’s own.
 * @param {Record<string, any> | null | undefined} user User.
 * @returns {ReviewUser | undefined} User, or `undefined` if the account is unknown.
 */
const toReviewUser = (user) => {
  if (!user) {
    return undefined;
  }

  const { id, username, name, avatarUrl } = user;

  return {
    login: username,
    name: name || username,
    avatarURL: avatarUrl ? new URL(avatarUrl, repository.repoURL).href : undefined,
    id: Number(getLocalId(id)),
  };
};

/**
 * Convert a note returned by the GraphQL API.
 * @param {Record<string, any>} note Note.
 * @param {string | undefined} mergeRequestAuthor Username of the merge request’s author, who is
 * trusted with what they say about their own request.
 * @returns {ReviewItem} Item.
 */
const toReviewItem = (note, mergeRequestAuthor) => {
  const { id, body, url, createdAt, maxAccessLevelOfAuthor, lastEditedBy } = note;
  const author = toReviewUser(note.author);

  return {
    id: getLocalId(id),
    author,
    trusted:
      (!!author && author.login === mergeRequestAuthor) ||
      WRITE_ROLES.includes(maxAccessLevelOfAuthor),
    isBot: !!note.author?.bot,
    // The CMS never edits what it has posted, and a bot can be anyone with its token
    edited: !!lastEditedBy && (!!note.author?.bot || lastEditedBy.username !== author?.login),
    body,
    date: new Date(createdAt),
    url,
  };
};

/**
 * Check whether a note is one to show. A system note is GitLab’s own record of an event, and an
 * internal note is only meant for the members of the project, while the CMS may read through a
 * shared account.
 * @param {Record<string, any>} note Note.
 * @returns {boolean} Result.
 */
const isUserNote = (note) => !note.system && !note.internal;
/**
 * Check whether a note holds a review given in the CMS.
 * @param {Record<string, any>} note Note.
 * @returns {boolean} Result.
 */
const isReviewNote = (note) => note.body.startsWith(REVIEW_MARKER);

/**
 * Read the verdicts GitLab itself records, and the reviewers still awaited.
 * @param {Record<string, any>} mergeRequest Merge request returned by the GraphQL API.
 * @param {ReviewItem[]} noteReviews Reviews given in the CMS. The state GitLab records for the
 * same reviewer’s change request is returned along with them, as only the service layer can tell
 * whether a note asks for changes as well.
 * @returns {ReviewState} Reviews, with the native ones first, and the requested reviewers.
 */
const toReviewState = (mergeRequest, noteReviews) => {
  const reviewers = /** @type {Record<string, any>[]} */ (mergeRequest.reviewers?.nodes ?? []);

  // An approval by the author is no review, and one by the bot of Sveltia CMS Additions stands for
  // whoever has approved through it, whose notes tell the name and commit
  const approvers = /** @type {Record<string, any>[]} */ (
    mergeRequest.approvedBy?.nodes ?? []
  ).filter(
    ({ username, bot }) =>
      username !== mergeRequest.author?.username && !(bot && isAdditionsEnabled()),
  );

  /**
   * Make the item of a verdict GitLab records, which has no date or text. Only someone who can
   * write to the repository, or was asked to review, can give one.
   * @param {string} prefix ID prefix.
   * @param {Record<string, any>} user Reviewer.
   * @param {'approved' | 'changes_requested'} verdict Verdict.
   * @returns {ReviewItem} Item.
   */
  const toNativeItem = (prefix, user, verdict) => ({
    id: `${prefix}-${user.username}`,
    author: toReviewUser(user),
    verdict,
    trusted: true,
    body: '',
  });

  return {
    reviews: [
      ...approvers.map((user) => toNativeItem('approval', user, 'approved')),
      ...reviewers
        .filter((user) => user.mergeRequestInteraction?.reviewState === 'REQUESTED_CHANGES')
        .map((user) => toNativeItem('changes', user, 'changes_requested')),
      ...noteReviews,
    ],
    requestedReviewers: reviewers
      .filter((user) => PENDING_REVIEW_STATES.includes(user.mergeRequestInteraction?.reviewState))
      .map((user) => /** @type {ReviewUser} */ (toReviewUser(user))),
  };
};

/**
 * Check whether anyone can read the merge requests of the project. An internal project is open to
 * the signed-in users of the instance only.
 * @param {{ visibility?: string } | null | undefined} project Project.
 * @returns {boolean | undefined} Result, or `undefined` if it isn’t known.
 */
const parsePublic = (project) =>
  project?.visibility ? project.visibility === 'public' : undefined;

/**
 * Get all the notes on a merge request, reading those the merge request came without. Every one is
 * needed, so a change request can’t be hidden by commenting a lot. The earlier ones are reused
 * while the merge request hasn’t been updated and the latest ones start at the same note: see
 * {@link readReviewsOnce}. Adding and editing a note move that date, though no more than once a
 * minute, and deleting one may not, so what is read is only kept for a while.
 * @param {Record<string, any>} mergeRequest Merge request returned by the GraphQL API.
 * @returns {Promise<Record<string, any>[]>} Notes, oldest first.
 */
const completeNotes = async ({ iid, updatedAt, notes }) => {
  const { nodes = [], pageInfo } = notes ?? {};

  if (!pageInfo?.hasPreviousPage) {
    return nodes;
  }

  const earlier = await readReviewsOnce({
    number: Number(iid),
    key: `${updatedAt} ${pageInfo.startCursor}`,
    updatedDate: new Date(updatedAt),
    /**
     * Read the notes before the latest ones.
     * @returns {Promise<Record<string, any>[]>} Notes.
     */
    read: () =>
      completeConnection({ pageInfo }, async (cursor) => {
        const { project } = await fetchGraphQL(FETCH_EARLIER_NOTES_QUERY, { iid, cursor });

        return project.mergeRequest.notes;
      }),
  });

  return [...earlier, ...nodes];
};

/**
 * Read the verdicts given on the merge requests. A merge request that can’t be read is left out.
 * @param {WorkflowPullRequest[]} pullRequests Merge requests.
 * @returns {Promise<Map<number, ReviewState>>} Review states, keyed by number.
 * @see https://docs.gitlab.com/api/graphql/reference/#mergerequest
 */
export const fetchReviewStates = async (pullRequests) => {
  /** @type {Map<number, ReviewState>} */
  const states = new Map();
  const iids = pullRequests.flatMap(({ number }) => (number ? [String(number)] : []));

  /**
   * Read the verdicts given on a merge request.
   * @param {Record<string, any>} mergeRequest Merge request returned by the GraphQL API.
   * @param {boolean | undefined} isPublic See {@link parsePublic}.
   */
  const addState = async (mergeRequest, isPublic) => {
    try {
      const noteReviews = (await completeNotes(mergeRequest))
        .filter((note) => isUserNote(note) && isReviewNote(note))
        .map((note) => toReviewItem(note, mergeRequest.author?.username));

      states.set(Number(mergeRequest.iid), {
        ...toReviewState(mergeRequest, noteReviews),
        isPublic,
      });
    } catch {
      // Leave it out, as part of the notes could be missing a change request
    }
  };

  await runConcurrently(splitIntoChunks(iids, STATE_CHUNK_SIZE), async (chunk) => {
    try {
      const result = await fetchGraphQL(FETCH_REVIEW_STATES_QUERY, { iids: chunk });
      const mergeRequests = result?.project?.mergeRequests?.nodes ?? [];

      await runConcurrently(mergeRequests, (/** @type {any} */ mergeRequest) =>
        addState(mergeRequest, parsePublic(result.project)),
      );
    } catch {
      // Leave the merge requests out, so the board shows them without verdicts
    }
  });

  return states;
};

/**
 * Read all the discussions on a merge request, page by page.
 * @param {string} iid Merge request `iid`.
 * @returns {Promise<{ mergeRequest: Record<string, any>, discussions: Record<string, any>[],
 * isPublic?: boolean }>} Merge request, with its discussions, and whether anyone can read them.
 * @throws {Error} When the merge request can’t be read.
 */
const fetchDiscussions = async (iid) => {
  /** @type {Record<string, any>} */
  let project = {};

  const discussions = await fetchPagesBackward(
    async (cursor) => {
      const result = await fetchGraphQL(FETCH_REVIEW_ACTIVITY_QUERY, { iid, cursor });

      if (!result?.project?.mergeRequest) {
        throw new Error('The merge request reviews couldn’t be loaded.');
      }

      project = result.project;

      return project.mergeRequest.discussions;
    },
    { maxPages: MAX_DISCUSSION_PAGES },
  );

  return { mergeRequest: project.mergeRequest, discussions, isPublic: parsePublic(project) };
};

/**
 * Read all the reviews and comments on a merge request. A comment on its own is a general comment,
 * while anything on a line or file, or with replies, is a thread. A CMS review that has been
 * replied to on GitLab stays a review, and the replies make up the thread.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @returns {Promise<ReviewActivity>} Activity.
 * @see https://docs.gitlab.com/api/graphql/reference/#discussion
 */
export const fetchReviewActivity = async (pullRequest) => {
  // This is read when something may have changed, so the states are read again as well
  forgetReviews(pullRequest.number);

  const { mergeRequest, discussions, isPublic } = await fetchDiscussions(
    String(pullRequest.number),
  );

  const author = mergeRequest.author?.username;
  /** @type {ReviewItem[]} */
  const noteReviews = [];
  /** @type {ReviewItem[]} */
  const comments = [];
  /** @type {ReviewThread[]} */
  const threads = [];

  discussions.forEach((discussion) => {
    const notes = /** @type {Record<string, any>[]} */ (discussion.notes.nodes).filter(isUserNote);

    if (!notes.length) {
      return;
    }

    const [first] = notes;
    const { position } = first;
    const review = isReviewNote(first);

    if (review) {
      noteReviews.push(toReviewItem(first, author));
      notes.shift();
    } else if (!position && !discussion.resolvable && notes.length === 1) {
      comments.push(toReviewItem(first, author));

      return;
    }

    if (notes.length) {
      threads.push({
        id: getLocalId(discussion.id),
        path: position?.newPath ?? position?.filePath,
        line: position?.newLine ?? undefined,
        resolved: discussion.resolved,
        canReply: true,
        canResolve: discussion.resolvable && !!discussion.userPermissions?.resolveNote,
        comments: notes.map((note) => toReviewItem(note, author)),
      });
    }
  });

  const { reviews, requestedReviewers } = toReviewState(mergeRequest, noteReviews);

  return { reviews, comments, threads, requestedReviewers, isPublic };
};

/**
 * Keep a text from running GitLab quick actions, such as `/merge` or `/close`, which GitLab reads
 * from a line that starts with a slash. A zero-width space in front of it stops that, and shows as
 * nothing in text and code alike, unlike a backslash, which would show in code. Every such line
 * gets one, so no Markdown construct can be used to get around it; a carriage return counts, as
 * GitLab removes it before reading the lines.
 * @param {string} body Text.
 * @returns {string} Text.
 * @see https://docs.gitlab.com/user/project/quick_actions/
 */
export const neutralizeQuickActions = (body) => body.replace(/^(\r*)\//gm, '$1\u200B/');

/**
 * Add a general comment to a merge request.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @param {string} body Text.
 * @see https://docs.gitlab.com/api/notes/#create-new-merge-request-note
 */
export const addReviewComment = forgettingReviews(async (pullRequest, body) => {
  await fetchAPI(`${getMergeRequestPath(pullRequest.number)}/notes`, {
    method: 'POST',
    body: { body: neutralizeQuickActions(body) },
  });
});

/**
 * Fetch whether the signed-in user has approved the merge request, and whether they may.
 * @param {string} path API path of the merge request.
 * @returns {Promise<{ hasApproved?: boolean, canApprove?: boolean }>} Approval state.
 * @see https://docs.gitlab.com/api/merge_request_approvals/
 */
export const fetchApprovalState = async (path) => {
  const { user_has_approved: hasApproved, user_can_approve: canApprove } =
    /** @type {{ user_has_approved?: boolean, user_can_approve?: boolean }} */ (
      await fetchAPI(`${path}/approvals`)
    );

  return { hasApproved, canApprove };
};

/**
 * Withdraw the signed-in user’s approval of the merge request. GitLab answers a withdrawal of an
 * approval the user hasn’t given with 404 Not Found, so the approval state is checked first.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @see https://docs.gitlab.com/api/merge_request_approvals/
 */
export const withdrawApproval = forgettingReviews(async (pullRequest) => {
  const path = getMergeRequestPath(pullRequest.number);

  if ((await fetchApprovalState(path)).hasApproved) {
    await fetchAPI(`${path}/unapprove`, { method: 'POST' });
  }
});

/**
 * Submit a review that doesn’t approve the merge request. The note is what counts. Draft notes are
 * not used, as publishing them would publish the user’s unrelated pending ones too.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @param {{ verdict: 'changes_requested' | 'commented', body: string }} review Review.
 * @see https://docs.gitlab.com/api/graphql/reference/#mutationmergerequestrequestchanges
 */
export const submitReview = async (pullRequest, { verdict, body }) => {
  const requestsChanges = verdict === 'changes_requested';

  if (requestsChanges) {
    await withdrawApproval(pullRequest);
  }

  await addReviewComment(pullRequest, body);

  if (requestsChanges) {
    try {
      await fetchGraphQL(REQUEST_CHANGES_MUTATION, { iid: String(pullRequest.number) });
    } catch {
      // Only shows the state on GitLab as well: it takes GitLab 18.9 or later and a user who is
      // already a reviewer, who isn’t added for this, as that could displace another one
    }
  }
};

/**
 * Reply to a discussion.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @param {string} threadId Discussion ID.
 * @param {string} body Text.
 * @see https://docs.gitlab.com/api/discussions/#add-note-to-existing-merge-request-thread
 */
export const replyToThread = forgettingReviews(async (pullRequest, threadId, body) => {
  await fetchAPI(
    `${getMergeRequestPath(pullRequest.number)}/discussions/${encodeURIComponent(threadId)}/notes`,
    { method: 'POST', body: { body: neutralizeQuickActions(body) } },
  );
});

/**
 * Resolve or reopen a discussion.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @param {string} threadId Discussion ID.
 * @param {boolean} resolved Whether it’s resolved.
 * @see https://docs.gitlab.com/api/discussions/#resolve-a-merge-request-thread
 */
export const resolveThread = forgettingReviews(async (pullRequest, threadId, resolved) => {
  await fetchAPI(
    `${getMergeRequestPath(pullRequest.number)}/discussions/${encodeURIComponent(threadId)}`,
    { method: 'PUT', body: { resolved } },
  );
});

/**
 * List the project members who can be asked to review a merge request: the active ones with the
 * Developer role or higher, except its author.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @returns {Promise<ReviewUser[]>} Users.
 * @see https://docs.gitlab.com/api/project_members/#list-all-members-of-a-project-including-inherited-and-invited-members
 */
export const fetchReviewerCandidates = async (pullRequest) => {
  const members = await fetchAllListPages(
    `/projects/${getProjectId()}/members/all?per_page=${MEMBER_PAGE_SIZE}`,
    MEMBER_PAGE_SIZE,
  );

  /** @type {Map<number, ReviewUser>} */
  const users = new Map();

  members.forEach((member) => {
    const { id, username, name, state, access_level: level, avatar_url: avatarURL } = member;

    if (
      state === 'active' &&
      level >= DEVELOPER_ACCESS_LEVEL &&
      username !== pullRequest.author?.login
    ) {
      users.set(id, {
        login: username,
        name: name || username,
        avatarURL: avatarURL || undefined,
        id,
      });
    }
  });

  return [...users.values()];
};

/**
 * Ask a user for a review, or withdraw the request. A GitLab plan without multiple reviewers
 * replaces the reviewer instead of adding one, so that is refused.
 * @param {WorkflowPullRequest} pullRequest Merge request.
 * @param {ReviewUser} user User, with their ID.
 * @param {boolean} requested Whether the review is requested.
 * @throws {Error} When the reviewers couldn’t be changed as asked.
 * @see https://docs.gitlab.com/api/merge_requests/#update-mr
 */
export const setReviewerRequest = forgettingReviews(async (pullRequest, user, requested) => {
  const userId = Number(user.id);
  const result = await fetchGraphQL(FETCH_REVIEWERS_QUERY, { iid: String(pullRequest.number) });
  const mergeRequest = result?.project?.mergeRequest;

  if (!userId || !mergeRequest) {
    throw new Error('The reviewers couldn’t be changed.');
  }

  const currentIds = /** @type {{ id: string }[]} */ (mergeRequest.reviewers.nodes).map(({ id }) =>
    Number(getLocalId(id)),
  );

  if (currentIds.includes(userId) === requested) {
    return;
  }

  if (requested && currentIds.length && !mergeRequest.allowsMultipleReviewers) {
    throw new Error(
      'This merge request can only have one reviewer, and it already has one. ' +
        'Remove that reviewer first.',
    );
  }

  const otherIds = currentIds.filter((id) => id !== userId);
  const nextIds = requested ? [...otherIds, userId] : otherIds;

  const { reviewers = [] } = /** @type {{ reviewers?: { id: number }[] }} */ (
    await fetchAPI(getMergeRequestPath(pullRequest.number), {
      method: 'PUT',
      // `0` removes everyone, while an empty list may be read as no change
      body: { reviewer_ids: nextIds.length ? nextIds : [0] },
    })
  );

  const savedIds = new Set(reviewers.map(({ id }) => id));

  // GitLab silently ignores what it doesn’t allow
  if (savedIds.has(userId) !== requested || otherIds.some((id) => !savedIds.has(id))) {
    throw new Error('GitLab didn’t change the reviewers as requested.');
  }
});
