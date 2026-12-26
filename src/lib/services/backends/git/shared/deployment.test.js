import { beforeEach, describe, expect, test, vi } from 'vitest';

import {
  addCandidates,
  collectSafely,
  findURLInSummary,
  getPreviewContext,
  normalizeURL,
  pickDeployment,
  resolveDeployments,
} from '$lib/services/backends/git/shared/deployment';
import { cmsConfig } from '$lib/services/config';

/**
 * @import { DeployCandidate } from '$lib/services/backends/git/shared/deployment';
 */

vi.mock('$lib/services/config', () => ({ cmsConfig: { current: undefined } }));

/**
 * Create a candidate with sensible defaults.
 * @param {Partial<DeployCandidate>} [overrides] Properties to override.
 * @returns {DeployCandidate} Candidate.
 */
const createCandidate = (overrides = {}) => ({
  name: 'ci/build',
  url: 'https://example.com',
  state: 'ready',
  source: 'status',
  ...overrides,
});

describe('Git deployment selection', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    cmsConfig.current = /** @type {any} */ ({ backend: { name: 'github' } });
  });

  describe('getPreviewContext', () => {
    test('returns the configured context', () => {
      cmsConfig.current = /** @type {any} */ ({
        backend: { name: 'github', preview_context: 'netlify/site/deploy-preview' },
      });

      expect(getPreviewContext()).toBe('netlify/site/deploy-preview');
    });

    test('returns an empty string when the option is unset', () => {
      expect(getPreviewContext()).toBe('');
    });

    test('returns an empty string without a backend', () => {
      cmsConfig.current = /** @type {any} */ ({});
      expect(getPreviewContext()).toBe('');
    });

    test('returns an empty string without a config', () => {
      cmsConfig.current = undefined;
      expect(getPreviewContext()).toBe('');
    });
  });

  describe('normalizeURL', () => {
    /** @type {[any, string | undefined][]} */
    const cases = [
      ['https://example.com', 'https://example.com'],
      ['https://example.com/', 'https://example.com'],
      ['https://example.com/preview/', 'https://example.com/preview'],
      ['https://example.com/preview', 'https://example.com/preview'],
      // An insecure URL would be blocked by the browser anyway
      ['http://example.com', undefined],
      ['not a url', undefined],
      ['', undefined],
      [undefined, undefined],
      [null, undefined],
    ];

    test.each(cases)('normalizes %o to %o', (input, expected) => {
      expect(normalizeURL(input)).toBe(expected);
    });
  });

  describe('findURLInSummary', () => {
    // The structure of a real Cloudflare Pages check run summary, with the site, account and
    // deployment identifiers replaced. The dashboard link at the end is the one that has to be
    // passed over
    const summary = [
      '<table><tr><td><strong>Latest commit:</strong> </td><td>\n<code>abc123</code>\n</td></tr>\n',
      '<tr><td><strong>Status:</strong></td><td>&nbsp;✅&nbsp; Deploy successful!</td></tr>\n',
      "<tr><td><strong>Preview URL:</strong></td><td>\n<a href='https://deadbeef.example-site.pages.dev'>",
      'https://deadbeef.example-site.pages.dev</a>\n</td></tr>\n',
      "<tr><td><strong>Branch Preview URL:</strong></td><td>\n<a href='https://cms-posts-hello.example-site.pages.dev'>",
      'https://cms-posts-hello.example-site.pages.dev</a>\n</td></tr>\n</table>\n\n',
      '[View logs](https://dash.cloudflare.com/?to=/account-id/pages/view/example-site/deadbeef)\n',
    ].join('');

    const detailsURL =
      'https://dash.cloudflare.com/?to=/account-id/pages/view/example-site/deadbeef';

    test('finds the preview URL a provider publishes in its output', () => {
      // The commit’s own deployment, not the branch alias, because the lookup is per commit
      expect(findURLInSummary(summary, detailsURL)).toBe('https://deadbeef.example-site.pages.dev');
    });

    test('passes over links back to the provider’s dashboard', () => {
      const onlyDashboard = '[View logs](https://dash.cloudflare.com/?to=/account-id/pages/view/x)';

      expect(findURLInSummary(onlyDashboard, detailsURL)).toBeUndefined();
    });

    test('returns nothing without a summary', () => {
      expect(findURLInSummary(undefined, detailsURL)).toBeUndefined();
      expect(findURLInSummary('', detailsURL)).toBeUndefined();
    });

    test('returns nothing when the summary holds no URL', () => {
      expect(findURLInSummary('Deployed successfully', detailsURL)).toBeUndefined();
    });

    test('copes with a check run that has no URL of its own', () => {
      expect(findURLInSummary(summary, undefined)).toBe('https://deadbeef.example-site.pages.dev');
    });

    test('skips a URL that can’t be used as a site address', () => {
      expect(findURLInSummary('see http://insecure.example.com then https://ok.example.com')).toBe(
        'https://ok.example.com',
      );
    });
  });

  describe('pickDeployment', () => {
    test('returns unknown without any candidate', () => {
      const result = pickDeployment([], { kind: 'preview' });

      expect(result).toEqual({ state: 'unknown', checkedTime: expect.any(Number) });
    });

    test('returns the only candidate with its URL and context', () => {
      const result = pickDeployment([createCandidate({ name: 'netlify/site/deploy-preview' })], {
        kind: 'preview',
      });

      expect(result).toEqual({
        state: 'ready',
        url: 'https://example.com',
        context: 'netlify/site/deploy-preview',
        recognized: true,
        checkedTime: expect.any(Number),
      });
    });

    test('prefers a deployment over a commit status', () => {
      const result = pickDeployment(
        [
          createCandidate({ name: 'status', url: 'https://status.example.com' }),
          createCandidate({ name: 'env', url: 'https://env.example.com', source: 'deployment' }),
        ],
        { kind: 'preview' },
      );

      expect(result.url).toBe('https://env.example.com');
    });

    test('prefers a ready candidate over a pending one', () => {
      const result = pickDeployment(
        [
          createCandidate({ name: 'a', url: 'https://a.example.com' }),
          createCandidate({ name: 'b', url: 'https://b.example.com', state: 'pending' }),
        ],
        { kind: 'preview' },
      );

      expect(result.url).toBe('https://a.example.com');
    });

    test('prefers a name that looks like a deploy preview', () => {
      const result = pickDeployment(
        [
          createCandidate({ name: 'netlify/site', url: 'https://a.example.com' }),
          createCandidate({ name: 'lint', url: 'https://b.example.com' }),
        ],
        { kind: 'preview' },
      );

      expect(result.url).toBe('https://a.example.com');
    });

    test('prefers a production environment for a production lookup', () => {
      const result = pickDeployment(
        [
          createCandidate({ name: 'preview', url: 'https://a.example.com', source: 'deployment' }),
          createCandidate({
            name: 'production',
            url: 'https://b.example.com',
            source: 'deployment',
          }),
        ],
        { kind: 'production' },
      );

      expect(result.url).toBe('https://b.example.com');
    });

    test('avoids a production environment for a preview lookup', () => {
      const result = pickDeployment(
        [
          createCandidate({
            name: 'production',
            url: 'https://a.example.com',
            source: 'deployment',
          }),
          createCandidate({ name: 'preview', url: 'https://b.example.com', source: 'deployment' }),
        ],
        { kind: 'preview' },
      );

      expect(result.url).toBe('https://b.example.com');
    });

    test('breaks a tie with the later candidate, which is the newer one', () => {
      const result = pickDeployment(
        [
          createCandidate({ name: 'deploy', url: 'https://old.example.com' }),
          createCandidate({ name: 'deploy', url: 'https://new.example.com' }),
        ],
        { kind: 'preview' },
      );

      expect(result.url).toBe('https://new.example.com');
    });

    test('drops a ready candidate without a usable URL', () => {
      const result = pickDeployment(
        [
          createCandidate({ name: 'deploy', url: 'http://insecure.example.com' }),
          createCandidate({ name: 'vercel', url: 'https://vercel.example.com' }),
        ],
        { kind: 'preview' },
      );

      expect(result.url).toBe('https://vercel.example.com');
    });

    test('ranks a finished CI job below a deploy preview that’s still building', () => {
      const result = pickDeployment(
        [
          createCandidate({
            name: 'netlify/site/deploy-preview',
            url: undefined,
            state: 'pending',
          }),
          createCandidate({ name: 'ci/circleci: test', url: 'https://circleci.com/gh/o/r/1' }),
        ],
        { kind: 'preview' },
      );

      expect(result.state).toBe('pending');
      expect(result.context).toBe('netlify/site/deploy-preview');
    });

    test('still takes the URL of a commit status from an unknown provider', () => {
      const result = pickDeployment(
        [createCandidate({ name: 'acme/site', url: 'https://acme.example.com' })],
        { kind: 'preview' },
      );

      expect(result.state).toBe('ready');
      expect(result.url).toBe('https://acme.example.com');
    });

    test.each([
      ['netlify/site', 'status', true],
      ['lint', 'deployment', true],
      ['lint', 'status', false],
      ['test', 'check', false],
    ])('tells whether %s (%s) is named like a deployment', (name, source, recognized) => {
      const candidate = createCandidate({ name, source: /** @type {any} */ (source) });

      expect(pickDeployment([candidate], { kind: 'production' }).recognized).toBe(recognized);
    });

    test('takes a candidate matching the configured context at its word', () => {
      cmsConfig.current = /** @type {any} */ ({ backend: { preview_context: 'lint' } });

      const candidate = createCandidate({ name: 'lint' });

      expect(pickDeployment([candidate], { kind: 'production' }).recognized).toBe(true);
    });

    test('tells whether another production deployment is still running', () => {
      const staging = createCandidate({ name: 'staging', source: 'deployment' });

      const production = createCandidate({
        name: 'production',
        source: 'deployment',
        state: 'pending',
        url: undefined,
      });

      const lint = createCandidate({ name: 'lint', source: 'check', state: 'pending' });

      expect(pickDeployment([staging, production], { kind: 'production' })).toMatchObject({
        state: 'ready',
        othersPending: true,
      });
      // Neither an unrelated job nor another deployment of a pull request matters
      expect(pickDeployment([staging, lint], { kind: 'production' })).not.toHaveProperty(
        'othersPending',
      );
      expect(pickDeployment([staging, production], { kind: 'preview' })).not.toHaveProperty(
        'othersPending',
      );
    });

    test('tells whether the production deployment failed while another one succeeded', () => {
      const staging = createCandidate({ name: 'staging', source: 'deployment' });

      const failed = createCandidate({
        name: 'production',
        source: 'deployment',
        state: 'error',
        url: undefined,
      });

      const retried = createCandidate({ name: 'production', source: 'deployment' });
      const unrelated = createCandidate({ name: 'product-tests', source: 'check', state: 'error' });

      expect(pickDeployment([staging, failed], { kind: 'production' })).toMatchObject({
        state: 'ready',
        productionFailed: true,
      });

      [
        pickDeployment([staging, failed, retried], { kind: 'production' }),
        pickDeployment([staging, unrelated], { kind: 'production' }),
        pickDeployment([staging, failed], { kind: 'preview' }),
      ].forEach((result) => {
        expect(result).not.toHaveProperty('productionFailed');
      });
    });

    test('goes by the last run of each deployment', () => {
      const staging = createCandidate({ name: 'staging', source: 'deployment' });
      const production = { name: 'production', source: 'deployment', url: undefined };
      const failed = createCandidate(/** @type {any} */ ({ ...production, state: 'error' }));
      const pending = createCandidate(/** @type {any} */ ({ ...production, state: 'pending' }));
      const succeeded = createCandidate(/** @type {any} */ (production));
      const args = /** @type {const} */ ({ kind: 'production' });

      [failed, pending].forEach((earlier) => {
        const result = pickDeployment([staging, earlier, succeeded], args);

        expect(result.state).toBe('ready');
        expect(result).not.toHaveProperty('productionFailed');
        expect(result).not.toHaveProperty('othersPending');
      });

      expect(pickDeployment([staging, succeeded, failed], args).productionFailed).toBe(true);
      expect(pickDeployment([staging, failed, pending], args).othersPending).toBe(true);
    });

    test('tells a deployment waiting for approval from one still running', () => {
      const args = /** @type {const} */ ({ kind: 'production' });
      const pending = { source: 'deployment', url: undefined, state: 'pending' };
      const staging = createCandidate({ name: 'staging', source: 'deployment' });
      const production = createCandidate({ name: 'production', source: 'deployment' });
      const running = createCandidate(/** @type {any} */ ({ ...pending, name: 'docs' }));

      const waiting = createCandidate(
        /** @type {any} */ ({ ...pending, name: 'production', waiting: true }),
      );

      const other = createCandidate(
        /** @type {any} */ ({ ...pending, name: 'storybook', waiting: true }),
      );

      // The production site is up to date, whatever becomes of the other deployment
      const done = pickDeployment([production, other], args);

      expect(done.state).toBe('ready');
      expect(done).not.toHaveProperty('othersPending');
      expect(done).not.toHaveProperty('productionWaiting');

      const held = pickDeployment([staging, waiting], args);

      expect(held).toMatchObject({ state: 'ready', productionWaiting: true });
      expect(held).not.toHaveProperty('othersPending');

      expect(pickDeployment([waiting], args)).toMatchObject({
        state: 'pending',
        productionWaiting: true,
      });
      expect(pickDeployment([running, waiting], args)).toMatchObject({
        state: 'pending',
        othersPending: true,
      });
      expect(pickDeployment([staging, waiting], { kind: 'preview' })).not.toHaveProperty(
        'productionWaiting',
      );
    });

    test('keeps a pending candidate without a URL', () => {
      const result = pickDeployment(
        [createCandidate({ name: 'netlify/site', url: undefined, state: 'pending' })],
        { kind: 'preview' },
      );

      expect(result).toEqual({
        state: 'pending',
        url: undefined,
        context: 'netlify/site',
        recognized: true,
        checkedTime: expect.any(Number),
      });
    });

    test('keeps an error candidate without a URL', () => {
      const result = pickDeployment(
        [createCandidate({ name: 'netlify/site', url: undefined, state: 'error' })],
        { kind: 'preview' },
      );

      expect(result.state).toBe('error');
    });

    test('still reports the state of a finished build that offers no URL', () => {
      // The caller pairs the state with the site’s own address, so a provider that reports a
      // result without one is still worth listening to
      const result = pickDeployment([createCandidate({ url: undefined })], { kind: 'preview' });

      expect(result).toEqual(expect.objectContaining({ state: 'ready', url: undefined }));
    });

    test('prefers a ready commit status over a pending deployment', () => {
      // Reporting “still building” would hide a preview that is already live
      const result = pickDeployment(
        [
          createCandidate({ name: 'netlify/site', url: 'https://live.example.com' }),
          createCandidate({ name: 'preview', state: 'pending', source: 'deployment' }),
        ],
        { kind: 'preview' },
      );

      expect(result).toEqual(
        expect.objectContaining({ state: 'ready', url: 'https://live.example.com' }),
      );
    });

    describe('canceled builds', () => {
      // @see https://github.com/decaporg/decap-cms/issues/5107
      test('skips a canceled deploy in favour of the one that ran', () => {
        // A monorepo posts one status per site, and the site the commit didn’t touch reports a
        // canceled deploy with a success state and a URL that goes nowhere useful
        const result = pickDeployment(
          [
            createCandidate({
              name: 'netlify/site-a/deploy-preview',
              url: 'https://canceled.example.com',
              description: 'Deploy preview canceled.',
            }),
            createCandidate({
              name: 'netlify/site-b/deploy-preview',
              url: 'https://ready.example.com',
              description: 'Deploy preview ready!',
            }),
          ],
          { kind: 'preview' },
        );

        expect(result.url).toBe('https://ready.example.com');
      });

      test('skips a canceled deploy listed after the one that ran', () => {
        const result = pickDeployment(
          [
            createCandidate({
              name: 'netlify/site-b/deploy-preview',
              url: 'https://ready.example.com',
              description: 'Deploy preview ready!',
            }),
            createCandidate({
              name: 'netlify/site-a/deploy-preview',
              url: 'https://canceled.example.com',
              description: 'Deploy preview canceled.',
            }),
          ],
          { kind: 'preview' },
        );

        expect(result.url).toBe('https://ready.example.com');
      });

      /** @type {string[]} */
      const descriptions = [
        'Deploy preview canceled.',
        'Deploy cancelled',
        'Build skipped',
        'No changes detected',
      ];

      test.each(descriptions)('treats %o as no build at all', (description) => {
        const result = pickDeployment([createCandidate({ description })], { kind: 'preview' });

        expect(result.state).toBe('unknown');
      });

      test('keeps a candidate whose description says nothing of the sort', () => {
        const result = pickDeployment([createCandidate({ description: 'Deploy preview ready!' })], {
          kind: 'preview',
        });

        expect(result.state).toBe('ready');
      });
    });

    describe('check runs', () => {
      // @see https://github.com/decaporg/decap-cms/issues/5161
      test('accepts a check run whose name says it’s a preview', () => {
        // AWS Amplify posts no commit status at all; the URL is only on the check run
        const result = pickDeployment(
          [
            createCandidate({
              name: 'AWS Amplify Console Web Preview',
              url: 'https://pr-1.example.amplifyapp.com',
              source: 'check',
            }),
          ],
          { kind: 'preview' },
        );

        expect(result).toEqual(
          expect.objectContaining({
            state: 'ready',
            url: 'https://pr-1.example.amplifyapp.com',
            context: 'AWS Amplify Console Web Preview',
          }),
        );
      });

      test('counts a check run named after the provider’s build service', () => {
        // Cloudflare Workers Builds names its run “Workers Builds: <script>” and links it at the
        // dashboard, so the state is all there is — but a failed build is worth saying out loud
        const result = pickDeployment(
          [
            createCandidate({
              name: 'Workers Builds: my-site',
              url: 'https://dash.cloudflare.com/account-id/workers/builds/abc',
              state: 'error',
              source: 'check',
            }),
          ],
          { kind: 'preview' },
        );

        expect(result).toEqual(
          expect.objectContaining({ state: 'error', context: 'Workers Builds: my-site' }),
        );
      });

      test('takes an ordinary CI check run’s state but not its build log', () => {
        // A provider this list has never heard of would otherwise report nothing at all, so the
        // state is kept. The URL isn’t: for a job like this it leads to a log, not a site
        const result = pickDeployment(
          [
            createCandidate({
              name: 'unit tests',
              url: 'https://ci.example.com/run/1',
              source: 'check',
            }),
          ],
          { kind: 'preview' },
        );

        expect(result.state).toBe('ready');
        expect(result.url).toBeUndefined();
      });

      test('never lets an unrelated job speak over a deployment', () => {
        // A green test suite alongside a build still running must not report the site as ready
        const result = pickDeployment(
          [
            createCandidate({
              name: 'unit tests',
              url: 'https://ci.example.com/1',
              source: 'check',
            }),
            createCandidate({ name: 'Cloudflare Pages', state: 'pending', url: undefined }),
          ],
          { kind: 'preview' },
        );

        expect(result).toEqual(
          expect.objectContaining({ state: 'pending', context: 'Cloudflare Pages' }),
        );
      });

      test('ranks a check run below a commit status reporting the same state', () => {
        const result = pickDeployment(
          [
            createCandidate({
              name: 'deploy preview',
              url: 'https://check.example.com',
              source: 'check',
            }),
            createCandidate({ name: 'deploy preview', url: 'https://status.example.com' }),
          ],
          { kind: 'preview' },
        );

        expect(result.url).toBe('https://status.example.com');
      });
    });

    describe('with preview_url_formatter configured', () => {
      const selfURL = 'https://gitlab.com/group/project';
      const buildURL = 'https://xxxx.com/user/site/gxb6qir7j';
      const siteURL = 'https://site-gxb6qir7j.xxxx.app';

      const formatter = {
        pattern: '^https://xxxx\\.com/[^/]+/([^/]+)/(\\w+)$',
        replacement: 'https://$1-$2.xxxx.app',
      };

      /**
       * Configure the backend.
       * @param {any} [option] `preview_url_formatter` option value.
       * @param {Record<string, any>} [others] Other backend options.
       */
      const configure = (option = formatter, others = {}) => {
        cmsConfig.current = /** @type {any} */ ({
          backend: { name: 'github', preview_url_formatter: option, ...others },
        });
      };

      /**
       * Pick the URL of a single candidate.
       * @param {Partial<DeployCandidate>} [overrides] Candidate properties.
       * @param {'production' | 'preview'} [kind] Kind of deployment.
       * @returns {string | undefined} URL.
       */
      const pickURL = (overrides = {}, kind = 'preview') =>
        pickDeployment([createCandidate({ url: buildURL, ...overrides })], { kind, selfURL }).url;

      beforeEach(() => {
        configure();
      });

      test('rewrites a matching URL', () => {
        expect(pickURL()).toBe(siteURL);
      });

      test('applies to a production deployment too', () => {
        expect(pickURL({}, 'production')).toBe(siteURL);
      });

      test('supports named groups', () => {
        configure({
          pattern: '^https://xxxx\\.com/[^/]+/(?<site>[^/]+)/(?<id>\\w+)$',
          replacement: 'https://$<site>-$<id>.xxxx.app/',
        });

        expect(pickURL()).toBe(siteURL);
      });

      test('accepts a RegExp, ignoring its stateful flags', () => {
        configure({
          pattern: /^https:\/\/xxxx\.com\/user\/site\/(\w+)$/gy,
          replacement: `${siteURL}`,
        });

        const result = pickDeployment(
          [
            createCandidate({ name: 'deploy a', url: buildURL }),
            createCandidate({ name: 'deploy b', url: buildURL }),
          ],
          { kind: 'preview', selfURL },
        );

        expect(result.context).toBe('deploy b');
        expect(result.url).toBe(siteURL);
      });

      test('leaves a URL that doesn’t match as it is', () => {
        expect(pickURL({ url: 'https://other.example.com' })).toBe('https://other.example.com');
      });

      test('leaves the URL as it is when unset', () => {
        cmsConfig.current = /** @type {any} */ ({ backend: { name: 'github' } });

        expect(pickURL()).toBe(buildURL);
      });

      test('offers no URL for a pending build', () => {
        expect(pickURL({ state: 'pending' })).toBeUndefined();
      });

      test.each([null, undefined, ''])('copes with a candidate URL of %o', (url) => {
        // A pattern matching anything mustn’t turn a missing URL into a link
        configure({ pattern: '.*', replacement: siteURL });

        expect(pickURL({ url })).toBeUndefined();
      });

      test.each(['http://$1-$2.xxxx.app', '$2', ''])(
        'drops the unusable result of the replacement %o',
        (replacement) => {
          configure({ ...formatter, replacement });

          expect(pickURL()).toBeUndefined();
        },
      );

      test.each([
        { pattern: '(', replacement: siteURL },
        { pattern: 42, replacement: siteURL },
        { pattern: '', replacement: siteURL },
        { pattern: '.*' },
        { pattern: '.*', replacement: 42 },
        { replacement: siteURL },
        'https://xxxx.app',
        42,
        null,
      ])('ignores the unusable option %o', (option) => {
        configure(option);

        expect(pickURL()).toBe(buildURL);
      });

      test('rewrites a URL on the Git service', () => {
        configure({
          pattern: '^https://gitlab\\.com/group/project/-/jobs/(\\d+)$',
          replacement: 'https://job-$1.example.com',
        });

        expect(pickURL({ url: `${selfURL}/-/jobs/12` })).toBe('https://job-12.example.com');
      });

      test('drops a rewritten URL still on the Git service', () => {
        configure({ ...formatter, replacement: 'https://gitlab.com/$1/$2' });

        expect(pickURL()).toBeUndefined();
      });

      test('rewrites the URL of a check run not named like a deployment', () => {
        const result = pickDeployment([createCandidate({ url: buildURL, source: 'check' })], {
          kind: 'preview',
          selfURL,
        });

        expect(result.url).toBe(siteURL);
        expect(result.recognized).toBe(true);
      });

      test.each(/** @type {const} */ (['ready', 'pending']))(
        'prefers a %s build with a matching URL to an unrelated job',
        (state) => {
          const result = pickDeployment(
            [
              createCandidate({ name: 'xxxx/site', url: buildURL, state }),
              createCandidate({ name: 'ci/test', url: 'https://ci.example.com/jobs/1' }),
            ],
            { kind: 'preview', selfURL },
          );

          expect(result).toMatchObject({ context: 'xxxx/site', state, recognized: true });
          expect(result.url).toBe(state === 'ready' ? siteURL : undefined);
        },
      );

      test('rewrites the build page URL of a check run, reported apart from the site URL', () => {
        const check = /** @type {const} */ ({ source: 'check', buildURL });

        expect(pickURL({ ...check, url: undefined })).toBe(siteURL);
        expect(pickURL({ ...check, url: 'https://other.example.com' })).toBe(siteURL);

        // The build page itself is never offered
        configure({ ...formatter, pattern: '^https://unrelated' });

        expect(pickURL({ ...check, url: undefined })).toBeUndefined();
      });

      test('works together with preview_context', () => {
        configure(formatter, { preview_context: 'hosting' });

        const result = pickDeployment(
          [
            createCandidate({ name: 'hosting', url: buildURL }),
            createCandidate({ name: 'deploy', url: 'https://other.example.com' }),
          ],
          { kind: 'preview', selfURL },
        );

        expect(result.context).toBe('hosting');
        expect(result.url).toBe(siteURL);
      });
    });

    describe('with preview_context configured', () => {
      beforeEach(() => {
        cmsConfig.current = /** @type {any} */ ({
          backend: { name: 'github', preview_context: 'Deploy-Preview' },
        });
      });

      test('falls back to a case-insensitive substring match', () => {
        const result = pickDeployment(
          [
            createCandidate({ name: 'lint', url: 'https://a.example.com' }),
            createCandidate({
              name: 'netlify/site/deploy-preview',
              url: 'https://b.example.com',
            }),
          ],
          { kind: 'preview' },
        );

        expect(result.url).toBe('https://b.example.com');
      });

      test('prefers an exact match over a substring one, like Decap CMS', () => {
        const result = pickDeployment(
          [
            createCandidate({
              name: 'netlify/site/deploy-preview',
              url: 'https://a.example.com',
              source: 'deployment',
            }),
            createCandidate({ name: 'deploy-preview', url: 'https://b.example.com' }),
          ],
          { kind: 'preview' },
        );

        // The substring match would otherwise win on being a deployment
        expect(result.url).toBe('https://b.example.com');
      });

      test('matches a deployment environment name too', () => {
        const result = pickDeployment(
          [
            createCandidate({
              name: 'Deploy-Preview',
              url: 'https://b.example.com',
              source: 'deployment',
            }),
          ],
          { kind: 'preview' },
        );

        expect(result.url).toBe('https://b.example.com');
      });

      test('accepts a check run the configured context names, whatever it’s called', () => {
        cmsConfig.current = /** @type {any} */ ({
          backend: { name: 'github', preview_context: 'my-provider/deployment' },
        });

        const result = pickDeployment(
          [
            createCandidate({
              name: 'my-provider/deployment',
              url: 'https://custom.example.com',
              source: 'check',
            }),
          ],
          { kind: 'preview' },
        );

        expect(result.url).toBe('https://custom.example.com');
      });

      test('returns unknown rather than falling back when nothing matches', () => {
        const result = pickDeployment(
          [createCandidate({ name: 'netlify/site', url: 'https://a.example.com' })],
          { kind: 'preview' },
        );

        expect(result).toEqual({ state: 'unknown', checkedTime: expect.any(Number) });
      });
    });

    describe('a URL leading to a build page rather than a site', () => {
      test('waits out a provider that links to its dashboard until the build lands', () => {
        // Cloudflare Pages posts its dashboard while the build runs, then replaces it with the
        // preview address on success, so the entry must not offer the dashboard in the meantime
        const building = pickDeployment(
          [
            createCandidate({
              name: 'Cloudflare Pages',
              url: 'https://dash.cloudflare.com/?to=/:account/pages/view/my-site/eefc4d6e',
              state: 'pending',
            }),
          ],
          { kind: 'preview', selfURL: 'https://gitlab.com/group/project' },
        );

        expect(building.state).toBe('pending');
        expect(building.url).toBeUndefined();

        const built = pickDeployment(
          [
            createCandidate({
              name: 'Cloudflare Pages',
              url: 'https://eefc4d6e.my-site.pages.dev',
            }),
          ],
          { kind: 'preview', selfURL: 'https://gitlab.com/group/project' },
        );

        expect(built.state).toBe('ready');
        expect(built.url).toBe('https://eefc4d6e.my-site.pages.dev');
      });

      test('ignores the address a failed build left behind', () => {
        const result = pickDeployment(
          [createCandidate({ url: 'https://a.example.com/build/log', state: 'error' })],
          { kind: 'preview' },
        );

        expect(result.state).toBe('error');
        expect(result.url).toBeUndefined();
      });

      test('reports the build state without offering a job page as the site', () => {
        // Every GitLab CI job posts a commit status pointing at its own log
        const result = pickDeployment(
          [
            createCandidate({ name: 'test', url: 'https://gitlab.com/group/project/-/jobs/101' }),
            createCandidate({ name: 'build', url: 'https://gitlab.com/group/project/-/jobs/102' }),
          ],
          { kind: 'preview', selfURL: 'https://gitlab.com/group/project' },
        );

        expect(result.state).toBe('ready');
        expect(result.url).toBeUndefined();
      });

      test('lets the real deploy win over the jobs that only report a log', () => {
        const result = pickDeployment(
          [
            createCandidate({ name: 'test', url: 'https://gitlab.com/group/project/-/jobs/101' }),
            createCandidate({
              name: 'pages',
              url: 'https://group.gitlab.io/project',
              source: 'deployment',
            }),
          ],
          { kind: 'preview', selfURL: 'https://gitlab.com/group/project' },
        );

        expect(result.url).toBe('https://group.gitlab.io/project');
      });

      test('keeps a site hosted elsewhere when the repository URL is unknown', () => {
        const result = pickDeployment([createCandidate({ url: 'https://a.example.com' })], {
          kind: 'preview',
        });

        expect(result.url).toBe('https://a.example.com');
      });
    });
  });
});

describe('resolveDeployments()', () => {
  beforeEach(() => {
    cmsConfig.current = undefined;
  });

  test('returns an empty object without collecting when no target has a commit', async () => {
    const collect = vi.fn();

    await expect(
      resolveDeployments([{ sha: '', branch: 'main', kind: 'production' }], { collect }),
    ).resolves.toEqual({});
    expect(collect).not.toHaveBeenCalled();
  });

  test('collects each commit once and picks a deployment for each target', async () => {
    const collect = vi.fn(async (shas, candidateMap) => {
      expect(candidateMap).toEqual({ abc: [], def: [] });
      candidateMap.abc.push(createCandidate({ name: 'netlify/deploy-preview' }));
    });

    const result = await resolveDeployments(
      [
        { sha: 'abc', branch: 'cms/a', kind: 'preview' },
        { sha: 'abc', branch: 'cms/b', kind: 'preview' },
        { sha: 'def', branch: 'cms/c', kind: 'preview' },
        { sha: '', branch: 'cms/d', kind: 'preview' },
      ],
      { collect, selfURL: 'https://github.com/owner/repo' },
    );

    expect(collect).toHaveBeenCalledOnce();
    expect(collect.mock.calls[0][0]).toEqual(['abc', 'def']);
    expect(Object.keys(result)).toEqual(['abc', 'def']);
    expect(result.abc).toMatchObject({
      state: 'ready',
      url: 'https://example.com',
      context: 'netlify/deploy-preview',
    });
    expect(result.def).toMatchObject({ state: 'unknown' });
  });

  test('drops a URL leading back to the Git service', async () => {
    const result = await resolveDeployments([{ sha: 'abc', branch: 'main', kind: 'production' }], {
      collect: vi.fn(async (shas, candidateMap) => {
        candidateMap.abc.push(createCandidate({ url: 'https://github.com/owner/repo/actions/1' }));
      }),
      selfURL: 'https://github.com/owner/repo',
    });

    expect(result.abc.url).toBeUndefined();
  });

  describe('a commit being deployed again', () => {
    /**
     * Look the commit up with the given candidates.
     * @param {DeployCandidate[]} candidates Candidates.
     * @param {Partial<import('$lib/types/private').DeployTarget>} [target] Target properties.
     * @returns {Promise<import('$lib/types/private').DeployStatus>} Result.
     */
    const lookUp = async (candidates, target = {}) => {
      const result = await resolveDeployments(
        [{ sha: 'abc', branch: 'main', kind: 'production', ...target }],
        {
          collect: vi.fn(async (shas, candidateMap) => {
            candidateMap.abc.push(...candidates);
          }),
        },
      );

      return result.abc;
    };

    const oldFailure = createCandidate({ name: 'deploy', state: 'error', id: 'check:1' });
    const oldSuccess = createCandidate({ name: 'deploy', state: 'ready', id: 'check:2' });
    const newRun = createCandidate({ name: 'deploy', state: 'pending', id: 'check:3' });

    test('doesn’t let an old failure mask the new run', async () => {
      await expect(
        lookUp([oldFailure, newRun], { ignoredIds: ['check:1'] }),
      ).resolves.toMatchObject({ state: 'pending', finishedIds: ['check:1'] });
    });

    test('doesn’t take an old success for the new run', async () => {
      await expect(lookUp([oldSuccess], { ignoredIds: ['check:2'] })).resolves.toEqual({
        state: 'unknown',
        checkedTime: expect.any(Number),
        finishedIds: ['check:2'],
      });
    });

    test('counts an ignored candidate that has been started again', async () => {
      const restarted = createCandidate({ name: 'deploy', state: 'pending', id: 'check:1' });

      await expect(lookUp([restarted], { ignoredIds: ['check:1'] })).resolves.toMatchObject({
        state: 'pending',
        restartedIds: ['check:1'],
      });
    });

    test('never ignores a candidate without an ID', async () => {
      const candidate = createCandidate({ name: 'deploy' });

      await expect(lookUp([candidate], { ignoredIds: ['check:1'] })).resolves.toMatchObject({
        state: 'ready',
      });
    });

    test('lists every finished candidate, but not one still running', async () => {
      const result = await lookUp([oldFailure, oldSuccess, newRun, createCandidate()]);

      expect(result.finishedIds).toEqual(['check:1', 'check:2']);
    });

    test('omits the list when nothing has finished', async () => {
      await expect(lookUp([newRun])).resolves.not.toHaveProperty('finishedIds');
    });

    test('lists nothing for a preview', async () => {
      await expect(lookUp([oldSuccess], { kind: 'preview' })).resolves.not.toHaveProperty(
        'finishedIds',
      );
    });
  });
});

describe('collectSafely()', () => {
  test('runs the task', async () => {
    const task = vi.fn().mockResolvedValue(undefined);

    await collectSafely(task);

    expect(task).toHaveBeenCalledOnce();
  });

  test('reports a failure instead of throwing it', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ex = new Error('Not Found');

    await expect(collectSafely(vi.fn().mockRejectedValue(ex))).resolves.toBeUndefined();
    expect(warn).toHaveBeenCalledWith('Failed to fetch the deployment info.', ex);
  });
});

describe('addCandidates()', () => {
  test('adds a candidate for each item with a mapped state', () => {
    /** @type {any[]} */
    const list = [];

    addCandidates(
      list,
      [
        { name: 'a', status: 'ok' },
        { name: 'b', status: 'skipped' },
      ],
      ({ status }) => (status === 'ok' ? 'ready' : undefined),
      ({ name }) => ({ name, source: 'status' }),
    );

    expect(list).toEqual([{ name: 'a', state: 'ready', source: 'status' }]);
  });

  test('ignores missing items', () => {
    /** @type {any[]} */
    const list = [];

    addCandidates(
      list,
      null,
      () => 'ready',
      () => ({ name: '', source: 'status' }),
    );

    expect(list).toEqual([]);
  });

  test('keeps the ID of an item, prefixed with its source', () => {
    /** @type {DeployCandidate[]} */
    const list = [];

    addCandidates(
      list,
      [{ id: 12 }, { id: 'CR_1' }, { id: null }, {}],
      () => 'ready',
      () => ({ name: 'deploy', source: 'check' }),
    );

    expect(list.map(({ id }) => id)).toEqual(['check:12', 'check:CR_1', undefined, undefined]);
    expect(list[2]).not.toHaveProperty('id');
  });
});
