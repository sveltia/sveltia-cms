import { fetchAPI } from '$lib/services/backends/git/shared/api';
import { cmsConfig } from '$lib/services/config';
import { getRegex } from '$lib/services/utils/regex';

/**
 * @import { DeployState, DeployStatus, DeployTarget } from '$lib/types/private';
 * @import { GitBackend } from '$lib/types/public';
 */

/**
 * A deployment candidate normalized from a commit status or a deployment reported by a CI/CD
 * provider connected to the Git backend. The two sources have different shapes, so each backend
 * converts them to this before handing the list to {@link pickDeployment}.
 * @typedef {object} DeployCandidate
 * @property {string} name Commit status context, check run name or deployment environment name.
 * @property {string | null} [url] URL reported alongside the candidate, if any. A provider may give
 * `null` or an empty string for none.
 * @property {string | null} [buildURL] URL of the build page, if it’s known to be one or likely is.
 * It’s never offered as it is, but the `preview_url_formatter` backend option may match it.
 * @property {DeployState} state Normalized state.
 * @property {string | null} [description] Message the provider attached to the candidate, used to
 * spot a build that was canceled without failing.
 * @property {'deployment' | 'status' | 'check'} source Where the candidate came from, which decides
 * how much its URL can be trusted.
 * @property {string} [id] ID unique to the run that reported the candidate, prefixed with the
 * source, e.g. `check:…`. It’s omitted when the service gives none.
 * @property {boolean} [waiting] Whether a `pending` candidate isn’t running, but waits for somebody
 * to start or approve it, which may never happen.
 */

/**
 * A candidate {@link resolveCandidate} has judged, whose `url` is one worth opening, if any.
 * @typedef {DeployCandidate & { url: string | undefined, recognized: boolean }} ResolvedCandidate
 * `recognized` is whether the candidate counts as a deployment rather than some other job.
 */

/**
 * Names of commit status contexts and deployment environments that typically carry a site URL. It’s
 * used only as a hint when the `preview_context` backend option is not configured; a candidate that
 * doesn’t match is still usable, it just ranks lower. For a check run it does more — see
 * {@link pickDeployment} — so a provider missing from this list is invisible there, which is why
 * `workers` is here for Cloudflare’s “Workers Builds: <name>” runs. A generic `build` is left out
 * deliberately: it’s the name of half the CI jobs in existence, and letting those through would
 * have an unrelated test suite reporting on whether the site is live.
 */
const PREVIEW_NAME_REGEX =
  /netlify|vercel|cloudflare|workers|deploy|preview|pages|render|surge|amplify|firebase/i;

/** Names that suggest a production environment rather than a per-branch preview. */
const PRODUCTION_NAME_REGEX = /prod/i;
/**
 * Descriptions that mean the build never produced a preview. A provider can report such a build as
 * successful — a monorepo site untouched by the commit reports “Deploy preview canceled.” with a
 * success state — and its URL points at the build log rather than a page.
 * @see https://github.com/decaporg/decap-cms/issues/5107
 */
const NO_BUILD_DESCRIPTION_REGEX = /canceled|cancelled|skipped|no (?:changes|build)/i;
/**
 * How far a candidate’s URL can be trusted, highest first. A deployment’s environment URL is a
 * first-class field. A commit status target URL is usually the site, but sometimes a build log. A
 * check run’s details URL is normally a build log, and only some providers — AWS Amplify among them
 * — use it for the preview, so a check run’s URL is used only when its name says it’s a preview, or
 * the `preview_url_formatter` backend option matches it.
 */
const SOURCE_RANK = { deployment: 2, status: 1, check: 0 };

/**
 * Get the `preview_context` backend option, which narrows the deploy preview lookup to one commit
 * status context or deployment environment.
 * @returns {string} Configured context, or an empty string if the option is unset.
 */
export const getPreviewContext = () => {
  const { backend } = cmsConfig.current ?? {};

  return /** @type {GitBackend} */ (backend ?? {}).preview_context ?? '';
};

/**
 * Validate a URL reported by a CI/CD provider and strip any trailing slash, so it can be joined
 * with a `preview_path` value. The path, if any, is kept: GitLab Pages review apps and some
 * Cloudflare setups serve a preview under a path prefix rather than at the origin.
 * @param {string | undefined | null} url Raw URL.
 * @returns {string | undefined} Normalized URL, or `undefined` if it’s unusable.
 */
export const normalizeURL = (url) => {
  if (!url) {
    return undefined;
  }

  let parsed;

  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }

  // Refuse an insecure URL, which the browser would block anyway when the CMS is served over HTTPS
  if (parsed.protocol !== 'https:') {
    return undefined;
  }

  return parsed.href.replace(/\/$/, '');
};

/**
 * Get a function that rewrites a reported URL with the `preview_url_formatter` backend option, for
 * a provider that reports the URL of its build page rather than of the deployed site. An option
 * that’s unset or unusable, which the config parser or the JSON schema reports, matches nothing.
 * @returns {(url: string | null | undefined) => string | undefined} Function returning the
 * rewritten URL, or `undefined` if the URL doesn’t match.
 */
const getURLFormatter = () => {
  const { backend } = cmsConfig.current ?? {};

  const { pattern, replacement } =
    /** @type {GitBackend} */ (backend ?? {}).preview_url_formatter ?? {};

  // `getRegex()` drops the `g` and `y` flags, so `test()` keeps no state between candidates
  const regex = typeof replacement === 'string' ? getRegex(pattern) : undefined;

  return (url) =>
    url && regex?.test(url) ? url.replace(regex, /** @type {string} */ (replacement)) : undefined;
};

/**
 * Find a site URL in a check run’s output summary. A provider that points its check at a build page
 * can still publish the deploy address there — Cloudflare Pages writes a table of preview URLs into
 * the summary while the check itself links to the Cloudflare dashboard. Any URL sharing a host with
 * the check’s own link is one of those dashboard links, so it’s passed over.
 * @param {string} [summary] Output summary, which is Markdown, HTML, or a mixture of the two.
 * @param {string} [detailsURL] The check run’s own URL.
 * @returns {string | undefined} First URL leading somewhere other than the provider’s dashboard.
 */
export const findURLInSummary = (summary, detailsURL) => {
  if (!summary) {
    return undefined;
  }

  let dashboardHost = '';

  try {
    dashboardHost = new URL(detailsURL ?? '').host;
  } catch {
    // The check may have no URL of its own, in which case there’s nothing to pass over
  }

  return (summary.match(/https:\/\/[^\s"'<>)\]]+/g) ?? [])
    .map((match) => normalizeURL(match))
    .find((url) => !!url && new URL(url).host !== dashboardHost);
};

/**
 * Whether a URL names a page on the Git service rather than a deployed site. A CI job that reports
 * through a commit status commonly links to its own log, and on GitLab every job does — `test`,
 * `lint` and the rest all post a status whose target URL is a job page on the GitLab instance.
 * @param {string | null | undefined} url Candidate URL.
 * @param {string} [selfURL] The repository’s own web URL, which shares a host with those pages.
 * @returns {boolean} Result, `false` when either URL can’t be parsed.
 */
const isGitServiceURL = (url, selfURL) => {
  try {
    return (
      new URL(/** @type {string} */ (url)).host === new URL(/** @type {string} */ (selfURL)).host
    );
  } catch {
    return false;
  }
};

/**
 * Work out whether a candidate counts as a deployment, and the URL of the site it leads to.
 *
 * A deployment always is one, while a commit status or a check run that doesn’t name itself a
 * preview is likely some other job on the same push — a test suite, a linter — which says nothing
 * about whether the site is live. GitLab posts a commit status for every CI job, and a GitHub
 * Actions or CircleCI job posts one too. Such a candidate isn’t thrown away, because a provider the
 * name list has never heard of would otherwise report nothing and let a failed build pass
 * unnoticed; it’s just outranked by anything that does claim to be a deployment, so a finished test
 * suite can’t stand in for a deploy preview that’s still building. A configured `preview_context`
 * has already narrowed the field by name, so whatever survived that is taken at its word, and so is
 * a candidate whose URL `preview_url_formatter` maps to the site, even before it’s done.
 *
 * A URL is worth something only once the provider says the build is done. Before that there’s
 * nothing behind it, and a provider with no address to give out yet may offer its own dashboard in
 * the meantime — Cloudflare Pages does, replacing it with the real one on success. A finished build
 * can still name a page on the Git service or the provider instead of a site, which
 * `preview_url_formatter` may be able to turn into the site’s. A commit status target URL usually
 * leads to the site, even for a provider missing from the name list, whereas a check run’s details
 * URL is normally a build log unless the run claims to be a deployment. Without a usable URL, the
 * state is kept and only the URL is dropped, which the caller pairs with the site’s own address.
 * @param {DeployCandidate} candidate Candidate to judge.
 * @param {object} args Arguments.
 * @param {string} args.previewContext Configured context, empty when unset.
 * @param {ReturnType<typeof getURLFormatter>} args.formatURL Function rewriting a reported URL.
 * @param {string} [args.selfURL] The repository’s own web URL. See {@link pickDeployment}.
 * @returns {ResolvedCandidate} Judged candidate.
 */
const resolveCandidate = (candidate, { previewContext, formatURL, selfURL }) => {
  const { name, state, source } = candidate;
  const formatted = formatURL(candidate.url) ?? formatURL(candidate.buildURL);
  const url = formatted ?? candidate.url;

  const recognized =
    !!previewContext ||
    formatted !== undefined ||
    source === 'deployment' ||
    PREVIEW_NAME_REGEX.test(name);

  const usable =
    state === 'ready' && (source !== 'check' || recognized) && !isGitServiceURL(url, selfURL);

  return { ...candidate, recognized, url: usable ? normalizeURL(url) : undefined };
};

/**
 * Rank a candidate so the best one can be picked with a single sort. A higher number wins.
 * @param {ResolvedCandidate} candidate Candidate to score.
 * @param {'production' | 'preview'} kind Kind of deployment expected.
 * @returns {number} Score.
 */
const getScore = ({ name, url, state, source, recognized }, kind) => {
  const isProductionName = PRODUCTION_NAME_REGEX.test(name);

  return (
    // Enough to sink it below every real candidate, including one that has yet to report a URL:
    // a green test suite must not stand in for a deployment that’s still building
    (recognized ? 0 : -64) +
    // A candidate with somewhere to go is worth more than one that only reports a state
    (url ? 32 : 0) +
    // A finished build with a page to open is the most useful thing to report, so it outranks a
    // more trustworthy source that hasn’t produced a URL yet
    (state === 'ready' ? 16 : 0) +
    SOURCE_RANK[source] * 4 +
    // An environment named after what’s being looked up beats the weaker name hint below, so a
    // `production` environment isn’t passed over for a `preview` one on the production branch
    ((kind === 'production') === isProductionName ? 2 : 0) +
    (PREVIEW_NAME_REGEX.test(name) ? 1 : 0)
  );
};

/**
 * Work out what the other deployments of a production commit say about the site, which the picked
 * one alone can’t tell: it may be to another environment, or be done while others aren’t.
 * @param {ResolvedCandidate} best Candidate picked for the commit.
 * @param {ResolvedCandidate[]} candidates All the usable candidates, oldest first.
 * @returns {Pick<DeployStatus, 'othersPending' | 'productionFailed' | 'productionWaiting'>} Flags
 * that apply. The others are omitted.
 */
const getProductionFlags = (best, candidates) => {
  // A deployment run again on the same commit is listed next to its earlier runs, which no longer
  // say anything about the site, so only the last one of each name counts
  const latest = [
    ...new Map(
      candidates
        .filter(({ recognized }) => recognized)
        .map((candidate) => [`${candidate.source}:${candidate.name}`, candidate]),
    ).values(),
  ];

  // A finished deployment to another environment outranks the production one for the sake of its
  // URL, but the site itself hasn’t been updated if that one failed or is held
  const production = PRODUCTION_NAME_REGEX.test(best.name)
    ? []
    : latest.filter(({ name }) => PRODUCTION_NAME_REGEX.test(name));

  // The site isn’t up to date until every deployment of the commit is done, other than one that
  // waits for somebody to start or approve it
  const othersPending =
    (best.state !== 'pending' || !!best.waiting) &&
    latest.some(({ state, waiting }) => state === 'pending' && !waiting);

  const productionFailed =
    best.state === 'ready' && production.some(({ state }) => state === 'error');

  const productionWaiting = !!best.waiting || production.some(({ waiting }) => waiting);

  return {
    ...(othersPending ? { othersPending } : {}),
    ...(productionFailed ? { productionFailed } : {}),
    ...(productionWaiting ? { productionWaiting } : {}),
  };
};

/**
 * Pick the deployment that best represents the site build for a commit. A `pending` result may have
 * no URL, because a provider doesn’t always assign one before the build starts; the UI shows that
 * as a disabled control rather than a link.
 * @param {DeployCandidate[]} candidates Candidates, oldest first.
 * @param {object} args Arguments.
 * @param {'production' | 'preview'} args.kind Kind of deployment expected for the commit.
 * @param {string} [args.selfURL] The repository’s own web URL, used to spot a URL that leads back
 * to the Git service instead of to the site.
 * @returns {DeployStatus} Selected deployment.
 */
export const pickDeployment = (candidates, { kind, selfURL }) => {
  const previewContext = getPreviewContext();
  const formatURL = getURLFormatter();
  let remaining = candidates;

  if (previewContext) {
    const needle = previewContext.toLowerCase();
    // Decap CMS matches the context exactly, so an exact match wins to stay compatible with an
    // existing configuration. A partial value falls back to a substring match rather than silently
    // matching nothing, which is the more useful reading of a half-remembered context name
    const exact = remaining.filter(({ name }) => name.toLowerCase() === needle);

    remaining = exact.length
      ? exact
      : remaining.filter(({ name }) => name.toLowerCase().includes(needle));
  }

  const resolved = remaining
    // A build that was canceled or skipped has no page behind it, whatever state it reports
    .filter(({ description }) => !description || !NO_BUILD_DESCRIPTION_REGEX.test(description))
    .map((candidate) => resolveCandidate(candidate, { previewContext, formatURL, selfURL }));

  if (!resolved.length) {
    // Configuring `preview_context` is an explicit narrowing, so an unmatched value doesn’t fall
    // back to the other candidates. That matches Decap CMS, which has no fallback either
    return { state: 'unknown', checkedTime: Date.now() };
  }

  // The backends supply candidates oldest first, so a later one wins a tie
  const [best] = resolved
    .map((candidate, index) => ({
      candidate,
      index,
      score: getScore(candidate, kind),
    }))
    .sort((a, b) => b.score - a.score || b.index - a.index)
    .map(({ candidate }) => candidate);

  return {
    state: best.state,
    url: best.url,
    context: best.name,
    recognized: best.recognized,
    ...(kind === 'production' ? getProductionFlags(best, resolved) : {}),
    checkedTime: Date.now(),
  };
};

/**
 * Add a deploy candidate to the list for each item whose state maps to a normalized one. A null URL
 * or description needs no coercion: {@link pickDeployment} validates the URL and only tests a
 * description that is present. An item’s `id` is kept on the candidate, prefixed with its source.
 * @param {DeployCandidate[]} list Candidate list for the commit.
 * @param {Record<string, any>[] | null | undefined} items Statuses, deployments or check runs.
 * @param {(item: Record<string, any>) => DeployState | undefined} getState Function to get the
 * normalized state of an item, `undefined` to skip it.
 * @param {(item: Record<string, any>) => Omit<DeployCandidate, 'state' | 'id'>} toCandidate
 * Function to convert an item to a candidate.
 */
export const addCandidates = (list, items, getState, toCandidate) => {
  items?.forEach((item) => {
    const state = getState(item);

    if (state) {
      const candidate = toCandidate(item);
      const id = item.id ? `${candidate.source}:${item.id}` : undefined;

      list.push({ ...candidate, state, ...(id ? { id } : {}) });
    }
  });
};

/**
 * Run a collector, reporting a failure without failing the batch, so one source or commit whose
 * info can’t be read — a commit whose statuses are gone after a force push, say — doesn’t take the
 * others down with it.
 * @param {() => Promise<void>} task Task to run.
 */
export const collectSafely = async (task) => {
  try {
    await task();
  } catch (ex) {
    // eslint-disable-next-line no-console
    console.warn('Failed to fetch the deployment info.', ex);
  }
};

/**
 * Fetch the deployment status and URL for the given commits with a backend’s own collector, then
 * pick the best candidate for each commit.
 * @param {DeployTarget[]} targets Commits to look up.
 * @param {object} args Arguments.
 * @param {(shas: string[], candidateMap: Record<string, DeployCandidate[]>) => Promise<void>
 * } args.collect Function that adds the candidates found for the given commits to the map, which
 * has an empty list for each commit.
 * @param {string} [args.selfURL] The repository’s own web URL. See {@link pickDeployment}.
 * @returns {Promise<Record<string, DeployStatus>>} Deployments keyed by commit SHA.
 */
export const resolveDeployments = async (targets, { collect, selfURL }) => {
  // A pull request created in an older session may have no head commit recorded yet
  const validTargets = targets.filter(({ sha }) => !!sha);
  // Two pull requests can share a head commit, so look each one up only once
  const shas = [...new Set(validTargets.map(({ sha }) => sha))];

  if (!shas.length) {
    return {};
  }

  /** @type {Record<string, DeployCandidate[]>} */
  const candidateMap = Object.fromEntries(shas.map((sha) => [sha, []]));

  await collect(shas, candidateMap);

  return Object.fromEntries(
    validTargets.map(({ sha, kind, ignoredIds = [] }) => {
      const candidates = candidateMap[sha];
      const ignored = new Set(ignoredIds);

      // Kept for a later request to deploy the commit again, so the runs finished by then can be
      // told apart from the new one
      const finishedIds =
        kind === 'production'
          ? candidates.flatMap(({ id, state }) => (id && state !== 'pending' ? [id] : []))
          : [];

      // A provider can deploy again under the same ID, by adding a status to a deployment or
      // restarting a check run, so only a finished candidate is ignored
      const restartedIds = candidates.flatMap(({ id, state }) =>
        id && state === 'pending' && ignored.has(id) ? [id] : [],
      );

      const status = pickDeployment(
        candidates.filter(({ id, state }) => !id || state === 'pending' || !ignored.has(id)),
        { kind, selfURL },
      );

      return [
        sha,
        {
          ...status,
          ...(finishedIds.length ? { finishedIds } : {}),
          ...(restartedIds.length ? { restartedIds } : {}),
        },
      ];
    }),
  );
};

/**
 * Fetch the head commit of the configured branch through a REST API that describes a branch with
 * its `commit.id`, as Gitea/Forgejo and GitLab do. That commit is the one the production site is
 * built from.
 * @param {string | undefined} branch Branch name. `undefined` while the default branch hasn’t been
 * detected yet.
 * @param {(branch: string) => string} getPath Function returning the API path of the branch.
 * @returns {Promise<string | undefined>} Commit SHA, or `undefined` if it couldn’t be resolved.
 */
export const fetchRestBranchHeadSHA = async (branch, getPath) => {
  if (!branch) {
    return undefined;
  }

  const result = /** @type {Record<string, any>} */ (await fetchAPI(getPath(branch)));

  return result?.commit?.id ?? undefined;
};
