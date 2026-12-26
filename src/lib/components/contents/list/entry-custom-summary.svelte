<!--
  @component
  Custom summary of an entry in the entry list, rendered with the React component registered with
  `CMS.registerEntrySummary()`. The text summary given as the content is shown until the component
  is on the page, and stays if `react-dom` can’t be loaded.
-->
<script>
  import { locale as appLocale } from '@sveltia/i18n';
  import { untrack } from 'svelte';

  import { createReactRoot, loadReactDom, reactDomLoaded } from '$lib/services/api/react-dom';
  import { buildSummaryProps } from '$lib/services/contents/entry/custom-summary';
  import { createSummaryAssets } from '$lib/services/contents/entry/custom-summary-assets';
  import {
    createSummaryElement,
    logSummaryError,
  } from '$lib/services/contents/entry/custom-summary-boundary';
  import { containInteractiveEvents } from '$lib/services/utils/interactive';
  import { whenThumbnailShown } from '$lib/services/utils/visibility';

  /**
   * @import { Snippet } from 'svelte';
   * @import { Entry, InternalEntryCollection, ViewType } from '$lib/types/private';
   * @import { CustomEntrySummary, CustomEntrySummaryProps } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {InternalEntryCollection} collection Entry’s collection.
   * @property {Entry} entry Entry.
   * @property {ViewType} viewType View type.
   * @property {CustomEntrySummary} component React component.
   * @property {Snippet} children Text summary.
   */

  /** @type {Props} */
  let { collection, entry, viewType, component, children } = $props();

  /**
   * Element observed to tell when the row is shown.
   * @type {HTMLElement | undefined}
   */
  let wrapper;
  /**
   * Element the React root is created in.
   * @type {HTMLElement | undefined}
   */
  let container;
  // Set from a React lifecycle method, once per row
  let committed = $state(false);

  // The rest is plain, as nothing has to react to it
  /** @type {ReturnType<typeof createReactRoot> | undefined} */
  let root;
  /** @type {Omit<CustomEntrySummaryProps, 'getAsset'> | undefined} */
  let latestProps;
  /** @type {CustomEntrySummary | undefined} */
  let renderedComponent;
  /** @type {Entry | undefined} */
  let renderedEntry;
  let key = 0;

  const assets = createSummaryAssets(() => {
    // Only called after a render, so `draw` has been defined
    // eslint-disable-next-line no-use-before-define
    draw();
  });

  /**
   * Get an asset. A new function is made for each render, so a memoized component renders again.
   * @returns {CustomEntrySummaryProps['getAsset']} `getAsset` function.
   */
  const createGetAssetProp = () => (path) => assets.getAsset(path);

  /**
   * Remove the text summary, once the component is on the page.
   */
  const onCommit = () => {
    committed = true;
  };

  /**
   * Don’t log an error the error boundary has caught, which logs it itself, once per collection.
   */
  const onCaughtError = () => {};

  /**
   * Render the component with the latest props.
   */
  const draw = () => {
    /* v8 ignore next 3 -- called once the props have been built and the elements are mounted */
    if (!latestProps || !container || !renderedComponent) {
      return;
    }

    root ??= createReactRoot(container, { onCaughtError });
    root.render(
      createSummaryElement({
        component: renderedComponent,
        props: { ...latestProps, getAsset: createGetAssetProp() },
        key,
        onCommit,
      }),
    );
  };

  $effect(() =>
    untrack(() => {
      /* v8 ignore next -- the element is bound before the effect runs */
      const cancel = wrapper ? whenThumbnailShown(wrapper, () => assets.show()) : undefined;

      loadReactDom().catch((/** @type {Error} */ error) => {
        logSummaryError(collection.name, error);
      });

      return () => {
        cancel?.();
        assets.dispose();
        root?.unmount();
      };
    }),
  );

  $effect(() => {
    // The summary can include a localized label
    void appLocale.current;

    if (!reactDomLoaded.current) {
      return;
    }

    const { props: nextProps, contentLocale } = buildSummaryProps({ collection, entry });

    if (component !== renderedComponent || entry !== renderedEntry) {
      renderedComponent = component;
      renderedEntry = entry;
      // Try again after an error
      key += 1;
    }

    assets.setSource({ entry, collectionName: collection.name, locale: contentLocale });
    latestProps = { ...nextProps, viewType };
    untrack(draw);
  });
</script>

<div role="none" class="custom-summary-body" bind:this={wrapper} {@attach containInteractiveEvents}>
  {#if !committed}
    {@render children()}
  {/if}
  <div role="none" bind:this={container}></div>
</div>

<style>
  .custom-summary-body {
    flex: auto;
    min-width: 0;
  }
</style>
