<!--
  @component
  Apply the `theme` option of the CMS configuration. Sveltia UI styles the controls with the colors,
  fonts and corners in the option, while the styles for the background of the app are here.
-->
<script>
  import { onMount } from 'svelte';

  import { initTheme, metaThemeColors } from '$lib/services/app/theme';

  // Apply the options once the configuration is loaded
  onMount(() => initTheme());
</script>

<svelte:head>
  {#each metaThemeColors.current as { content, media } (media)}
    <meta name="theme-color" {content} {media} />
  {/each}
</svelte:head>

<style>
  :global {
    :root {
      /* Colors of something to stand out, like a badge, or a folder files are dragged onto */
      --cms-highlight-color: var(--sui-color-accent);
      --cms-highlight-text-color: var(--sui-color-on-accent);
    }

    /* The background configured with the `theme.colors.background` option. It’s painted once, on
      the element behind everything else, and the header, the sidebar and so on are see-through, so
      it can be something other than a plain color. The text and controls on it are black or white,
      whichever has the higher contrast. */

    :root[data-custom-background] {
      /* Keep the original colors, to use them within the frame */
      --cms-page-text-color: var(--sui-color-text);
      --cms-page-secondary-text-color: var(--sui-color-text-secondary);
      --cms-page-accent-text-color: var(--sui-color-accent-text);
      --cms-page-error-text-color: var(--sui-color-error-text);
      --cms-page-border-color: var(--sui-color-border-secondary);
      /* Relative luminance of the color */
      --cms-background-luminance: (0.2126 * r + 0.7152 * g + 0.0722 * b);
      /* Color to mix in for the background of a control: 1 for white and 0 for black. It’s the
        opposite of the text color to add to the contrast, unless the color is so dark or light
        that the control couldn’t be told apart, where there’s plenty of contrast left. */
      --cms-background-tint: (
        clamp(0, (0.045 - var(--cms-background-luminance)) * 100000, 1) +
          clamp(0, (var(--cms-background-luminance) - 0.179) * 100000, 1) *
          clamp(0, (0.5 - var(--cms-background-luminance)) * 100000, 1)
      );
      --cms-background-text: clamp(0, (0.179 - var(--cms-background-luminance)) * 100000, 1);
      --cms-background-tint-color: color(
        from var(--cms-background-color) srgb-linear calc(var(--cms-background-tint))
          calc(var(--cms-background-tint)) calc(var(--cms-background-tint))
      );
      /* Black if the text is white, or vice versa */
      --cms-background-opposite-color: color(
        from var(--cms-background-color) srgb-linear calc(1 - var(--cms-background-text))
          calc(1 - var(--cms-background-text)) calc(1 - var(--cms-background-text))
      );
      --cms-background-text-color: color(
        from var(--cms-background-color) srgb-linear var(--cms-background-text)
          var(--cms-background-text) var(--cms-background-text)
      );
    }

    /* An overlay covering the app is painted the same way */
    :root[data-custom-background] .app-background {
      background-color: var(--cms-background-color);
    }

    /* The elements around the page content, which are directly on the background: the header, the
      sidebar, the bottom navigation and the sign-in page */

    :root[data-custom-background] .app-frame {
      /* Sveltia UI tokens used there. A popup opened from a control is outside of the element */
      --sui-color-text: var(--cms-background-text-color);
      --sui-color-text-strong: var(--cms-background-text-color);
      --sui-color-text-secondary: var(--cms-background-text-color);
      --sui-color-text-tertiary: var(--cms-background-text-color);
      --sui-color-error-text: var(--cms-background-text-color);
      --sui-color-accent-text: var(--cms-background-text-color);
      --sui-color-background: var(--cms-background-color);
      --sui-listbox-color: var(--cms-background-text-color);
      --sui-tree-color: var(--cms-background-text-color);
      --sui-control-color: var(--cms-background-text-color);
      --sui-focus-ring-color: var(--cms-background-text-color);
      --sui-color-border-secondary: color-mix(
        in srgb,
        var(--cms-background-text-color) 40%,
        transparent
      );
      --sui-color-background-hover: color-mix(
        in srgb,
        var(--cms-background-tint-color) 15%,
        transparent
      );
      --sui-color-background-selected: color-mix(
        in srgb,
        var(--cms-background-tint-color) 25%,
        transparent
      );
      --sui-color-background-active: color-mix(
        in srgb,
        var(--cms-background-tint-color) 30%,
        transparent
      );
      /* The accent color could be lost on the background */
      --cms-highlight-color: var(--cms-background-text-color);
      --cms-highlight-text-color: var(--cms-background-color);
      --sui-color-background-tertiary: var(--sui-color-background-hover);
      --sui-color-background-code: var(--sui-color-background-hover);
      --sui-button-background-color: transparent;
      --sui-button-border-color: var(--cms-background-text-color);
      --sui-button-secondary-color: var(--cms-background-text-color);
      --sui-button-secondary-border-color: var(--cms-background-text-color);
      /* The accent color may be too close to the background, so the primary button is inverted */
      --sui-button-primary-color: var(--cms-background-color);
      --sui-button-primary-border-color: var(--cms-background-text-color);
      --sui-button-primary-background-color: var(--cms-background-text-color);
      /* Make up for the contrast lost with the button getting closer to its text color */
      --sui-button-primary-color-hover: color-mix(
        in srgb,
        var(--cms-background-color) 80%,
        var(--cms-background-opposite-color)
      );
      --sui-button-primary-color-active: color-mix(
        in srgb,
        var(--cms-background-color) 60%,
        var(--cms-background-opposite-color)
      );
      --sui-button-primary-background-color-hover: color-mix(
        in srgb,
        var(--cms-background-text-color) 90%,
        var(--cms-background-color)
      );
      --sui-button-primary-background-color-active: color-mix(
        in srgb,
        var(--cms-background-text-color) 80%,
        var(--cms-background-color)
      );
      color: var(--cms-background-text-color);

      /* The search box keeps its own background, and the text color with it */
      .sui.search-bar {
        --sui-control-color: var(--sui-textbox-color);
        --sui-color-background-hover: color-mix(in srgb, var(--sui-textbox-color) 15%, transparent);
        --sui-color-background-active: color-mix(
          in srgb,
          var(--sui-textbox-color) 30%,
          transparent
        );
        color: var(--sui-textbox-color);
      }

      /* So do a tooltip, an alert and the avatar of another user */
      :is(.sui.tooltip, .sui.alert, .avatar) {
        --sui-color-accent-text: var(--cms-page-accent-text-color);
        --sui-color-error-text: var(--cms-page-error-text-color);
        --sui-color-text: var(--cms-page-text-color);
        --sui-color-text-secondary: var(--cms-page-secondary-text-color);
        --sui-color-border-secondary: var(--cms-page-border-color);
      }

      /* A floating button is in a toolbar, but shown over the page content */
      .sui.floating-action-button-wrapper {
        --sui-focus-ring-color: var(--cms-page-accent-text-color);
        --sui-button-primary-color: initial;
        --sui-button-primary-border-color: initial;
        --sui-button-primary-color-hover: initial;
        --sui-button-primary-color-active: initial;
        --sui-button-primary-background-color: initial;
        --sui-button-primary-background-color-hover: initial;
        --sui-button-primary-background-color-active: initial;
      }
    }

    /* These have a background on a small screen */
    :root[data-custom-background] :is(.app-frame.primary-sidebar, .app-frame .sui.toolbar.primary) {
      background-color: transparent;
    }

    :root[data-custom-background] .app-frame.primary-sidebar .sui.search-bar {
      --sui-textbox-background-color: var(--sui-color-background-content);
    }
  }
</style>
