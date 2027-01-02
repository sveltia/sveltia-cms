import { spawnSync } from 'child_process';
import { createHash } from 'crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

/**
 * @import { Page, Request, Route } from '@playwright/test';
 */

/**
 * @typedef {object} MockCommit
 * @property {string} oid Commit SHA.
 * @property {string} message Commit message.
 * @property {Date} date Commit date.
 * @property {{ name: string, email: string, login?: string, id?: number }} author Commit author.
 * @property {Map<string, string>} tree Blob SHA keyed by file path, as of this commit.
 * @property {Set<string>} paths Paths of the files added, updated or deleted in this commit.
 * @property {string[]} parents SHAs of the parent commits: none for the initial commit, two for a
 * merge commit.
 */

/**
 * @typedef {object} MockUser
 * @property {number} id User ID.
 * @property {string} login User name.
 * @property {string} name Display name.
 * @property {string} email Email address.
 */

/**
 * @typedef {object} MockResponse
 * @property {number} [status] HTTP status, 200 by default.
 * @property {any} [json] Response body: JSON, a string for plain text, or a `Buffer` for a file.
 * @property {Record<string, string>} [headers] Response headers.
 */

/**
 * @typedef {object} MockReview
 * @property {number} id Review ID.
 * @property {string} login User name of the reviewer.
 * @property {'approved' | 'changes_requested' | 'commented' | 'dismissed'} state State.
 * @property {string} [body] Text.
 * @property {string} [commitId] SHA of the commit reviewed.
 * @property {Date} [date] When it was submitted.
 */

/**
 * @typedef {object} MockComment
 * @property {number} id Comment ID.
 * @property {string} login User name of the author.
 * @property {string} body Text.
 * @property {Date} date When it was posted.
 */

/**
 * @typedef {object} MockThread
 * @property {number} id Thread ID.
 * @property {number} reviewId ID of the review holding the comments, on Gitea and Forgejo.
 * @property {string} path File path.
 * @property {number} line Line number.
 * @property {boolean} resolved Whether the thread has been resolved.
 * @property {MockComment[]} comments Comments, the oldest first.
 */

/**
 * The reviews and comments kept on a pull request or merge request.
 * @typedef {object} MockReviewable
 * @property {{ id?: number, login: string, commitId?: string, sha?: string, body?: string,
 * date?: Date }[]} [approvals] Approvals that still stand. Kept apart from the other reviews.
 * @property {MockReview[]} [reviews] Reviews other than standing approvals.
 * @property {MockComment[]} [comments] General comments.
 * @property {MockThread[]} [threads] Threads on lines.
 * @property {string[]} [requestedReviewers] User names asked for a review.
 * @property {string[]} [requestedChanges] User names GitLab shows as having requested changes.
 */

/**
 * Calculate the Git blob SHA of a file, like `git hash-object` does, so the SHAs match what the CMS
 * calculates for the files it saves.
 * @param {Buffer} content File content.
 * @returns {string} SHA-1 hash.
 */
export const getBlobSHA = (content) =>
  createHash('sha1').update(`blob ${content.length}\0`).update(content).digest('hex');

/**
 * Merge the changes two sides have made to a text file since they parted, with `git merge-file`, so
 * what conflicts is what would conflict on the hosting services.
 * @param {{ ours: Buffer, base: Buffer, theirs: Buffer }} versions Versions of the file.
 * @returns {Buffer | undefined} Merged content, or `undefined` if there is a conflict, which a
 * binary file changed on both sides always is.
 * @throws {Error} When Git can’t be run.
 */
const mergeText = (versions) => {
  if (Object.values(versions).some((content) => content.includes(0))) {
    return undefined;
  }

  const dir = mkdtempSync(join(tmpdir(), 'sveltia-cms-merge-'));

  try {
    const paths = /** @type {const} */ (['ours', 'base', 'theirs']).map((name) => {
      const path = join(dir, name);

      writeFileSync(path, versions[name]);

      return path;
    });

    const { status, stdout, stderr, error } = spawnSync('git', ['merge-file', '-p', ...paths]);

    // The status is the number of conflicts, or above 127 on an error
    if (error || status === null || status > 127) {
      throw error ?? new Error(`git merge-file failed: ${stderr}`);
    }

    return status ? undefined : stdout;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

/**
 * A Git repository kept in memory, with its commits, branches and file contents, which a mocked
 * Git hosting service API answers the CMS from. A test can commit to it as someone else with
 * {@link MockGitRepository.commit} to simulate a colleague’s change.
 */
export class MockGitRepository {
  owner = 'sveltia';

  repo = 'e2e-site';

  /**
   * The default branch, which the CMS is configured with.
   */
  branch = 'main';

  /**
   * The signed-in user.
   * @type {MockUser}
   */
  user = { id: 1, login: 'mona', name: 'Mona Lisa', email: 'mona@example.com' };

  /**
   * Access token of the signed-in user. A request carrying another one is refused.
   */
  token = 'e2e-token';

  /**
   * Someone else committing to the repository with {@link commit}.
   * @type {MockUser}
   */
  colleague = { id: 2, login: 'alex', name: 'Alex Kim', email: 'alex@example.com' };

  /**
   * IDs generated with {@link getBuildId}, keyed by commit SHA, source and name.
   * @type {Map<string, number>}
   */
  buildIds = new Map();

  /**
   * Get the ID of a build reported without one. It stays the same for the same source and name on
   * the same commit, so an update of a build keeps its ID.
   * @param {string} sha Commit SHA.
   * @param {string} source Kind of the build, e.g. `deployment`.
   * @param {string} name Name of the build, e.g. its environment.
   * @returns {number} ID.
   */
  getBuildId(sha, source, name) {
    const key = JSON.stringify([sha, source, name]);
    const id = this.buildIds.get(key) ?? this.buildIds.size + 1;

    this.buildIds.set(key, id);

    return id;
  }

  /**
   * File content keyed by blob SHA, for every version of every file.
   * @type {Map<string, Buffer>}
   */
  blobs = new Map();

  /**
   * Every commit on any branch, the oldest first.
   * @type {MockCommit[]}
   */
  commits = [];

  /**
   * Head commit SHA keyed by branch name. A mock can key other branches its own way, e.g. those of
   * a fork on GitHub.
   * @type {Map<string, string>}
   */
  refs = new Map();

  /**
   * The commits the CMS has asked for, whether accepted or not, as it sent them to the API, e.g.
   * the `createCommitOnBranch` inputs on GitHub.
   * @type {Record<string, any>[]}
   */
  received = [];

  /**
   * Function called once when the CMS next commits, before the commit is made, e.g. to commit
   * something else first and make the branch move under the CMS.
   * @type {(() => void) | undefined}
   */
  beforeCommit = undefined;

  /**
   * Requests the mock couldn’t answer. The fixture fails the test if there is any, so a change in
   * what the CMS requests is noticed rather than ending in a timeout.
   * @type {string[]}
   */
  unhandled = [];

  /**
   * The signed-in user’s fork of the repository, once {@link createFork} has made it.
   * @type {{ owner: string, repo: string } | undefined}
   */
  fork = undefined;

  /**
   * Number of reviews submitted so far, which gives each one its ID.
   */
  reviewCount = 0;

  /**
   * Number of comments posted so far, which gives each one its ID.
   */
  commentCount = 0;

  /**
   * Users who can write to the repository, apart from the signed-in user and the colleague. What
   * anyone else says on a pull request isn’t trusted by the CMS.
   * @type {MockUser[]}
   */
  collaborators = [];

  /**
   * Get the users who can write to the repository.
   * @returns {MockUser[]} Users.
   */
  getWriters() {
    return [this.user, this.colleague, ...this.collaborators];
  }

  /**
   * Find a user by name. Someone unknown is made up, as a stranger commenting on a public
   * repository.
   * @param {string} login User name.
   * @returns {MockUser} User.
   */
  findUser(login) {
    return (
      this.getWriters().find((user) => user.login === login) ?? {
        id: 100 + [...login].reduce((sum, char) => sum + char.charCodeAt(0), 0),
        login,
        name: login,
        email: `${login}@example.com`,
      }
    );
  }

  /**
   * Check whether a user can write to the repository.
   * @param {string} login User name.
   * @returns {boolean} Result.
   */
  isWriter(login) {
    return this.getWriters().some((user) => user.login === login);
  }

  /**
   * Add a review to a pull request, as a colleague would on the service. An approval is kept with
   * the standing approvals, and any other review withdraws nothing. A review being given answers
   * the request made to its author.
   * @param {MockReviewable} target Pull request.
   * @param {object} [review] Review.
   * @param {string} [review.login] Reviewer.
   * @param {MockReview['state']} [review.state] State.
   * @param {string} [review.body] Text.
   * @param {string} [review.commitId] SHA of the commit reviewed.
   * @param {Date} [review.date] Date.
   * @returns {number} Review ID.
   */
  addReview(
    target,
    { login = this.colleague.login, state = 'commented', body = '', commitId, date } = {},
  ) {
    this.reviewCount += 1;

    const id = this.reviewCount;
    const item = { id, login, body, commitId, date: date ?? new Date() };

    if (state === 'approved') {
      target.approvals = [...(target.approvals ?? []), item];
    } else {
      target.reviews = [...(target.reviews ?? []), { ...item, state }];
    }

    target.requestedReviewers = target.requestedReviewers?.filter((name) => name !== login);

    return id;
  }

  /**
   * Get every review of a pull request, the standing approvals included, the oldest first.
   * @param {MockReviewable} target Pull request.
   * @returns {MockReview[]} Reviews.
   */
  getReviews(target) {
    return [
      ...(target.approvals ?? []).map(
        (approval) =>
          /** @type {MockReview} */ ({ ...approval, id: approval.id ?? 0, state: 'approved' }),
      ),
      ...(target.reviews ?? []),
    ].sort((a, b) => a.id - b.id);
  }

  /**
   * Make a comment.
   * @param {object} args Arguments.
   * @param {string} [args.login] Author.
   * @param {string} args.body Text.
   * @param {Date} [args.date] Date.
   * @returns {MockComment} Comment.
   */
  createComment({ login = this.colleague.login, body, date }) {
    this.commentCount += 1;

    return { id: this.commentCount, login, body, date: date ?? new Date() };
  }

  /**
   * Add a general comment to a pull request.
   * @param {MockReviewable} target Pull request.
   * @param {{ login?: string, body: string, date?: Date }} comment Comment.
   * @returns {MockComment} Comment added.
   */
  addComment(target, comment) {
    const added = this.createComment(comment);

    target.comments = [...(target.comments ?? []), added];

    return added;
  }

  /**
   * Start a thread on a line of a file.
   * @param {MockReviewable} target Pull request.
   * @param {object} args Arguments.
   * @param {string} [args.login] Author.
   * @param {string} args.path File path.
   * @param {number} [args.line] Line number.
   * @param {string} args.body Text.
   * @param {boolean} [args.resolved] Whether it has been resolved.
   * @returns {MockThread} Thread.
   */
  addThread(target, { login, path, line = 1, body, resolved = false }) {
    const comment = this.createComment({ login, body });
    // Gitea and Forgejo keep the comments on lines in a review, which may have no text of its own
    const reviewId = this.addReview(target, { login: comment.login });
    const thread = { id: comment.id, reviewId, path, line, resolved, comments: [comment] };

    target.threads = [...(target.threads ?? []), thread];

    return thread;
  }

  /**
   * Add a reply to a thread.
   * @param {MockThread} thread Thread.
   * @param {{ login?: string, body: string }} comment Reply.
   */
  addThreadReply(thread, comment) {
    thread.comments.push(this.createComment(comment));
  }

  /**
   * Ask a user for a review, or withdraw the request.
   * @param {MockReviewable} target Pull request.
   * @param {string} login User name.
   * @param {boolean} [requested] Whether to ask, rather than withdraw.
   */
  requestReview(target, login, requested = true) {
    const others = (target.requestedReviewers ?? []).filter((name) => name !== login);

    target.requestedReviewers = requested ? [...others, login] : others;
  }

  /**
   * Create a repository with an empty initial commit on the default branch.
   */
  constructor() {
    this.commit({}, { message: 'Initial commit' });
  }

  /**
   * The latest commit on the default branch.
   * @type {MockCommit}
   */
  get head() {
    return this.getHead(this.branch);
  }

  /**
   * Fork the repository onto the signed-in user’s account, with a copy of the default branch. Like
   * a fork on the hosting service, it shares the commits and blobs of the repository, and only its
   * branches are its own.
   * @param {object} [options] Options.
   * @param {string} [options.repo] Name of the fork, the repository’s own by default. A fork has
   * another name when it was renamed, or when the user already had a repository of that name.
   * @returns {{ owner: string, repo: string }} Fork.
   */
  createFork({ repo = this.repo } = {}) {
    this.fork = { owner: this.user.login, repo };
    this.refs.set(this.forkBranch(this.branch), this.head.oid);

    return this.fork;
  }

  /**
   * Get the key of a branch in the fork, for {@link refs}, {@link commit}, {@link readFile} and
   * the head of a pull request.
   * @param {string} branch Branch name.
   * @returns {string} Key, e.g. `mona:main`.
   */
  forkBranch(branch) {
    return `${this.forkOwner}:${branch}`;
  }

  /**
   * Commit a post to a branch in the colleague’s fork, the way the CMS does for an Open Authoring
   * contributor: on a `cms/{owner}/{repo}/posts/{slug}` branch. It’s what a maintainer reviews once
   * the contributor opens a request for it, which each service’s mock does with a method of its
   * own.
   * @param {object} args Arguments.
   * @param {string} args.slug Entry slug.
   * @param {Record<string, string | null>} args.files Files to commit to the branch.
   * @returns {{ headBranch: string, branchKey: string, title: string }} Branch name in the fork,
   * its key in {@link refs}, e.g. `alex:cms/alex/e2e-site/posts/{slug}`, and the title the request
   * is opened with.
   */
  commitContributorPost({ slug, files }) {
    const { login } = this.colleague;
    const headBranch = `cms/${login}/${this.repo}/posts/${slug}`;
    const branchKey = `${login}:${headBranch}`;
    const title = `Create Post “${slug}”`;

    this.createBranch(branchKey, this.head.oid);
    this.commit(files, { branch: branchKey, author: this.colleague, message: title });

    return { headBranch, branchKey, title };
  }

  /**
   * The owner of {@link fork}: the signed-in user’s, unless a test has given the fork to someone
   * else, such as a contributor whose pull request a maintainer reviews.
   * @type {string}
   */
  get forkOwner() {
    return this.fork?.owner ?? this.user.login;
  }

  /**
   * Get the branches holding Editorial Workflow entries, in the repository and, with
   * `includeFork`, in the fork.
   * @param {object} [options] Options.
   * @param {boolean} [options.includeFork] Whether to include the fork’s branches.
   * @returns {string[]} Branch keys, as {@link refs} has them.
   */
  getWorkflowBranches({ includeFork = false } = {}) {
    const pattern = includeFork ? /^(\w+:)?cms\// : /^cms\//;

    return [...this.refs.keys()].filter((key) => pattern.test(key));
  }

  /**
   * Get a commit by its SHA.
   * @param {string} oid Commit SHA.
   * @returns {MockCommit | undefined} Commit.
   */
  getCommit(oid) {
    return this.commits.find((commit) => commit.oid === oid);
  }

  /**
   * Get the latest commit on a branch.
   * @param {string} branch Branch name.
   * @returns {MockCommit} Commit.
   * @throws {Error} When the branch doesn’t exist.
   */
  getHead(branch) {
    const oid = this.refs.get(branch);
    const commit = oid ? this.getCommit(oid) : undefined;

    if (!commit) {
      throw new Error(`Branch ${branch} doesn’t exist`);
    }

    return commit;
  }

  /**
   * Add a commit to the repository, without moving any branch.
   * @param {object} args Arguments.
   * @param {Map<string, string>} args.tree File tree.
   * @param {Iterable<string>} args.paths Paths changed by the commit.
   * @param {string} args.message Commit message.
   * @param {MockUser} args.author Author.
   * @param {string[]} args.parents Parent commit SHAs.
   * @returns {MockCommit} New commit.
   */
  addCommit({ tree, paths, message, author, parents }) {
    const latest = this.commits.at(-1);

    /** @type {MockCommit} */
    const commit = {
      oid: createHash('sha1').update(`commit ${this.commits.length} ${message}`).digest('hex'),
      message,
      // At least a second apart, so their order is clear from the dates
      date: new Date(Math.max(Date.now(), (latest?.date.getTime() ?? 0) + 1000)),
      author,
      tree,
      paths: new Set(paths),
      parents,
    };

    this.commits.push(commit);

    return commit;
  }

  /**
   * Commit files to a branch.
   * @param {Record<string, string | Buffer | null>} files File content keyed by path; `null`
   * deletes the file.
   * @param {object} [options] Options.
   * @param {string} [options.message] Commit message.
   * @param {MockUser} [options.author] Author, the colleague by default.
   * @param {string} [options.branch] Branch key in {@link refs}, the default branch by default. It
   * has to exist, except for the initial commit.
   * @returns {MockCommit} New commit.
   * @throws {Error} When the branch doesn’t exist.
   */
  commit(files, { message = 'Update files', author = this.colleague, branch = this.branch } = {}) {
    const parent = this.refs.has(branch) ? this.getHead(branch) : undefined;

    if (!parent && this.commits.length) {
      throw new Error(`Branch ${branch} doesn’t exist`);
    }

    const tree = new Map(parent?.tree);

    Object.entries(files).forEach(([path, content]) => {
      if (content === null) {
        tree.delete(path);
      } else {
        const buffer = Buffer.from(content);
        const sha = getBlobSHA(buffer);

        this.blobs.set(sha, buffer);
        tree.set(path, sha);
      }
    });

    const commit = this.addCommit({
      tree,
      paths: Object.keys(files),
      message,
      author,
      parents: parent ? [parent.oid] : [],
    });

    this.refs.set(branch, commit.oid);

    return commit;
  }

  /**
   * Get a tree SHA for a directory of a file tree. Like Git’s, it’s made from the files in the
   * directory, so it stays the same across commits that leave the directory alone. The path is
   * included, or a directory holding nothing but another one would share its SHA.
   * @param {Map<string, string>} tree File tree.
   * @param {string} dir Directory path, without a trailing slash.
   * @returns {string | undefined} SHA, or `undefined` if the tree has no file in the directory.
   */
  static getDirSHA(tree, dir) {
    const prefix = `${dir}/`;
    const files = [...tree].filter(([path]) => path.startsWith(prefix)).sort();

    return files.length
      ? createHash('sha1')
          .update(`tree ${JSON.stringify([dir, files])}`)
          .digest('hex')
      : undefined;
  }

  /**
   * Get the content of a file on a branch.
   * @param {string} path File path.
   * @param {string} [branch] Branch key in {@link refs}, the default branch by default.
   * @returns {string | undefined} File content, or `undefined` if the file or the branch doesn’t
   * exist.
   */
  readFile(path, branch = this.branch) {
    if (!this.refs.has(branch)) {
      return undefined;
    }

    const sha = this.getHead(branch).tree.get(path);

    return sha ? this.blobs.get(sha)?.toString() : undefined;
  }

  /**
   * Get a commit and all of its ancestors, the latest first.
   * @param {string} oid Commit SHA.
   * @returns {MockCommit[]} Commits.
   */
  getAncestors(oid) {
    /** @type {Set<string>} */
    const seen = new Set();
    const queue = [oid];

    while (queue.length) {
      const current = /** @type {string} */ (queue.shift());

      if (!seen.has(current)) {
        seen.add(current);
        queue.push(...(this.getCommit(current)?.parents ?? []));
      }
    }

    return this.commits.filter((commit) => seen.has(commit.oid)).reverse();
  }

  /**
   * Find the merge base of two commits: their latest common ancestor.
   * @param {string} a Commit SHA.
   * @param {string} b Commit SHA.
   * @returns {MockCommit} Merge base. Every commit descends from the initial commit, so there’s
   * always one.
   */
  getMergeBase(a, b) {
    const ancestorsOfB = new Set(this.getAncestors(b).map(({ oid }) => oid));

    return /** @type {MockCommit} */ (
      this.getAncestors(a).find(({ oid }) => ancestorsOfB.has(oid))
    );
  }

  /**
   * Compare two file trees.
   * @param {Map<string, string>} before Tree before.
   * @param {Map<string, string>} after Tree after.
   * @returns {{ path: string, changeType: 'ADDED' | 'MODIFIED' | 'DELETED' }[]} Changed files.
   */
  static diffTrees(before, after) {
    return [...new Set([...before.keys(), ...after.keys()])]
      .filter((path) => before.get(path) !== after.get(path))
      .sort()
      .map((path) => ({
        path,

        changeType: !before.has(path) ? 'ADDED' : !after.has(path) ? 'DELETED' : 'MODIFIED',
      }));
  }

  /**
   * Get the commits on a branch that changed a file, the latest first. Merge commits are left out,
   * like the hosting services do in the history of a file.
   * @param {string} path File path.
   * @param {string} [branch] Branch key in {@link refs}, the default branch by default.
   * @returns {MockCommit[]} Commits.
   */
  getFileCommits(path, branch = this.branch) {
    return this.getAncestors(this.getHead(branch).oid).filter(
      ({ paths, parents }) => paths.has(path) && parents.length < 2,
    );
  }

  /**
   * Create a branch pointing at a commit.
   * @param {string} branch Branch name.
   * @param {string} oid Commit SHA.
   * @returns {boolean} Whether the branch was created: it isn’t if it already exists.
   */
  createBranch(branch, oid) {
    if (this.refs.has(branch)) {
      return false;
    }

    this.refs.set(branch, oid);

    return true;
  }

  /**
   * Merge the file trees of two commits, like Git’s three-way merge. A file changed differently on
   * both sides is merged line by line; it’s a conflict if the changes overlap, if one side has
   * deleted it, or if both sides have added it.
   * @param {string} headOid SHA of the commit to merge.
   * @param {string} baseOid SHA of the commit to merge into.
   * @returns {{ tree: Map<string, string>, paths: string[] } | undefined} Merged tree and the paths
   * changed on the base side, or `undefined` if there is a conflict.
   */
  mergeTrees(headOid, baseOid) {
    const headTree = /** @type {MockCommit} */ (this.getCommit(headOid)).tree;
    const baseTree = /** @type {MockCommit} */ (this.getCommit(baseOid)).tree;
    const mergeBaseTree = this.getMergeBase(headOid, baseOid).tree;
    const tree = new Map(baseTree);
    /** @type {string[]} */
    const paths = [];

    const conflict = MockGitRepository.diffTrees(mergeBaseTree, headTree).some(({ path }) => {
      const [base, ours, theirs] = [mergeBaseTree, baseTree, headTree].map((t) => t.get(path));
      let merged = theirs;

      // Changed on both sides
      if (ours !== base) {
        if (ours === theirs) {
          return false;
        }

        if (!base || !ours || !theirs) {
          return true;
        }

        const content = mergeText({
          ours: /** @type {Buffer} */ (this.blobs.get(ours)),
          base: /** @type {Buffer} */ (this.blobs.get(base)),
          theirs: /** @type {Buffer} */ (this.blobs.get(theirs)),
        });

        if (!content) {
          return true;
        }

        merged = getBlobSHA(content);
        this.blobs.set(merged, content);
      }

      if (merged === undefined) {
        tree.delete(path);
      } else {
        tree.set(path, merged);
      }

      paths.push(path);

      return false;
    });

    return conflict ? undefined : { tree, paths };
  }

  /**
   * Merge a branch into another one, and move the other branch to the merge commit. See
   * {@link mergeTrees} for what is a conflict, which the hosting services refuse to merge.
   * @param {object} args Arguments.
   * @param {string} args.head Branch to merge.
   * @param {string} args.base Branch to merge into.
   * @param {'merge' | 'squash'} [args.method] Merge method: a merge commit with both heads as
   * parents, or a single commit on the base branch.
   * @param {string} args.message Commit message.
   * @param {MockUser} [args.author] Who merges it, the colleague by default.
   * @returns {MockCommit | undefined} Merge commit, or `undefined` if there is a conflict.
   */
  mergeBranch({ head: headBranch, base, method = 'merge', message, author = this.colleague }) {
    const head = this.getHead(headBranch);
    const baseHead = this.getHead(base);
    const merge = this.mergeTrees(head.oid, baseHead.oid);

    if (!merge) {
      return undefined;
    }

    const { tree, paths } = merge;

    const commit = this.addCommit({
      tree,
      paths,
      message,
      author,
      parents: method === 'squash' ? [baseHead.oid] : [baseHead.oid, head.oid],
    });

    this.refs.set(base, commit.oid);

    return commit;
  }

  /**
   * Store a session for the user, so the CMS signs in on its own when the page is opened.
   * @param {Page} page Page.
   * @param {string} backendName Name of the backend the session is for, e.g. `github`.
   */
  async storeSession(page, backendName) {
    const { id, login, name, email } = this.user;

    await page.addInitScript(
      (user) => {
        localStorage.setItem('sveltia-cms.user', JSON.stringify(user));
      },
      { backendName, id, login, name, email, token: this.token },
    );
  }

  /**
   * Check whether a request carries the user’s access token, in an `Authorization` header like
   * `token …` or `Bearer …`.
   * @param {Request} request Request.
   * @returns {boolean} Result.
   */
  isAuthorized(request) {
    return request.headers().authorization?.split(' ').at(-1) === this.token;
  }

  /**
   * Answer a request with the response a handler gives, unless it doesn’t carry the user’s access
   * token, which is refused with 401 Unauthorized. A request the handler can’t answer, or
   * throws on, e.g. for a branch that doesn’t exist, is listed in {@link unhandled} and answered
   * with the fallback, so the test fails naming the request instead of leaving it pending until the
   * test times out.
   * @param {Route} route Route.
   * @param {string} label Name of the request for {@link unhandled}, e.g. `GET /user`.
   * @param {() => MockResponse | undefined} handle Function returning the response, or
   * `undefined` if the request isn’t mocked.
   * @param {MockResponse} fallback Response to a request the handler can’t answer.
   */
  async answer(route, label, handle, fallback) {
    /** @type {MockResponse | undefined} */
    let response;

    if (!this.isAuthorized(route.request())) {
      await MockGitRepository.respond(route, { status: 401, json: { message: 'Bad credentials' } });

      return;
    }

    try {
      response = handle();
    } catch (/** @type {any} */ ex) {
      this.unhandled.push(`${label}: ${ex.message}`);
      await MockGitRepository.respond(route, { ...fallback, status: 500 });

      return;
    }

    if (!response) {
      this.unhandled.push(label);
    }

    await MockGitRepository.respond(route, response ?? fallback);
  }

  /**
   * Answer a request with a mocked response: JSON, plain text, or the bytes of a file.
   * @param {Route} route Route.
   * @param {MockResponse} response Response.
   */
  static async respond(route, { status = 200, json, headers }) {
    if (status === 204) {
      await route.fulfill({ status });
    } else if (json instanceof Buffer) {
      await route.fulfill({ status, contentType: 'application/octet-stream', body: json });
    } else if (typeof json === 'string') {
      await route.fulfill({ status, contentType: 'text/plain', body: json });
    } else {
      await route.fulfill({
        status,
        json,
        // Like the hosting services, let the page read the headers across origins
        headers: headers && {
          ...headers,
          'access-control-expose-headers': Object.keys(headers).join(', '),
        },
      });
    }
  }
}
