import AxeBuilder from '@axe-core/playwright';
import { expect } from '@playwright/test';

/**
 * @import { Page } from '@playwright/test';
 */

/**
 * The WCAG 2.2 Level A and AA rules, which `ACCESSIBILITY.md` names as the target.
 */
const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];
/**
 * Rules left out of every scan on purpose. `meta-viewport`: the viewport tag disables the browser’s
 * pinch-zoom, which is reserved for a pinch-zoom feature in the app itself.
 */
const DISABLED_RULES = ['meta-viewport'];

/**
 * Check the page for violations of the accessibility rules with axe.
 * @param {Page} page Page.
 * @param {object} [options] Options.
 * @param {string[]} [options.rules] IDs of the only rules to check, each of which has to apply to
 * something on the page. Default: all the WCAG rules.
 */
export const expectNoViolations = async (page, { rules } = {}) => {
  // The app shell is `position: fixed`, which leaves the `body` with no height. Its `overflow:
  // hidden` applies to the viewport, but axe takes it for a box that clips the page, considers the
  // page hidden and skips the checks that need a visible element, such as color contrast
  await page.addStyleTag({ content: 'body { min-height: 100vh; }' });

  // Contrast measured during a transition is that of the colors halfway through it
  await page.evaluate(() =>
    Promise.allSettled(
      document
        .getAnimations()
        .filter(
          (animation) =>
            animation.playState === 'running' &&
            animation.effect?.getComputedTiming().iterations !== Infinity,
        )
        .map((animation) => animation.finished),
    ),
  );

  const builder = new AxeBuilder({ page });

  if (rules) {
    builder.withRules(rules);
  } else {
    builder.withTags(WCAG_TAGS).disableRules(DISABLED_RULES);
  }

  const { passes, violations } = await builder.analyze();

  expect(
    violations.flatMap(({ id, nodes }) =>
      nodes.map(({ target, failureSummary }) => ({ id, target, failureSummary })),
    ),
  ).toEqual([]);

  if (rules) {
    expect(passes.map(({ id }) => id).sort()).toEqual([...rules].sort());
  }
};
