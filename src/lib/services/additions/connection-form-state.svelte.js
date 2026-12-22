import { getConnectionForm } from '$lib/services/additions/connection-form';
import { getAdditionsProvider } from '$lib/services/app/additions';

/**
 * @import { ConnectionPrefill } from '$lib/services/additions/connection-form';
 * @import { GiteaConnection, GitLabConnection } from '$lib/services/additions/setup.svelte';
 */

/**
 * State of the form connecting Sveltia CMS Additions to the configured Git host, in the setup
 * wizard, in the Administration section and on the sign-in page: its values, whether it can be
 * submitted, and what to send to the service.
 */
export class ConnectionFormState {
  /** The Git host’s connection form. */
  #form = getConnectionForm(getAdditionsProvider());

  /**
   * Values of the form, for the fields to bind to. They’re those of the Git host’s form, whose
   * functions check them, so they aren’t typed here.
   * @type {any}
   */
  values = $state();

  /** Whether the form can be submitted. */
  ready = $derived(this.#form.isReady(this.values));

  /**
   * Create the state.
   * @param {ConnectionPrefill} [prefill] What’s known, to fill in the form with.
   */
  constructor(prefill) {
    this.values = this.#form.create(prefill);
  }

  /**
   * Fill in the form again with what’s known, discarding what has been typed. The credentials are
   * never filled in, as the service doesn’t give them back.
   * @param {ConnectionPrefill} [prefill] What’s known.
   */
  fill = (prefill) => {
    this.values = this.#form.create(prefill);
  };

  /**
   * Build the connection to send to the service.
   * @returns {GiteaConnection | GitLabConnection} Connection.
   */
  toRequest = () => this.#form.toRequest(this.values);

  /**
   * Forget the credentials and the OAuth secret, which aren’t kept once sent.
   */
  clearSecrets = () => {
    this.values = this.#form.clearSecrets(this.values);
  };
}
