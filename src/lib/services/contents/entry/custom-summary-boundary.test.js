import { isValidElement } from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

import {
  _resetSummaryErrors,
  createSummaryElement,
  logSummaryError,
  SummaryErrorBoundary,
} from './custom-summary-boundary';

describe('custom entry summary error handling', () => {
  beforeEach(() => {
    _resetSummaryErrors();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  test('logs an error once per collection', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});

    logSummaryError('people', 'a');
    logSummaryError('people', 'b');
    logSummaryError('posts', 'c');

    expect(log.mock.calls).toEqual([['a'], ['c']]);
  });

  test('renders the component within an error boundary', () => {
    /**
     * A component.
     * @returns {null} Nothing.
     */
    const component = () => null;
    const onCommit = vi.fn();
    const props = /** @type {any} */ ({ collection: 'people', summary: 'Ann' });
    const element = createSummaryElement({ component, props, key: 2, onCommit });

    expect(isValidElement(element)).toBe(true);
    expect(element.type).toBe(SummaryErrorBoundary);
    expect(element.key).toBe('2');
    expect(/** @type {any} */ (element.props).children.type).toBe(component);
  });

  test('shows the text summary once the component has failed', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const onCommit = vi.fn();

    const boundary = new SummaryErrorBoundary({
      collectionName: 'people',
      summary: 'Ann',
      onCommit,
      children: 'content',
    });

    expect(boundary.render()).toBe('content');
    boundary.componentDidMount();
    expect(onCommit).toHaveBeenCalled();

    boundary.state = SummaryErrorBoundary.getDerivedStateFromError();
    boundary.componentDidCatch('error');

    expect(log).toHaveBeenCalledWith('error');
    expect(/** @type {any} */ (boundary.render()).props.children).toBe('Ann');
  });
});
