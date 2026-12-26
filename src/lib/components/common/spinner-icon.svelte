<!--
  @component
  Turning icon showing that something is in progress, e.g. in a button whose action has to wait. It
  stands still if the user prefers reduced motion. The control has to say what’s going on, because
  the icon is hidden from assistive technologies.
-->
<script>
  import { Icon } from '@sveltia/ui';
</script>

<div role="none" class="spinner-icon">
  <Icon name="progress_activity" />
</div>

<style>
  .spinner-icon {
    display: contents;

    & :global(.icon) {
      animation: spin 1.6s linear infinite;
    }

    @media (prefers-reduced-motion: reduce) {
      & :global(.icon) {
        animation: none;
      }
    }
  }

  @keyframes spin {
    to {
      transform: rotate(360deg);
    }
  }
</style>
