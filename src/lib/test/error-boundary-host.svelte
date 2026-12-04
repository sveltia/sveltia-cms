<!--
  @component
  Render the given component within a page-scoped error boundary, for testing how a component hands
  an error over to the boundary.
-->
<script>
  import ErrorBoundary from '$lib/components/common/error-boundary.svelte';

  /**
   * @typedef {object} Props
   * @property {import('svelte').Component<any>} component Component to render.
   */

  /** @type {Props} */
  let { component: Component } = $props();
</script>

<ErrorBoundary scope="page">
  <Component />
</ErrorBoundary>
