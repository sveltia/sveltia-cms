/**
 * @import { findSyntaxTokens } from '@sveltia/ui';
 * @import { ComponentType } from 'react';
 * @import { Component } from 'svelte';
 * @import { ImageEdit } from '$lib/services/assets/image-editor/geometry';
 * @import {
 * AiApiType,
 * AiModelConfig,
 * AiProviderConfig,
 * AiReasoningEffort,
 * BackendName,
 * BodyFieldOptions,
 * CmsConfig,
 * Collection,
 * CollectionDivider,
 * CollectionFile,
 * CompanionFile,
 * CustomField,
 * DateTimeFieldProps,
 * DateTimeInputType,
 * DateTimePropertyName,
 * DateTimePropertyOptions,
 * EditorComponentDefinition,
 * EditorPreviewSize,
 * EntryCollection,
 * Field,
 * FieldKeyPath,
 * FileCollection,
 * FileExtension,
 * FileFormat,
 * FileFormatter,
 * FileParser,
 * FrontMatterFormat,
 * GitBackendName,
 * I18nFileStructure,
 * ImageFit,
 * ImagePropertyName,
 * ImagePropertyOptions,
 * InlineEditorComponentDefinition,
 * JsxComponentOptions,
 * TagComponentOptions,
 * ListFieldWithSubFields,
 * LocaleCode,
 * MarkdownField,
 * MediaField,
 * ObjectFieldWithSubFields,
 * RasterImageFormat,
 * RawEntryContent,
 * RelationField,
 * RichTextField,
 * S3MediaLibrary,
 * SelectField,
 * SelectFieldValue,
 * SeoPropertyName,
 * SeoPropertyOptions,
 * ViewComparisonOptions,
 * VideoPropertyName,
 * VideoPropertyOptions,
 * } from './public';
 */

/**
 * A variant of {@link FieldKeyPath} that can include type information for fields with variable
 * types. The syntax uses angle brackets to enclose the type, e.g. `blocks.*<image>.src` (for a
 * variable type List field; a list index is replaced with an asterisk) or `field<button>.label`
 * (for a variable type Object field).
 * @typedef {string} TypedFieldKeyPath
 */

/**
 * ISO 639-1 locale code or `_default` for the unspecified default content locale. And `_` is a
 * special one that can be used to hold locale-agnostic data.
 * @typedef {LocaleCode | '_default' | '_'} InternalLocaleCode
 */

/**
 * CMS configuration extra properties for internal use.
 * @typedef {object} CmsConfigExtraProps
 * @property {string} _siteURL `site_url` or the current `location.origin` if it’s not set.
 * @property {string} _baseURL The base/origin of `_siteURL`.
 * @property {boolean} [_partial] Whether this is the public part of a configuration whose rest is
 * in a private configuration file, which hasn’t been read yet.
 * @property {CollectionGroupInfo[]} [_collectionGroups] Collection groups, whose items have been
 * moved to the `collections` and `singletons` options.
 */

/**
 * A collection group, without its items.
 * @typedef {object} CollectionGroupInfo
 * @property {string} name Group name.
 * @property {string} label Group label, which is the name if the label isn’t given.
 */

/**
 * Internal option of a collection, singleton or divider moved from a collection group.
 * @typedef {object} CollectionGroupMemberProps
 * @property {string} [_group] Name of the group.
 */

/**
 * CMS configuration for internal use.
 * @typedef {CmsConfig & CmsConfigExtraProps} InternalCmsConfig
 */

/**
 * User details. Most properties are from the GitHub API. The properties other than `backendName`
 * are not available for the local backend.
 * @typedef {object} User
 * @property {BackendName | 'local'} backendName Backend name, e.g. `github`.
 * @property {string} [apiOrigin] Origin of the server the cached session belongs to: the Git host’s
 * REST API, or Sveltia CMS Additions. A cached user with another one is dropped, so its token isn’t
 * sent there. Absent for the local and test backends, and in a cache written by an older version.
 * @property {string} [token] Backend OAuth access token.
 * @property {string} [refreshToken] Backend OAuth refresh token.
 * @property {number} [id] User ID.
 * @property {string} [additionsUserId] User ID given by Sveltia CMS Additions.
 * @property {string} [name] User display name.
 * @property {string} [login] User account name.
 * @property {string} [email] User email.
 * @property {string} [avatarURL] Avatar URL.
 * @property {string} [profileURL] Profile URL.
 * @property {boolean} [bot] Whether the user is a service account.
 * @property {'admin' | 'editor' | 'viewer'} [role] Role given by Sveltia CMS Additions. A viewer
 * can’t make changes.
 * @property {AdditionsCommitAuthor} [commitAuthor] How Sveltia CMS Additions asks the user’s
 * commits to be authored, since its GitHub token belongs to an app, not the user.
 * @property {boolean} [hasPassword] Whether the Sveltia CMS Additions user has a password, which
 * someone who only signs in with GitHub doesn’t, so they have none to change.
 * @property {boolean} [ownGitToken] Whether the Git token Sveltia CMS Additions gave is the user’s
 * own, as they signed in with the Git host or linked their account there, rather than one the
 * service minted.
 * @property {string} [tokenExpiresAt] When the GitHub token Sveltia CMS Additions gave expires, as
 * ISO 8601, so it can be refreshed in time.
 */

/**
 * Authorship of the commits made with a Sveltia CMS Additions token.
 * @typedef {object} AdditionsCommitAuthor
 * @property {'user' | 'bot'} mode `user` to make the user the author, through the Git Data API, or
 * `bot` to leave the app as the author, through GraphQL, which GitHub signs, with the user in a
 * `Co-authored-by` trailer.
 * @property {string} name User’s name.
 * @property {string} email User’s email.
 */

/**
 * User preferences.
 * @typedef {object} Preferences
 * @property {Record<string, string>} [apiKeys] API keys for integrations.
 * @property {AiProviderConfig[]} [aiProviders] AI providers and models the user has defined, in
 * the format of the `ai_providers` option. Always replaced as a whole when changed.
 * @property {Record<string, string>} [logins] Log-in credentials (user name and password) for
 * integrations.
 * @property {'auto' | 'dark' | 'light'} [theme] Selected UI theme, or `auto` to follow the system’s
 * color scheme.
 * @property {InternalLocaleCode | 'auto'} [locale] Selected UI locale, e.g. `en-US`, or `auto` to
 * follow the site’s `locale` option, or the browser’s language settings without it.
 * @property {boolean} [useDraftBackup] Whether to use the entry draft backup mechanism.
 * @property {boolean} [closeOnSave] Whether to close the entry editor after saving a draft.
 * @property {boolean} [closeWithEscape] Whether to close the entry editor by pressing the Escape
 * key.
 * @property {boolean} [underlineLinks] Whether to always underline links.
 * @property {boolean} [devModeEnabled] Whether to enable the developer mode.
 * @property {string} [deployHookURL] Webhook URL to manually trigger a new deployment on any
 * connected CI/CD provider.
 * @property {string} [deployHookAuthHeader] Webhook `Authorization` request header value, including
 * the scheme and token, e.g. `Bearer <token>`.
 * @property {string} [defaultTranslationService] Default translation service ID, e.g. `google`.
 * @property {string} [defaultTranslationModel] ID of the model of the default translation service
 * if it’s an AI service, e.g. `claude-haiku-5-5`. Default: the service’s default model.
 * @property {string} [defaultVisionService] ID of the AI service used to describe images, e.g.
 * `anthropic`. Default: the first one the user has an API key for.
 * @property {string} [defaultVisionModel] ID of the model used to describe images.
 * @property {string} [defaultSeoService] ID of the AI service used to write the title and
 * description of an SEO field, e.g. `anthropic`. Default: the first one the user has an API key
 * for.
 * @property {string} [defaultSeoModel] ID of the model used to write them.
 * @property {string} [defaultAssistantService] ID of the AI service the AI Assistant chats with,
 * e.g. `anthropic`. Default: the first one the user has an API key for.
 * @property {string} [defaultAssistantModel] ID of the model the AI Assistant chats with.
 * @property {boolean} [assistantWebSearch] Whether the AI Assistant can search the web.
 * @property {string} [defaultImageService] ID of the AI service last picked to generate an image,
 * e.g. `openai`.
 * @property {string} [defaultImageModel] ID of the model of that service, e.g.
 * `gpt-image-2.6-flare`.
 * @property {boolean} [localGitCommits] Whether the local backend commits the saved changes to the
 * current branch of the local Git repository, like the `MODE=git` option of Netlify/Decap CMS’s
 * local proxy server. Default: `false`.
 * @property {Pick<User, 'backendName' | 'id' | 'login'>} [magicLinkAccount] Account that a magic
 * link signed in to, if the API keys, log-in credentials and deploy hook came with the link. They
 * belong to that account, so they’re removed once another account is signed in to, or the session
 * ends.
 * @property {string[]} [magicLinkPrefKeys] Names of the AI preferences that came with the link,
 * which are removed along with the credentials. The user’s own are kept.
 */

/**
 * Basic Git repository information retrieved from the config file.
 * @typedef {object} RepositoryBaseInfo
 * @property {GitBackendName | ''} service Repository hosting service name, e.g. `github`.
 * @property {string} label Service label, e.g. `GitHub`.
 * @property {string} owner Owner name, which could be either an organization or individual user.
 * @property {string} repo Repository name.
 * @property {string} [branch] Branch name, e.g. `master` or `main`.
 * @property {string} [baseBranch] Branch a change set goes to, while `branch` is the set’s own.
 * Read it with `getBaseBranch()`. `undefined` outside a change set, or when the default branch
 * isn’t known yet.
 * @property {string} [repoURL] The repository’s web-accessible URL that can be linked from the CMS
 * UI to the backend service. Git backends only.
 * @property {string} [tokenPageURL] URL of the page where the user can create a personal access
 * token (PAT). Git backends only.
 * @property {boolean} [isSelfHosted] Whether the repository is on a GitHub Enterprise Server or
 * GitLab Self-Managed, or self-hosted Gitea/Forgejo instance.
 * @property {string} [databaseName] IndexedDB database name. Git backends only.
 */

/**
 * List of URLs for the repository’s web interface to access different resources, which can be used
 * in the CMS UI to link to the backend service.
 * @typedef {object} RepositoryBaseURLs
 * @property {string} [treeBaseURL] Repository’s tree base URL with a branch name. It’s the same as
 * `baseURL` when the default branch is used. Git backends only.
 * @property {string} [blobBaseURL] Repository’s blob base URL with a branch name. Git backends
 * only.
 * @property {string} [commitBaseURL] Repository’s commit base URL. Append a SHA to get a commit
 * URL. Git backends only.
 */

/**
 * Complete repository information used in the CMS, which combines the basic repository info from
 * the config file and the generated base URLs.
 * @typedef {RepositoryBaseInfo & RepositoryBaseURLs} RepositoryInfo
 */

/**
 * The owner and name of a repository, which is all that’s needed to address it in an API request.
 * Used for the fork an Open Authoring contributor writes to, which is a different repository from
 * the configured one described by {@link RepositoryInfo}.
 * @typedef {object} RepositoryPath
 * @property {string} owner Owner name, which could be either an organization or individual user.
 * @property {string} repo Repository name.
 */

/**
 * An outstanding request asking the user what to do with uploaded files whose names are already
 * taken, which the UI turns into a conflict resolution dialog.
 * @typedef {object} DuplicatesRequest
 * @property {number} count Number of duplicate files.
 * @property {string} name Name of the first duplicate file.
 * @property {(replace: boolean | undefined) => void} respond Function to answer the request: `true`
 * to replace the existing files, `false` to keep both, or `undefined` to cancel.
 */

/**
 * An outstanding request asking the user whether to sign in to the account a magic link belongs
 * to, which the UI turns into a confirmation dialog.
 * @typedef {object} MagicLinkConfirmationRequest
 * @property {User} account Account the link signs in to.
 * @property {(confirmed: boolean) => void} respond Function to answer the request.
 */

/**
 * An outstanding request for the user’s permission to fork the configured repository, which the UI
 * turns into a confirmation dialog.
 * @typedef {object} ForkPermissionRequest
 * @property {string} repo Repository path to be forked, e.g. `owner/repo`.
 * @property {(granted: boolean) => void} respond Function to answer the request, which resolves the
 * promise the sign-in flow is waiting on.
 */

/**
 * How the user is asked for a commit message, as the `prompt_commit_messages` backend option sets
 * it: `true` to write the whole message, `prefix` or `suffix` to add text before or after the
 * message made from the template.
 * @typedef {true | 'prefix' | 'suffix'} CommitMessagePromptMode
 */

/**
 * An outstanding request for a commit message, which the UI turns into a prompt dialog.
 * @typedef {object} CommitMessageRequest
 * @property {CommitMessagePromptMode} mode How the text the user enters is used.
 * @property {string} defaultMessage Message made from the template, shown as the initial value of
 * the text box with the `true` mode, or around the text in the preview otherwise.
 * @property {string} initialValue Initial value of the text box.
 * @property {(message: string | null) => void} respond Function to answer the request with the
 * text entered, or `null` if the user has cancelled the commit, which resolves the promise the
 * save is waiting on.
 */

/**
 * API endpoint configuration.
 * @typedef {object} ApiEndpointConfig
 * @property {string} clientId OAuth client ID.
 * @property {string} authScope OAuth scope.
 * @property {string} authURL OAuth authorization URL.
 * @property {string} tokenURL OAuth token URL.
 * @property {string} [authScheme] Authorization scheme. Default is `token`.
 * @property {string} restBaseURL REST API endpoint, e.g. `/api/v3`.
 * @property {string} [graphqlBaseURL] GraphQL API endpoint, e.g. `/api/graphql`.
 * @property {boolean} [includeCredentials] Whether to include credentials (e.g. cookies) in all API
 * and token requests. Corresponds to the `include_credentials` backend config option.
 * @property {boolean} [pkceOnly] Whether the service only supports the client-side Authorization
 * Code Flow with PKCE, as Gitea/Forgejo does.
 * @property {boolean} [detectsPopupClose] Whether the sign-in popup’s `closed` property can be
 * trusted, so a popup the user closes cancels the sign-in. It can’t on GitLab, whose sign-in page’s
 * `Cross-Origin-Opener-Policy` makes it read `true` while the popup is still open.
 */

/**
 * Fetch API options.
 * @typedef {object} FetchApiOptions
 * @property {string} [method] HTTP method. The default is `GET`.
 * @property {Record<string, string>} [headers] HTTP headers. The default is an empty object.
 * @property {any} [body] HTTP body. The default is `null`.
 * @property {boolean} [isGraphQL] Whether the request is a GraphQL request. The default is `false`.
 * @property {'json' | 'text' | 'blob' | 'raw'} [responseType] Response type. The default is `json`,
 * while `raw` returns the `Response` object as is.
 * @property {string} [token] OAuth access token. If not provided, it will be taken from the `user`
 * store.
 * @property {string} [refreshToken] OAuth refresh token. If not provided, it will be taken from the
 * `user` store.
 * @property {boolean} [retryable] Whether the request can be sent again after a transient error.
 * See `sendRequest()`.
 */

/**
 * Options for a commit operation in the backend.
 * @typedef {object} CommitOptions
 * @property {CommitType} commitType Commit type. Used only for Git backends.
 * @property {InternalCollection} [collection] Collection of the corresponding entry or asset.
 * @property {Entry} [entry] Entry being created, updated or deleted, the first one if there are
 * several. It fills the field tags of the commit message template. Used only for Git backends.
 * @property {string} [fileName] Collection file name of the `entry`. File collection only.
 * @property {boolean} [skipCI] Whether to disable automatic deployments for the commit. Used only
 * for Git backends.
 * @property {string} [branch] Branch to commit to. Default: the branch configured in the site
 * configuration. Used only for Git backends with Editorial Workflow enabled.
 * @property {string} [headOid] Git object ID the branch is known to point at. It saves the backend
 * a round trip to look the head up itself, which the caller can provide when it has just created
 * the branch. Used only for Git backends with Editorial Workflow enabled.
 * @property {string} [startBranch] Branch to create the `branch` from as part of the commit, which
 * saves the round trip of creating it beforehand. The commit is rejected if the branch already
 * exists. Used only for Git backends with Editorial Workflow enabled.
 * @property {string} [userMessage] Text the user has entered when asked for a commit message, which
 * replaces the message made from the template, or goes before or after it, depending on the
 * `prompt_commit_messages` backend option. An empty string means the user has been asked and left
 * it empty, so the message made from the template is used as is. Used only for Git backends.
 */

/**
 * Results of a commit operation.
 * @typedef {object} CommitResults
 * @property {string} sha Git object ID (SHA-1 hash) of the commit. It’s a pseudo hash for the local
 * backend.
 * @property {CommitAuthor} [author] Git committer info for a Git backend.
 * @property {Date} [date] Commit date for a Git backend.
 * @property {string} [parentSha] Git object ID of the commit’s parent, for a Git backend that may
 * make the commit on top of someone else’s commit to another file rather than on the head the site
 * data reflects: GitLab and Gitea/Forgejo only check the files being changed. GitHub, which
 * refuses a commit unless the branch is still at that head, gives that head.
 * @property {Record<string, { sha: string, file?: Blob }>} files Map of committed files. The key is
 * a file path, and the value is an object containing the Git object ID of the updated file. The
 * blob object is also included for the local backend.
 */

/**
 * Change results containing the commit information, saved entries, and saved assets.
 * @typedef {object} ChangeResults
 * @property {CommitResults} commit Commit results.
 * @property {Entry[]} savedEntries List of saved entries.
 * @property {Asset[]} savedAssets List of saved assets.
 */

/**
 * What someone else’s commits have changed on the configured branch, as found by a check made after
 * the site data was loaded. A modified entry is listed as it is now; a deleted one as it was.
 * @typedef {object} RemoteChanges
 * @property {Entry[]} addedEntries Entries that weren’t there before.
 * @property {Entry[]} modifiedEntries Entries whose files have changed.
 * @property {Entry[]} deletedEntries Entries whose files are gone.
 * @property {Asset[]} addedAssets Assets that weren’t there before.
 * @property {Asset[]} modifiedAssets Assets whose files have changed.
 * @property {Asset[]} deletedAssets Assets whose files are gone.
 */

/**
 * State of a deployment created by a CI/CD provider connected to the Git backend.
 * - `checking`: a request to the backend is in flight, or nothing has been reported yet for a
 * commit made moments ago and the provider is being given time to post its first status.
 * - `pending`: the build is queued or running, or the page is not live yet.
 * - `ready`: the build succeeded and the page is live.
 * - `error`: the build failed.
 * - `unknown`: no CI/CD provider reported anything, or the lookup itself failed. The UI falls back
 * to the plain site preview link in this case.
 * @typedef {'checking' | 'pending' | 'ready' | 'error' | 'unknown'} DeployState
 */

/**
 * A commit to look up a deployment for.
 * @typedef {object} DeployTarget
 * @property {string} sha Git object ID (SHA-1 hash) of the commit.
 * @property {string} branch Branch the commit is on. It’s needed by services that can only filter
 * deployments by ref, such as GitLab.
 * @property {'production' | 'preview'} kind Kind of deployment expected for the commit, used to
 * break ties between environments. A commit on the production branch gets `production`, while an
 * Editorial Workflow pull request gets `preview`.
 * @property {string[]} [ignoredIds] IDs of the deployment candidates to disregard while they’re
 * finished, because they belong to runs that had finished before the user asked for the commit to
 * be deployed again.
 */

/**
 * A deployment resolved from a backend’s CI/CD integration.
 * @typedef {object} DeployStatus
 * @property {DeployState} state Current state.
 * @property {string} [url] Base URL of the deployment, without a trailing slash. It can be
 * `undefined` while the build is still `pending`, because a URL isn’t always assigned upfront.
 * @property {string} [context] Commit status context or deployment environment the URL came from.
 * @property {boolean} [recognized] Whether the candidate the status was taken from is named like
 * a deployment, rather than being some other job run on the commit, such as a linter or a test.
 * It’s omitted from an `unknown` result, which has no candidate behind it.
 * @property {boolean} [othersPending] Whether another deployment of the same production commit is
 * still running although this one has finished, e.g. `production` after `staging`.
 * @property {boolean} [productionFailed] Whether the deployment named after the production
 * environment has failed although this one, e.g. `staging`, has succeeded.
 * @property {boolean} [productionWaiting] Whether the deployment to the production environment
 * waits for somebody to start or approve it, whatever the state of this one.
 * @property {number} [provisionalUntil] Time until which the finished state of a production commit
 * isn’t taken as final, as a Unix timestamp in milliseconds. It’s set while only a job not named
 * like a deployment has finished, because the deployment itself may be yet to start.
 * @property {string[]} [finishedIds] IDs of the deployment candidates of a production commit that
 * are no longer pending, including ignored ones. It’s omitted when there are none.
 * @property {string[]} [restartedIds] IDs listed in the target’s `ignoredIds` that were found
 * pending, so they’ve been started again. It’s omitted when there are none.
 * @property {number} checkedTime Time when the backend was last queried, as a Unix timestamp in
 * milliseconds.
 */

/**
 * State of the production site build as the toolbar reports it: the change just saved is still
 * being built, is live, or didn’t make it because the build failed.
 * @typedef {'building' | 'updated' | 'failed'} SiteBuildStatus
 */

/**
 * What the last commit on the production branch is expected to have done, worked out without asking
 * the CI/CD provider.
 * @typedef {object} PublishHint
 * @property {boolean} published Whether the commit is expected to have started a deployment.
 * @property {number} time When the expectation was formed, as a Unix timestamp in milliseconds. A
 * deployment read before this point describes an earlier state of the same commit, so it’s ignored
 * until the next lookup.
 */

/**
 * Result of a liveness check against a fully composed preview URL.
 * - `ready`: the page returned a 2xx status.
 * - `pending`: the page returned 404, meaning it hasn’t been built yet.
 * - `unknown`: the response couldn’t be read. The URL is cross-origin, so the check was skipped, or
 * the server returned some other status.
 * @typedef {'ready' | 'pending' | 'unknown'} PageLiveness
 */

/**
 * A preview link resolved for one entry and locale, composed from the site configuration and the
 * deployment stores.
 * @typedef {object} EntryPreviewLink
 * @property {string} [url] URL to open. It’s `undefined` while a build has no URL yet, in which
 * case the UI shows a disabled control instead of a link.
 * @property {DeployState} state Current state, as reported by the CI/CD provider. The liveness of
 * the URL is not folded in here; apply `refineState()` to do that.
 * @property {boolean} isDeployPreview Whether the URL points at a deploy preview rather than the
 * production site.
 * @property {boolean} awaitingPreview Whether a deploy preview is expected for the entry but hasn’t
 * been reported yet. The URL, if any, leads to the published version or nowhere, so the control
 * reports the wait rather than offering it.
 * @property {boolean} pingable Whether the URL is worth checking for liveness. It’s `false` for a
 * page that can’t be live yet, such as an unpublished entry falling back to the production site.
 */

/**
 * What a preview link control shows for a resolved {@link EntryPreviewLink}.
 * @typedef {object} PreviewLinkControl
 * @property {boolean} disabled Whether the control is disabled, because the link leads nowhere
 * worth opening yet.
 * @property {string} labelKey Key of the localized label, which says where the link goes.
 * @property {string} [descriptionKey] Key of the localized sentence describing a build that isn’t
 * finished or has failed, if any.
 */

/**
 * What the change set review shows for the preview of the branch being worked on.
 * @typedef {object} BranchPreviewControl
 * @property {string} [url] Base URL of the deploy preview, if it can be opened.
 * @property {'open' | 'recheck'} [action] What clicking the control does: open the preview, or look
 * the deployment up again. `undefined` while there’s nothing to do but wait.
 * @property {boolean} disabled Whether the control is disabled.
 * @property {boolean} busy Whether the preview is still being looked for or built.
 * @property {string} labelKey Key of the localized label.
 * @property {string} [messageKey] Key of the localized sentence explaining why no preview is
 * available, if any.
 */

/**
 * Options for the `signIn` function on {@link BackendService}.
 * @typedef {object} SignInOptions
 * @property {boolean} auto Whether the sign-in process is automatic.
 * @property {string} [token] User’s locally-cached OAuth access token. Git backends only.
 * @property {string} [refreshToken] User’s locally-cached OAuth refresh token. Git backends only.
 * With Sveltia CMS Additions, it’s the session token.
 * @property {string} [username] Username to sign in to Sveltia CMS Additions with.
 * @property {string} [password] Password to sign in to Sveltia CMS Additions with.
 * @property {string} [provider] Provider to sign in to Sveltia CMS Additions through, e.g.
 * `github`.
 * @property {{ code: string, state: string }} [emailLinkCode] Code and state of a link sent by
 * email to sign in to Sveltia CMS Additions with.
 */

/**
 * OAuth access token and refresh token.
 * @typedef {object} AuthTokens
 * @property {string} token User’s locally-cached OAuth access token. Git backends only.
 * @property {string} [refreshToken] User’s locally-cached OAuth refresh token. Git backends only.
 * This is optional because earlier versions of Sveltia CMS did not support refresh tokens.
 */

/**
 * The current status of a Git backend service.
 * @typedef {'none' | 'minor' | 'major' | 'unknown'} BackendServiceStatus
 */

/**
 * Backend service.
 * @typedef {object} BackendService
 * @property {boolean} isGit Whether the backend is a Git service.
 * @property {string} name Service name, e.g. `github`.
 * @property {string} label Service label, e.g. `GitHub`.
 * @property {RepositoryInfo} [repository] Basic repository info. Git and local backends only.
 * @property {string} [statusDashboardURL] URL of status dashboard page of the service. Git backends
 * only.
 * @property {boolean} [movesFilesWithoutData] Whether the backend moves a file by its path alone,
 * keeping its blob, so a `move` change for an asset can come without the file’s bytes. GitLab only.
 * @property {() => Promise<BackendServiceStatus>} [checkStatus] Function to check the backend
 * service’s status. Git backends only.
 * @property {() => RepositoryInfo | undefined} init Function to initialize the backend.
 * @property {(options: SignInOptions) => Promise<User | void>} signIn Function to sign in.
 * @property {() => Promise<void>} signOut Function to sign out.
 * @property {(options?: { lastCommit?: { hash: string, message: string } }) => Promise<void>}
 * fetchFiles Function to fetch files. Calling it again once the site data has been loaded brings
 * the stores up to date with the repository, fetching only what has changed. A Git backend takes
 * the branch’s last commit, if the caller has just fetched it, so it isn’t fetched again.
 * @property {() => Promise<{ hash: string, message: string }>} [fetchLastCommit] Function to fetch
 * the configured branch’s head commit, to tell whether the repository has changed since the site
 * data was loaded. Git backends only.
 * @property {(commit?: string) => Promise<string[]>} [fetchFilePaths] Function to list the paths of
 * all the files in the repository, from its root, not only those the CMS manages.
 * @property {(asset: Asset) => Promise<Blob>} [fetchBlob] Function to fetch an asset as a Blob. Git
 * backends only.
 * @property {(path: string, options?: { working?: boolean }) => Promise<string | undefined>
 * } [fetchFileText] Function to read the text of a single file on the configured branch, e.g. the
 * private configuration file, or `undefined` if it doesn’t exist. The path is relative to the
 * project’s root directory. With the `working` option, a Git backend reads the branch chosen with
 * the URL parameter instead, if there is one, for a file that doesn’t govern the CMS.
 * @property {(ref: string, dirPath: string) => Promise<string | undefined>} [fetchDirSHA] Function
 * to find the tree SHA of a directory at the given commit, or `undefined` if it doesn’t exist. It
 * tells whether the configured root directory has changed between two commits. Git backends only.
 * @property {(changes: FileChange[], options: CommitOptions) => Promise<CommitResults>}
 * commitChanges Function to save file changes, including additions and deletions, and return the
 * commit hash and a map of committed files.
 * @property {() => Promise<Response>} [triggerDeployment] Function to manually trigger a new
 * deployment on any connected CI/CD provider. GitHub and GitLab only.
 * @property {() => Promise<string | undefined>} [fetchBranchHeadSHA] Function to resolve the head
 * commit of the configured branch, which is the production deployment target. Git backends only.
 * @property {() => Promise<string>} [fetchDefaultBranchName] Function to fetch the name of the
 * default branch, which is then recorded as the branch being worked on. Git backends only.
 * @property {() => Promise<string[]>} [fetchBranches] Function to fetch the names of the branches
 * of the repository, for the branch menu. Git backends only.
 * @property {(targets: DeployTarget[]) => Promise<Record<string, DeployStatus>>} [fetchDeployments]
 * Function to resolve the deployment status and URL for the given commits, keyed by commit SHA. Git
 * backends only, and only when the service exposes deployment or commit status information.
 * @property {(paths: string[], workflowRef?: WorkflowRef) => Promise<FileCommit[]>}
 * [fetchFileCommits] Function to fetch commit history for given file paths, on the configured
 * branch or, with `workflowRef`, on a workflow branch from the given commit back. Git backends
 * only.
 * @property {(sha: string, paths: string[], workflowRef?: Pick<WorkflowRef, 'branch'>) =>
 * Promise<(string | undefined)[]>} [fetchFilesAtCommit] Function to read the text of the given
 * files as they were at the given commit, in the same order as the paths. A file that didn’t exist
 * then gives `undefined`. `workflowRef` is given for a commit on a workflow branch. Git backends
 * only.
 * @property {WorkflowBackendService} [workflow] Editorial Workflow implementation. Git backends
 * only, and only when the backend supports the feature.
 */

/**
 * Editorial Workflow status of an unpublished entry. The status is stored as a label on the
 * corresponding pull request, prefixed with the `cms_label_prefix` backend option value.
 * @typedef {'draft' | 'pending_review' | 'pending_publish' | 'pending_deletion'} WorkflowStatus
 * @see https://decapcms.org/docs/editorial-workflows/
 * @see https://sveltiacms.app/docs/workflows/editorial#review-stages
 */

/**
 * Color tone of a status pill, following the Alert and Infobar components of Sveltia UI.
 * @typedef {'info' | 'warning' | 'success' | 'error'} StatusPillTone
 */

/**
 * An entry whose pull request has been merged, and whose change is on its way to the site.
 * @typedef {object} DeployingEntry
 * @property {UnpublishedEntry} entry Entry as it was published, with the workflow properties it
 * had: the status says whether the merge removed the entry from the site rather than putting it
 * there, and the pull request’s `updatedDate` is when the merge landed.
 * @property {string} sha Head commit of the configured branch once the merge had landed, which the
 * site is being built from.
 */

/**
 * A file included in an Editorial Workflow pull request.
 * @typedef {object} WorkflowFile
 * @property {string} path File path relative to the project’s root directory.
 * @property {string} sha Git object ID (SHA-1 hash) of the file blob.
 * @property {number} size File size in bytes.
 * @property {string} [text] Raw text content. `undefined` for binary files.
 * @property {boolean} deleted Whether the file has been deleted in the pull request.
 * @property {boolean} [renamed] Whether the pull request renamed the file, which happens when the
 * entry’s slug is edited. GitHub’s GraphQL API reports this without the previous path, so it marks
 * the pull requests that need a follow-up REST request.
 * @property {string} [previousPath] Path the file had before the pull request renamed it.
 */

/**
 * A pull request that holds an unpublished entry created with Editorial Workflow.
 * @typedef {object} WorkflowPullRequest
 * @property {number} [number] Pull request number. It’s `undefined` for an Open Authoring draft,
 * which is a branch in the contributor’s fork that no pull request has been opened for yet.
 * @property {string} [nodeId] Global node ID used with the backend’s GraphQL API. `undefined` in
 * the same case as `number`.
 * @property {string} [url] Pull request URL on the backend service. `undefined` in the same case as
 * `number`.
 * @property {boolean} [closed] Whether the request has been closed without being merged. Only set
 * for the requests of an Open Authoring contributor, which are reopened when handed over again.
 * @property {string} title Pull request title.
 * @property {string} branch Head branch name, e.g. `cms/posts/hello-world`.
 * @property {WorkflowStatus} status Current status determined by the pull request’s labels.
 * @property {Date} createdDate Date when the pull request was created.
 * @property {Date} updatedDate Date when the pull request was last updated.
 * @property {CommitAuthor} [author] Author of the pull request.
 * @property {string} [headSHA] Git object ID (SHA-1 hash) of the head commit on the pull request’s
 * branch. It’s used to look up the deploy preview created for the pull request.
 * @property {WorkflowFile[]} files Files changed in the pull request.
 * @property {boolean} [canMerge] Whether the signed-in user can merge the pull request, which
 * decides whether the entry can be published. `undefined` when the backend doesn’t tell, in which
 * case the merge is offered and left to the backend to allow or refuse.
 * @property {string} [description] Pull request description, an empty string if it has none. It
 * carries the record of the deletion group the pull request belongs to, if any: see
 * `getDeletionGroup` in `$lib/services/backends/git/shared/pull-requests`. `undefined` for an Open
 * Authoring draft, which has no pull request yet. Always empty for a pull request from a fork,
 * whose description is the contributor’s and can’t be trusted to say which entries it deletes.
 * @property {ForkHead} [fork] Fork the pull request comes from, when a contributor opened it with
 * Open Authoring and the signed-in user is a maintainer reviewing it. Its `branch` is then
 * qualified with the fork: see `getForkBranchName` in `$lib/services/workflow/forks`.
 */

/**
 * Fork a pull request reviewed by a maintainer comes from.
 * @typedef {object} ForkHead
 * @property {string} owner Owner of the fork.
 * @property {string} repo Name of the fork.
 * @property {boolean} editable Whether the contributor lets maintainers push to the pull request’s
 * branch. Without that, the entry can only be viewed in the CMS.
 */

/**
 * A commit on an Editorial Workflow branch, which may be in a contributor’s fork.
 * @typedef {object} WorkflowRef
 * @property {string} sha Commit SHA.
 * @property {string} branch Branch name as the CMS knows it.
 */

/**
 * Editorial Workflow properties attached to an unpublished entry.
 * @typedef {object} UnpublishedEntryProps
 * @property {WorkflowPullRequest} pullRequest Pull request holding the entry.
 * @property {WorkflowStatus} status Current status. Same as `pullRequest.status`, duplicated here
 * for convenience and reactivity.
 * @property {string} collectionName Collection name the entry belongs to.
 * @property {string} [fileName] Collection file name. File/singleton collection only.
 * @property {string[]} [previousPaths] File paths the entry occupied before the pull request
 * renamed it, which happens when the slug is edited. They’re used to match the draft with its
 * published counterpart, which would otherwise be listed as a separate entry.
 * @property {CompanionEntry[]} [companions] Entries in other collections that the pull request
 * creates or changes, so they’re reviewed and published along with the entry. The CMS commits one
 * created or edited from a Relation field of the entry, but nothing requires the entry to refer to
 * it.
 * @property {CompanionFileVersion[]} [companionFiles] Pull request’s version of each companion
 * file of the entry that the pull request touches. See the `companion_files` collection option.
 */

/**
 * The pull request’s version of a companion file of an unpublished entry.
 * @typedef {object} CompanionFileVersion
 * @property {string} name Companion file name.
 * @property {string} collectionName Internal name of the companion collection.
 * @property {Entry | undefined} entry Entry as it stands on the pull request’s branch, with every
 * locale the file has there, or `undefined` if the pull request deletes the file.
 * @property {string[]} previousPaths Paths of the published file that the pull request deletes or
 * renames.
 */

/**
 * An entry that rides along in the pull request of another entry, typically because it was created
 * or edited from a Relation field of that entry with the quick-add dialog, though nothing requires
 * the entry to refer to it. It isn’t on the board on its own: the pull request stands for the
 * entry it was opened for, whose card lists it.
 * @typedef {object} CompanionEntry
 * @property {string} collectionName Name of the collection the entry belongs to.
 * @property {Entry} entry Entry as it stands on the pull request’s branch. An existing entry keeps
 * the ID of its published version.
 * @property {boolean} [edited] Whether the entry is an existing one that the pull request changes,
 * rather than a new one.
 */

/**
 * An entry that has not been published yet, backed by an open pull request. It’s a regular
 * {@link Entry} with extra Editorial Workflow information, so it can be passed to the existing
 * entry editor and list components as is.
 * @typedef {Entry & { workflow: UnpublishedEntryProps }} UnpublishedEntry
 */

/**
 * Current state of the request an Open Authoring entry has, as read by a backend for
 * `updateForkStatusWith`.
 * @typedef {object} ForkRequestState
 * @property {boolean} merged Whether the request has been merged.
 * @property {boolean} isEntryRequest Whether the request is still the one the CMS manages for the
 * contributor: opened by them, from their fork, to the configured branch.
 * @property {() => Promise<string>} getMergedSHA Function to read the head commit the request was
 * merged at. Only called for a merged request that is the entry’s.
 * @property {string} [state] Request state in the service’s own terms, e.g. `open`.
 * @property {boolean} [draft] Whether the service considers the request a draft.
 */

/**
 * Request opened from a branch in an Open Authoring contributor’s fork, as normalized by a backend
 * for `toForkBranchEntry`.
 * @typedef {object} ForkBranchRequest
 * @property {boolean} merged Whether the request has been merged.
 * @property {boolean} open Whether the request is open.
 * @property {boolean} [draft] Whether the service considers the request a draft.
 * @property {number} [number] Request number.
 * @property {string} [nodeId] Request ID on the service.
 * @property {string} [title] Request title as the service gives it.
 * @property {string} [url] Request URL.
 * @property {string} [createdAt] Date when the request was created.
 * @property {string} [updatedAt] Date when the request was last updated.
 * @property {CommitAuthor} [author] Request author, if the service names one.
 * @property {WorkflowFile[]} [files] Files changed in the request, if the service reports them
 * along with it. Only used while the request is open.
 */

/**
 * A file changed by a pull request, as read by {@link WorkflowBackendService.fetchMergeState}.
 * @typedef {object} WorkflowChangedFile
 * @property {string} path File path relative to the project’s root directory.
 * @property {'added' | 'modified' | 'removed' | 'renamed'} status How the pull request changes the
 * file.
 * @property {string} [previousPath] Path a renamed file had before.
 * @property {string} [mode] Git file mode at the head commit, as an octal string, e.g. `100644`
 * for a regular file, `120000` for a symbolic link or `160000` for a submodule. Missing for a
 * removed file.
 */

/**
 * State of a pull request read right before it’s merged.
 * @typedef {object} WorkflowMergeState
 * @property {string | undefined} headSHA Git object ID of the commit the pull request’s branch
 * points at.
 * @property {boolean} onConfiguredBranches Whether the pull request goes from a branch of the
 * configured repository, rather than a fork, to the configured branch, which its base branch can be
 * changed from on the Git service.
 * @property {WorkflowChangedFile[]} files Files the pull request changes as of `headSHA`.
 * @property {boolean} complete Whether `files` lists every changed file. The Git services cap the
 * list, and a pull request over the cap can’t be checked.
 * @property {string} [mergeBaseSHA] Commit the pull request’s branch and the configured branch have
 * in common, which the files are compared with. Missing if the service doesn’t tell.
 * @property {string} [conflictingRef] Full name of a Git reference read instead of the configured
 * branch, e.g. a tag with the same name, if that keeps the service from listing the files.
 */

/**
 * Arguments for the `saveEntry` function on {@link WorkflowBackendService}.
 * @typedef {object} WorkflowSaveOptions
 * @property {FileChange[]} changes Changes to be committed on the workflow branch.
 * @property {CommitOptions} options Commit options.
 * @property {string} branch Workflow branch name.
 * @property {string} title Pull request title.
 * @property {WorkflowStatus} status Status to open the pull request with. An edit starts as a
 * draft, while a removal goes straight to `pending_deletion`, so it isn’t opened as a draft and
 * relabelled a moment later.
 * @property {WorkflowPullRequest} [pullRequest] Existing pull request, if the entry has already
 * been saved once.
 * @property {string} [deletionGroup] ID of the selection of entries deleted together the pull
 * request belongs to, to be recorded in its description. See `getDeletionGroup` in
 * `$lib/services/backends/git/shared/pull-requests`.
 */

/**
 * Outcome of a review. `commented` is feedback that neither approves nor asks for changes.
 * @typedef {'approved' | 'changes_requested' | 'commented'} ReviewVerdict
 */

/**
 * Someone who takes part in a review.
 * @typedef {object} ReviewUser
 * @property {string} login Username on the Git service.
 * @property {string} name Display name. Same as `login` if the service doesn’t give one.
 * @property {string} [avatarURL] Avatar URL.
 * @property {number | string} [id] User ID on the Git service, if it’s needed to refer to the user.
 */

/**
 * A review or comment on a pull request, as a backend reads it from the Git service.
 * @typedef {object} ReviewItem
 * @property {string} id ID, unique among the items of the pull request.
 * @property {ReviewUser} [author] Author. `undefined` once their account has been deleted.
 * @property {boolean} trusted Whether the author can write to the repository, or opened the pull
 * request. Anyone can comment on a public repository, so nothing but the text of an untrusted item
 * is taken into account: neither its verdict nor the records the CMS keeps in comments.
 * @property {boolean} [isBot] Whether the author can be the bot account of Sveltia CMS Additions,
 * the only one that can review in someone else’s name. `undefined` if the service doesn’t tell bots
 * from people.
 * @property {boolean} [edited] Whether someone other than the author has edited it, or may have, so
 * the records in it can’t be taken for the author’s. `undefined` if the service doesn’t tell.
 * @property {string} body Raw Markdown, with the records the CMS keeps in it. It can be empty.
 * @property {ReviewVerdict} [verdict] Outcome recorded by the Git service. `undefined` for a
 * comment that isn’t part of a review.
 * @property {boolean} [dismissed] Whether the review has been dismissed, so it no longer counts.
 * @property {boolean} [nonBinding] Whether it’s an approval the Git service doesn’t count, e.g. as
 * the reviewer can only read the repository.
 * @property {string} [commitSHA] Commit the review was given for, if the service tells.
 * @property {Date} [date] When it was submitted, if the service tells.
 * @property {string} [url] URL on the Git service.
 */

/**
 * A discussion on a line or file, started on the Git service rather than in the CMS.
 * @typedef {object} ReviewThread
 * @property {string} id Thread ID, to be passed back to the backend.
 * @property {string} [path] Path of the file the thread is about.
 * @property {number} [line] Line number the thread is about, if it’s still in the file.
 * @property {boolean} resolved Whether the thread has been resolved.
 * @property {boolean} canReply Whether the CMS can reply to the thread.
 * @property {boolean} canResolve Whether the signed-in user can resolve and reopen the thread.
 * @property {ReviewItem[]} comments Comments, oldest first. Never empty.
 */

/**
 * What the board needs to know about the reviews of a pull request.
 * @typedef {object} ReviewState
 * @property {ReviewItem[]} reviews Reviews with a verdict, oldest first.
 * @property {ReviewUser[]} requestedReviewers Users asked for a review who haven’t given it yet.
 * @property {boolean} [isPublic] Whether anyone can read what is said, as the repository is public.
 * `undefined` if the service doesn’t tell.
 */

/**
 * Everything said about a pull request.
 * @typedef {object} ReviewActivity
 * @property {ReviewItem[]} reviews Reviews with a verdict, oldest first.
 * @property {ReviewItem[]} comments General comments, oldest first.
 * @property {ReviewThread[]} threads Threads started on the Git service, oldest first.
 * @property {ReviewUser[]} requestedReviewers Users asked for a review who haven’t given it yet.
 * @property {boolean} [isPublic] Whether anyone can read what is said, as the repository is public.
 * `undefined` if the service doesn’t tell.
 */

/**
 * Commits of a pull request that aren’t on its base branch, as listed by the Git service.
 * @typedef {object} PullRequestCommitList
 * @property {string} [headSHA] Head commit of the pull request the list is of, if known.
 * @property {{ sha: string, authorEmails: string[] }[]} commits Commits, each with the email
 * addresses of its author, and of the person an app made it for, if it credits one.
 * @property {boolean} complete Whether every commit on the branch but not on the configured branch
 * is certainly listed.
 */

/**
 * Editorial Workflow implementation provided by a backend service.
 * @typedef {object} WorkflowBackendService
 * @property {() => Promise<WorkflowPullRequest[]>} fetchPullRequests Function to fetch all the open
 * pull requests managed by the CMS, along with the changed files.
 * @property {(args: WorkflowSaveOptions) => Promise<{ commit: CommitResults, pullRequest:
 * WorkflowPullRequest }>} savePullRequest Function to commit changes on the workflow branch,
 * creating the branch and the pull request if needed.
 * @property {(pullRequest: WorkflowPullRequest, status: WorkflowStatus) =>
 * Promise<WorkflowPullRequest>} updateStatus Function to update the pull request’s status label and
 * draft state.
 * @property {(pullRequest: WorkflowPullRequest, body?: string) => Promise<void>} approve Function
 * to approve the pull request on behalf of the signed-in user, pinned to its `headSHA`, so a branch
 * protection rule requiring an approval doesn’t stand in the way of publishing it. The body, if
 * any, is the text of the review.
 * @property {(pullRequest: WorkflowPullRequest) => Promise<void>} withdrawApproval Function to
 * withdraw the signed-in user’s approval of the pull request, if they have given one.
 * @property {(pullRequest: WorkflowPullRequest) => Promise<PullRequestCommitList>}
 * fetchPullRequestCommits Function to list the commits of the pull request.
 * @property {(branch: string) => Promise<string | undefined>} fetchBranchHead Function to fetch
 * the commit the workflow branch points at, or `undefined` if the branch is gone. Two editors
 * working on the same entry share its branch, so a save compares this with the head it last
 * committed to find out whether someone else has written to it meanwhile.
 * @property {(pullRequest: WorkflowPullRequest) => Promise<WorkflowMergeState>} fetchMergeState
 * Function to read the pull request afresh right before it’s merged: where it goes, the commit its
 * branch points at, and every file it changes as of that commit. Publishing checks this against
 * what the CMS has shown for the entry, so a change it hasn’t shown can’t be merged along with it.
 * @property {(args: { headSHA: string, paths: string[] }) =>
 * Promise<{ identical: string[], missing: string[] }>} fetchUnchangedPaths Function to find which
 * of the given files are the same at the given commit as on the configured branch: `identical`
 * lists those on both with the same mode (or type) and object ID, and `missing` those found on
 * neither. A merge leaves an identical file as it is, so it can’t publish anything, while a missing
 * one can only be trusted for a file the pull request removes. An answer the service can’t vouch
 * for leaves the file out of both.
 * @property {(pullRequest: WorkflowPullRequest) => Promise<void>} publish Function to merge the
 * pull request and delete the workflow branch. The merge is pinned to the pull request’s
 * `headSHA`, so it fails if the branch has moved on since. The service may leave the merge to the
 * Git service when a required check is still running, in which case it resolves once the merge has
 * landed, and rejects if it won’t — the check has failed, say — so the entry isn’t taken for
 * published.
 * @property {(pullRequest: WorkflowPullRequest) => Promise<void>} discard Function to close the
 * pull request and delete the workflow branch.
 * @property {(branch: string) => Promise<unknown>} createBranch Function to create the branch of a
 * change set from the head of the base branch.
 * @property {(args: { branch: string, title: string }) => Promise<WorkflowPullRequest>} openRequest
 * Function to open the pull request of a change set, once its branch holds a commit.
 * @property {(branch: string) => Promise<void>} deleteBranch Function to delete a branch.
 * @property {(pullRequests: WorkflowPullRequest[]) => Promise<Map<number, ReviewState>>}
 * fetchReviewStates Function to read the verdicts given on the pull requests, keyed by number. A
 * pull request that can’t be read is left out.
 * @property {(pullRequest: WorkflowPullRequest) => Promise<ReviewActivity>} fetchReviewActivity
 * Function to read all the reviews and comments on a pull request.
 * @property {(pullRequest: WorkflowPullRequest, review: { verdict: 'changes_requested' |
 * 'commented', body: string }) => Promise<void>} submitReview Function to submit a review that
 * doesn’t approve the pull request, for its `headSHA`. The body is never empty.
 * @property {(pullRequest: WorkflowPullRequest, body: string) => Promise<void>} addReviewComment
 * Function to add a general comment to a pull request.
 * @property {(pullRequest: WorkflowPullRequest, threadId: string, body: string) => Promise<void>}
 * replyToThread Function to reply to a thread started on the Git service.
 * @property {(pullRequest: WorkflowPullRequest, threadId: string, resolved: boolean) =>
 * Promise<void>} resolveThread Function to resolve or reopen a thread started on the Git service.
 * @property {(pullRequest: WorkflowPullRequest) => Promise<ReviewUser[]>} fetchReviewerCandidates
 * Function to list the users who can be asked to review a pull request.
 * @property {(pullRequest: WorkflowPullRequest, user: ReviewUser, requested: boolean) =>
 * Promise<void>} setReviewerRequest Function to ask a user for a review, or withdraw the request.
 */

/**
 * Someone who wrote a comment.
 * @typedef {object} ConversationAuthor
 * @property {string} name Display name.
 * @property {string} login Username on Sveltia CMS Additions.
 * @property {boolean} isSelf Whether it’s the signed-in user.
 */

/**
 * A comment in an entry’s conversation, kept by Sveltia CMS Additions.
 * @typedef {object} ConversationItem
 * @property {string} id ID.
 * @property {string} body Markdown.
 * @property {ConversationAuthor | null} author Author, or `null` once deleted.
 * @property {Date} createdDate When it was written.
 * @property {Date} updatedDate When it was last edited.
 * @property {boolean} canEdit Whether the signed-in user can edit it.
 * @property {boolean} canDelete Whether the signed-in user can delete it.
 */

/**
 * A single commit associated with one or more files.
 * @typedef {object} FileCommit
 * @property {string} sha Commit SHA hash.
 * @property {string} message Headline of the commit message: its first line. GitHub shortens a
 * long one with an ellipsis.
 * @property {string} [body] Rest of the commit message after the headline, if any.
 * @property {string} authorName Author’s display name.
 * @property {string} [authorEmail] Author’s email address.
 * @property {string} [authorAvatarURL] Author’s avatar URL.
 * @property {string} [authorLogin] Author’s username on the backend service.
 * @property {Date} date Commit date.
 * @property {boolean} [unpublished] Whether the commit is only on the workflow branch of an
 * unpublished entry.
 * @property {string} [branch] Workflow branch an unpublished commit is on.
 * @property {boolean} [onBranch] Whether a published commit is also on the workflow branch of the
 * unpublished entry, rather than made or merged since.
 */

/**
 * Asset kind filter.
 * @typedef {'image' | 'video'} MediaLibraryAssetKind
 */

/**
 * Media library fetch options.
 * @typedef {object} MediaLibraryFetchOptions
 * @property {MediaLibraryAssetKind} [kind] Asset kind filter.
 * @property {MediaField} [fieldConfig] File/Image/Video field configuration.
 * @property {string} apiKey API authentication key.
 * @property {string} [userName] User name for services that require user authentication, such as
 * cloud storage services.
 * @property {string} [password] Password for services that require user authentication, such as
 * cloud storage services.
 * @property {string} [dirPath] Directory the uploaded files go to, relative to the configured
 * prefix, e.g. `2024/summer`. An empty string or `undefined` for the prefix itself. Only a cloud
 * storage service that stores files at paths reads it.
 */

/**
 * Resolved S3 configuration passed to core request helpers. Extends the public `S3MediaLibrary`
 * with internal fields that the service sets: `acl` is the canned ACL sent in the `x-amz-acl`
 * header when creating an object, if the service needs one to make it publicly readable.
 * @typedef {S3MediaLibrary & { acl?: string }} S3Config
 */

/**
 * External media library service, such as a stock asset provider or a cloud storage service.
 * @typedef {object} MediaLibraryService
 * @property {'stock_assets' | 'cloud_storage'} serviceType Service type.
 * @property {string} serviceId Service ID.
 * @property {string} serviceLabel Service label.
 * @property {string} serviceURL Service URL.
 * @property {AssetMetadataLicense} [license] License the assets of a stock asset service can be
 * used under, kept in the metadata of a file imported from it.
 * @property {boolean} showServiceLink Whether to show a link to the service in the media library.
 * @property {boolean} hotlinking Whether to hotlink files.
 * @property {MediaLibraryAssetKind[]} [kinds] Kinds of files a stock asset provider has, so it’s
 * only offered to a field taking one of them, or any file. Default: images only.
 * @property {'video'} [offeredKind] Set on a stock asset provider offered for a Video field.
 * @property {'api_key' | 'none' | 'password' | 'widget'} authType Authentication type. `api_key`
 * means the service requires an API key (or API secret, depending on the service) for user
 * authentication. `none` means the service requires no authentication. `password` means the service
 * requires username/password for authentication. `widget` means the service provides its own widget
 * for file selection, and authentication is handled by the widget.
 * @property {'s3'} [compatibleAPI] API the service is compatible with, e.g. `s3` for an
 * S3-compatible service. Services with the same API share some localized strings, such as the
 * credential label, unless they define their own.
 * @property {string} [developerURL] URL of the page that provides the API/developer service.
 * @property {string} [apiKeyURL] URL of the page that provides an API key.
 * @property {RegExp} [apiKeyPattern] API key pattern.
 * @property {(fieldConfig?: MediaField) => boolean} [isEnabled] Whether the service is enabled.
 * It’s determined by whether the service is defined in the CMS or field configuration.
 * @property {(url: string) => boolean} [isAssetURL] Whether the given URL points to a file on the
 * service, given the site configuration, so that such a file can be told apart from one linked from
 * elsewhere.
 * @property {() => Promise<boolean>} [init] Function to initialize the service.
 * @property {(userName: string, password: string) => Promise<boolean>} [signIn] Function to sign in
 * to the service.
 * @property {(query: string, options: MediaLibraryFetchOptions) => Promise<ExternalAsset[]>}
 * [search] Function to search files.
 * @property {(options: MediaLibraryFetchOptions) => Promise<ExternalAsset[]>} [list] Function to
 * list files. For stock asset services, it should return popular or curated images.
 * @property {(files: File[], options: MediaLibraryFetchOptions) => Promise<ExternalAsset[]>}
 * [upload] Function to upload files to the cloud storage service.
 * @property {(assets: ExternalAsset[], options: MediaLibraryFetchOptions) => Promise<void>}
 * [delete] Function to delete files from the cloud storage service.
 * @property {(asset: ExternalAsset, newName: string, options: MediaLibraryFetchOptions) =>
 * Promise<ExternalAsset>} [rename] Function to rename a file on the cloud storage service. Omitted
 * when the service’s API can’t rename a file.
 * @property {(asset: ExternalAsset, file: File, options: MediaLibraryFetchOptions) =>
 * Promise<ExternalAsset>} [replace] Function to replace a file on the cloud storage service with a
 * new file, keeping the file name and URL. Omitted when the service assigns a new URL to every
 * uploaded file.
 * @property {(options: MediaLibraryFetchOptions) => Promise<ExternalFolderListing>} [browse]
 * Function to list the files on a cloud storage service that stores them at paths, along with the
 * empty folders it keeps. The Asset Library and the asset picker then browse the service folder by
 * folder, reading the folders off the file paths in `description`. Omitted when the service has no
 * folders, like Uploadcare, or handles them in its own widget, like Cloudinary.
 * @property {(dirPath: string, options: MediaLibraryFetchOptions) =>
 * Promise<ExternalFolderListing>} [listFolder] Function to list every file and empty folder below
 * a folder on a service with folder support, at any depth, however many there are. Unlike
 * `browse`, which may stop short of the end on a large service, it lists the folder in full, so a
 * folder rename or deletion leaves nothing behind.
 * @property {(dirPath: string, options: MediaLibraryFetchOptions) => Promise<void>}
 * [createFolder] Function to create an empty folder on the service, which keeps a placeholder
 * object for it, as object storage has no folders of its own. The path is relative to the
 * configured prefix.
 * @property {(dirPath: string, options: MediaLibraryFetchOptions) => Promise<void>}
 * [deleteFolder] Function to remove the placeholder object of a folder once the files in it have
 * been deleted or moved. A folder without a placeholder is as good as removed.
 * @property {(asset: ExternalAsset, newPath: string, options: MediaLibraryFetchOptions) =>
 * Promise<ExternalAsset>} [move] Function to move a file to another path on the service, relative
 * to the configured prefix, which is how a folder is renamed. Omitted when the service can’t move
 * a file.
 */

/**
 * Files and folders on a cloud storage service that stores files at paths.
 * @typedef {object} ExternalFolderListing
 * @property {ExternalAsset[]} assets Files.
 * @property {string[]} folders Paths of the folders kept by a placeholder object, relative to the
 * configured prefix, e.g. `2024/summer`. The folders that hold files are read off the file paths
 * instead.
 * @property {boolean} [truncated] Whether the listing stopped short of the end, as there are more
 * files on the service than it lists at once, so some files are left out.
 */

/**
 * AI model, in the format of a model in VS Code’s `chatLanguageModels.json`.
 * @typedef {AiModelConfig & { name: string }} AiModel
 */

/**
 * AI model that generates an image.
 * @typedef {object} AiImageModel
 * @property {string} id Model ID, e.g. `gpt-image-2.6-flare`.
 * @property {string} name Model name.
 */

/**
 * AI service, such as a large language model provider: a built-in one, or a custom endpoint in the
 * `ai_providers` option.
 * @typedef {object} AiService
 * @property {string} serviceId Service ID, also used as the key of the API key in the user
 * preferences.
 * @property {string} serviceLabel Service label.
 * @property {string} [providerLabel] Short label of the provider, e.g. `Anthropic`, which heads the
 * provider’s models in the translation service picker, where the model names tell the service.
 * Default: the service label.
 * @property {string} apiLabel API label, used in error messages.
 * @property {string} [developerURL] URL of the page that provides the API/developer service.
 * Built-in services only.
 * @property {string} [apiKeyURL] URL of the page that provides an API key. Built-in services only.
 * @property {RegExp} apiKeyPattern API key pattern.
 * @property {boolean} apiKeyRequired Whether the service takes an API key.
 * @property {AiApiType | 'generate-content'} [apiType] Default API type of the models. The Gemini
 * API, `generate-content`, is only used by the built-in Google Gemini service.
 * @property {string} [url] Default endpoint URL of the models.
 * @property {Record<string, string>} [requestHeaders] Additional headers sent with every request.
 * @property {AiModel[]} models Models.
 * @property {string} [defaultModel] ID of the model used to translate text and describe images
 * unless the user picks another one. Default: the first model.
 * @property {AiImageModel[]} [imageModels] Models that generate an image. Built-in services only.
 * @property {boolean} [custom] Whether the service is a custom endpoint.
 */

/**
 * Image sent to an AI model.
 * @typedef {object} AiImageInput
 * @property {string} type Media type, e.g. `image/webp`.
 * @property {string} data Base64-encoded content.
 */

/**
 * Message of a conversation with an AI model.
 * @typedef {object} AiMessage
 * @property {'user' | 'assistant'} role Who wrote it: the user, or the model.
 * @property {string} text Text.
 * @property {AiImageInput[]} [images] Images the message is about. User messages only, and the
 * model must accept images.
 */

/**
 * Tool an AI model can call while it answers, which the CMS runs in the browser.
 * @typedef {object} AiTool
 * @property {string} name Name, e.g. `web_search`.
 * @property {string} description What the tool does and when to use it, for the model.
 * @property {Record<string, any>} parameters JSON schema of the arguments, an object.
 * @property {number} maxCalls Maximum number of calls while answering a message.
 * @property {(args: Record<string, any>, options: { signal?: AbortSignal }) => Promise<string>} run
 * Function to run the tool with the arguments the model has written, which aren’t validated. It
 * resolves to the result for the model. If it throws, the model is told about the error instead,
 * unless the request is aborted.
 */

/**
 * Result of a web search.
 * @typedef {object} WebSearchResult
 * @property {string} url URL of the page, which is always an HTTP(S) one.
 * @property {string} title Title of the page.
 * @property {string} description Excerpt from the page, which can be empty.
 */

/**
 * Web search service, which finds pages for an AI model.
 * @typedef {object} WebSearchService
 * @property {string} serviceId Service ID, also used as the key of the API key in the user
 * preferences.
 * @property {string} serviceLabel Service label.
 * @property {string} apiLabel API label, used in error messages.
 * @property {string} developerURL URL of the page that provides the API/developer service.
 * @property {string} apiKeyURL URL of the page that provides an API key.
 * @property {RegExp} apiKeyPattern API key pattern.
 * @property {true} apiKeyRequired Whether the service takes an API key.
 */

/**
 * Options of a request to an AI model.
 * @typedef {object} AiCompletionOptions
 * @property {AiService} service Service.
 * @property {AiModel} model Model.
 * @property {string} apiKey API key, which can be empty for a service that takes none.
 * @property {string} systemPrompt System/instruction prompt.
 * @property {string} [userMessage] User message content. Ignored if `messages` is given.
 * @property {AiMessage[]} [messages] Whole conversation, from the oldest message to the newest,
 * which is the user’s, instead of a single user message.
 * @property {AiReasoningEffort} [reasoning] Requested reasoning effort. The model gets the closest
 * level it accepts, if any. With `none`, a model that thinks but doesn’t take an effort has its
 * thinking turned off with the Messages API.
 * @property {boolean} [json] Whether to ask for a JSON response, where the API supports it.
 * @property {AiImageInput} [image] Image the message is about. The model must accept images.
 * Ignored if `messages` is given.
 * @property {AbortSignal} [signal] Signal to cancel the request.
 * @property {(text: string) => void} [onText] Function called with the text received so far each
 * time more of it comes. If given, the response is streamed, where the service supports it.
 * @property {AiTool[]} [tools] Tools the model can call. The request is then repeated with their
 * results until the model has answered, and the text it writes along the way is part of the answer.
 * @property {number} [maxTokens] Number of output tokens to ask for, instead of the default of
 * 16,000, if larger. It’s still capped by the model’s `maxOutputTokens` option.
 */

/**
 * Translation language pair.
 * @typedef {object} LanguagePair
 * @property {string} sourceLanguage Source language.
 * @property {string} targetLanguage Target language.
 */

/**
 * Translate function options.
 * @typedef {object} TranslationOptions
 * @property {string} sourceLanguage Source language.
 * @property {string} targetLanguage Target language.
 * @property {string} apiKey API authentication key.
 */

/**
 * Translation service.
 * @typedef {object} TranslationService
 * @property {string} serviceId Service ID.
 * @property {string} serviceLabel Service label.
 * @property {string} apiLabel API label.
 * @property {string} [developerURL] URL of the page that provides the API/developer service.
 * @property {string} [apiKeyURL] URL of the page that provides an API key.
 * @property {RegExp} apiKeyPattern API key pattern.
 * @property {boolean} apiKeyRequired Whether the service takes an API key.
 * @property {string} [modelId] ID of the AI model used for translation. AI services only.
 * @property {boolean} markdownSupported Whether the service supports markdown content.
 * @property {(options: LanguagePair) => Promise<boolean>} availability Function to check whether
 * the given source and target languages are supported.
 * @property {(texts: string[], options: TranslationOptions) => Promise<string[]>} translate
 * Function to translate strings.
 */

/**
 * Git commit author.
 * @typedef {object} CommitAuthor
 * @property {string} name Displayed name.
 * @property {string} email Email.
 * @property {number} [id] User account ID for the Git backend.
 * @property {string} [login] User account name for the Git backend.
 */

/**
 * Git commit type.
 * @typedef {'create' | 'update' | 'delete' | 'uploadMedia' | 'updateMedia' | 'deleteMedia'
 * | 'saveTemplate' | 'deleteTemplate' | 'updateConfig' | 'resave'} CommitType
 */

/**
 * Basic file type.
 * @typedef {'image' | 'audio' | 'video' | 'document' | 'other'} AssetKind
 */

/**
 * Metadata of a file retrieved from a Git repository.
 * @typedef {object} RepositoryFileMetadata
 * @property {CommitAuthor} [commitAuthor] Git committer info for a Git backend.
 * @property {Date} [commitDate] Commit date for a Git backend.
 */

/**
 * Base file info retrieved from a Git repository.
 * @typedef {object} RepositoryFileInfo
 * @property {string} sha Git object ID (SHA-1 hash) for the file.
 * @property {number} size File size in bytes.
 * @property {string} [text] Raw text for a plaintext file, like HTML or Markdown.
 * @property {RepositoryFileMetadata} [meta] Metadata from the repository. Missing while it’s still
 * being fetched separately from the text, or if that fetch failed; such a file counts as not fully
 * fetched yet.
 * @property {ParsedFileContent} [parsed] Content parsed from the text of an entry file, cached so
 * the file doesn’t have to be parsed again on the next load.
 */

/**
 * What is remembered about a file when it’s read, so it’s saved back the way it was written.
 * @typedef {object} FileState
 * @property {FrontMatterFormat} [format] Front matter format detected in the text, for a file whose
 * format is `frontmatter`. Such a collection reads YAML, TOML and JSON front matter alike, and an
 * existing file is saved back in the format it was read in.
 * @property {Map<number, string | null>} [integerSources] Source text of the integers in the file
 * that a `number` can’t represent exactly, keyed by the number they’re read as.
 * @property {ValueSourceMap} [valueSources] Source text of the values that the parsed content
 * can’t tell apart from others, e.g. a float that is a whole number.
 * @property {string} [leadingComment] Comments at the top of a YAML or TOML file, or of its front
 * matter, which are kept on a save.
 * @property {boolean} [hiddenBody] Whether the text below the front matter isn’t part of the parsed
 * content, because the front matter has a property of its own under the name of the body.
 * @property {boolean} [ambiguousLines] Whether the YAML document holds a character that only some
 * parsers take as a line break, so another parser can read other data from it.
 * @property {boolean} [ambiguousFrontMatter] Whether the front matter isn’t a map, so it’s dropped,
 * comes after blank lines, or has a line where another parser can end it and take the rest as the
 * body.
 */

/**
 * Content parsed from the text of an entry file, along with what it was parsed for and what is
 * remembered about the file.
 * @typedef {object} ParsedFileContentProps
 * @property {string} key What the content was parsed for: the CMS version and the CMS configuration
 * hash, either of which can change how a file is parsed.
 * @property {RawEntryContent} content Parsed content.
 */

/**
 * @typedef {ParsedFileContentProps & FileState} ParsedFileContent
 */

/**
 * Source text of a value that the parsed content can’t tell apart from others, so it can be saved
 * as it was read as long as it hasn’t been edited. A float that is a whole number, e.g. `10.0`, is
 * held as the same `number` as an integer.
 * @typedef {object} ValueSource
 * @property {any} value Value in the parsed content, e.g. `10`.
 * @property {string} source Source text of the value, e.g. `10.0`.
 */

/**
 * Source text of the values in a file that the parsed content can’t tell apart from others, keyed
 * by the key path of the value in the file, e.g. `price` or `items.0.price`.
 * @typedef {Record<string, ValueSource>} ValueSourceMap
 */

/**
 * Canonical metadata of entry/asset files as well as text file contents retrieved from a Git
 * repository, keyed with a file path.
 * @typedef {Record<string, RepositoryFileInfo>} RepositoryContentsMap
 */

/**
 * Entry file configuration.
 * @typedef {object} FileConfig
 * @property {FileExtension} extension File extension.
 * @property {FileFormat} format File format.
 * @property {FileFormat} [configuredFormat] Format given in the configuration, when it differs from
 * `format`: `frontmatter` for an existing file of a collection in that format, which is saved in
 * the front matter format detected in the file. A custom formatter is looked up by this format.
 * @property {string} [basePath] Normalized `folder` collection option, relative to the project root
 * folder. Entry collection only.
 * @property {string} [subPath] Normalized `path` collection option, relative to `basePath`. Entry
 * collection only.
 * @property {RegExp} [fullPathRegEx] Regular expression that matches full entry paths, taking the
 * i18n structure into account. Entry collection only.
 * @property {string} [fullPath] File path of the default locale. File/singleton collection, or
 * entry collection storing all the entries in one file.
 * @property {boolean} [arrayFile] Whether the entry collection stores all the entries in one file,
 * defined with the `file` option, as an array of objects.
 * @property {[string, string]} [fmDelimiters] Front matter delimiters.
 * @property {BodyFieldOptions} [bodyField] Body field options for front matter formats.
 * @property {FileConfig} [indexFile] Configuration for the collection’s special index file, when
 * it has an `extension` or `format` of its own. It shares everything else with the entries,
 * including `fullPathRegEx`, which matches both. Entry collection only.
 */

/**
 * File info being processed as {@link Entry} or {@link Asset}.
 * @typedef {object} BaseFileListItemProps
 * @property {FileSystemFileHandle} [handle] File handle. Local backend only.
 * @property {string} path File path.
 * @property {string} name File name, without a path.
 * @property {string} sha Git object ID (SHA-1 hash) for the file.
 * @property {number} size File size in bytes.
 * @property {string} [text] Raw text for a plaintext file, like HTML or Markdown.
 * @property {RepositoryFileMetadata} [meta] Metadata from the repository. Git backends only.
 * @property {ParsedFileContent} [parsed] Content parsed from the text of an entry file, restored
 * from the file cache. Git backends only.
 * @property {boolean} [fromBranch] Whether the file has been read from a pull request, so reading
 * it must not change what a save to the configured branch starts from.
 */

/**
 * Collection-level or file-level entry folder information.
 * @typedef {object} EntryFolderInfo
 * @property {string} collectionName Collection name.
 * @property {string} [fileName] Collection file name. File/singleton collection only.
 * @property {Record<InternalLocaleCode, string>} [filePathMap] File path map. The key is a locale,
 * and the value is the corresponding file path. File/singleton collection, or entry collection
 * storing all the entries in one file.
 * @property {string} [folderPath] Folder path. Entry collection only.
 * @property {Record<InternalLocaleCode, string>} [folderPathMap] Folder path map. Entry collection
 * only. Paths in `folderPathMap` are prefixed with a locale if the `multiple_root_folders` i18n
 * structure is used, or have the `{{locale}}` placeholder filled in if the collection `folder`
 * option has one, while `folderPath` is a bare collection `folder` path.
 */

/**
 * Global, collection-level, file-level or field-level asset folder information.
 * @typedef {object} AssetFolderInfo
 * @property {string | undefined} collectionName Collection name or `undefined` for the All Assets
 * and Global Assets folders as well as field-level asset folders in custom editor components.
 * @property {string} [fileName] Collection file name. File/singleton collection only.
 * @property {TypedFieldKeyPath} [typedKeyPath] Field key path for a field-level asset folder.
 * @property {boolean} [isIndexFile] Whether the asset folder is for the special index file used
 * specifically in Hugo. It works only for field-level asset folders in an entry collection.
 * @property {string[]} [localeFolderNames] Names of the locale folders that can precede
 * `internalPath`, for an entry-relative folder in a site using the `multiple_root_folders` i18n
 * structure, or stand in for the `{{locale}}` placeholder in `internalPath`, for an entry-relative
 * folder of a collection whose `folder` option has one. Unset when the site has no i18n
 * configuration.
 * @property {string} [componentName] Custom editor component name for a field-level asset folder,
 * registered with `CMS.registerEditorComponent()`.
 * @property {string | undefined} internalPath Folder path on the repository/filesystem, relative to
 * the project root directory. It can be a partial path if the collection’s `media_folder` property
 * is a relative path, because the complete path is entry-specific in that case; it’s then the
 * collection `folder` path, which may include the `{{locale}}` placeholder. It will be `undefined`
 * for the All Assets folder.
 * @property {string | undefined} [internalSubPath] Subfolder below the `internalPath`, relative to
 * the entry folder. It will be set when `entryRelative` is `true`.
 * @property {string | undefined} publicPath Absolute folder path that will appear in the public
 * URL, starting with `/`. It can be empty if the collection’s `public_folder` property is a
 * relative path, because the complete path cannot be easily determined. For an entry-relative
 * folder, it can also be relative to the entry, like `images` or `./images`, which a field value is
 * then built from as it is. It will be `undefined` for the All Assets folder.
 * @property {boolean} entryRelative Whether the `internalPath` is a relative path from the asset’s
 * associated entry.
 * @property {boolean} hasTemplateTags Whether the `internalPath` contains template tags like
 * `/assets/images/{{slug}}`, which require special handling like `entryRelative`.
 * @property {string} [label] Label for the asset folder. Asset collections only.
 * @property {string} [icon] Icon for the asset folder. Asset collections only.
 * @property {boolean} [readonly] Whether the folder is read-only, because the collection or
 * collection file it belongs to is, or the whole CMS is. Assets can’t be uploaded to, changed or
 * deleted from the folder then. Only set when `true`.
 * @property {boolean} [isAssetCollection] Whether the asset folder is for an asset collection.
 * @see https://decapcms.org/docs/collection-folder/#media-and-public-folder
 * @see https://sveltiacms.app/docs/media/internal#configuring-folder-paths
 */

/**
 * File info being processed as {@link Entry}.
 * @typedef {BaseFileListItemProps & { type: 'entry', folder: EntryFolderInfo }} BaseEntryListItem
 */

/**
 * File info being processed as {@link Asset}.
 * @typedef {BaseFileListItemProps & { type: 'asset', folder: AssetFolderInfo }} BaseAssetListItem
 */

/**
 * File info for Git configuration files, such as `.gitattributes`, `.gitkeep`, etc.
 * @typedef {BaseFileListItemProps & { type: 'config' }} BaseConfigListItem
 */

/**
 * Asset metadata file list item. See {@link AssetMetadata}.
 * @typedef {BaseFileListItemProps & { type: 'assetMetadata' }} BaseAssetMetadataListItem
 */

/**
 * Entry template file list item. See {@link EntryTemplate}.
 * @typedef {BaseFileListItemProps & { type: 'entryTemplate' }} BaseEntryTemplateListItem
 */

/**
 * Entry template, which pre-fills a new entry of an entry collection.
 * @typedef {object} EntryTemplate
 * @property {string} id File name without extension.
 * @property {string} collectionName Name of the collection the template is for.
 * @property {string} label Label. Falls back to the ID.
 * @property {string} [description] Description.
 * @property {Record<InternalLocaleCode, RawEntryContent>} content Field values keyed by locale, or
 * `_default` with i18n disabled, nested as in an entry file.
 */

/**
 * File list item that can be an entry, asset, config, asset metadata or entry template file.
 * @typedef {BaseEntryListItem | BaseAssetListItem | BaseConfigListItem |
 * BaseAssetMetadataListItem | BaseEntryTemplateListItem} BaseFileListItem
 */

/**
 * @typedef {object} BaseFileList
 * @property {BaseEntryListItem[]} entryFiles Entry file list.
 * @property {BaseAssetListItem[]} assetFiles Asset file list.
 * @property {BaseConfigListItem[]} configFiles Config file list.
 * @property {BaseAssetMetadataListItem[]} assetMetadataFiles Asset metadata file list.
 * @property {BaseEntryTemplateListItem[]} entryTemplateFiles Entry template file list.
 * @property {BaseFileListItem[]} allFiles All the file list combined.
 * @property {number} count Number of `allFiles`.
 */

/**
 * @typedef {object} I18nFileStructureMap
 * @property {boolean} i18nSingleFile Whether the i18n structure is a single file.
 * @property {boolean} i18nSingleFileDefaultRoot Whether the i18n structure is a single file with
 * the default locale content at the root level instead of under a locale key.
 * @property {boolean} i18nMultiFile Whether the i18n structure is multiple files.
 * @property {boolean} i18nMultiFolder Whether the i18n structure is multiple folders.
 * @property {boolean} i18nMultiRootFolder Whether the i18n structure is multiple folders with the
 * locale under the repository root.
 */

/**
 * Internal i18n configuration of a collection or collection file.
 * @typedef {object} InternalI18nOptions
 * @property {boolean} i18nEnabled Whether i18n is enabled for the collection or collection file.
 * @property {boolean} [canToggleLocales] Whether editors can enable and disable the non-default
 * locales of an entry through the UI, which is the case when the `initial_locales` option is set.
 * Otherwise, the entries are saved in all the locales.
 * @property {InternalLocaleCode[]} allLocales List of all available locales, or `['_default']` if
 * i18n is not enabled.
 * @property {InternalLocaleCode[]} initialLocales Locales to be enabled when creating a new entry
 * draft.
 * @property {InternalLocaleCode} defaultLocale Default locale, or `_default` if i18n is not
 * enabled.
 * @property {I18nFileStructure} structure File structure.
 * @property {I18nFileStructureMap} structureMap I18n structure map.
 * @property {{ key: string, value: string }} canonicalSlug See `canonical_slug` above.
 * @property {boolean} omitDefaultLocaleFromFilePath Whether to exclude the default locale from
 * entry file paths.
 * @property {boolean} omitDefaultLocaleFromPreviewPath Whether to exclude the default locale from
 * preview URL paths.
 * @property {boolean} fallbackPlaceholders Whether to show the default locale’s value as the
 * placeholder of an optional field left empty in another locale. See `fallback_placeholders` above.
 */

/**
 * Collection type. A folder collection in Netlify/Decap CMS is called an entry collection in
 * Sveltia CMS. We also support a special singleton collection type that is used for single files
 * not associated with any collection, such as a CMS configuration file.
 * @typedef {'entry' | 'file' | 'singleton'} CollectionType
 */

/**
 * Extra properties for a collection.
 * @typedef {object} CollectionExtraProps
 * @property {InternalI18nOptions} _i18n Internal i18n configuration combined with the top-level
 * configuration.
 */

/**
 * Extra properties for an entry collection.
 * @typedef {object} EntryCollectionExtraProps
 * @property {Extract<CollectionType, "entry">} _type Collection type.
 * @property {FileConfig} _file Entry file configuration.
 * @property {FieldKeyPath[]} _thumbnailFieldNames A list of field key paths, or file path templates
 * starting with a slash, to be used to find an entry thumbnail. See {@link Collection.thumbnail}
 * for details.
 * @property {CompanionCollectionMarker} [_companion] Set on the internal collection that stands for
 * a companion file, which the user never sees as a collection of its own.
 */

/**
 * What a companion file’s internal collection stands for.
 * @typedef {object} CompanionCollectionMarker
 * @property {string} collectionName Name of the parent collection.
 * @property {string} name Companion file name.
 * @property {string} label Companion file label.
 */

/**
 * A companion file of an entry collection.
 * @typedef {object} CompanionFileInfo
 * @property {string} name Companion file name.
 * @property {string} label Companion file label.
 * @property {string} collectionName Internal name of the companion file’s collection. Never show it
 * to the user, put it in a URL or a commit message, or pass it to a public API.
 */

/**
 * Normalized entry slug options of an entry collection, whether the `slug` option is a template
 * string or an object.
 * @typedef {object} InternalSlugOptions
 * @property {string} template Slug template to fill for a new entry. It’s the configured template,
 * the internal `{{fields._slug}}` tag when the slug is only given with the slug editor, or the
 * identifier field tag by default. An empty string when the slug is numbered automatically.
 * @property {boolean} editorRequired Whether the template takes the slug from the slug editor, in
 * which case the slug editor must be filled in. Otherwise, a filled-in slug editor takes over from
 * the template.
 * @property {{ create: boolean, update: boolean }} editable Whether the slug can be edited when an
 * entry is created, and once it has been saved.
 * @property {boolean} localized Whether each locale has a slug editor of its own, and every field
 * tag in the template is filled with the locale’s own value.
 * @property {boolean} autoIncrement Whether a new entry’s slug is the number after the highest one
 * among the entries of the collection, instead of a filled template.
 * @property {string} [hint] Short description shown with the slug editor.
 * @property {[string | RegExp, string]} [pattern] Validation format of the slug.
 */

/**
 * An entry collection definition.
 * @typedef {EntryCollection & EntryCollectionExtraProps & CollectionExtraProps}
 * InternalEntryCollection
 */

/**
 * Extra properties for a file/singleton collection.
 * @typedef {object} FileCollectionExtraProps
 * @property {Extract<CollectionType, "file" | "singleton">} _type Collection type.
 * @property {Record<string, InternalCollectionFile>} _fileMap File map with normalized collection
 * file definitions. The key is a file identifier.
 */

/**
 * A file/singleton collection definition.
 * @typedef {FileCollection & FileCollectionExtraProps & CollectionExtraProps}
 * InternalFileCollection
 */

/**
 * A singleton collection definition.
 * @typedef {object} InternalSingletonCollection
 * @property {'_singletons'} name Collection name.
 * @property {string} label Collection label.
 * @property {string} [label_singular] Singular collection label.
 * @property {(CollectionFile | CollectionDivider)[]} files Collection files. Can include dividers.
 */

/**
 * A collection definition.
 * @typedef {InternalEntryCollection | InternalFileCollection} InternalCollection
 */

/**
 * Extra properties for a collection file.
 * @typedef {object} ExtraCollectionFileProps
 * @property {FileConfig} _file Entry file configuration.
 * @property {InternalI18nOptions} _i18n Internal i18n configuration combined with the top-level and
 * collection-level configuration.
 */

/**
 * A collection file definition.
 * @typedef {CollectionFile & ExtraCollectionFileProps} InternalCollectionFile
 */

/**
 * Each locale’s content and metadata.
 * @typedef {object} LocalizedEntry
 * @property {string} slug Localized entry slug.
 * @property {string} path File path.
 * @property {FlattenedEntryContent} content Parsed, localized, flattened entry content.
 */

/**
 * Localized entry map keyed with a locale code. When i18n is not enabled with the site config,
 * there will be one single property named `_default`.
 * @typedef {Record<InternalLocaleCode, LocalizedEntry>} LocalizedEntryMap
 */

/**
 * What was read from the files of a pull request, which a save to its branch starts from, kept
 * apart from what is remembered about the files on the configured branch.
 * @typedef {object} BranchFileRecord
 * @property {Map<string, FileState>} states What is remembered about each file, keyed by path.
 * @property {Map<string, any[] | null>} arrayItems Items of each file storing all the entries of an
 * entry collection, keyed by path.
 * @property {Map<number, string | null>} integerSources Source text of the integers in the files
 * that a `number` can’t represent exactly.
 */

/**
 * Entry properties.
 * @typedef {object} EntryProps
 * @property {string} id Unique entry ID mainly used on the cross-collection search page, where the
 * `sha`, `slug` or `fileName` property may duplicate.
 * @property {string} slug The slug of the default locale.
 * @property {string} subPath File name for a file/singleton collection, or file path without an
 * extension for an entry collection. Same as `slug` in most cases.
 * @property {LocalizedEntryMap} locales Localized entry map.
 * @property {number} [arrayIndex] Position of the entry in the array stored in the file, for an
 * entry collection storing all the entries in one file. The `slug` and `subPath` are the same
 * number as a string.
 * @property {BranchFileRecord} [branchFileRecord] What was read from the branch the entry comes
 * from. Only an entry read from a pull request has it.
 */

/**
 * Entry item.
 * @typedef {EntryProps & RepositoryFileMetadata} Entry
 */

/**
 * Search result for an entry.
 * @typedef {object} EntrySearchResult
 * @property {string} id ID of the entry, which keys the result in the list, so a row keeps showing
 * the same entry when the results are reordered.
 * @property {Entry} entry Entry that matched the search terms.
 * @property {number} points Points scored for the entry based on matches.
 * @property {EntrySearchMatch[]} matches Collections the entry is found in, which the result is
 * shown with. Empty if nothing matches.
 */

/**
 * Collection an entry is found in by a search.
 * @typedef {object} EntrySearchMatch
 * @property {InternalCollection} collection Collection.
 * @property {InternalLocaleCode} [locale] First matching locale, if a field value matches.
 * @property {FieldKeyPath} [keyPath] First matching key path, if a field value matches.
 */

/**
 * Entry backlink information.
 * @typedef {object} EntryBacklink
 * @property {string} collectionName Source collection name.
 * @property {string} collectionLabel Source collection label.
 * @property {string} [fileName] Source collection file name, for file/singleton collections.
 * @property {string} fieldLabel Relation field label.
 * @property {Entry} entry Source entry referencing the target.
 * @property {string} summary Display summary for the source entry.
 */

/**
 * Field that owns a value stored under a key path without a field configuration of its own, like a
 * KeyValue pair. See `getValueOwnerField()`.
 * @typedef {object} OwnerField
 * @property {FieldKeyPath} keyPath Key path of the field.
 * @property {Field} fieldConfig Field configuration.
 */

/**
 * Flattened `RawEntryContent` object.
 * @typedef {Record<FieldKeyPath, any>} FlattenedEntryContent - where key is a key path and value is
 * the corresponding field value.
 * @see https://www.npmjs.com/package/flatten
 */

/**
 * File to be uploaded and its target asset folder information.
 * @typedef {object} EntryFileItem
 * @property {File} file File to be uploaded.
 * @property {AssetFolderInfo | undefined} folder Target asset folder information.
 * @property {string} [subfolderPath] Path of the subfolder below the target folder that the file is
 * saved to, relative to it, when the file was picked while browsing a subfolder in the asset
 * picker. Empty or `undefined` for the folder root.
 * @property {boolean} replace Whether to replace the existing file if there’s a file with the same
 * name in the target folder.
 * @property {AssetNameTemplate} [nameTemplate] Template to name the file with when the entry is
 * saved, if the `filename_template` media library option is set. It’s removed once the file is
 * renamed by hand, and not set for a file replacing an existing one, which keeps its name.
 * @property {AssetMetadata} [metadata] Metadata to save along with the file, e.g. the credit of a
 * stock photo, if the `metadata` media library option is enabled.
 */

/**
 * Template to name an uploaded file with, along with the values that must stay the same from the
 * name shown while editing to the one saved.
 * @typedef {object} AssetNameTemplate
 * @property {string} template The `filename_template` media library option.
 * @property {boolean} [slugificationEnabled] Whether the filled name is slugified, according to the
 * `slugify_filename` media library option.
 * @property {Map<string, string>} randomValues Random values generated for the tags so far, such
 * as the one for a `{{uuid}}` tag.
 * @property {Record<string, string>} dateTimeParts Date/time parts of the time the file was added.
 */

/**
 * Flattened entry file list object, where key is a blob URL, and value is be a file to be uploaded
 * and its target asset folder.
 * @typedef {Record<string, EntryFileItem>} EntryFileMap
 */

/**
 * Validation state of a field value. The key is a validation property name, and the value is a
 * boolean. These are the same properties as the native HTML5 constraint validation, plus custom
 * widget validation support and the messages of validators registered with
 * `CMS.registerValidator()`. The `validatorMessages` property is only set when there are any, and
 * the ones about the whole entry are kept under the `_entry` key.
 * @typedef {Record<string, boolean> & { customErrorMessage?: string,
 * validatorMessages?: string[] }} EntryValidityState
 * @see https://developer.mozilla.org/en-US/docs/Web/API/ValidityState
 */

/**
 * Flattened entry validity state object, where key is a key path, but value will be the value’s
 * validity.
 * @typedef {Record<FieldKeyPath, EntryValidityState>} FlattenedEntryValidityStateMap
 */

/**
 * Flattened entry expander state object, where key is a key path, but value will be the field’s
 * expander UI state.
 * @typedef {Record<FieldKeyPath, boolean>} FlattenedEntryExpanderStateMap
 */

/**
 * Key is a locale code, value is whether to enable/disable the locale’s content output.
 * @typedef {Record<InternalLocaleCode, boolean>} LocaleStateMap
 */

/**
 * Locale slug map.
 * @typedef {Record<InternalLocaleCode, string | undefined>} LocaleSlugMap
 */

/**
 * Locale content map.
 * @typedef {Record<InternalLocaleCode, FlattenedEntryContent>} LocaleContentMap
 */

/**
 * Flattened validation messages map, where key is a key path and value is the list of translated
 * error message strings for that field.
 * @typedef {Record<FieldKeyPath, string[]>} FlattenedValidationMessagesMap
 */

/**
 * Locale validation messages map.
 * @typedef {Record<InternalLocaleCode, FlattenedValidationMessagesMap>} LocaleValidationMessagesMap
 */

/**
 * Locale validity map.
 * @typedef {Record<InternalLocaleCode, FlattenedEntryValidityStateMap>} LocaleValidityMap
 */

/**
 * Locale expander map.
 * @typedef {Record<InternalLocaleCode, FlattenedEntryExpanderStateMap>} LocaleExpanderMap
 */

/**
 * Names of the field groups selected in the Object fields, List items and rich text editor
 * components, keyed by the key path of the object or item, or the key path prefix of the component,
 * then by the name of the variable type the group belongs to, or an empty string without one. The
 * type can differ between the locales, which share the selections.
 * @typedef {Record<string, Record<string, string>>} FieldGroupSelectionMap
 */

/**
 * Expander states of a list’s items, in list order, which a List field manipulates along with its
 * values. An existing item is represented by its index before the manipulation, which carries its
 * own state and those of the objects and lists nested in it; a new item is represented by its own
 * state, e.g. `true` to show it expanded.
 * @typedef {(number | boolean)[]} ExpanderStateList
 */

/**
 * Values of an Object field removed from an entry draft, in each locale they were removed from,
 * keyed by their key path relative to the object’s, e.g. `.title` for `seo.title`, so they can be
 * put back even if the object has moved since.
 * @typedef {Record<InternalLocaleCode, Record<string, any>>} RemovedObjectValues
 */

/**
 * Text held back by the rich text editors in a list item or Object field removed from an entry
 * draft, in each locale, keyed like {@link RemovedObjectValues}. The key is empty for a list item
 * that is the rich text itself.
 * @typedef {Record<InternalLocaleCode, Record<string, string>>} RemovedHeldValues
 */

/**
 * Item removed from a List field with subfields, which is shown in its place with a button to
 * restore it until the editor is closed.
 * @typedef {object} RemovedListItem
 * @property {string} id Unique ID, to key the item with.
 * @property {number} index Position in the list the item is restored to: the index of the item
 * it’s shown before, or the item count if it’s shown after every item.
 * @property {Record<InternalLocaleCode, any>} values Item value in each locale it was removed
 * from.
 * @property {RemovedHeldValues} [heldValues] Text held back in the item, as returned by
 * `getRemovedHeldValues()`.
 * @property {boolean} expanded Whether the item was expanded.
 * @property {[suffix: string, state: boolean][]} nestedExpanderStates Expander states of the
 * objects and lists nested in the item, as returned by `getNestedExpanderStates()`.
 * @property {[suffix: string, selection: FieldGroupSelectionMap[string]][]}
 * [fieldGroupSelections] Selected field groups of the item and the objects and lists nested in it,
 * as returned by `getItemFieldGroupSelections()`.
 */

/**
 * Draft of a companion file of an entry, given with the `companion_files` option.
 * @typedef {object} CompanionFileDraft
 * @property {string} name Companion file name.
 * @property {string} label Label of the companion file.
 * @property {EntryDraft} draft Draft of the companion file.
 */

/**
 * Entry draft.
 * @typedef {object} EntryDraft
 * @property {string} id Unique draft ID. For a new entry, it’s a randomly-generated UUID. For an
 * existing entry, it’s the same as the corresponding {@link Entry} ID.
 * @property {number} createdAt Timestamp of the draft creation.
 * @property {boolean} isNew `true` if it’s a new entry draft in an entry collection.
 * @property {boolean} isIndexFile Whether the corresponding entry is the collection’s special index
 * file used specifically in Hugo.
 * @property {boolean} canPreview Whether the entry draft can show the preview pane.
 * @property {boolean} [canLivePreview] Whether the preview pane shows the entry’s page, updated as
 * the draft is edited. See the `editor.live_preview` option.
 * @property {boolean} canShowSecondPane Whether the entry draft can show the second pane.
 * @property {EditorPreviewSize[]} [previewSizes] Sizes given in the `editor.preview_sizes`
 * option that applies to the entry, if any.
 * @property {boolean} canUseAssistant Whether the AI Assistant panel is offered for the entry
 * draft, as the `editor.assistant` option allows.
 * @property {boolean} [canSearchWeb] Whether users can have the AI Assistant search the web, as
 * the `web_search` option of `editor.assistant` allows.
 * @property {string[]} assistantInstructions Instructions for the AI Assistant in the
 * `editor.assistant` option, from those for the whole site to the most specific ones.
 * @property {string} collectionName Collection name, or `_singletons` for a singleton file.
 * @property {InternalCollection} collection Collection details, or pseudo-collection for a
 * singleton file.
 * @property {string} [fileName] Collection file name. File/singleton collection only.
 * @property {InternalCollectionFile} [collectionFile] File details. File/singleton collection only.
 * @property {Field[]} fields Field definition for the collection or collection file. If index file
 * inclusion is enabled and the draft is the index file, it will be the index file’s fields.
 * @property {Entry} [originalEntry] Original entry or `undefined` if it’s a new entry draft.
 * @property {InternalLocaleCode} defaultLocale Default locale code.
 * @property {LocaleStateMap} originalLocales Original locale state at the time of draft creation.
 * @property {LocaleStateMap} currentLocales Current locale state.
 * @property {LocaleSlugMap} originalSlugs Key is a locale code, value is the original slug.
 * @property {LocaleSlugMap} currentSlugs Key is a locale code, value is the current slug.
 * @property {string} [originalPath] Folder the entry is stored in, relative to the collection
 * folder, at the time of draft creation. Only set when the collection’s `meta.path` option is
 * enabled. An empty string for the collection’s root folder.
 * @property {string} [currentPath] Folder the entry will be stored in, relative to the collection
 * folder, as edited with the path editor. Only set when the collection’s `meta.path` option is
 * enabled.
 * @property {boolean} [pathPicked] Whether the folder has been picked by hand, or otherwise worked
 * out exactly, as for a duplicate. Otherwise a new entry’s folder is only the preselected one, so
 * the folders the collection’s `path` option adds aren’t added twice.
 * @property {LocaleContentMap} originalValues Key is a locale code, value is a flattened object
 * containing all the original field values.
 * @property {LocaleContentMap} currentValues Key is a locale code, value is a flattened, proxified
 * object containing all the current field values while editing.
 * @property {LocaleContentMap} extraValues Key is a locale code, value is a flattened object
 * containing field values in rich text editor components.
 * @property {Record<InternalLocaleCode, Record<FieldKeyPath, string>>} [heldValues] Key is a locale
 * code, value is an object containing the text of the rich text fields whose last change is held
 * back, as it would make code run. The change isn’t in `currentValues` or `extraValues`.
 * @property {EntryFileMap} files Files to be uploaded.
 * @property {Record<string, EditableAssetMetadata>} [assetMetadata] Metadata edits made in a File
 * or Image field to the saved assets the entry uses, keyed by asset path, which are saved along
 * with the entry. Those of an unsaved file go in its {@link EntryFileItem}.
 * @property {LocaleValidityMap} validities Key is a locale code, value is a flattened object
 * containing validation results of all the current field values while editing.
 * @property {LocaleValidationMessagesMap} validationMessages Key is a locale code, value is a
 * flattened object containing the translated validation error messages for each field.
 * @property {LocaleExpanderMap} expanderStates Key is a locale code, value is a flattened object
 * containing the expander UI state.
 * @property {FieldGroupSelectionMap} [fieldGroupSelections] Field groups selected in the Object
 * fields, List items and rich text editor components, shared by the locales. It’s UI state only,
 * not part of the entry.
 * @property {Record<LocaleCode, boolean | 'readonly'>} slugEditor Whether to show the slug editor
 * for each locale.
 * @property {boolean} interacted Whether the user has manually interacted with the entry editor.
 * This prevents auto-backup from triggering when only programmatic changes (e.g. Lexical markdown
 * reformatting) have occurred.
 * @property {boolean} [restorePending] Whether the user is being asked whether to restore a backup
 * of the draft. The draft is read-only until the user has answered, so the edits made in the
 * meantime can’t be lost to the restore, or replace the backup on offer. The editor can still be
 * scrolled, so the user can look through the entry before deciding.
 * @property {PendingEntry[]} pendingEntries Entries created from a Relation field while editing
 * this entry, to be saved along with it.
 * @property {boolean} [prefilled] Whether the entry was opened with values given in the URL, which
 * anyone can craft, so its preview is always sanitized. It stays so once the entry is saved, as
 * long as the editor is open.
 * @property {CompanionFileDraft[]} [companionFiles] Drafts of the companion files given with the
 * `companion_files` option of the collection, edited and saved along with this one. Only the main
 * file’s draft has them.
 * @property {string} [activeFile] Name of the companion file shown in the editor, or an empty
 * string for the main file.
 * @property {string} [templateId] ID of the template picked for a new entry, or an empty string for
 * a blank entry. Missing if none has been picked, in which case the collection’s default template
 * applies.
 * @property {LocaleContentMap} [defaultValues] Values the default value providers give a new entry,
 * for every locale, flattened. They’re applied when a locale is enabled or a default value is
 * restored. Not kept in the backup of the draft.
 * @property {QuickAddHost} [quickAddHost] Entry the pending entries go along with, when this is
 * the draft of an entry being added with a quick-add dialog. Missing from any other draft, which
 * is its own host.
 */

/**
 * The entry being edited in the editor, which the entries created with quick-add dialogs, nested
 * ones included, are saved along with.
 * @typedef {object} QuickAddHost
 * @property {string} collectionName Name of the collection the entry belongs to.
 * @property {boolean} workflow Whether the entry is saved through Editorial Workflow, which takes
 * the new entries into its pull request.
 * @property {string} [branch] Workflow branch of the entry’s pull request, if it already has one,
 * which may hold entries created from it earlier.
 * @property {string[]} entryIds IDs of the entry and, in a nested quick-add dialog, the entries
 * being edited in the dialogs it was opened from, none of which can be edited from a dialog.
 */

/**
 * An entry created or edited with the quick-add dialog of a Relation field while another entry is
 * being edited. It’s kept on that entry’s draft and saved in the same commit as the entry, rather
 * than on its own, so the two never go out of sync. Everything needed to commit it is prepared as
 * soon as it’s added, because the preparation replaces the blob URLs in the content with asset
 * paths, which can only be done once. The `preSave` event hooks are the exception: they’re only
 * called when the entry is committed, so they don’t run for an entry that is discarded along with
 * the draft.
 * @typedef {object} PendingEntry
 * @property {string} collectionName Name of the collection the entry belongs to.
 * @property {Entry} entry Entry as it will be saved.
 * @property {FileChange[]} changes File changes to be committed along with the parent entry.
 * @property {Asset[]} savingAssets Assets to be saved along with the entry.
 * @property {any[]} values Values the Relation field that created the entry stores for it, in any
 * of the parent entry’s locales. The entry is only saved while one of them is still there.
 * @property {Entry} [baseEntry] Existing entry the changes were made to, as it was when the edit
 * started, so the save can tell whether someone else has changed it since. Missing from a new
 * entry.
 * @property {EntryDraftValues} [source] Values of the dialog’s draft, blob URLs included, so the
 * entry can be opened in the dialog again. Missing from an entry added before it was introduced.
 */

/**
 * An entry a Relation field can refer to before it’s among the entries of its collection: one
 * pending on the draft being edited, see {@link PendingEntry}, or one riding along in the pull
 * request the draft’s host entry has been saved to, see {@link CompanionEntry}. An existing entry
 * takes the place of its saved version.
 * @typedef {Pick<PendingEntry, 'collectionName' | 'entry'>} UnlistedEntry
 */

/**
 * The values of an entry draft that a backup restores, see {@link EntryDraftBackup}.
 * @typedef {Pick<EntryDraftBackup, 'currentLocales' | 'currentSlugs' | 'currentPath' |
 * 'pathPicked' | 'currentValues' | 'heldValues' | 'files' | 'assetMetadata' | 'prefilled' |
 * 'templateId'>} EntryDraftValues
 */

/**
 * The backup of a companion file of an entry, held in the backup of the main file.
 * @typedef {EntryDraftValues & { name: string, baseEntry?: Entry, missing?: boolean }
 * } CompanionFileBackup
 * The `name` is that of the companion file. The `missing` flag tells that the file didn’t exist
 * when the backup was made.
 */

/**
 * Entry draft backup, which is a subset of {@link EntryDraft} plus metadata.
 * @typedef {object} EntryDraftBackup
 * @property {Date} timestamp When the backup was created.
 * @property {string} cmsConfigVersion The SHA-1 hash of the CMS configuration file, which tells
 * whether the configuration has been changed since, so the backup may no longer fit it.
 * @property {string} collectionName Collection name.
 * @property {string} slug The `subPath` of an existing entry, which is unique in the collection
 * unlike its slug, or the file name for a collection file. The index file name for a new index
 * file, or `?_draft=` followed by the draft ID for any other new entry. A backup taken before the
 * `subPath` was used is stored under the entry slug, and one of a new entry taken before the draft
 * ID was used under an empty string.
 * @property {LocaleStateMap} currentLocales Current locale state.
 * @property {LocaleSlugMap} currentSlugs Key is a locale code, value is the current slug.
 * @property {string} [currentPath] Folder the entry will be stored in, relative to the collection
 * folder, as edited with the path editor. Only set when the collection’s `meta.path` option is
 * enabled. Missing from a backup taken before it was introduced.
 * @property {boolean} [pathPicked] Whether the folder has been picked by hand. See
 * {@link EntryDraft}. Missing if it hasn’t been.
 * @property {LocaleContentMap} currentValues Key is a locale code, value is a flattened object
 * containing all the current field values while editing.
 * @property {Record<InternalLocaleCode, Record<FieldKeyPath, string>>} [heldValues] Text of the
 * rich text fields whose last change is held back. See {@link EntryDraft}. Missing from a backup
 * taken before it was introduced.
 * @property {EntryFileMap} files Files to be uploaded.
 * @property {Record<string, EditableAssetMetadata>} [assetMetadata] Metadata edits made to the
 * saved assets the entry uses, keyed by asset path. Missing from a backup taken before they were
 * introduced.
 * @property {boolean} [prefilled] Whether the entry was opened with values given in the URL. See
 * {@link EntryDraft}.
 * @property {string} [templateId] ID of the template picked for a new entry. See
 * {@link EntryDraft}.
 * @property {PendingEntry[]} [pendingEntries] Entries created from a Relation field, to be saved
 * along with the entry. Missing from a backup taken before they were introduced.
 * @property {Entry} [baseEntry] Existing entry the edits were made to, as it was when the draft was
 * opened. Missing from a backup of a new entry, and from one taken before it was introduced.
 * @property {CompanionFileBackup[]} [companionFiles] Companion files to be restored, if the entry
 * has any to be saved.
 */

/**
 * Commit action to perform. It should match GitLab’s commit action types. The `move` action can be
 * combined with a content update, not just a moving/renaming of the file.
 * @typedef {'create' | 'update' | 'move' | 'delete'} CommitAction
 * @see https://docs.gitlab.com/ee/api/commits.html#create-a-commit-with-multiple-files-and-actions
 */

/**
 * File entry to be created, updated or deleted.
 * @typedef {object} FileChange
 * @property {CommitAction} action Commit action.
 * @property {string} path File path.
 * @property {string} [previousPath] Original path to a file being moved. Required when the commit
 * `action` is `move`.
 * @property {string} [previousSha] Git object ID (SHA-1 hash) for the original file being updated,
 * moved or deleted.
 * @property {string} [slug] Entry slug or `undefined` for an asset.
 * @property {string | File} [data] File data. `undefined` for a deleted file, or a file object for
 * a new or updated file. It can also be a string for a text file like Markdown or HTML, which is
 * automatically converted to a Blob.
 * @property {ArrayItemTarget} [arrayItem] Item that an `update` or `delete` change applies to, in
 * a file storing all the entries of an entry collection. The `data` of an `update` or `create`
 * change is then the item alone, and a `create` change adds it to the end of the array. The changes
 * made to the same file are combined into one before being committed.
 * @property {ArrayItemTarget[]} [arrayOrder] Items in a file storing all the entries of an entry
 * collection, in their new order. The items take the positions the listed items occupy now.
 */

/**
 * Item in a file storing all the entries of an entry collection, which a {@link FileChange} applies
 * to.
 * @typedef {object} ArrayItemTarget
 * @property {number} index Position of the item in the array, as the user has seen it.
 * @property {LocalizedEntryMap} [locales] Content of the item as the user has seen it. The change
 * is refused if the item at the position has been changed since, e.g. by someone else, so that it
 * doesn’t overwrite another item. `undefined` to skip the check.
 */

/**
 * Subset of the promise-based API of Node’s `fs` module that isomorphic-git uses, implemented on
 * top of the File System Access API for the local backend’s Git commits. The paths are relative to
 * the repository root.
 * @typedef {object} GitFileSystem
 * @property {(path: string, options?: string | { encoding?: string }) => Promise<any>} readFile
 * Read a file, as a `Buffer`, or a string if the `utf8` encoding is given.
 * @property {(path: string, data: string | Uint8Array) => Promise<void>} writeFile Write a file.
 * The parent directory must exist.
 * @property {(path: string, data: string) => Promise<void>} appendFile Add to the end of a file.
 * Not used by isomorphic-git.
 * @property {(path: string) => Promise<void>} mkdir Create a directory. The parent directory must
 * exist.
 * @property {(path: string) => Promise<void>} rmdir Remove an empty directory.
 * @property {(path: string) => Promise<void>} unlink Remove a file.
 * @property {(path: string) => Promise<string[]>} readdir List the names in a directory.
 * @property {(path: string) => Promise<GitFileStats>} stat Get the stats of a file or directory.
 * @property {(path: string) => Promise<GitFileStats>} lstat Same as `stat`, as there are no
 * symbolic links.
 * @property {(path: string) => Promise<never>} readlink Not supported.
 * @property {(target: string, path: string) => Promise<never>} symlink Not supported.
 */

/**
 * Stats of a file or directory in a {@link GitFileSystem}.
 * @typedef {object} GitFileStats
 * @property {number} mode File mode.
 * @property {number} size Size in bytes.
 * @property {number} mtimeMs Last modified time.
 * @property {number} ctimeMs Same as `mtimeMs`, as the File System API doesn’t tell.
 * @property {number} ino Always `0`.
 * @property {number} uid Always `0`.
 * @property {number} gid Always `0`.
 * @property {number} dev Always `0`.
 * @property {() => boolean} isFile Whether it’s a file.
 * @property {() => boolean} isDirectory Whether it’s a directory.
 * @property {() => boolean} isSymbolicLink Always `false`.
 */

/**
 * Type of a Git object.
 * @typedef {'commit' | 'tree' | 'blob' | 'tag'} GitObjectType
 */

/**
 * Git object read from a repository.
 * @typedef {object} GitObject
 * @property {GitObjectType} type Type.
 * @property {Uint8Array} content Content, without the header.
 */

/**
 * Parsed Git pack index file.
 * @typedef {object} GitPackIndex
 * @property {number[]} fanout Number of objects whose ID starts with a byte up to each value.
 * @property {Uint8Array} oids Sorted object IDs, 20 bytes each.
 * @property {Float64Array} offsets Offset of each object in the pack file, in the order of `oids`.
 */

/**
 * Git pack file along with its index.
 * @typedef {object} GitPack
 * @property {GitPackIndex} index Index.
 * @property {File} file Pack file.
 * @property {Float64Array} [sortedOffsets] Offsets of the objects in the order they appear in the
 * file, to find where an object ends.
 */

/**
 * Entry in a Git index file.
 * @typedef {object} GitIndexEntry
 * @property {string} path File path, relative to the repository root.
 * @property {number} mode File mode, e.g. `0o100644`.
 * @property {string} oid Object ID of the file content.
 * @property {number} stage Merge stage: `0` normally, or `1` to `3` for a file with a conflict.
 * @property {Uint8Array} raw The entry as stored in the file, including its stats and padding.
 */

/**
 * Parsed Git index file.
 * @typedef {object} GitIndex
 * @property {number} version Format version.
 * @property {GitIndexEntry[]} entries Entries. Empty if the version isn’t 2.
 * @property {string[]} extensions Signatures of the extensions.
 * @property {Map<string, string>} [cacheTree] Object IDs of the trees Git has cached in the
 * index, keyed by directory path, which is an empty string for the root. Only the trees still
 * valid are included.
 */

/**
 * Entry in a Git tree object.
 * @typedef {object} GitTreeEntry
 * @property {string} mode Mode, e.g. `100644`, or `40000` for a subtree.
 * @property {string} path Name.
 * @property {string} oid Object ID.
 * @property {'blob' | 'tree' | 'commit'} type Object type.
 */

/**
 * Directory in the tree that index entries make up, before the tree objects are built.
 * @typedef {object} GitTreeDirectory
 * @property {GitTreeEntry[]} files Entries for the files in the directory.
 * @property {Map<string, GitTreeDirectory>} dirs Subdirectories, keyed by name.
 */

/**
 * Rule in a `.gitattributes` file that sets or unsets the `filter` attribute, which Git LFS uses
 * with the `lfs` value.
 * @typedef {object} GitFilterRule
 * @property {RegExp} regex Regular expression matching the paths the rule applies to, relative to
 * the directory of the file.
 * @property {boolean} lfs Whether the rule makes the files tracked with Git LFS.
 */

/**
 * Git tree built from index entries.
 * @typedef {object} GitTreeNode
 * @property {string} oid Object ID.
 * @property {GitTreeEntry[]} entries Entries, in Git’s order.
 * @property {Map<string, GitTreeNode>} subtrees Subtrees, keyed by name.
 */

/**
 * Reason the local backend can’t commit the user’s changes to Git.
 * - `unsupported_repository`: The repository uses a format the CMS doesn’t support, e.g. a linked
 * worktree, SHA-256 object IDs, the reftable format, or an index version other than 2.
 * - `missing_identity`: The repository’s configuration doesn’t have `user.name` and `user.email`.
 * - `locked`: Another Git process is using the index.
 * - `operation_in_progress`: An operation that has to be finished or aborted is in progress, or a
 * file has a conflict; the detail is the {@link LocalGitOperation}.
 * - `detached_head`: No branch is checked out.
 * - `staged_changes`: The user has staged changes of their own.
 * - `lfs`: A saved file is tracked with Git LFS.
 * - `error`: An unexpected error occurred.
 * @typedef {'unsupported_repository' | 'missing_identity' | 'locked' | 'operation_in_progress' |
 * 'detached_head' | 'staged_changes' | 'lfs' | 'error'} LocalGitSkipReason
 */

/**
 * Git operation in progress that keeps the local backend from committing: `merge`, `rebase`,
 * `cherry_pick`, `revert`, `am` (`git am`), or `conflict` for files with a conflict left by any of
 * them.
 * @typedef {'merge' | 'rebase' | 'cherry_pick' | 'revert' | 'am' | 'conflict'} LocalGitOperation
 */

/**
 * Git author identity.
 * @typedef {object} LocalGitAuthor
 * @property {string} name Name.
 * @property {string} email Email address.
 */

/**
 * Author and time of a Git commit, in the shape isomorphic-git takes.
 * @typedef {object} LocalGitSignature
 * @property {string} name Name.
 * @property {string} email Email address.
 * @property {number} timestamp Time in seconds since the epoch.
 * @property {number} timezoneOffset Time zone offset in minutes, as returned by
 * `Date.prototype.getTimezoneOffset()`.
 */

/**
 * Whether the local backend can commit the user’s changes to Git right now.
 * @typedef {object} LocalGitStatus
 * @property {boolean} ready Whether the changes can be committed.
 * @property {LocalGitSkipReason} [reason] Why they can’t be.
 * @property {string} [detail] Details on the reason, e.g. the path of a file tracked with Git LFS,
 * or an error message.
 * @property {LocalGitAuthor} [author] Author of the commits, if known.
 * @property {string} [branch] Full name of the current branch, e.g. `refs/heads/main`, if known.
 */

/**
 * Repository the local backend commits to, as inspected before the changes are saved.
 * @typedef {object} LocalGitRepository
 * @property {any} git Isomorphic-git module, from the `git` chunk.
 * @property {GitFileSystem} fs File system.
 * @property {FileSystemDirectoryHandle} gitDirHandle Handle of the `.git` directory.
 * @property {{ readObject: (oid: string) => Promise<GitObject | undefined> }} reader Object
 * reader.
 * @property {string} branch Full name of the current branch.
 * @property {LocalGitAuthor} author Author of the commit.
 * @property {string} [headOid] ID of the current commit. `undefined` if the branch has no commits.
 * @property {string} [headTreeOid] ID of the current commit’s tree.
 * @property {GitIndex} index Index as inspected.
 * @property {ArrayBuffer} [indexBuffer] Content of the index file as inspected, to put it back if
 * the commit fails. `undefined` if the repository had no index.
 * @property {GitTreeNode} indexTree Tree built from the index as inspected.
 * @property {boolean} autocrlf Whether `core.autocrlf` is `true` or `input`, which makes Git store
 * text with LF line endings.
 * @property {boolean} ignoreCase Whether `core.ignorecase` is `true`, which makes Git match the
 * patterns in `.gitattributes` case-insensitively.
 */

/**
 * Result of inspecting a repository the local backend commits to.
 * @typedef {LocalGitStatus & { repository?: LocalGitRepository }} LocalGitInspection
 */

/**
 * Notice for the user when their changes have been saved but not committed.
 * @typedef {object} LocalGitNotice
 * @property {LocalGitSkipReason} reason Reason.
 * @property {string} [detail] Details on the reason.
 */

/**
 * Toast notification state for content/asset updates.
 * @typedef {object} UpdateToastState
 * @property {number} count The number of items.
 * @property {boolean} saved Whether the items have been created or updated.
 * @property {boolean} moved Whether the items have been moved.
 * @property {boolean} renamed Whether the items have been renamed.
 * @property {boolean} deleted Whether the items have been deleted.
 * @property {boolean} [folderCreated] Whether a subfolder has been created in an asset folder.
 * @property {boolean} [folderRenamed] Whether a subfolder of an asset folder has been renamed.
 * @property {boolean} [folderDeleted] Whether a subfolder of an asset folder has been deleted.
 * @property {boolean} [deletionPending] Whether the removal awaits publication rather than having
 * taken effect, which is how Editorial Workflow deletes a published entry.
 * @property {boolean} [discarded] Whether the items’ unpublished changes have been thrown away,
 * leaving the published version on the site.
 * @property {boolean} [deletionCancelled] Whether a pending removal has been called off, leaving
 * the items on the site.
 * @property {boolean} [alreadyPublished] Whether an Open Authoring contributor’s entry turned out
 * to have been published by a maintainer when its status was changed, which closes the editor.
 * @property {boolean} [submitted] Whether the items have been saved to a pull request to be
 * reviewed rather than committed to the configured branch, which is how the Asset Library uploads
 * files under Editorial Workflow.
 * @property {boolean} published Whether the items have been published. This is `true` only when
 * automatic deployments are enabled and triggered.
 */

/**
 * Asset to be uploaded.
 * @typedef {object} UploadingAssets
 * @property {AssetFolderInfo | undefined} folder Target asset folder info.
 * @property {string} [subfolderPath] Path of the subfolder below the target folder’s
 * `internalPath` that the files are saved to, relative to it. Empty or `undefined` for the folder
 * root.
 * @property {File[]} files File list.
 * @property {Asset[]} [originalAssets] Assets the user picked to be replaced. Each file replaces
 * the asset at the same index, taking over its name and path, so an asset can be replaced with a
 * file that’s named differently.
 * @property {boolean} [replaceDuplicates] Whether a file that has the same name as an existing
 * asset in the target folder overwrites it. Otherwise the file is saved under a unique name.
 * @property {boolean} [clearMetadata] Whether to delete the metadata of the assets being replaced,
 * such as the credit of a stock photo, which is kept otherwise.
 * @property {FileChange[]} [metadataChanges] Changes to the metadata files of the assets being
 * replaced, to be committed along with the files.
 * @property {ImageEdit} [imageEdit] What has been done to the image being replaced, if the file is
 * an edited copy of it.
 */

/**
 * Asset to be moved.
 * @typedef {object} MovingAsset
 * @property {Asset} asset Asset.
 * @property {string} path New file path.
 * @property {AssetFolderInfo} [folder] Asset folder the file is moved to, when it’s another one
 * than the asset’s own. Default: the asset’s folder.
 */

/**
 * Asset properties.
 * @typedef {object} AssetProps
 * @property {File} [file] File object. Unsaved files only.
 * @property {FileSystemFileHandle} [handle] File handle. Local backend only.
 * @property {string} [blobURL] Blob URL for the asset. It’s a temporary URL for a remote file being
 * fetched or a local file being uploaded. Or `undefined` if the URL is not generated yet.
 * @property {string} name File name.
 * @property {string} path File path.
 * @property {string} sha Git object ID (SHA-1 hash) for the file.
 * @property {number} size File size in bytes.
 * @property {Date} [lastModified] When the file was last modified on the disk. Local backend only,
 * where Git’s commit date isn’t available; it can differ from that date, e.g. after a checkout.
 * @property {AssetKind} kind Basic file type.
 * @property {string} [text] Raw text for a plaintext file, like HTML or Markdown.
 * @property {AssetFolderInfo} folder Asset folder info.
 * @property {boolean} [unsaved] Whether the asset is unsaved.
 * @property {boolean} [replace] Whether the asset overwrites an existing asset with the same name
 * once the entry is saved. Unsaved files only.
 * @property {AssetMetadata} [unsavedMetadata] Metadata to be saved along with the asset, e.g. the
 * credit of a stock photo. Unsaved files only.
 * @property {UnpublishedAssetProps} [workflow] Editorial Workflow information. It’s only set while
 * the asset lives on a workflow branch, and removed once the entry has been published.
 */

/**
 * Editorial Workflow properties attached to an asset committed to a workflow branch. Such an asset
 * is added to the regular asset list so it can be previewed before the entry is published.
 * @typedef {object} UnpublishedAssetProps
 * @property {string} branch Workflow branch the asset was committed to.
 * @property {Asset} [replacedAsset] Published asset at the same path that this asset temporarily
 * shadows in the asset list. It’s restored when the draft is discarded.
 */

/**
 * Asset item.
 * @typedef {AssetProps & RepositoryFileMetadata} Asset
 */

/**
 * Values of the asset metadata the user can edit.
 * @typedef {object} EditableAssetMetadata
 * @property {string} [credit] Attribution HTML, containing only text and links. Left as it is if
 * omitted.
 * @property {Record<string, string>} [alt] Alternative text, keyed by locale. Left as it is if
 * omitted.
 * @property {Record<string, string>} [description] Description, keyed by locale. Left as it is if
 * omitted.
 * @property {{ name: string, url: string }} [license] License name and URL. Left as it is if
 * omitted.
 * @property {Record<string, any>} [fields] Values of the custom properties, keyed by name: a
 * string, a number or a boolean, or strings keyed by locale. An empty string removes the value.
 * The properties not given are left as they are.
 * @property {string[]} [tags] Tags. Left as they are if omitted.
 * @property {AssetFocalPoint | null} [focus] Focal point of an image, or `null` to remove it, which
 * puts it back at the center. Left as it is if omitted.
 */

/**
 * Source of an asset, such as the stock photo service it was imported from.
 * @typedef {object} AssetMetadataSource
 * @property {string} service Service ID, e.g. `pexels`.
 * @property {string} [id] ID of the asset on the service.
 * @property {string} [url] URL of the asset’s page on the service.
 */

/**
 * License of an asset.
 * @typedef {object} AssetMetadataLicense
 * @property {string} name License name, e.g. `Pexels License` or `CC BY 4.0`.
 * @property {string} [url] URL of the license text.
 */

/**
 * Metadata of an asset, stored in a JSON file of its own in the `.sveltia/media` folder, which
 * mirrors the repository. Every property is optional.
 * @typedef {object} AssetMetadata
 * @property {string} [credit] Attribution HTML, e.g. for a stock photo, containing only text and
 * links.
 * @property {AssetMetadataSource} [source] Where the asset comes from.
 * @property {Record<string, string>} [alt] Alternative text of an image, keyed by locale.
 * @property {Record<string, string>} [description] Description of the asset, keyed by locale,
 * which can be longer than the alternative text, e.g. to explain what a chart shows.
 * @property {AssetMetadataLicense} [license] License the asset can be used under.
 * @property {Record<string, any>} [fields] Values of the custom properties the `fields` media
 * library option defines, keyed by name. A value is a string, a number or a boolean, or strings
 * keyed by locale for a localized property.
 * @property {string[]} [tags] Tags, or the values of the entries of the collection the
 * `tags` media library option names.
 * @property {AssetFocalPoint} [focus] Focal point of an image, which a site can keep in view when
 * the image is cropped, e.g. with CSS `object-position`. The center if omitted.
 */

/**
 * Focal point of an image, as percentages of its width and height from the top left corner, so it
 * stays the same when the image is resized or converted.
 * @typedef {object} AssetFocalPoint
 * @property {number} x Horizontal position, from 0 to 100.
 * @property {number} y Vertical position, from 0 to 100.
 */

/**
 * Property an Image or Video field can hold with the `fields` option.
 * @typedef {ImagePropertyName | VideoPropertyName} MediaPropertyName
 */

/**
 * Internal options of a subfield holding a property of an image, added when an Image field with the
 * `fields` option is expanded with `expandImageField()`. A Video field is expanded the same way.
 * @typedef {object} ImagePropertyFieldProps
 * @property {MediaPropertyName} _imageProperty Property the subfield holds.
 * @property {string} _imageSrcName Name of the subfield holding the source of the same image.
 */

/**
 * Subfield holding a property of an image.
 * @typedef {Field & ImagePropertyFieldProps} ImagePropertyField
 */

/**
 * Internal options of an expanded Image field.
 * @typedef {object} ExpandedImageFieldProps
 * @property {ImagePropertyField[]} fields Subfields, including the one holding the source.
 * @property {(MediaPropertyName | ImagePropertyOptions | VideoPropertyOptions)[]} _imageFields The
 * `fields` option as given by the user, which the configuration parser checks.
 */

/**
 * Image or Video field with the `fields` option, expanded into an Object field, or a List field if
 * it takes multiple files.
 * @typedef {(ObjectFieldWithSubFields | ListFieldWithSubFields) & ExpandedImageFieldProps}
 * ExpandedImageField
 */

/**
 * Internal options of a subfield holding a property of a DateTime field, added when a DateTime
 * field with the `fields` option is expanded with `expandDateTimeField()`.
 * @typedef {object} DateTimePropertyFieldProps
 * @property {DateTimePropertyName} _dateTimeProperty Property the subfield holds.
 * @property {string} [_timeZoneName] Name of the subfield holding the time zone, if the field has
 * one. Date/time subfield only.
 * @property {string} [_dateTimeName] Name of the subfield holding the date/time. Time zone subfield
 * only.
 */

/**
 * Subfield holding a property of a DateTime field.
 * @typedef {Field & DateTimePropertyFieldProps} DateTimePropertyField
 */

/**
 * Internal options of an expanded DateTime field.
 * @typedef {object} ExpandedDateTimeFieldProps
 * @property {DateTimePropertyField[]} fields Subfields, including the one holding the date/time.
 * @property {(DateTimePropertyName | DateTimePropertyOptions)[]} _dateTimeFields The `fields`
 * option as given by the user, which the configuration parser checks.
 */

/**
 * DateTime field with the `fields` option, expanded into an Object field.
 * @typedef {ObjectFieldWithSubFields & ExpandedDateTimeFieldProps} ExpandedDateTimeField
 */

/**
 * Internal options of a subfield holding a property of an SEO field, added when the field is
 * expanded with `expandSeoField()`.
 * @typedef {object} SeoPropertyFieldProps
 * @property {SeoPropertyName} _seoProperty Property the subfield holds.
 * @property {SeoPropertyOptions['length']} [length] Recommended length.
 * @property {SeoPropertyOptions['fallback']} [fallback] Fields the site falls back to.
 * @property {boolean} [use_ai] Whether an AI model can write the text.
 */

/**
 * Subfield holding a property of an SEO field.
 * @typedef {Field & SeoPropertyFieldProps} SeoPropertyField
 */

/**
 * Internal options of an expanded SEO field.
 * @typedef {object} ExpandedSeoFieldProps
 * @property {(SeoPropertyName | SeoPropertyOptions | Field)[]} _seoFields The `fields` option as
 * given by the user, or its default value, which the configuration parser checks.
 * @property {string} [site_name] Name of the site.
 */

/**
 * SEO field, expanded into an Object field.
 * @typedef {ObjectFieldWithSubFields & ExpandedSeoFieldProps} ExpandedSeoField
 */

/**
 * Field group as kept on a collection, collection file, index file, List or Object field, variable
 * type or editor component definition once its fields have been moved to the `fields` option, see
 * `flattenFieldGroups()`.
 * @typedef {object} FieldGroupInfo
 * @property {string} name Group name.
 * @property {string} label Group label, which is the name if the label isn’t given.
 * @property {boolean} hidden Whether the group is hidden from the editor.
 * @property {boolean} readonly Whether the fields of the group are read-only.
 */

/**
 * Internal options of a field moved from a field group to the `fields` option.
 * @typedef {object} FieldGroupMemberProps
 * @property {string} [_fieldGroup] Name of the group the field belongs to.
 * @property {boolean} [_fieldGroupHidden] Whether the group is hidden from the editor, which leaves
 * the field out of the editor, the preview and validation.
 */

/**
 * Item in a breadcrumb trail of folders.
 * @typedef {object} BreadcrumbItem
 * @property {string} label Folder name.
 * @property {() => void} [onClick] Called when the folder is selected. Not needed for the current
 * folder, which is shown as text.
 */

/**
 * What the folder info panel in the Asset Library describes: the listed subfolder focused with a
 * click or the keyboard, if any, or else the folder being browsed.
 * @typedef {object} AssetFolderSummary
 * @property {string} name Folder name.
 * @property {string} [path] Folder path. Omitted for a location without a path, like the All Assets
 * folder.
 * @property {number} [folderCount] Number of subfolders. Omitted for a location that isn’t browsed
 * by subfolder, which lists every asset below it at once.
 * @property {number} assetCount Number of assets.
 */

/**
 * Direction to move in between the listed assets in the asset details overlay.
 * @typedef {'previous' | 'next'} AssetNavigationDirection
 */

/**
 * Subfolder of an asset folder, listed in the Asset Library ahead of the assets.
 * @typedef {object} AssetSubfolder
 * @property {string} name Folder name.
 * @property {string} path Folder path, relative to the project root directory.
 */

/**
 * Properties shared by every directory an asset can be moved to.
 * @typedef {object} AssetMoveDestinationBase
 * @property {string} dirPath Directory path: relative to the project root directory in the
 * repository, or to the configured prefix on a service, where an empty string is the root.
 * @property {string} label Folder or service label for the root, or the subfolder name.
 * @property {AssetMoveDestination[]} children Subfolders of the directory.
 */

/**
 * Directory an asset can be moved to: the root of a repository asset folder or a subfolder below
 * it, which has the `folder`, or the root of a cloud storage service or a folder on it, which has
 * the `service`.
 * @typedef {AssetMoveDestinationBase & (
 * { folder: AssetFolderInfo, service?: undefined } |
 * { service: MediaLibraryService, folder?: undefined }
 * )} AssetMoveDestination
 */

/**
 * Assets to be moved with the Move dialog: repository assets, or files on a cloud storage service.
 * @typedef {object} AssetMoveRequest
 * @property {Asset[]} [assets] Repository assets.
 * @property {ExternalAsset[]} [externalAssets] Files on a cloud storage service.
 * @property {MediaLibraryService} [service] Service the `externalAssets` are on.
 * @property {string} [dirPath] Directory picked up front, by dropping the assets on a folder.
 * @property {string} [serviceId] ID of the service the directory picked up front is on, if any.
 */

/**
 * Media file dimensions.
 * @typedef {object} MediaDimensions
 * @property {number} width Media width in pixels.
 * @property {number} height Media height in pixels.
 */

/**
 * GPS coordinates.
 * @typedef {object} GeoCoordinates
 * @property {number} latitude Latitude in degrees.
 * @property {number} longitude Longitude in degrees.
 */

/**
 * Asset library folder map key for standard folders.
 * @typedef {'field' | 'entry' | 'file' | 'collection' | 'global'} AssetLibraryFolderMapKey
 */

/**
 * Asset library folder map value.
 * @typedef {object} AssetLibraryFolderMapValue
 * @property {AssetFolderInfo | undefined} folder Asset folder info.
 * @property {boolean} enabled Whether the folder is enabled.
 */

/**
 * Where a field handling files is, which decides the asset folders it offers: a File/Image field,
 * or a custom field that adds or picks files.
 * @typedef {object} MediaFieldLocation
 * @property {string} collectionName Collection name.
 * @property {string} [fileName] Collection file name, if any.
 * @property {string} [componentName] Name of the rich text editor component the field is part of,
 * if any, for a field-level asset folder.
 * @property {TypedFieldKeyPath} [typedKeyPath] Typed key path to the field.
 * @property {boolean} [isIndexFile] Whether the entry is the special index file used in Hugo. It
 * only affects field-level media folders in an entry collection.
 * @property {Field} [fieldConfig] Field configuration, whose `media_libraries` option can limit the
 * folders offered. Without it, only the site-level option applies. The field’s own `media_folder`
 * is found by `typedKeyPath`.
 */

/**
 * Information about all the default asset library folders and whether these are enabled. The map
 * includes standard folder keys ('field', 'entry', 'file', 'collection', 'global') and dynamic keys
 * for asset collections (e.g., 'assets:icons', 'assets:logos'), except for those left out by the
 * `folders` option of the default media library.
 * @typedef {Record<string, AssetLibraryFolderMapValue>} AssetLibraryFolderMap
 */

/**
 * Asset details.
 * @typedef {object} AssetDetails
 * @property {string} [publicURL] The asset’s public URL on the live site.
 * @property {string} [repoBlobURL] Web-accessible URL on the Git repository. Git and local backends
 * only.
 * @property {MediaDimensions} [dimensions] Media dimensions available for an image or video file.
 * @property {number} [duration] Media duration available for a video or audio file, in seconds.
 * @property {Date} [createdDate] Date and time when the media was created, extracted from an image
 * file’s Exif data.
 * @property {GeoCoordinates} [coordinates] GPS coordinates extracted from an image file’s Exif
 * data.
 * @property {Entry[]} [usedEntries] List of entries using the asset. `undefined` means the
 * information is not yet available.
 * @property {import('$lib/services/assets/template-usage').TemplateUsage[]} [usedTemplates] List of
 * entry templates using the asset. Set along with `usedEntries`.
 */

/**
 * Asset on an external media library, such as a stock photo/video or a file on cloud storage.
 * @typedef {object} ExternalAsset
 * @property {string} id Asset ID.
 * @property {string} description Asset description.
 * @property {string} previewURL Thumbnail (small image) URL.
 * @property {string} downloadURL Asset (large image) URL for download.
 * @property {string} fileName File name for download.
 * @property {Date} [lastModified] Last modified date.
 * @property {number} [size] File size in bytes.
 * @property {AssetKind} kind Basic file type.
 * @property {string} [credit] Attribution HTML string, including the photographer name/link and
 * service name/link.
 * @property {string} [pageURL] URL of the asset’s page on a stock asset service.
 * @property {AssetMetadataLicense} [license] License of this asset, for a stock asset service
 * whose assets are not all under the same one, like Wikimedia Commons. It takes precedence over
 * {@link MediaLibraryService.license}.
 * @property {number} [duration] Duration of a stock video in seconds.
 * @property {ExternalVideoRendition[]} [renditions] Files a stock video is offered in, best first,
 * none larger than 1080p. Only stock videos have them, whose `previewURL` is a poster image.
 */

/**
 * One of the files a stock video is offered in.
 * @typedef {object} ExternalVideoRendition
 * @property {string} url File URL.
 * @property {number} width Frame width.
 * @property {number} height Frame height.
 * @property {'video/mp4' | 'video/webm'} type MIME type.
 * @property {number} [size] File size in bytes, which may be an estimate. Unknown if omitted.
 */

/**
 * Resource selected on `<SelectAssetsDialog>`.
 * @typedef {object} SelectedResource
 * @property {Asset} [asset] One of the existing assets available in the CMS.
 * @property {File} [file] File selected from the user’s computer, or an image file downloaded from
 * a stock asset provider.
 * @property {AssetFolderInfo} [folder] Target asset folder info for the `file`.
 * @property {string} [subfolderPath] Path of the subfolder below the target folder that the `file`
 * is saved to, relative to it. Empty or `undefined` for the folder root.
 * @property {string} [url] URL from direct input or a hotlinking stock asset.
 * @property {string} [folderPath] Public path of a folder selected in place of a file, for a File
 * field with the `select_folder` option.
 * @property {string} [credit] Attribution HTML string for a stock asset, including the photographer
 * name/link and service name/link.
 * @property {AssetMetadataSource} [source] Stock asset service the `file` comes from.
 * @property {AssetMetadataLicense} [license] License of the stock asset.
 * @property {AssetMetadata} [metadata] Metadata to save along with the `file`, in place of the
 * credit, source and license, for the edited copy of an image in the entry draft.
 * @property {boolean} [replace] Whether to replace an existing file.
 */

/**
 * Sorting order condition.
 * @typedef {'ascending' | 'descending'} SortOrder
 */

/**
 * Sortable fields of an entry collection, parsed from the `sortable_fields` option or made from the
 * default sort keys.
 * @typedef {object} ParsedSortableFields
 * @property {string[]} keys Sort keys.
 * @property {Record<string, string>} [labels] Custom labels keyed by sort key, given in the Decap
 * CMS object format of the `sortable_fields` option.
 * @property {string} [defaultKey] Default sort key.
 * @property {SortOrder} [defaultOrder] Default sort order.
 */

/**
 * Sort key shown in the Sort menu.
 * @typedef {object} SortKey
 * @property {string} key Key, such as a field name or a special key like `commit_date`.
 * @property {string} label Localized label.
 * @property {'date' | 'number'} [type] Value type that determines the wording of the sort order
 * labels, e.g. “new to old” for a date. A key that is a well-known date field, or a DateTime field
 * of the collection, is treated as a date even if this is omitted.
 */

/**
 * Entry/Asset sorting conditions.
 * @typedef {object} SortingConditions
 * @property {string} [key] Target field name.
 * @property {SortOrder} [order] Sort order.
 * @see https://decapcms.org/docs/configuration-options/#sortable_fields
 * @see https://sveltiacms.app/docs/collections/entries/views#sorting
 */

/**
 * Entry/Asset filtering conditions: what an entry collection’s view filter defines, minus its name
 * and label. An asset filter only has a field and pattern.
 * @typedef {object} FilteringConditionsProps
 * @property {FieldKeyPath} field Target field name.
 * @property {string | RegExp | boolean} [pattern] Regular expression matching pattern or exact
 * value. Required unless a comparison operator is defined.
 * @see https://decapcms.org/docs/configuration-options/#view_filters
 * @see https://sveltiacms.app/docs/collections/entries/views#filtering
 */

/**
 * Entry/Asset filtering conditions.
 * @typedef {FilteringConditionsProps & ViewComparisonOptions} FilteringConditions
 */

/**
 * Entry/Asset grouping conditions: what an entry collection’s view group defines, minus its name
 * and label. An asset group only has a field and pattern.
 * @typedef {object} GroupingConditionsProps
 * @property {FieldKeyPath} field Target field name.
 * @property {string | RegExp | boolean} [pattern] Regular expression matching pattern or exact
 * value.
 * @see https://decapcms.org/docs/configuration-options/#view_groups
 * @see https://sveltiacms.app/docs/collections/entries/views#grouping
 */

/**
 * Entry/Asset grouping conditions.
 * @typedef {GroupingConditionsProps & ViewComparisonOptions} GroupingConditions
 */

/**
 * Entry/Asset list view type. The `table` view is only available in the entry list.
 * @typedef {'grid' | 'list' | 'table'} ViewType
 */

/**
 * Stored value picked in a value filter, or `null` for “no value”.
 * @typedef {string | number | boolean | null} ValueFilterValue
 */

/**
 * Value filter of an entry collection, a `view_filters` item with nothing but a field.
 * @typedef {object} ValueFilter
 * @property {FieldKeyPath} field Field key path.
 * @property {string} label Label of the filter.
 * @property {Field} fieldConfig Field configuration.
 */

/**
 * Choice of a value filter.
 * @typedef {object} ValueFilterChoice
 * @property {string} key Key that identifies the choice among the others.
 * @property {ValueFilterValue} value Stored value.
 * @property {string} label Label. See `getValueFilterChoices()`.
 */

/**
 * Value filter along with its choices.
 * @typedef {ValueFilter & { choices: ValueFilterChoice[] }} ValueFilterMenu
 */

/**
 * Entry list view settings.
 * @typedef {object} EntryListView
 * @property {ViewType} [type] View type the user has picked. Not set until then, so the default
 * applies.
 * @property {SortingConditions} [sort] Sorting conditions.
 * @property {FilteringConditions} [filter] Filtering conditions. Deprecated in favour of `filters`.
 * @property {FilteringConditions[]} [filters] One or more filtering conditions.
 * @property {Record<FieldKeyPath, ValueFilterValue[]>} [valueFilters] Values picked in the value
 * filters, as stored in the entries, under each field. `null` stands for entries without a value.
 * Kept apart from `filters`, which are the fixed conditions.
 * @property {GroupingConditions | null} [group] Grouping conditions.
 * @property {Record<string, string[]>} [collapsedGroups] Names of the groups whose entries are
 * hidden, under each grouping condition’s key. See `getGroupingKey()`. Used when the groups start
 * expanded.
 * @property {Record<string, string[]>} [expandedGroups] Names of the groups whose entries are
 * shown, under each grouping condition’s key. Used instead of `collapsedGroups` when the view group
 * has the `collapsed` option enabled, so the groups start collapsed.
 * @property {boolean} [showMedia] Whether to show the Media pane.
 * @property {number} [pageSize] Number of entries on a page the user has picked, if the entry
 * list is paginated.
 */

/**
 * Entry editor’s pane settings.
 * @typedef {object} EntryEditorPane
 * @property {'edit' | 'preview'} mode Mode.
 * @property {InternalLocaleCode} locale Locale.
 * @property {number} [width] Percentage width of the pane saved by an earlier version. It’s
 * replaced with `paneSplits` in {@link EntryEditorView} the next time the pane state is saved.
 */

/**
 * Column of the entry list’s table view, resolved from the `table_columns` collection option.
 * @typedef {object} EntryTableColumn
 * @property {string} key Field key path, or one of the special keys: `_summary`, `slug`,
 * `commit_author` and `commit_date`.
 * @property {string} label Column header.
 * @property {Field} [fieldConfig] Field configuration, if the key is a field key path.
 */

/**
 * Select Assets dialog view settings.
 * @typedef {object} SelectAssetsView
 * @property {ViewType} [type] View type.
 */

/**
 * Entry editor view settings.
 * @typedef {object} EntryEditorView
 * @property {boolean} [showSecondPane] Whether to show the second pane, which holds either the
 * preview or another locale’s editor. Called the “second” rather than the “right” pane because the
 * panes are laid out in the writing direction, which is reversed for RTL locales.
 * @property {boolean} [showPreview] Whether to show the preview pane.
 * @property {boolean} [syncScrolling] Whether to sync the scrolling position between the editor and
 * preview panes.
 * @property {Record<string, [?EntryEditorPane, ?EntryEditorPane]>} [paneStates] Key is a collection
 * name (and a file name joined by `|`), value is the left and right pane states. The state can be
 * `null` if preview is disabled.
 * @property {Record<string, number>} [paneSplits] Key is the same as in `paneStates`, value is the
 * percentage width of the first pane. It stays the same when the panes are swapped.
 * @property {SelectAssetsView} [selectAssetsView] View settings for the Select Assets dialog.
 * @property {string | null} [sidebarPanel] Active sidebar panel key, e.g. `validation`.
 * @property {number} [sidebarWidth] Width of the sidebar in pixels, if the user has resized it.
 * @property {PreviewViewportSettings} [previewViewport] State of the responsive design mode of the
 * preview pane.
 */

/**
 * Zoom of the frame in the responsive design mode: scaled down to fit the pane, or a fixed scale.
 * @typedef {'fit' | number} PreviewZoom
 */

/**
 * State of the responsive design mode of the preview pane.
 * @typedef {object} PreviewViewportSettings
 * @property {boolean} enabled Whether the mode is on.
 * @property {number} width Viewport width in pixels.
 * @property {number} [height] Viewport height in pixels. Without it, the frame fills the pane’s
 * height.
 * @property {PreviewZoom} zoom Zoom.
 */

/**
 * Viewport size offered in the responsive design mode.
 * @typedef {object} PreviewSize
 * @property {string} [label] Name of a size given in the `editor.preview_sizes` option.
 * @property {'mobile' | 'tablet' | 'desktop'} [key] Key of a built-in size, whose name is
 * localized.
 * @property {number} width Width in pixels.
 * @property {number} [height] Height in pixels.
 */

/**
 * Asset list view settings.
 * @typedef {object} AssetListView
 * @property {ViewType} type View type.
 * @property {SortingConditions} [sort] Sorting conditions.
 * @property {FilteringConditions} [filter] Filtering conditions.
 * @property {FilteringConditions[]} [filters] Not used by the Asset Library, which applies one
 * filter at a time. Declared so the Filter menu, shared with the entry list, can take either view.
 * @property {boolean} [unused] Whether to only show the assets no entry uses, along with the
 * filtering conditions. Repository assets only.
 * @property {GroupingConditions | null} [group] Grouping conditions.
 * @property {Record<string, string[]>} [collapsedGroups] Names of the groups whose assets are
 * hidden, under each grouping condition’s key. See `getGroupingKey()`.
 * @property {boolean} [showInfo] Whether to show the Info pane.
 */

/**
 * Custom file format definition.
 * @typedef {object} CustomFileFormat
 * @property {string} extension File extension.
 * @property {FileParser} [parser] Parser method.
 * @property {FileFormatter} [formatter] Formatter method.
 */

/**
 * Custom page registered with the `CMS.registerCustomPage()` API, normalized for the UI.
 * @typedef {object} CustomPage
 * @property {string} id Page ID, used in the page’s URL path.
 * @property {string} label Page label.
 * @property {string} icon Material Symbols icon name.
 * @property {ComponentType} [component] React component rendering the page content.
 * @property {string} [url] Absolute URL of the web page to show, embedded in an iframe unless
 * `newTab` is `true`.
 * @property {boolean} newTab Whether the page is a link opening `url` in a new browser tab.
 */

/**
 * Key to store the current values in the {@link EntryDraft}. Usually `currentValues`, but can be
 * `extraValues` to store extra values for a rich text editor component.
 * @typedef {'currentValues' | 'extraValues'} DraftValueStoreKey
 */

/**
 * Piece of syntax, such as a tag or an expression, found in Markdown by `findSyntaxTokens()`.
 * @typedef {ReturnType<typeof findSyntaxTokens>['tokens'][number]} SyntaxToken
 */

/**
 * Context for a field, which may change the behavior of the editor/preview.
 * @typedef {'rich-text-editor-component' | 'single-subfield-list-field'} FieldContext
 */

/**
 * Context for a field editor.
 * @typedef {object} FieldEditorContext
 * @property {FieldContext} [fieldContext] Where the field is rendered.
 * @property {string[]} parentComponentNames Names of the parent rich text editor components. If
 * nested, the first element is the top-level component, and the last element is the immediate
 * parent component. If the field is not in a rich text editor component, the array is empty.
 * @property {DraftValueStoreKey} valueStoreKey Key to store the values in {@link EntryDraft}.
 * @property {{ current: Component | undefined }} [extraHint] Component to render an extra hint in
 * the field editor.
 * @property {boolean} [readonly] Whether the subfields can’t be edited, as the List or Object
 * field, or the rich text editor component, they belong to can’t be.
 * @property {boolean} [eagerFields] Whether the field editors have to be rendered right away,
 * rather than once they come into view or their tab is selected, in a rich text editor component
 * with field groups, so every field is validated.
 */

/**
 * Common properties to be passed to a field’s editor component.
 * @typedef {object} FieldEditorProps
 * @property {InternalLocaleCode} locale Current pane’s locale.
 * @property {FieldKeyPath} keyPath Field key path.
 * @property {TypedFieldKeyPath} typedKeyPath Typed field key path.
 * @property {string} fieldId Field ID.
 * @property {string} fieldLabel Field label.
 * @property {boolean} [required] Whether to mark the field required.
 * @property {boolean} [readonly] Whether to mark the field read-only.
 * @property {boolean} [invalid] Whether to mark the field invalid.
 * @property {string} [placeholder] Default locale’s value to be shown as the placeholder of an
 * empty input in another locale. Only the String, Text and Number field editors show it.
 * @property {boolean} [inline] Whether the control has to be compact, within a line of text or a
 * table cell. Only the Number field editor uses it, to leave out its slider.
 */

/**
 * Common properties to be passed to a field’s preview component.
 * @typedef {object} FieldPreviewProps
 * @property {InternalLocaleCode} locale Current pane’s locale.
 * @property {FieldKeyPath} keyPath Field key path.
 * @property {TypedFieldKeyPath} typedKeyPath Typed field key path.
 */

/**
 * @typedef {object} DateTimeFieldNormalizedProps
 * @property {DateTimeInputType} type The `type` HTML attribute value.
 * @property {string | undefined} min The `min` HTML attribute value.
 * @property {string | undefined} max The `max` HTML attribute value.
 * @property {number | 'any' | undefined} step The `step` HTML attribute value.
 * @property {string | undefined} format Same as {@link DateTimeFieldProps.format}. If it’s missing,
 * {@link DateTimeFieldProps.date_format} and {@link DateTimeFieldProps.time_format} will be used
 * instead. If these options are also missing, the value will be `undefined`, which makes the output
 * standard ISO 8601 format.
 * @property {boolean} dateOnly Whether the field is date only.
 * @property {boolean} timeOnly Whether the field is time only.
 * @property {boolean} utc Whether the field’s picker is UTC.
 * @property {'local' | 'utc' | string} inputTimeZone Timezone used by the date input.
 * @property {boolean} outputUTC Whether to convert stored values to UTC.
 * @property {string | undefined} singleCustomTimeZone The custom timezone to use for input
 * processing and display when exactly one custom timezone is configured, or undefined otherwise.
 */

/**
 * Select/Relation field editor’s selector properties.
 * @typedef {object} SelectFieldSelectorProps
 * @property {InternalLocaleCode} locale Current pane’s locale.
 * @property {FieldKeyPath} keyPath Field key path.
 * @property {string} fieldId Field ID.
 * @property {SelectField} fieldConfig Field configuration.
 * @property {boolean} [required] Whether to mark the field required.
 * @property {boolean} [readonly] Whether to mark the field read-only.
 * @property {boolean} [invalid] Whether to mark the field invalid.
 * @property {SelectFieldSelectorOption[]} options Selector options.
 */

/**
 * Select/Relation field editor’s selector option.
 * @typedef {object} SelectFieldSelectorOption
 * @property {string} label Option label.
 * @property {SelectFieldValue} value Option value.
 * @property {string} [searchValue] Option value specifically for filtering.
 * @property {string} [group] Label of the group the option is listed under, which a Relation field
 * with the `collections` option has.
 */

/**
 * @typedef {object} PopulateDefaultValueArgs
 * @property {FlattenedEntryContent} content An object holding a new content key-value map.
 * @property {FieldKeyPath} keyPath Field key path, e.g. `author.name`.
 * @property {Field} fieldConfig Field configuration.
 * @property {InternalLocaleCode} locale Locale.
 * @property {InternalLocaleCode} defaultLocale Default locale of the entry draft.
 * @property {Record<string, string>} dynamicValues Dynamic default values.
 * @property {boolean} [allowUnset] Whether an optional field without a default value can be left
 * out, with the `unset_optional_fields` output option. Default: `true`.
 */

/**
 * Index of a flattened entry content, which tells in constant time whether a key path holds
 * anything at all and which list items exist under it.
 * @typedef {object} ContentIndex
 * @property {Map<FieldKeyPath, Set<string>>} childSegmentMap Direct child key segments found under
 * each key path. For example, content holding only `colors.0.name` yields `colors` → `0` and
 * `colors.0` → `name`.
 */

/**
 * Index of the list items in a flattened entry content: the key path holding a list mapped to the
 * indexes of the items stored under it.
 * @typedef {Map<FieldKeyPath, Set<number>>} ListItemIndex
 */

/**
 * A stored value repaired while the content of an entry is normalized.
 * @typedef {object} ContentRepair
 * @property {FieldKeyPath} keyPath Key path of the value.
 * @property {Field} field Configuration of the field at the key path. For an item without a field
 * of its own in a List field, or in a multi-value File or Image field, it’s that List, File or
 * Image field.
 * @property {InternalLocaleCode} locale Locale of the content.
 * @property {'missing' | 'converted' | 'discarded'} repair Kind of repair. `missing` means nothing
 * was stored and a default value has been filled in, `converted` that the value has been turned
 * into another one to fit the field type, and `discarded` that it couldn’t be converted and has
 * been replaced or removed.
 */

/**
 * @typedef {object} NormalizeContentArgs
 * @property {Field[]} fields Field list of a collection, collection file or index file.
 * @property {FlattenedEntryContent} content Flattened entry content, modified in place.
 * @property {InternalLocaleCode} locale Locale of the content.
 * @property {InternalLocaleCode} defaultLocale Default locale of the entry draft.
 * @property {FlattenedEntryContent} [defaultLocaleContent] Already normalized content for the
 * default locale, used as the source for fields with the `duplicate` i18n strategy.
 * @property {boolean} [fillDefaults] Whether to fill in the values missing from the content.
 * Default: `true`. Set to `false` to only reconcile the values that are already there, which is
 * what rich text editor components need: their values live in the document text, so filling in
 * defaults would rewrite the document just by opening the entry.
 * @property {Field['i18n']} [inheritedI18n] `i18n` option that applies to the fields without one of
 * their own, if they’re the subfields of a List or Object field.
 * @property {(keyPath: FieldKeyPath) => void} [onUnconvertible] Function called with the key path
 * of each value that can’t be converted to its field type, at any depth. With `fillDefaults`, the
 * default value takes its place. Otherwise it’s removed, but for a scalar in a Boolean or Number
 * field, which is left as it is.
 * @property {(repair: ContentRepair) => void} [onRepair] Function called for each stored value
 * that is repaired, at any depth, once per key path. It’s called whether the field is required or
 * not, but only for the outermost missing field: an absent object is reported, not its subfields. A
 * blank value (`null`, or an empty string, array or object) isn’t taken as a repair, and neither is
 * a value copied from the default locale.
 */

/**
 * @typedef {object} GetDefaultValueMapFuncArgs
 * @property {Field} fieldConfig Field configuration.
 * @property {FieldKeyPath} keyPath Field key path, e.g. `author.name`.
 * @property {LocaleCode} locale Locale code.
 * @property {InternalLocaleCode} defaultLocale Default locale of the entry draft.
 * @property {string} [dynamicValue] Dynamic default value parsed from the URL query string.
 * @property {Record<string, string>} [dynamicValues] All the dynamic default values of the entry,
 * keyed by key path, which tell an optional Object field whether its subfields have any.
 * @property {(args: PopulateDefaultValueArgs) => void} [populateDefault] Callback to populate a
 * default value for a sub-field, injected to avoid a circular dependency between field-type
 * defaults and the centralized `populateDefaultValue` dispatcher.
 * @see https://decapcms.org/docs/dynamic-default-values/
 * @see https://sveltiacms.app/docs/ui/content-editor/links#dynamic-default-values
 */

/**
 * Arguments for the validation function of a field.
 * @typedef {object} ValidateFieldFuncArgs
 * @property {Field} fieldConfig Field configuration.
 * @property {InternalLocaleCode} locale Current locale.
 * @property {any} value Current value.
 */

/**
 * Options for the `fillTemplate` method.
 * @typedef {object} FillTemplateOptions
 * @property {'preview_path' | 'media_folder' | 'library_prefix'} [type] Slug type.
 * @property {InternalCollection} collection Entry collection.
 * @property {InternalCollectionFile} [collectionFile] Collection file being filled. File/singleton
 * collection only. Its fields are used to look up a field’s options for transformations, and its
 * i18n configuration decides whether `{{filename}}` drops a locale suffix.
 * @property {FlattenedEntryContent} content Entry content for the default locale.
 * @property {string} [currentSlug] Entry slug already created for the path.
 * @property {string} [entryFilePath] File path of the entry. Required if the `type` is
 * `preview_path` or `media_folder`.
 * @property {InternalLocaleCode} [locale] Locale. Required if the `type` is `preview_path`.
 * @property {Record<string, string>} [dateTimeParts] Map of date/time parts. Required if the `type`
 * is `preview_path`. Otherwise, it defaults to the current time.
 * @property {boolean} [isIndexFile] Whether the corresponding entry is the collection’s special
 * index file used specifically in Hugo.
 * @property {Map<string, string>} [randomValues] Random values generated for the entry so far,
 * such as the one for a `{{uuid}}` tag, to be reused instead of generating new ones. It keeps a new
 * entry’s slug the same between the one shown while editing and the one saved.
 * @property {string} [assetFileName] Original name of the asset file being named with the
 * `filename_template` media library option. The `{{filename}}` and `{{extension}}` tags then stand
 * for its name without the extension and its extension.
 * @property {string} [dirPath] Folder within the collection folder a new entry goes to, as chosen
 * with the path editor of a collection with nested entries. A filled slug then only has to be
 * unique among the entries in that folder.
 * @property {Map<InternalLocaleCode, string>} [numberedSlugs] Map to record a filled slug in, under
 * the `locale`, when another entry uses it and a number is added to make it unique. It lets the
 * user know why the slug ends with a number.
 */

/**
 * Slug a new entry would be saved with if it was saved now, as shown while it’s being edited.
 * @typedef {object} SlugPreview
 * @property {string} slug Slug.
 * @property {string} [takenSlug] Slug the template fills, when another entry uses it, so the slug
 * has a number added to make it unique.
 */

/**
 * Entry slug variants.
 * @typedef {object} EntrySlugVariants
 * @property {string} defaultLocaleSlug Default locale’s entry slug.
 * @property {LocaleSlugMap | undefined} localizedSlugs Localized slug map, naming the files.
 * @property {string | undefined} canonicalSlug Canonical slug.
 * @property {LocaleSlugMap} [urlSlugs] With the `slug_field` option, the slug of each locale in its
 * URL. Every file is named after `defaultLocaleSlug`, so `localizedSlugs` is `undefined`.
 */

/**
 * Image transformation options used internally.
 * @typedef {object} InternalImageTransformationOptions
 * @property {RasterImageFormat} [format] New image format. Default: original format.
 * @property {number} [quality] Image quality between 0 and 100. Default: 85.
 * @property {number} [width] Width. Default: original width.
 * @property {number} [height] Height. Default: original height.
 * @property {ImageFit} [fit] Fit option. Default: `scale-down`.
 * @property {boolean} [nativeOnly] Whether to use a format the browser encodes natively when it
 * can’t encode the given `format`, such as WebP in Safari, rather than load an encoder for it:
 * JPEG, or PNG for an image with transparency. For an image that’s only shown in the CMS, like a
 * thumbnail. Default: `false`.
 * @property {(edit: ImageEdit) => void} [onCrop] Function called with the part of the image that’s
 * been kept, if the `fit` option has cropped it. The part is larger than the image if it’s been
 * padded instead.
 * @see https://developers.cloudflare.com/images/transform-images/transform-via-url/
 * @see https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Formats/Image_types
 */

/**
 * Shape of the `processedAssets` state.
 * @typedef {object} ProcessedAssets
 * @property {boolean} processing Whether the files are being processed.
 * @property {File[]} validFiles Files that can be uploaded.
 * @property {File[]} oversizedFiles Files that cannot be uploaded due to the size limit.
 * @property {File[]} invalidFiles Files that cannot be uploaded because they’re corrupt or
 * mislabeled, such as a HEIC image saved with a `.jpg` extension.
 * @property {WeakMap<File, File>} transformedFileMap Mapping of transformed files and the
 * originals.
 */

/**
 * The file an image/file field value points to.
 * @typedef {object} MediaFieldSource
 * @property {string} [url] Complete URL of a file on an external location, including a Cloudinary
 * asset referenced by its relative path.
 * @property {Asset} [asset] Asset in the repository. Exclusive with {@link MediaFieldSource.url}.
 * @property {import('$lib/services/utils/media/video/youtube').YouTubeVideo} [youtube] YouTube
 * video the value of a Video field refers to, with {@link MediaFieldSource.url} a link to it.
 */

/**
 * Arguments for the `getField` function.
 * @typedef {object} GetFieldArgs
 * @property {string} collectionName Collection name.
 * @property {string} [fileName] Collection file name. File/singleton collection only.
 * @property {string} [componentName] Rich text editor component name.
 * @property {FlattenedEntryContent} [valueMap] Object holding current entry values. This is
 * required when working with list/object field variable types.
 * @property {FieldKeyPath | TypedFieldKeyPath} keyPath Field key path or typed key path.
 * @property {boolean} [isIndexFile] Whether the corresponding entry is the collection’s special
 * index file used specifically in Hugo.
 */

/**
 * Context for config parsing.
 * @typedef {object} ConfigParserContext
 * @property {CmsConfig} [cmsConfig] Raw site config to parse.
 * @property {Collection | InternalSingletonCollection} [collection] Collection config to parse.
 * @property {CollectionFile} [collectionFile] File config to parse.
 * @property {CompanionFile} [companionFile] Companion file the fields belong to. The `collection`
 * is then the parent collection, or that of the companion file itself while its fields are parsed.
 * @property {string} [nestedFolder] Path of the folder in a collection with nested entries whose
 * options are being checked.
 * @property {string} [componentName] Name of the editor component.
 * @property {boolean} [isIndexFile] Whether the field is part of an index file.
 * @property {boolean} [isFieldGroup] Whether the holder of the fields is a field group, which
 * belongs to the collection, collection file or index file in the context.
 * @property {TypedFieldKeyPath} [typedKeyPath] Key path to the field being parsed.
 */

/**
 * Collected Media field during config parsing. It will be processed later to enable field-specific
 * asset folders.
 * @typedef {object} CollectedMediaField
 * @property {MediaField | CustomField} fieldConfig File/Image field config, or the config of a
 * custom field whose control can add files to the entry draft.
 * @property {ConfigParserContext} context Field parser context.
 */

/**
 * A Relation field configuration referring to one collection: a field with the `collection` option,
 * or one of the targets a field with the `collections` option expands into.
 * @typedef {RelationField & { collection: string }} RelationFieldTarget
 */

/**
 * Collected Relation field during config parsing. It will be processed later to enable reverse
 * reference lookups.
 * @typedef {object} CollectedRelationField
 * @property {RelationField} fieldConfig Relation field config.
 * @property {ConfigParserContext} context Field parser context.
 */

/**
 * Collected RichText or Markdown field during config parsing. It will be processed later to find
 * the references made by the editor components in its values.
 * @typedef {object} CollectedRichTextField
 * @property {MarkdownField | RichTextField} fieldConfig Field config.
 * @property {ConfigParserContext} context Field parser context.
 */

/**
 * A RichText or Markdown field of a collection whose editor components can reference a given
 * collection, resolved down to everything needed to locate its values within the entries.
 * @typedef {object} ResolvedRichTextField
 * @property {MarkdownField | RichTextField} fieldConfig Field config.
 * @property {InternalCollection} sourceCollection Collection holding the field.
 * @property {InternalCollectionFile} [sourceCollectionFile] Collection file holding the field, for
 * file/singleton collections.
 * @property {boolean} isIndexFile Whether the field is of the collection’s special index file.
 * @property {FieldKeyPath} keyPath Key path of the field within an entry’s flattened content. May
 * contain `*` wildcards when the field is nested in a list.
 * @property {RegExp} [valuePattern] Pattern matching the concrete key paths a wildcard `keyPath`
 * expands to. `undefined` when the key path has no wildcard.
 */

/**
 * A Relation field that points at a given collection, resolved down to everything needed to locate
 * its stored values within the entries holding the field.
 * @typedef {object} ResolvedRelationField
 * @property {RelationField} fieldConfig Relation field config.
 * @property {InternalCollection} sourceCollection Collection holding the Relation field.
 * @property {InternalCollectionFile} [sourceCollectionFile] Collection file holding the Relation
 * field, for file/singleton collections.
 * @property {FieldKeyPath} keyPath Key path of the field within an entry’s flattened content. May
 * contain `*` wildcards when the field is nested in a list.
 * @property {RegExp} [valuePattern] Pattern matching the concrete key paths a wildcard `keyPath`
 * expands to. `undefined` when the key path has no wildcard.
 * @property {boolean} multiple Whether the field accepts multiple values.
 */

/**
 * An entry that references another entry through a Relation field, or an asset, with its
 * references already updated or removed, along with where it lives so its file(s) can be written
 * back.
 * @typedef {object} CascadeTarget
 * @property {Entry} entry Updated entry.
 * @property {InternalCollection} collection Collection the entry belongs to.
 * @property {InternalCollectionFile} [collectionFile] Collection file, for file/singleton
 * collections.
 */

/**
 * Function to change an entry rewritten along with the one being saved before its files are
 * written, given the collection and the collection file, if any, the entry belongs to. It returns
 * an updated copy, or the same entry if there’s nothing to change.
 * @typedef {(
 * entry: Entry,
 * collection: InternalCollection,
 * collectionFile?: InternalCollectionFile,
 * ) => Promise<Entry>} SavingEntryUpdater
 */

/**
 * A Relation field that would no longer be valid once its references to the entries being deleted
 * are removed, e.g. a required field with nothing left selected, which is what stops the deletion.
 * @typedef {object} CascadeDeleteBlockerProps
 * @property {InternalLocaleCode} locale Locale the field was found invalid in. A field invalid in
 * several locales is reported once, for the first of them.
 * @property {FieldKeyPath} keyPath Key path of the invalid field.
 * @property {string[]} messages Validation messages, one per violated constraint.
 */

/**
 * @typedef {EntryBacklink & CascadeDeleteBlockerProps} CascadeDeleteBlocker
 */

/**
 * A field holding a reference to an asset: an Image or File field storing its path, or a Markdown
 * or rich text field embedding it as an image.
 * @typedef {object} AssetReference
 * @property {Entry} entry Entry holding the field.
 * @property {InternalCollection} collection Collection the field is resolved in.
 * @property {InternalCollectionFile} [collectionFile] Collection file, for file/singleton
 * collections.
 * @property {boolean} isIndexFile Whether the entry is the collection’s special index file.
 * @property {number[]} targetIndexes Indexes of the targets found in the field, among those looked
 * up.
 * @property {InternalLocaleCode} locale Locale of the content holding the field.
 * @property {FieldKeyPath} keyPath Key path of the value holding the reference. For a multi-value
 * field, that of the item, e.g. `images.1`.
 * @property {Field} fieldConfig Field config.
 */

/**
 * Everything the deletion of one or more entries entails for the entries referencing them through
 * Relation fields.
 * @typedef {object} CascadeDeletePlan
 * @property {CascadeTarget[]} targets Referencing entries with the references removed, to be
 * rewritten along with the deletion.
 * @property {CascadeDeleteBlocker[]} blockers Fields that would be left invalid. The deletion can
 * only go ahead if this is empty.
 */

/**
 * Collectors used during config parsing.
 * @typedef {object} ConfigParserCollectors
 * @property {Set<string>} errors Collected error messages.
 * @property {Set<string>} warnings Collected warning messages.
 * @property {Set<CollectedMediaField>} mediaFields Collected media fields.
 * @property {Set<CollectedRelationField>} relationFields Collected relation fields.
 * @property {Set<CollectedRichTextField>} richTextFields Collected RichText and Markdown fields.
 * @property {Set<string>} formatLocales Locale codes DateTime fields write their values in with the
 * `localize_format` option, whose Day.js locales are loaded before the content is.
 */

/**
 * A schema violation, in the shape the configuration error reporter works with. It mirrors the part
 * of Ajv’s error object the reporter used to read, so that the validator can be swapped without the
 * reporting having to change.
 * @typedef {object} SchemaValidationError
 * @property {string} instancePath JSON pointer to the offending value within the configuration.
 * @property {string} keyword Schema keyword that was violated.
 * @property {Record<string, any>} params Details of the constraint, such as the allowed values.
 */

/**
 * The two variants of the configuration schema the validator uses. An unknown property is only
 * worth a warning, but it fails the object holding it all the same, so the violations that are real
 * errors are collected from the variant that accepts it.
 * @typedef {object} ConfigSchemas
 * @property {Record<string, any>} strict Schema that rejects a property it doesn’t describe, used
 * to find the options the schema doesn’t know about.
 * @property {Record<string, any>} lenient Same schema with every `additionalProperties: false`
 * removed, used to find everything else.
 */

/**
 * Relation field option.
 * @typedef {object} RelationOption
 * @property {string} label Option label.
 * @property {any} value Option value.
 * @property {string} searchValue Searchable value.
 * @property {string} [group] Label of the collection or file the option comes from, in a field with
 * the `collections` option.
 */

/**
 * Relation field options generated from a referenced entry, which can be more than one if the
 * templates refer to a List subfield.
 * @typedef {object} RelationOptionGroup
 * @property {Entry} refEntry Referenced entry.
 * @property {RelationOption[]} options Options generated from the entry.
 */

/**
 * Arguments for a field parser function.
 * @typedef {object} FieldParserArgs
 * @property {Field} config Field configuration.
 * @property {ConfigParserContext} context Field parser context.
 * @property {ConfigParserCollectors} collectors Collectors to collect messages and special fields.
 * @property {boolean} [isSingleSubField] Whether the field is the single subfield of a List field,
 * given with the `field` option.
 */

/**
 * @typedef {object} UnsupportedOption
 * @property {'error' | 'warning'} [type] Message type. Default: `error`.
 * @property {string} prop Property name.
 * @property {string} [newProp] New property name if renamed.
 * @property {any} [value] Unsupported property value.
 * @property {string} [strKey] The i18n string key for the message. Default:
 * `unsupported_deprecated_option`.
 * @property {string} [extraStrKey] The i18n string key of the extra message with a link appended to
 * the message. Default: `compatibility_link`.
 */

/**
 * @typedef {object} SettingsPanelOnChangeArgs
 * @property {string} message Message to show in a toast notification after the change is applied.
 * @property {'success' | 'error'} [status] Status of the change. Default: `success`.
 */

/**
 * Parsed transformation descriptor used by template placeholders and summary rendering.
 * @typedef {object} StringTransformation
 * @property {string} method The transformation name.
 * @property {Record<string, string>} args Named arguments of a built-in transformation.
 * @property {readonly (string | number)[]} [customArgs] Arguments of a transformation that isn’t
 * built-in, which may be a custom one registered with `CMS.registerStringTransformation()`. Only
 * present if the arguments are given in parentheses and can be parsed.
 */

/**
 * Options of a pattern-based inline editor component that the editor handles on its own, kept on
 * its resolved definition. See {@link InlineEditorComponentDefinition}.
 * @typedef {object} InlinePatternOptions
 * @property {string} [trigger] Literal text every instance starts with.
 * @property {InlineEditorComponentDefinition['onInsert']} [onInsert] Function called when the
 * component is inserted from the toolbar.
 * @property {InlineEditorComponentDefinition['onEdit']} [onEdit] Function called when the
 * component is clicked.
 */

/**
 * Syntax with the parts the CMS adds to it. `onInsertComponent` is public, so a syntax registered
 * with `CMS.registerEditorSyntax()` can have it, while the other three are only for the built-in
 * MDX syntax.
 * @typedef {import('@sveltia/ui').TextEditorSyntax & {
 * convertToMarkdown?: (markdown: string, excludedRanges?: [number, number][]) => string,
 * convertImage?: (image: string) => string,
 * moreTag?: string,
 * onInsertComponent?: import('$lib/types/public').EditorSyntax['onInsertComponent'],
 * }} CmsEditorSyntax
 * Functions: `convertToMarkdown` converts a value with the syntax to Markdown for the preview, in
 * place of the generic conversion; `convertImage` converts the Markdown or HTML of a built-in image
 * component to the syntax; `moreTag` is how a new More Tag is written in a syntax without HTML
 * comments, which is also only read as one there; `onInsertComponent` is called when a component is
 * inserted from the toolbar, within the update that inserts it.
 */

/**
 * Editor component definition resolved with `getComponentDef()`. A pattern-based inline component
 * is converted to the shape of a field-based one without fields, with its own options kept in
 * `inlinePattern`. One written as a tag, with the `tag` option or the `jsx` shorthand, gets a
 * `pattern`, `fromBlock` and `toBlock`, and its `tag` is always there, the `jsx` one resolved. The
 * built-in More Tag component has `divider`, to be shown as a divider rather than with its fields.
 * @typedef {EditorComponentDefinition & {
 * inlinePattern?: InlinePatternOptions,
 * jsx?: JsxComponentOptions,
 * tag?: TagComponentOptions,
 * divider?: boolean,
 * _fieldGroups?: FieldGroupInfo[],
 * writeWithSource?: (props: Record<string, any>, source: string) => string,
 * }} ResolvedEditorComponentDefinition
 */

/**
 * Options for a task given to a {@link ConcurrencyLimiter}.
 * @typedef {object} ConcurrencyLimiterTaskOptions
 * @property {any} [key] Key identifying the queued task, so it can be moved up the queue with
 * `prioritize()`.
 */

/**
 * Function running a task when there is room, created with `createConcurrencyLimiter()`, along
 * with its `prioritize()` method.
 * @typedef {(<T>(task: () => Promise<T>, options?: ConcurrencyLimiterTaskOptions) => Promise<T>)
 * & { prioritize: (key: any) => void }} ConcurrencyLimiter
 */

/**
 * Step from an object in the stored content to what one of its properties holds, on the way to the
 * object a {@link ContentFieldChange} applies to.
 * @typedef {object} ContentPathStep
 * @property {string} key Property name in the files as they are now, which is the field name
 * before the edit. Not used with `root`.
 * @property {'object' | 'list' | 'map'} kind What the property holds: an object, a list of objects,
 * or an object whose values are the items, as saved with the `map_key_field` option of a List
 * field.
 * @property {boolean} [root] Whether the file, or the content of a locale in it, is the list or map
 * itself, as saved with the `root` option of a List field. Only for the first step.
 * @property {string} [typeKey] Property holding the name of the variable type.
 * @property {string} [typeName] Name of the variable type as stored now. Only the objects of the
 * type are followed.
 */

/**
 * What a change to a field in the configuration editor means for the stored content.
 * @typedef {object} ContentFieldChange
 * @property {string} id Unique and stable ID, for the choices in the dialog.
 * @property {'rename' | 'remove' | 'fill' | 'rename_type'} type Type of the change: move a value to
 * another property, remove it, add the default value of a new field, or change the stored name of a
 * variable type.
 * @property {string} collectionName Name of the collection in the running configuration.
 * `_singletons` for a singleton.
 * @property {string} [fileName] Name of the collection file or singleton in the running
 * configuration.
 * @property {boolean} [isIndexFile] Whether the change is to the fields of the index file.
 * @property {ContentPathStep[]} path Steps to the object holding the property, in terms of the
 * files as they are now, even if a parent is renamed as well. Empty at the top level.
 * @property {string} key Property name: the current one, or that of a new field. For `rename_type`,
 * the property holding the type name.
 * @property {string} [newKey] New property name, or the new type name for `rename_type`.
 * @property {string} [typeName] Current type name, for `rename_type`.
 * @property {Field} [field] Configuration of the new field, with fieldsets resolved, for `fill`.
 * @property {string[]} [siblingKeys] Names of all the fields in the object after the edit, in
 * order, which decides where a filled in property goes.
 * @property {string} label Key path to show to the user, e.g. `author.name`, in the current names.
 * @property {string} [newLabel] Key path after the change, for `rename` and `rename_type`.
 */

/**
 * Option in the configuration updated because a field it refers to has been renamed.
 * @typedef {object} ConfigReferenceChange
 * @property {string} option Where the option is, e.g. `collections.posts.summary`.
 * @property {string} from Value before.
 * @property {string} to Value after.
 */

/**
 * Reason a file is left as it is when the content is updated.
 * @typedef {'conflict' | 'shared' | 'body_field' | 'read_only' | 'data_loss' | 'failed'
 * } MigrationSkipReason
 */

/**
 * What updating the content along with the configuration would do.
 * @typedef {object} MigrationPlan
 * @property {FileChange[]} changes Changes to commit, one for each file that would change.
 * @property {{ name: string, label: string, count: number }[]} collections Number of files that
 * would change in each collection.
 * @property {number} fileCount Total number of files that would change.
 * @property {{ path: string, reason: MigrationSkipReason }[]} skipped Files left as they are.
 */

export {};
