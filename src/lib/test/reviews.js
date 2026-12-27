import { reviewActivities, reviewStates } from '$lib/services/workflow/reviews/state';

/**
 * Create a review as a backend reads it from the Git service.
 * @param {string} name Name of the reviewer.
 * @param {string} verdict Verdict.
 * @param {object} [extra] Other properties of the item.
 * @returns {any} Item.
 */
export const createReview = (name, verdict, extra = {}) => ({
  id: `${name}-${verdict}`,
  author: { login: name.toLowerCase(), name },
  trusted: true,
  body: '',
  verdict,
  date: new Date('2026-12-20'),
  ...extra,
});

/**
 * Store the verdicts given on a pull request, replacing those of any other.
 * @param {number} number Pull request number.
 * @param {any[]} reviews Reviews.
 * @param {any[]} [requestedReviewers] Users asked for a review.
 */
export const setReviews = (number, reviews, requestedReviewers = []) => {
  reviewStates.current = { [number]: { reviews, requestedReviewers } };
};

/**
 * Create a review or comment by a user, with nothing but what is given.
 * @param {string} id ID, which is also the username unless there is a `login`.
 * @param {Record<string, any>} [props] Properties.
 * @returns {any} Item.
 */
export const createReviewItem = (id, { login = id, ...props } = {}) => ({
  id,
  author: { login, name: login.toUpperCase(), avatarURL: `${login}.png` },
  trusted: true,
  body: '',
  ...props,
});

/**
 * Store the activity of pull request 1 as loaded, replacing that of any other.
 * @param {Record<string, any>} activity Activity.
 */
export const loadActivity = (activity) => {
  reviewActivities.current = {
    1: {
      status: 'loaded',
      activity: /** @type {any} */ ({
        reviews: [],
        comments: [],
        threads: [],
        requestedReviewers: [],
        ...activity,
      }),
    },
  };
};
