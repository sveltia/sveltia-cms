import BundledReact from 'react';

/**
 * @import { CustomEntrySummary, CustomEntrySummaryProps } from '$lib/types/public';
 */

/**
 * Collections whose custom summary has failed, so that an error is logged once per collection
 * rather than once per row.
 * @type {Set<string>}
 */
const failedCollections = new Set();

/**
 * Forget which errors have been logged. Used in tests.
 */
export const _resetSummaryErrors = () => {
  failedCollections.clear();
};

/**
 * Log an error of the custom summary of a collection, unless one has already been logged.
 * @param {string} collectionName Collection name.
 * @param {unknown} error Error.
 */
export const logSummaryError = (collectionName, error) => {
  if (!failedCollections.has(collectionName)) {
    failedCollections.add(collectionName);
    // eslint-disable-next-line no-console
    console.error(error);
  }
};

/**
 * Error boundary around a custom summary component, which shows the text summary instead if the
 * component throws. Give it a new `key` to try again.
 * @augments {BundledReact.Component<{
 * collectionName: string,
 * summary: string,
 * onCommit: () => void,
 * children?: import('react').ReactNode,
 * }, { failed: boolean }>}
 */
export class SummaryErrorBoundary extends BundledReact.Component {
  /** @type {{ failed: boolean }} */
  state = { failed: false };

  /**
   * Show the fallback after an error.
   * @returns {{ failed: boolean }} State.
   */
  static getDerivedStateFromError() {
    return { failed: true };
  }

  /**
   * Report that the component is on the page.
   */
  componentDidMount() {
    this.props.onCommit();
  }

  /**
   * Log an error.
   * @param {unknown} error Error.
   */
  componentDidCatch(error) {
    logSummaryError(this.props.collectionName, error);
  }

  /**
   * Render the component, or the fallback.
   * @returns {import('react').ReactNode} Node.
   */
  render() {
    return this.state.failed
      ? BundledReact.createElement('bdi', null, this.props.summary)
      : this.props.children;
  }
}

/**
 * Create the React element rendering a custom summary component within its error boundary.
 * @param {object} args Arguments.
 * @param {CustomEntrySummary} args.component Component.
 * @param {CustomEntrySummaryProps} args.props Props of the component.
 * @param {number} args.key Key of the boundary, which changes to render the component anew.
 * @param {() => void} args.onCommit Function to call once the element is on the page.
 * @returns {import('react').ReactElement} Element.
 */
export const createSummaryElement = ({ component, props, key, onCommit }) =>
  BundledReact.createElement(
    SummaryErrorBoundary,
    { key, collectionName: props.collection, summary: props.summary, onCommit },
    BundledReact.createElement(component, props),
  );
