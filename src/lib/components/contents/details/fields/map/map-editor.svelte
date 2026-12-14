<!--
  @component
  Implement the editor for a Map field.
  @see https://decapcms.org/docs/widgets/#Map
  @see https://sveltiacms.app/docs/fields/map
  @see https://leafletjs.com/
  @see https://github.com/JamesLMilner/terra-draw
-->
<script>
  import { _ } from '@sveltia/i18n';
  import { AlertDialog, Button, Combobox, Icon, Option } from '@sveltia/ui';
  import { onDestroy, tick, untrack } from 'svelte';

  import LeafletMap from '$lib/components/common/leaflet-map.svelte';
  import { mapServices } from '$lib/services/contents/fields/map/services';
  import { watch, watchAsync } from '$lib/services/utils/state.svelte';

  /**
   * @import Leaflet from 'leaflet';
   * @import { MapDrawController } from '$lib/services/contents/fields/map/draw';
   * @import { LocationSearchResult } from '$lib/services/contents/fields/map/geocoding';
   * @import { MapServices } from '$lib/services/contents/fields/map/services';
   * @import { FieldEditorProps, GeoCoordinates } from '$lib/types/private';
   * @import { MapField } from '$lib/types/public';
   */

  /**
   * @typedef {object} Props
   * @property {MapField} fieldConfig Field configuration.
   * @property {string | undefined} currentValue Field value. Stringified GeoJSON geometry object.
   */

  /** @type {FieldEditorProps & Props} */
  let {
    fieldConfig,
    currentValue = $bindable(),
    // required = true,
    readonly = false,
    invalid = false,
  } = $props();

  const { decimals = 7, type: geometryType = 'Point', center, zoom } = $derived(fieldConfig);

  /** @type {HTMLElement | undefined} */
  let mapElement = $state();
  /** @type {HTMLElement | undefined} */
  let toolbar = $state();
  /** @type {MapDrawController | undefined} */
  let draw = $state.raw(undefined);
  /** @type {string} */
  let inputValue = $state('');
  /**
   * Text in the place search box: what the user has typed, or the name of the place picked.
   * @type {string | undefined}
   */
  let searchText = $state();
  /**
   * What the user has typed in the place search box, taken once they pause typing. The places
   * matching it are searched for.
   * @type {string}
   */
  let searchQuery = $state('');
  /** @type {LocationSearchResult[] | undefined} */
  let searchResults = $state(undefined);
  /** @type {boolean} */
  let searching = $state(false);
  /** @type {boolean} */
  let showAlertDialog = $state(false);
  /** @type {string} */
  let errorMessage = $state('');

  /** Whether the component has been destroyed, possibly before the drawing tools are loaded. */
  let destroyed = false;
  /** Timer that takes the search query once the user pauses typing. */
  let searchTimer = 0;

  /** How long the user pauses typing before the places are searched for, in milliseconds. */
  const SEARCH_DEBOUNCE = 300;

  // Fetch the services while Leaflet is loading, rather than once the map is ready
  mapServices.preload();

  /**
   * Start the drawing tools once the Leaflet map is ready.
   * @param {object} args Arguments.
   * @param {Leaflet} args.leaflet Leaflet library.
   * @param {Leaflet.Map} args.map Leaflet map instance.
   */
  const onReady = async ({ leaflet, map }) => {
    const { createMapDrawController, isValidGeoJSON } = await mapServices.load();

    const controller = await createMapDrawController({
      leaflet,
      map,
      geometryType,
      decimals,
      /**
       * Take the value of a feature the user has drawn.
       * @param {string} value Stringified GeoJSON geometry.
       */
      onChange: (value) => {
        inputValue = value;
      },
      /**
       * Check whether the component has been destroyed while the libraries were loading.
       * @returns {boolean} Result.
       */
      isCancelled: () => destroyed,
    });

    // The component may have been destroyed, and the map removed, while the libraries were loading
    if (!controller) {
      return;
    }

    draw = controller;

    // The watcher below will handle fitting the map to an existing valid value. Apply the
    // configured center/zoom defaults here for the case where there is no valid value
    if (!currentValue || !isValidGeoJSON(currentValue, geometryType)) {
      controller.showDefaultView({ center, zoom });
    }
  };

  /**
   * Update {@link inputValue} based on {@link currentValue}.
   */
  const setInputValue = () => {
    if (!draw) {
      return;
    }

    // Validate the value. The services are loaded before the drawing tools
    const geometry = mapServices.get().parseGeoJSON(currentValue ?? '', geometryType);
    const newValue = geometry ? /** @type {string} */ (currentValue) : '';

    if (inputValue === newValue) {
      return;
    }

    inputValue = newValue;
    draw.showGeometry(geometry);
  };

  /**
   * Update {@link currentValue} based on {@link inputValue}.
   */
  const setCurrentValue = () => {
    if (!draw) {
      return;
    }

    const newValue = inputValue;

    // Avoid a cycle dependency & infinite loop
    if (currentValue !== newValue) {
      currentValue = newValue;
    }
  };

  /**
   * Set the location on the map editor.
   * @param {GeoCoordinates} coordinates GeoCoordinates of the location to set.
   */
  const setLocation = (coordinates) => {
    /* v8 ignore next 3 -- the drawing tools are loaded right after the map, before any input */
    if (!draw) {
      return;
    }

    const value = draw.setLocation(coordinates);

    if (value !== undefined) {
      inputValue = value;
    }
  };

  /**
   * Take what the user has typed in the place search box as the search query once they pause
   * typing.
   * @param {Event} event The `input` event.
   */
  const onSearchInput = ({ target }) => {
    const { value } = /** @type {HTMLInputElement} */ (target);

    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => {
      searchQuery = value;
    }, SEARCH_DEBOUNCE);
  };

  /**
   * Handle the selection of a search result. Move the map to the selected location and add a point
   * feature to the map. The option goes by the place name, which is what the search box shows once
   * it’s picked.
   * @param {CustomEvent} event The `Select` event.
   */
  const onSearchResultSelect = ({ detail: { value } }) => {
    // The place has been picked, so what was typed since is not searched for anymore
    window.clearTimeout(searchTimer);

    const result = searchResults?.find(({ display_name: name }) => name === value);

    /* v8 ignore next 3 -- the options are the search results */
    if (!result) {
      return;
    }

    setLocation({ latitude: parseFloat(result.lat), longitude: parseFloat(result.lon) });
  };

  /**
   * Use the browser’s geolocation API to get the current location of the user and set it as the
   * value of the map editor. This function is called when the Use Current Location button is
   * clicked. It retrieves the user’s current position and updates the map with a point feature at
   * the user’s location.
   * @see https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API
   */
  const useCurrentLocation = async () => {
    /** @type {MapServices | undefined} */
    let services;
    /** @type {GeoCoordinates} */
    let coordinates;

    try {
      services = await mapServices.load();
      coordinates = await services.getCurrentPosition();
    } catch (error) {
      showAlertDialog = true;

      // A failure to load the services is reported as any other error
      if (services && error instanceof services.GeolocationUnsupportedError) {
        errorMessage = _('geolocation_unsupported');
      } else {
        errorMessage = _('geolocation_error_body');
        // eslint-disable-next-line no-console
        console.error('Error getting current location:', error);
      }

      return;
    }

    setLocation(coordinates);
  };

  /**
   * Clear the current value of the map editor. This is called when the Clear button is clicked.
   * It sets the `currentValue` to an empty string, effectively clearing the map. The Clear button
   * is then disabled, which would drop its focus, so the place search box takes it.
   */
  const clearValue = async () => {
    currentValue = '';
    await tick();
    /** @type {HTMLInputElement} */ (
      /** @type {HTMLElement} */ (toolbar).querySelector('input')
    ).focus();
  };

  onDestroy(() => {
    destroyed = true;
    window.clearTimeout(searchTimer);
    draw?.stop();
  });

  watch(
    () => [draw, currentValue],
    () => {
      setInputValue();
    },
  );

  watch(
    () => inputValue,
    () => {
      setCurrentValue();
    },
  );

  // Search for locations matching the query. The user can type another query before the results
  // for the previous one arrive, which `watchAsync` takes care of
  watchAsync(
    () => {
      const query = searchQuery;

      if (!query.trim()) {
        searching = false;
        // Don’t offer the places found for an earlier query once the user starts typing again
        searchResults = undefined;

        return undefined;
      }

      searching = true;

      return untrack(async () => (await mapServices.load()).searchLocations(query));
    },
    (results) => {
      searchResults = results;
      searching = false;
    },
    () => {
      // The services failed to load: show no results, as `searchLocations()` does on an error
      searchResults = [];
      searching = false;
    },
  );
</script>

<div role="none" class="toolbar" bind:this={toolbar}>
  <!-- The results come from a remote search, which has matched them against the text already -->
  <Combobox
    bind:value={searchText}
    editable
    autocomplete="none"
    {readonly}
    placeholder={_('find_place')}
    aria-label={_('find_place')}
    oninput={onSearchInput}
    onSelect={onSearchResultSelect}
  >
    {#each searchResults ?? [] as result (result.place_id)}
      <Option label={result.display_name} />
    {/each}
  </Combobox>
  <Button
    variant="tertiary"
    iconic
    tooltip={_('use_your_location')}
    aria-label={_('use_your_location')}
    disabled={readonly}
    onclick={() => {
      useCurrentLocation();
    }}
  >
    {#snippet startIcon()}
      <Icon name="near_me" />
    {/snippet}
  </Button>
  <Button
    variant="tertiary"
    label={_('clear')}
    disabled={readonly || !currentValue}
    onclick={() => {
      clearValue();
    }}
  />
</div>

{#if searching}
  <div role="alert" class="search-result searching">{_('searching')}</div>
{:else if searchQuery && searchResults?.length === 0}
  <div role="alert" class="search-result no-result">{_('no_results')}</div>
{/if}

<div class="map-wrapper">
  <LeafletMap bind:mapElement inert={readonly} class={invalid ? 'invalid' : undefined} {onReady} />
</div>

<AlertDialog bind:open={showAlertDialog} title={_('geolocation_error_title')}>
  {errorMessage}
</AlertDialog>

<style>
  .toolbar {
    display: flex;
    align-items: center;
    margin-bottom: var(--sui-spacing-2x);

    :global(.combobox) {
      flex: auto;
    }
  }

  .search-result {
    padding: 12px;
    color: var(--sui-secondary-foreground-color);
  }

  .map-wrapper {
    display: contents;

    :global {
      .map {
        aspect-ratio: auto;
        height: 400px;

        &.invalid {
          border-color: var(--sui-error-border-color);
        }
      }
    }
  }
</style>
