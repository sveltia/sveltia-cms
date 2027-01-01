/**
 * @import { WorkflowStatus } from '$lib/types/private';
 */

/**
 * Default pull request label prefix, which can be overridden with the backend’s `cms_label_prefix`
 * option. The prefix is used to distinguish CMS-managed pull requests from others.
 * @see https://decapcms.org/docs/editorial-workflows/
 */
export const DEFAULT_CMS_LABEL_PREFIX = 'sveltia-cms/';

/**
 * Pull request label prefixes used by Netlify CMS and Decap CMS. They are recognized when reading
 * labels, so unpublished entries created with those CMSes remain editable after migrating to
 * Sveltia CMS. New labels are always written with the configured prefix.
 */
export const LEGACY_CMS_LABEL_PREFIXES = ['netlify-cms/', 'decap-cms/'];

/**
 * The review stages an unpublished entry moves through, ordered from the earliest to the latest.
 * These are the board columns and the stages the editor’s status menu moves entries between.
 * @type {WorkflowStatus[]}
 */
export const WORKFLOW_STAGES = ['draft', 'pending_review', 'pending_publish'];

/**
 * The review stages available to an Open Authoring contributor. They can’t merge a pull request on
 * the configured repository, so there’s no point in marking an entry ready to be published: the
 * last thing they can do is hand it over for review.
 * @type {WorkflowStatus[]}
 * @see https://sveltiacms.app/docs/workflows/open
 */
export const OPEN_AUTHORING_STAGES = ['draft', 'pending_review'];

/**
 * All the Editorial Workflow statuses, including the one for a pending removal. A removal has no
 * stages to move through — it’s either carried out or called off — so it’s absent from
 * {@link WORKFLOW_STAGES}, which drives the board columns and the editor’s status menu.
 * @type {WorkflowStatus[]}
 */
export const WORKFLOW_STATUSES = [...WORKFLOW_STAGES, 'pending_deletion'];

/**
 * Map of Editorial Workflow statuses to i18n string keys used for UI labels.
 * @type {Record<WorkflowStatus, string>}
 */
export const WORKFLOW_STATUS_LABELS = {
  draft: 'status.draft',
  pending_review: 'status.in_review',
  pending_publish: 'status.ready',
  pending_deletion: 'status.pending_deletion',
};

/**
 * How long the unpublished entries are taken to be fresh, in milliseconds, unless the configured
 * branch has moved in the meantime. Listing the pull requests costs a couple of requests rather
 * than the one small request a branch check does, so they’re not listed on every check: a merge
 * made on the Git service moves the branch, which prompts a reload on the next check anyway, and
 * this interval catches the rest — a pull request opened, closed or relabelled by someone else.
 */
export const WORKFLOW_CHECK_INTERVAL = 5 * 60 * 1000;

/**
 * Shortest gap between two reloads prompted by the user coming back to the tab, in milliseconds.
 * The user may well have been on the Git service, reviewing or merging, so the board is brought up
 * to date then rather than on the next scheduled check, but switching tabs back and forth shouldn’t
 * send a burst of requests.
 */
export const WORKFLOW_RETURN_GAP = 30 * 1000;
