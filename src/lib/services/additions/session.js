import {
  loadServiceVersion,
  loadSignInMethods,
  startTokenRefresh,
} from '$lib/services/additions/auth.svelte';
import { startBuilds } from '$lib/services/additions/builds.svelte';
import { startComments } from '$lib/services/additions/comments.svelte';
import { startConversations } from '$lib/services/additions/conversation.svelte';
import { startCredentials } from '$lib/services/additions/credentials.svelte';
import { startLocks } from '$lib/services/additions/locks.svelte';
import { startSchedules } from '$lib/services/additions/schedules.svelte';
import { readSetupResult } from '$lib/services/additions/setup.svelte';
import { startSocket } from '$lib/services/additions/socket.svelte';
import { startUsers } from '$lib/services/additions/users.svelte';

/**
 * Get the sign-in page ready: read the outcome of connecting the service to GitHub, if the user is
 * coming back from there, and find out the sign-in methods the service offers.
 */
export const prepareSignIn = () => {
  readSetupResult();
  loadSignInMethods();
};

/**
 * Share the entry locks, comment counts, schedules and credentials, keep the GitHub token fresh,
 * keep the rebuilds for future dates current, and keep what an admin has loaded on the
 * Administration page, while the user is signed in.
 * @returns {() => void} Function to stop all of them, once the user signs out.
 */
export const startSession = () => {
  loadServiceVersion();

  // The socket is connected once everything that listens to it is ready
  const stops = [
    startBuilds(),
    startComments(),
    startConversations(),
    startCredentials(),
    startLocks(),
    startSchedules(),
    startSocket(),
    startTokenRefresh(),
    startUsers(),
  ];

  return () => {
    stops.forEach((stop) => stop());
  };
};
