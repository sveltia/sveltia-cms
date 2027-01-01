/**
 * @import { ComponentType, ReactElement } from 'react';
 * @import { List, MapOf } from 'immutable';
 */

/**
 * The following type definitions written in TypeScript-flavored JSDoc are used both internally and
 * externally, covering all the CMS configuration options and JavaScript method arguments available
 * on the `CMS` object. This file is automatically converted into a TypeScript type declaration file
 * (`public.d.ts`) and JSON schema (`sveltia-cms.json`) during the build process (see
 * `scripts/vite/schema.js`), which are then distributed via npm. The outdated Netlify/Decap CMS
 * equivalents can be found below.
 *
 * `Exclude<string, …>` doesn’t narrow the type in TypeScript, so don’t use it here; add such a
 * constraint to the schema in `scripts/vite/schema.js` instead.
 * @see https://github.com/decaporg/decap-cms/blob/main/packages/decap-cms-core/index.d.ts
 * @see https://www.schemastore.org/netlify.json
 */

/**
 * Standard [IETF locale tag](https://en.wikipedia.org/wiki/IETF_language_tag) like `en` or `en-US`.
 * @typedef {string} LocaleCode
 */

/**
 * An entry field name. It can be written in dot notation like `author.name` if the field is nested
 * with an Object field. For a List subfield, a wildcard can be used like `authors.*.name`. We call
 * this a key path, which is derived from the [IndexedDB API
 * terminology](https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API/Basic_Terminology#key_path),
 * and use it everywhere, as entry data is managed as a [flatten
 * object](https://www.npmjs.com/package/flat) for easier access.
 * @typedef {string} FieldKeyPath
 */

/**
 * Name of a cloud media storage service with an S3-compatible API.
 * @typedef {'aws_s3' | 'backblaze_b2' | 'bunny_storage' | 'cloudflare_r2' | 'digitalocean_spaces' |
 * 'neon_object_storage' | 'scaleway_object_storage' | 'supabase_storage'} S3MediaLibraryName
 */

/**
 * Cloud media storage name.
 * @typedef {'cloudinary' | 'imagekit' | 'uploadcare' | 'azure_blob_storage' | S3MediaLibraryName}
 * CloudMediaLibraryName
 */

/**
 * Supported media storage name.
 * @typedef {'default' | CloudMediaLibraryName | 'stock_assets' | 'image_creation' | 'youtube'}
 * MediaLibraryName
 */

/**
 * Supported raster image format. HEIC (HEIF) is an input format: browsers other than Safari can’t
 * display it, so a `heic` or `raster_image` transformation converts it to a format they can.
 * @typedef {'avif' | 'gif' | 'heic' | 'jpeg' | 'png' | 'webp'} RasterImageFormat
 */

/**
 * Supported vector image format.
 * @typedef {'svg'} VectorImageFormat
 */

/**
 * Supported raster image conversion format. We don’t support AVIF at this time because no browser
 * supports AVIF encoding natively and `@jsquash/avif` is slow. Meanwhile, browsers other than
 * Safari support WebP encoding and `@jsquash/webp` is relatively fast.
 * @typedef {'webp'} RasterImageConversionFormat
 * @see https://developer.mozilla.org/en-US/docs/Web/API/HTMLCanvasElement/toBlob
 * @see https://stackoverflow.com/q/61206083
 */

/**
 * How an image is fitted to the `width` and `height` of a transformation:
 * - `scale-down`: The whole image is scaled down to fit within the size.
 * - `contain`: Same as `scale-down`, but a smaller image is scaled up.
 * - `scale-up`: A smaller image is scaled up to fit within the size, while a larger one is kept as
 * is.
 * - `cover`: The image is scaled to fill the size, and what’s left outside is cropped.
 * - `crop`: Same as `cover`, but a smaller image is never scaled up, so it can end up smaller than
 * the size.
 * - `aspect-crop`: Same as `crop`, but a smaller image is also cropped to the aspect ratio of the
 * size.
 * - `pad`: Same as `scale-down`, but transparent space is added around the image to fill the size.
 * - `squeeze`: The image is stretched to the size, without keeping the aspect ratio.
 * @typedef {'scale-down' | 'contain' | 'scale-up' | 'cover' | 'crop' | 'aspect-crop' | 'pad' |
 * 'squeeze'} ImageFit
 * @see https://developers.cloudflare.com/images/optimization/features/#fit
 */

/**
 * Raster image transformation options. See the
 * [documentation](https://sveltiacms.app/docs/media/features#image-optimization) for details.
 * @typedef {object} RasterImageTransformationOptions
 * @property {RasterImageConversionFormat} [format] New format. Default: `webp`. If the browser
 * can’t encode WebP, the image may be saved as PNG instead, with the file extension changed
 * accordingly.
 * @property {number} [quality] Image quality as an integer between 0 and 100. Default: `85`.
 * @property {number} [width] Width in pixels, which is the maximum width unless the `fit` option is
 * set. If only one of `width` and `height` is given, the other follows from the aspect ratio.
 * Default: original width.
 * @property {number} [height] Height in pixels, which is the maximum height unless the `fit` option
 * is set. Default: original height.
 * @property {ImageFit} [fit] How the image is fitted to the `width` and `height`. The part kept by
 * the options that crop the image is its center. Both `width` and `height` are needed to change the
 * aspect ratio. Default: `scale-down`, with which a larger image is scaled down, keeping the aspect
 * ratio, while a smaller one is never scaled up.
 */

/**
 * Raster image transformation option map.
 * @typedef {object} RasterImageTransformations
 * @property {RasterImageTransformationOptions} [raster_image] Raster image transformation options
 * that apply to any supported raster image format.
 * @property {RasterImageTransformationOptions} [avif] AVIF image transformation options.
 * @property {RasterImageTransformationOptions} [gif] GIF image transformation options.
 * @property {RasterImageTransformationOptions} [heic] HEIC image transformation options.
 * @property {RasterImageTransformationOptions} [jpeg] JPEG image transformation options.
 * @property {RasterImageTransformationOptions} [png] PNG image transformation options.
 * @property {RasterImageTransformationOptions} [webp] WebP image transformation options.
 */

/**
 * Vector image transformation options.
 * @typedef {object} VectorImageTransformationOptions
 * @property {boolean} [optimize] Whether to optimize the image with [SVGO](https://svgo.dev/),
 * which removes unnecessary data such as comments and editor metadata. Default: `false`.
 */

/**
 * Vector image transformation option map.
 * @typedef {object} VectorImageTransformations
 * @property {VectorImageTransformationOptions} [svg] SVG image transformation options.
 */

/**
 * Image transformation option map.
 * @typedef {RasterImageTransformations & VectorImageTransformations} ImageTransformations
 */

/**
 * File transformation option map.
 * @typedef {ImageTransformations} FileTransformations
 */

/**
 * Options shared by the media libraries that accept file uploads.
 * @typedef {object} SharedMediaLibraryOptions
 * @property {number} [max_file_size] Maximum file size in bytes that can be accepted for uploading.
 * Default: `Infinity`, meaning no limit.
 * @property {boolean} [slugify_filename] Whether to rename an original asset file when saving it,
 * according to the global `slug` option. Default: `false`, meaning that the original file name is
 * kept by default, while Netlify/Decap CMS forces to slugify file names. If set to `true`, for
 * example, `Hello World (1).webp` would be `hello-world-1.webp`.
 * @property {string} [filename_template] Template to rename an uploaded file with, like
 * `{{slug}}-{{uuid_short}}`. It supports the same tags and transformations as the entry `slug`
 * option, including `{{slug}}`, `{{fields.title}}`, date/time tags and `{{uuid}}`, as well as
 * `{{filename}}` and `{{extension}}` for the original file name and extension. The extension is
 * always appended, so the template shouldn’t include it. The values of the tags are slugified, and
 * the entry tags are filled with the default locale’s content when the entry is saved. A file
 * uploaded to a cloud storage service from an entry is named right away with the content at that
 * time, and a tag with no value yet gets a random one. A file uploaded in the asset library has no
 * entry, so only the other tags make sense there. Cloudinary keeps the name as the original file
 * name of an asset whose public ID is generated. A file renamed by hand before saving keeps that
 * name, and a file replacing an existing asset takes over its name. Default: `undefined`, meaning
 * that the original file name is kept, or slugified if the `slugify_filename` option is enabled.
 * @property {FileTransformations} [transformations] File transformation option map. The key is an
 * original format like `png` or `jpeg`. It can also be `raster_image` that matches any supported
 * raster image format. An image replacing an existing asset is saved in the format of that asset
 * instead of the `format` option. See the
 * [documentation](https://sveltiacms.app/docs/media/features#image-optimization) for details.
 */

/**
 * Configuration for the default media storage.
 * @typedef {object} DefaultMediaLibraryBaseConfig
 * @property {DefaultMediaLibraryFolder[]} [folders] Repository folders offered in the Select Assets
 * dialog of a File/Image field, e.g. `[field]` to offer Field Assets alone. A folder that doesn’t
 * apply to the field, like Field Assets without a field-level `media_folder`, is still left out.
 * The folders are shown in the usual order, whatever their order in the list, and new files go to
 * the first one offered, except that an Entry Assets folder with template tags browsed in Global
 * Assets still takes them. A field-level list replaces the site-level one. Default: every folder.
 * @property {boolean} [multiple] Whether to allow multiple file selection in the media storage.
 * This option is available for compatibility with the Cloudinary and Uploadcare media storage
 * providers, but you can simply use the `multiple` option for the File/Image field types instead,
 * which takes precedence over this option.
 * @see https://decapcms.org/docs/widgets/#File
 * @see https://decapcms.org/docs/widgets/#Image
 * @see https://sveltiacms.app/docs/fields/file
 * @see https://sveltiacms.app/docs/fields/image
 */

/**
 * Custom property of the asset metadata.
 * @typedef {object} AssetMetadataField
 * @property {string} name Property name, the key of the value in the `fields` object of the
 * metadata file.
 * @property {string} [label] Label shown in the UI. Default: `name`.
 * @property {'string' | 'text' | 'number' | 'boolean' | 'select'} [widget] Type of the value: a
 * single line of text, multiple lines of text, a number, a yes/no switch, or one of the `options`.
 * Default: `string`.
 * @property {boolean} [i18n] Whether a `string` or `text` value is written in each of the site’s
 * locales, like the alternative text. Default: `false`.
 * @property {(string | { label?: string, value: string })[]} [options] Options of a `select` value:
 * a value, or a value with the label shown in the UI, which defaults to the value.
 */

/**
 * Options of the tags an asset can be given in its metadata, taken from the entries of a
 * collection like the options of a Relation field.
 * @typedef {object} AssetTagOptions
 * @property {string} collection Referenced collection name. Use `_singletons` for the singleton
 * collection.
 * @property {string} [file] Referenced file identifier for a file/singleton collection, whose List
 * field holds the tags.
 * @property {FieldKeyPath | string} [value_field] Field name to be stored as the tag, or `{{slug}}`
 * (entry slug). Default: `{{slug}}`.
 * @property {(FieldKeyPath | string)[]} [display_fields] Name of fields to be displayed. Default:
 * `value_field` field value or the referenced collection’s `identifier_field`.
 * @property {(FieldKeyPath | string)[]} [search_fields] Name of fields to be searched. Default:
 * `display_fields` field value.
 */

/**
 * Configuration for the default media storage.
 * @typedef {SharedMediaLibraryOptions & DefaultMediaLibraryBaseConfig} DefaultMediaLibraryConfig
 */

/**
 * Asset metadata options of the default media storage. They’re only available at the site level,
 * as the metadata of an asset is shared by every field using the asset.
 * @typedef {object} AssetMetadataOptions
 * @property {boolean} [metadata] Whether to keep the metadata of an asset, such as the credit and
 * source of a stock photo, in a JSON file of its own in the `.sveltia/media` folder, which mirrors
 * the repository, e.g. `.sveltia/media/static/images/photo.jpg.json`. The files are written when a
 * stock photo is imported. Whether or not the option is enabled, an existing metadata file is moved
 * or deleted along with its asset. Default: `false`.
 * @property {AssetMetadataField[]} [fields] Custom properties of the asset metadata, which are
 * shown and edited along with the credit, alternative text and the rest, and stored in the `fields`
 * object of the metadata file of an asset.
 * @property {AssetTagOptions} [tags] Collection whose entries are the tags an asset can be given
 * in its metadata, like the options of a Relation field. Without it, any tag can be entered, and
 * the tags already given to the other assets are suggested.
 */

/**
 * Asset thumbnail options of the default media storage. They’re only available at the site level,
 * as a thumbnail is shown wherever its asset is.
 * @typedef {object} AssetThumbnailOptions
 * @property {string} [thumbnail] URL template of pre-built asset thumbnails provided by the site,
 * so the CMS doesn’t have to download each original file to generate one. It’s an absolute path on
 * the live site, e.g. `/thumbnails/{{sha}}.webp`, or an HTTPS URL, where `{{sha}}` is the Git blob
 * hash of the file, and no other template tag can be used. The image has to be a raster image, e.g.
 * WebP, and a URL on another origin has to allow cross-origin requests. When the site doesn’t have
 * a thumbnail, the CMS generates one as usual.
 */

/**
 * Site-level configuration for the default media storage.
 * @typedef {DefaultMediaLibraryConfig & AssetMetadataOptions & AssetThumbnailOptions}
 * GlobalDefaultMediaLibraryConfig
 */

/**
 * Site-level options for the default media storage.
 * @typedef {object} GlobalDefaultMediaLibrary
 * @property {GlobalDefaultMediaLibraryConfig} [config] Configuration for the default media
 * storage.
 */

/**
 * Key of a repository folder offered by a File/Image field: `field`, `entry`, `file`, `collection`
 * or `global` for Field, Entry, File, Collection or Global Assets, or `assets:` followed by the
 * name of an asset collection, e.g. `assets:icons`.
 * @typedef {'field' | 'entry' | 'file' | 'collection' | 'global' | `assets:${string}`}
 * DefaultMediaLibraryFolder
 */

/**
 * Options for the default media storage.
 * @typedef {object} DefaultMediaLibrary
 * @property {DefaultMediaLibraryConfig} [config] Configuration for the default media storage.
 */

/**
 * Options for the [Cloudinary media storage](https://sveltiacms.app/docs/media/cloudinary).
 * @typedef {object} CloudinaryMediaLibrary
 * @property {boolean} [output_filename_only] Whether to output a file name instead of a full URL.
 * Default: `false`.
 * @property {boolean} [use_transformations] Whether to include transformation segments in an output
 * URL. Default: `true`.
 * @property {Record<string, any>} [config] Options to be passed to the Cloudinary Media Library
 * widget, such as `multiple`, `max_files`, `default_transformations` and `folder`. The `cloud_name`
 * and `api_key` options are required. A field-level `config` is merged over the site-level one, so
 * the credentials only need to be set at the site level. See the [Cloudinary
 * documentation](https://cloudinary.com/documentation/media_library_widget#2_set_the_configuration_options)
 * for a full list of available options. The `multiple` option is overridden by the field’s own
 * `multiple` option, and `max_files` by the field’s `max` option. Default `max_files`: `20`.
 */

/**
 * Options for the [ImageKit media storage](https://sveltiacms.app/docs/media/imagekit).
 * @typedef {object} ImageKitMediaLibrary
 * @property {string} [url_endpoint] URL endpoint of the ImageKit account, e.g.
 * `https://ik.imagekit.io/your_imagekit_id`, found on the URL Endpoints page of the ImageKit
 * dashboard. Required. It tells the files on ImageKit apart from those linked from elsewhere.
 * @property {Record<string, any>} [config] Settings to be passed to the ImageKit Media Library
 * widget as its `mlSettings`, such as `initialView`, `toolbar`, `loginViaSSO` and
 * `widgetImagekitId`. A field-level `config` is merged over the site-level one. See the [ImageKit
 * documentation](https://github.com/imagekit-developer/embeddable-media-library#usage) for a full
 * list of available settings. The `multiple` setting is overridden by the field’s own `multiple`
 * option, and `maxFiles` by the field’s `max` option. Default `maxFiles`: `20`. The widget opens
 * the root folder unless `initialView` is set; a `searchQuery` or `fileType` view is a search,
 * which offers no way to upload files.
 */

/**
 * Settings for the [Uploadcare media storage](https://sveltiacms.app/docs/media/uploadcare).
 * @typedef {object} UploadcareMediaLibrarySettings
 * @property {boolean} [autoFilename] Whether to append a file name to an output URL. Default:
 * `false`.
 * @property {string} [defaultOperations] [Transformation
 * operations](https://uploadcare.com/docs/transformations/image/) to be included in the output URL
 * of an image, starting with a slash, e.g. `/resize/800x600/`. Default: none.
 */

/**
 * Options for the [Uploadcare media storage](https://sveltiacms.app/docs/media/uploadcare).
 * @typedef {object} UploadcareMediaLibrary
 * @property {Record<string, any>} [config] Options to be passed to Uploadcare, such as `multiple`.
 * The `publicKey` option is required. A field-level `config` is merged over the site-level one, so
 * the key can be set at either the site or field level. The `cdnBase` option sets the CDN origin
 * used in output URLs. Default: the origin of the file URL returned by Uploadcare, typically
 * `https://ucarecdn.com`. See the [Uploadcare
 * documentation](https://uploadcare.com/docs/uploads/file-uploader-options/) for a full list of
 * available options. Some options, including `previewStep`, will be ignored in Sveltia CMS because
 * we use an API-based integration instead of Uploadcare’s deprecated jQuery File Uploader.
 * @property {UploadcareMediaLibrarySettings} [settings] Integration settings. Field-level settings
 * are merged over the site-level ones.
 */

/**
 * Options for S3-compatible media libraries.
 * @typedef {object} S3MediaLibrary
 * @property {string} [label] Name to show for the service in the Asset Library, the Select Assets
 * dialog and the Settings dialog, instead of the default one, e.g. `Garage` for a self-hosted
 * server configured as `aws_s3`. It’s not localized, and it’s only read from the site-level
 * options, so it’s ignored in the `media_libraries` option of a field. Default: the service name,
 * e.g. `Amazon S3`.
 * @property {string} [access_key_id] AWS access key ID or equivalent (safe to store in config).
 * Required for all services except Bunny Storage, where it defaults to `bucket`, as the storage
 * zone name serves as the access key ID.
 * @property {string} bucket Bucket name. For Bunny Storage, this is the storage zone name.
 * @property {string} [region] Region, e.g. `us-east-1`. Required for Amazon S3, Backblaze B2, Bunny
 * Storage (two-letter storage region code, e.g. `de`), DigitalOcean Spaces and Scaleway Object
 * Storage. For Supabase Storage, set it to the project’s region; it defaults to `us-east-1`. For
 * Neon Object Storage, it defaults to the region in the `endpoint` hostname.
 * Ignored for Cloudflare R2, which always uses `auto`. With a custom `endpoint`, it’s only used to
 * sign requests and must match the server’s region, e.g. Garage’s `s3_region` (`garage` by
 * default) or MinIO’s `us-east-1`; otherwise every request fails with a signature mismatch.
 * @property {string} [account_id] Cloudflare account ID. Required for Cloudflare R2.
 * @property {'default' | 'eu' | 'fedramp'} [jurisdiction] Cloudflare R2 jurisdiction. Required for
 * buckets created in the EU or FedRAMP jurisdictions; the global endpoint returns an error for
 * those buckets. Default: `'default'`.
 * @property {string} [project_id] Supabase project reference ID. Required for Supabase Storage.
 * @property {string} [endpoint] Custom endpoint URL for another S3-compatible service, such as a
 * self-hosted Garage or MinIO server, configured as `aws_s3`, e.g. `https://s3.example.com`.
 * Objects are addressed with path-style URLs (`{endpoint}/{bucket}/{key}`), so no wildcard DNS is
 * needed. Required for Neon Object Storage; set it to the branch’s `AWS_ENDPOINT_URL_S3` shown in
 * the Neon Console, e.g. `https://br-cool-darkness-a1b2c3d4.storage.c-1.us-east-2.aws.neon.tech`.
 * Ignored for the other services, whose endpoints are derived from their own options.
 * @property {string} [prefix] Path prefix within the bucket, e.g. `uploads/`. A trailing slash is
 * added if missing. In the `media_libraries` option of a field, it can contain template tags to
 * keep the files of an entry in a folder of their own, e.g. `{{fields.release}}/`. Each value is
 * slugified, and files can’t be listed or uploaded until the fields it depends on are filled in.
 * The tags aren’t supported at the site level, where there’s no entry to read the values from.
 * @property {boolean} [force_path_style] Whether to use path-style URLs
 * (`https://s3.region.amazonaws.com/bucket/key`) instead of virtual-hosted-style URLs
 * (`https://bucket.s3.region.amazonaws.com/key`) for Amazon S3. Path-style URLs are always used
 * with a custom `endpoint`. Default: `false`.
 * @property {string} [public_url] Base URL for public asset access. When set, asset preview and
 * download URLs are constructed as `{public_url}/{key}` instead of the S3 API endpoint URL.
 * Required for Cloudflare R2 (S3 API endpoint always requires authentication); set to the `r2.dev`
 * development URL (e.g. `https://pub-abcd1234.r2.dev`) or a custom domain. Also required for Bunny
 * Storage; set to the hostname of a pull zone connected to the storage zone (e.g.
 * `https://my-zone.b-cdn.net`) or a custom domain. Optional for Amazon S3 and DigitalOcean Spaces —
 * use when serving assets through a CDN or custom domain (e.g. CloudFront or Route 53 for S3, CDN
 * endpoint for Spaces). Backblaze B2, DigitalOcean Spaces, Scaleway Object Storage and Supabase
 * Storage have a default public URL derived from the other options. For Neon Object Storage, the
 * default `{endpoint}/{bucket}/{key}` URL only works with a `public_read` bucket; set `public_url`
 * for a private bucket fronted by a CDN.
 */

/**
 * Options for the Azure Blob Storage media library. Unlike the S3-compatible services, which are
 * authorized with an access key pair, the Blob service is accessed with a [shared access signature
 * (SAS)](https://learn.microsoft.com/en-us/azure/storage/common/storage-sas-overview) token that
 * each user enters in the CMS’s Settings dialog, so no credential belongs in this configuration.
 * The token needs the Read, Write, Create and List permissions on the container, and the storage
 * account needs a [CORS
 * rule](https://learn.microsoft.com/en-us/rest/api/storageservices/cross-origin-resource-sharing--cors--support-for-the-azure-storage-services)
 * that allows the `GET`, `PUT` and `OPTIONS` methods along with the `x-ms-blob-type` and
 * `content-type` headers from the CMS’s origin.
 * @typedef {object} AzureMediaLibrary
 * @property {string} [label] Name to show for the service in the Asset Library, the Select Assets
 * dialog and the Settings dialog, instead of the default one, e.g. the name of a server configured
 * with `endpoint`. It’s not localized, and it’s only read from the site-level options, so
 * it’s ignored in the `media_libraries` option of a field. Default: the service name, e.g.
 * `Azure Blob Storage`.
 * @property {string} [account_name] Storage account name. Required unless `endpoint` is given.
 * @property {string} container Blob container name.
 * @property {string} [endpoint] Custom Blob service endpoint including the account, such as a
 * custom domain or the Azurite emulator URL. Overrides `account_name`.
 * @property {string} [prefix] Path prefix within the container, e.g. `uploads/`. A trailing slash
 * is added if missing. In the `media_libraries` option of a field, it can contain template tags to
 * keep the files of an entry in a folder of their own, e.g. `{{fields.release}}/`. Each value is
 * slugified, and files can’t be listed or uploaded until the fields it depends on are filled in.
 * The tags aren’t supported at the site level, where there’s no entry to read the values from.
 * @property {string} [public_url] Base URL for public asset access. When set, asset download URLs
 * are constructed as `{public_url}/{blob_name}` instead of the Blob service URL. Required unless
 * the container allows anonymous read access, because the URL stored in an entry can’t contain the
 * SAS token, which expires. Set it to an Azure CDN or Front Door endpoint, or a custom domain.
 */

/**
 * Name of supported stock photo/video provider.
 * @typedef {'pexels' | 'picsum' | 'pixabay' | 'wikimedia_commons'} StockAssetProviderName
 */

/**
 * Options for the unified stock photo/video providers.
 * @typedef {object} StockMediaLibrary
 * @property {StockAssetProviderName[]} [providers] Enabled stock photo/video providers. The stock
 * photo/video section in the asset browser is hidden if an empty array is given. Default: all
 * supported providers.
 * @property {'file' | 'url'} [video_output] What a Video field stores for a stock video. `file`
 * downloads it into the repository; `url` stores the video’s URL on the service without downloading
 * it, which also offers the videos when the default media library is disabled. Photos are always
 * downloaded, as some services forbid linking to them. Default: `file`.
 */

/**
 * Name of a way to create an image: `ai` generates an image from a description with OpenAI or
 * Google Gemini, which takes the user’s API key, `camera` takes a photo, `screenshot` captures a
 * screen, window or tab, and `qr_code` generates a QR code from text or a URL. The camera and
 * screen are only offered if the browser supports them, which takes an HTTPS site.
 * @typedef {'ai' | 'camera' | 'screenshot' | 'qr_code'} ImageCreationMethodName
 */

/**
 * Options for creating images in the CMS instead of uploading them. In the asset browser, this is
 * only offered for an Image field, and if it’s clear where the image goes: when more than one
 * storage can take it, such as the repository and Amazon S3, mark one with the `default` option.
 * @typedef {object} ImageCreationOptions
 * @property {ImageCreationMethodName[]} [methods] Enabled ways to create an image. The New Image
 * section in the asset browser is hidden if an empty array is given, and so is the New button in
 * the Asset Library, which follows the global option. Default: all supported methods.
 */

/**
 * Value a Video field stores for a YouTube video: `url` is the video page’s URL, `embed_url` is the
 * URL of the privacy-enhanced embed player, `id` is the video ID, and `embed_code` is an `<iframe>`
 * element. A start time and playlist in the pasted link are kept, except with `id`.
 * @typedef {'url' | 'embed_url' | 'id' | 'embed_code'} YouTubeOutputFormat
 */

/**
 * Options for linking YouTube videos in a Video field. It has no effect on other fields.
 * @typedef {object} YouTubeMediaLibrary
 * @property {YouTubeOutputFormat} [format] Value to store. Any of the formats is recognized when a
 * value is read, so this can be changed without breaking existing content. Default: `url`.
 */

/**
 * Supported cloud media storage options.
 * @typedef {CloudinaryMediaLibrary | ImageKitMediaLibrary | UploadcareMediaLibrary |
 * S3MediaLibrary | AzureMediaLibrary} CloudMediaLibrary
 */

/**
 * Supported [media storage](https://sveltiacms.app/docs/media).
 * @typedef {DefaultMediaLibrary | CloudMediaLibrary | StockMediaLibrary} MediaLibrary
 */

/**
 * Options of a named media storage in the legacy `media_library` option, identified by its `name`,
 * so the options are checked against those of that storage.
 * @typedef {(CloudinaryMediaLibrary & { name: 'cloudinary' }) |
 * (ImageKitMediaLibrary & { name: 'imagekit' }) |
 * (UploadcareMediaLibrary & { name: 'uploadcare' }) |
 * (S3MediaLibrary & { name: S3MediaLibraryName }) |
 * (AzureMediaLibrary & { name: 'azure_blob_storage' }) |
 * (StockMediaLibrary & { name: 'stock_assets' })} NamedLegacyMediaLibrary
 */

/**
 * Global legacy media storage option, which applies to the default media storage without a `name`.
 * @typedef {(GlobalDefaultMediaLibrary & { name?: 'default' }) | NamedLegacyMediaLibrary}
 * GlobalLegacyMediaLibrary
 */

/**
 * Field-level legacy media storage option without a `name`, which applies to the storage named in
 * the global `media_library` option, so its options can be those of any storage.
 * @typedef {MediaLibrary & { name?: undefined }} UnnamedLegacyMediaLibrary
 */

/**
 * Options of a named media storage in the field-level legacy `media_library` option. They’re merged
 * over the global options of the same storage, so the options the storage requires, such as an S3
 * `bucket`, can be left to the global ones.
 * @typedef {(CloudinaryMediaLibrary & { name: 'cloudinary' }) |
 * (ImageKitMediaLibrary & { name: 'imagekit' }) |
 * (UploadcareMediaLibrary & { name: 'uploadcare' }) |
 * (Partial<S3MediaLibrary> & { name: S3MediaLibraryName }) |
 * (Partial<AzureMediaLibrary> & { name: 'azure_blob_storage' }) |
 * (StockMediaLibrary & { name: 'stock_assets' })} FieldNamedLegacyMediaLibrary
 */

/**
 * Field-level legacy media storage option.
 * @typedef {(DefaultMediaLibrary & { name: 'default' }) | FieldNamedLegacyMediaLibrary |
 * UnnamedLegacyMediaLibrary} FieldLegacyMediaLibrary
 */

/**
 * Options of a storage in the `media_libraries` option, on top of the storage’s own options. The
 * legacy `media_library` option configures a single storage, so they’re not available there.
 * @typedef {object} MediaLibrarySelectionOptions
 * @property {boolean} [default] Whether the Select Assets dialog opens on the storage instead of
 * the first repository folder, so files aren’t uploaded to the repository by mistake. Set it on one
 * storage only; if more are marked, the first one offered wins. A storage marked at the field level
 * takes precedence over one marked at the site level, and `false` clears the mark of a storage
 * marked at the site level. Set it on the default storage in a field to open the repository folder
 * again. Default: `false`.
 */

/**
 * Options of the media storages in the `media_libraries` option that are the same at the global and
 * field levels.
 * @typedef {object} CommonMediaLibraries
 * @property {SharedMediaLibraryOptions} [all] Default options that apply to the default media
 * storage and to files uploaded to the cloud storage services, except for Cloudinary and ImageKit,
 * which use their own widgets. For the default media storage, these options can be overridden by
 * the options in `default.config` at the same level. Field-level `all` options take precedence over
 * global `default.config` options.
 * @property {(CloudinaryMediaLibrary & MediaLibrarySelectionOptions) | false} [cloudinary]
 * Options for the Cloudinary media storage. Set to `false` to explicitly disable.
 * @property {(ImageKitMediaLibrary & MediaLibrarySelectionOptions) | false} [imagekit] Options for
 * the ImageKit media storage. Set to `false` to explicitly disable.
 * @property {(UploadcareMediaLibrary & MediaLibrarySelectionOptions) | false} [uploadcare]
 * Options for the Uploadcare media storage. Set to `false` to explicitly disable.
 * @property {StockMediaLibrary | false} [stock_assets] Options for the unified stock photo/video
 * media library. Set to `false` to explicitly disable.
 * @property {ImageCreationOptions | false} [image_creation] Options for creating images in the CMS,
 * such as QR codes, photos and AI-generated images, offered in the Select Image dialog and the
 * Asset Library. Set to `false` to explicitly disable.
 * @property {YouTubeMediaLibrary | false} [youtube] Options for linking YouTube videos in a Video
 * field. Set to `false` to explicitly disable.
 */

/**
 * Options of the default and cloud storages in the global `media_libraries` option, which differ
 * from the field-level ones.
 * @typedef {object} GlobalCloudMediaLibraries
 * @property {(GlobalDefaultMediaLibrary & MediaLibrarySelectionOptions) | false} [default] Options
 * for the default media storage. Set to `false` to explicitly disable the default (internal)
 * storage.
 * @property {(S3MediaLibrary & MediaLibrarySelectionOptions) | false} [aws_s3] Options for the
 * Amazon S3 media storage. Set to `false` to explicitly disable.
 * @property {(AzureMediaLibrary & MediaLibrarySelectionOptions) | false} [azure_blob_storage]
 * Options for the Azure Blob Storage media storage. Set to `false` to explicitly disable.
 * @property {(S3MediaLibrary & MediaLibrarySelectionOptions) | false} [cloudflare_r2] Options for
 * the Cloudflare R2 media storage. Set to `false` to explicitly disable.
 * @property {(S3MediaLibrary & MediaLibrarySelectionOptions) | false} [digitalocean_spaces]
 * Options for the DigitalOcean Spaces media storage. Set to `false` to explicitly disable.
 * @property {(S3MediaLibrary & MediaLibrarySelectionOptions) | false} [backblaze_b2] Options for
 * the Backblaze B2 media storage. Set to `false` to explicitly disable.
 * @property {(S3MediaLibrary & MediaLibrarySelectionOptions) | false} [bunny_storage] Options for
 * the Bunny Storage media storage. Set to `false` to explicitly disable.
 * @property {(S3MediaLibrary & MediaLibrarySelectionOptions) | false} [neon_object_storage]
 * Options for the Neon Object Storage media storage. Set to `false` to explicitly disable.
 * @property {(S3MediaLibrary & MediaLibrarySelectionOptions) | false} [scaleway_object_storage]
 * Options for the Scaleway Object Storage media storage. Set to `false` to explicitly disable.
 * @property {(S3MediaLibrary & MediaLibrarySelectionOptions) | false} [supabase_storage] Options
 * for the Supabase Storage media storage. Set to `false` to explicitly disable.
 */

/**
 * Options of the default and cloud storages in the field-level `media_libraries` option. Unlike
 * the global ones, the cloud storage options are all optional, and the asset metadata options of
 * the default storage aren’t available.
 * @typedef {object} FieldCloudMediaLibraries
 * @property {(DefaultMediaLibrary & MediaLibrarySelectionOptions) | false} [default] Options for
 * the default media storage. Set to `false` to explicitly disable the default (internal) storage.
 * @property {(Partial<S3MediaLibrary> & MediaLibrarySelectionOptions) | false} [aws_s3] Options
 * for the Amazon S3 media storage. Set to `false` to explicitly disable.
 * @property {(Partial<AzureMediaLibrary> & MediaLibrarySelectionOptions) | false}
 * [azure_blob_storage] Options for the Azure Blob Storage media storage. Set to `false` to
 * explicitly disable.
 * @property {(Partial<S3MediaLibrary> & MediaLibrarySelectionOptions) | false} [cloudflare_r2]
 * Options for the Cloudflare R2 media storage. Set to `false` to explicitly disable.
 * @property {(Partial<S3MediaLibrary> & MediaLibrarySelectionOptions) | false}
 * [digitalocean_spaces] Options for the DigitalOcean Spaces media storage. Set to `false` to
 * explicitly disable.
 * @property {(Partial<S3MediaLibrary> & MediaLibrarySelectionOptions) | false} [backblaze_b2]
 * Options for the Backblaze B2 media storage. Set to `false` to explicitly disable.
 * @property {(Partial<S3MediaLibrary> & MediaLibrarySelectionOptions) | false} [bunny_storage]
 * Options for the Bunny Storage media storage. Set to `false` to explicitly disable.
 * @property {(Partial<S3MediaLibrary> & MediaLibrarySelectionOptions) | false}
 * [neon_object_storage] Options for the Neon Object Storage media storage. Set to `false` to
 * explicitly disable.
 * @property {(Partial<S3MediaLibrary> & MediaLibrarySelectionOptions) | false}
 * [scaleway_object_storage] Options for the Scaleway Object Storage media storage. Set to `false`
 * to explicitly disable.
 * @property {(Partial<S3MediaLibrary> & MediaLibrarySelectionOptions) | false} [supabase_storage]
 * Options for the Supabase Storage media storage. Set to `false` to explicitly disable.
 */

/**
 * Unified media storage option that supports multiple storage providers. See the
 * [documentation](https://sveltiacms.app/docs/media#configuration) for details.
 * @typedef {CommonMediaLibraries & GlobalCloudMediaLibraries} MediaLibraries
 */

/**
 * Field-level `media_libraries` option. The options of a storage are merged over the global options
 * of the same storage, so the options the storage requires, such as an S3 `bucket`, can be left to
 * the global ones.
 * @typedef {CommonMediaLibraries & FieldCloudMediaLibraries} FieldMediaLibraries
 */

/**
 * Parsed, localized entry content.
 * @typedef {Record<string, any>} RawEntryContent
 */

/**
 * Common field properties that are shared among all field types, except for the `i18n` option,
 * whose accepted values depend on the field type.
 * @typedef {object} BaseFieldProps
 * @property {string} name Unique identifier for the field among its sibling fields. It cannot
 * contain spaces, periods, asterisks, colons or angle brackets.
 * @property {string} [label] Label of the field to be displayed in the editor UI. Default: `name`
 * field value.
 * @property {Record<LocaleCode, string>} [label_localized] Labels for specific locales, keyed by
 * locale code, taking precedence over `label`. The editor shows the label for the locale being
 * edited; elsewhere, the label for the UI locale is used. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {string} [comment] Comment to be written before the field in a YAML file or YAML front
 * matter, for developers reading the file. It’s not displayed in the editor UI; use `hint` for
 * that. A line break can be given as `\n`. The comment on a subfield of an Object field is written
 * before the subfield, while the one on a subfield of a List field or a variable-type Object field
 * is ignored. TOML and JSON files don’t support comments.
 * @property {FieldCondition} [condition] Condition to show the field, based on the values of other
 * fields. A hidden field’s value isn’t saved. It’s ignored in a rich text editor component. See the
 * [documentation](https://sveltiacms.app/docs/conditional-fields) for details.
 * @see https://sveltiacms.app/docs/conditional-fields
 */

/**
 * Properties of a condition rule that are not comparison operators.
 * @typedef {object} FieldConditionRuleProps
 * @property {FieldKeyPath} field Name of the field to check, which is looked up among the field’s
 * siblings, then in each enclosing level out to the top-level fields. A dot-separated name, like
 * `seo.title`, refers to a subfield of an Object field. A field in list items can’t be referred to,
 * and `*` wildcards aren’t supported.
 * @property {string | RegExp | boolean} [pattern] Regular expression matching pattern or exact
 * value.
 * @property {ViewComparisonValue | ViewComparisonValue[]} [value] Static CMS-compatible alias of
 * `eq` for a single value, and of `in` for a list of values.
 * @see https://sveltiacms.app/docs/conditional-fields
 */

/**
 * Rule of a field condition, which needs at least one of the comparison options, `pattern` or
 * `value`. All of the given ones have to match.
 * @typedef {FieldConditionRuleProps & ViewComparisonOptions} FieldConditionRule
 * @see https://sveltiacms.app/docs/conditional-fields
 */

/**
 * Condition that is met if all of the rules are.
 * @typedef {object} FieldConditionAll
 * @property {FieldConditionRule[]} all Rules.
 * @see https://sveltiacms.app/docs/conditional-fields
 */

/**
 * Condition that is met if any of the rules is.
 * @typedef {object} FieldConditionAny
 * @property {FieldConditionRule[]} any Rules.
 * @see https://sveltiacms.app/docs/conditional-fields
 */

/**
 * Condition to show a field: a single rule, or a list of rules under `all` or `any`.
 * @typedef {FieldConditionRule | FieldConditionAll | FieldConditionAny} FieldCondition
 * @see https://sveltiacms.app/docs/conditional-fields
 */

/**
 * Field-level i18n strategy supported by every field type. Some field types support another
 * strategy as well: see {@link KeyValueFieldI18nProps} and {@link SimpleFieldI18nProps}.
 * @typedef {boolean | 'duplicate' | 'sync' | 'translate' | 'none'} FieldI18nStrategy
 */

/**
 * Field-level i18n option shared among most field types.
 * @typedef {object} FieldI18nProps
 * @property {FieldI18nStrategy} [i18n] Whether to enable the editor UI in locales other than the
 * default locale. Default: `false`, or the option of a field using `duplicate` or `sync` for its
 * subfield. `duplicate` makes the field read-only in non-default locales and automatically copies
 * the default locale’s value to them. `sync` keeps the value the same in every locale as well, but
 * the field can be edited in any locale, and the value is copied from there to the others. In a
 * rich text editor component, whose values are stored in each locale’s text, it works like
 * `translate`. `translate` and `none` are aliases of `true` and `false`, respectively. This option
 * only works when i18n is set up with the global and collection-level `i18n` option. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#field-level-configuration) for
 * details.
 */

/**
 * Field-level i18n option for the KeyValue field, which supports the `duplicate_keys` strategy in
 * addition to the common ones.
 * @typedef {object} KeyValueFieldI18nProps
 * @property {FieldI18nStrategy | 'duplicate_keys'} [i18n] Whether to enable the editor UI in
 * locales other than the default locale. Default: `false`, or the option of a field using
 * `duplicate` or `sync` for its subfield. `duplicate` makes the field read-only in non-default
 * locales and automatically copies the default locale’s key-value pairs to them. `sync` keeps the
 * pairs the same in every locale as well, but the field can be edited in any locale, and the pairs
 * are copied from there to the others, except in a rich text editor component, where it works like
 * `translate`. `duplicate_keys` copies the keys only: the keys are read-only in non-default locales
 * and kept in sync with the default locale, while the values can be edited in each locale.
 * `translate` and `none` are aliases of `true` and `false`, respectively. This option only works
 * when i18n is set up with the global and collection-level `i18n` option. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#field-level-configuration) for
 * details.
 */

/**
 * Field-level i18n option for the fields holding a single, simple value, which support the
 * `duplicate_if_empty` strategy in addition to the common ones.
 * @typedef {object} SimpleFieldI18nProps
 * @property {FieldI18nStrategy | 'duplicate_if_empty'} [i18n] Whether to enable the editor UI in
 * locales other than the default locale. Default: `false`, or the option of a field using
 * `duplicate` or `sync` for its subfield. `duplicate` makes the field read-only in non-default
 * locales and automatically copies the default locale’s value to them. `sync` keeps the value the
 * same in every locale as well, but the field can be edited in any locale, and the value is copied
 * from there to the others, except in a rich text editor component, where it works like
 * `translate`. `duplicate_if_empty` copies the default locale’s value to non-default locales only
 * where the value is empty, or still the same as the default locale’s value, while the field can be
 * edited in every locale. It’s not supported for a File, Image, Relation or Select field that
 * accepts multiple values. `translate` and `none` are aliases of `true` and `false`, respectively.
 * This option only works when i18n is set up with the global and collection-level `i18n` option.
 * See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#field-level-configuration) for
 * details.
 */

/**
 * Common field properties that are shared among all field types.
 * @typedef {BaseFieldProps & FieldI18nProps} CommonFieldProps
 */

/**
 * Common field properties that are shared among the fields holding a single, simple value.
 * @typedef {BaseFieldProps & SimpleFieldI18nProps} SimpleCommonFieldProps
 */

/**
 * Properties for a field that is visible in the editor UI.
 * @typedef {object} VisibleFieldProps
 * @property {string} [hint] Help message to be displayed below the input UI. Limited Markdown
 * formatting is supported: bold, italic, strikethrough, inline code and links. A line break can be
 * given as a literal backslash followed by `n`, e.g. `\n` in a plain or single-quoted YAML string;
 * in JSON or a double-quoted string, the backslash itself has to be escaped. The hint is not
 * displayed while the field is read-only.
 * @property {Record<LocaleCode, string>} [hint_localized] Help messages for specific locales, keyed
 * by locale code, taking precedence over `hint`. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {boolean} [preview] Whether to show the preview of the field. Default: `true`.
 * @property {boolean | LocaleCode[]} [required] Whether to make data input on the field required.
 * Default: `true`. This option also affects data output if the `omit_empty_optional_fields` global
 * output option is `true`. If i18n is enabled and the field doesn’t require input in all locales,
 * required locale codes can be passed as an array like `[en, fr]` instead of a boolean.
 * @property {boolean} [on_demand] Whether to hide the field in the editor while it has no value,
 * and let users add it with the Add Field button at the end of its field list. A field with a
 * value, including a `default` one, is shown as usual, and the option doesn’t affect the data
 * output. It needs the `required` option to be `false` (or an array of locale codes) and the
 * `unset_optional_fields` global output option to be `true`. It can’t be used on a field that can’t
 * be left unset, like a Compute, Hidden or UUID field. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/data-output/empty-values) for details.
 * @property {boolean} [readonly] Whether to make the field read-only. Default: `false`, or `true`
 * for the UUID field type. This is useful when a `default` value is provided and the field should
 * not be editable by users.
 * @see https://decapcms.org/docs/configuration-options/#fields
 * @see https://decapcms.org/docs/widgets/
 * @see https://sveltiacms.app/docs/fields
 */

/**
 * Field validation properties.
 * @typedef {object} FieldValidationProps
 * @property {[string | RegExp, string]} [pattern] Validation format. The first argument is a
 * regular expression matching pattern for a valid input value, and the second argument is an error
 * message to be displayed when the input value does not match the pattern.
 */

/**
 * Media field properties.
 * @typedef {object} MediaFieldProps
 * @property {string | string[]} [default] Default value. Accepts a file path or complete URL. If
 * the `multiple` option is set to `true`, it accepts an array of file paths or URLs.
 * @property {Record<LocaleCode, string | string[]>} [default_localized] Default values for specific
 * locales, keyed by locale code. A value given for a locale takes precedence over `default` in that
 * locale. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {boolean} [multiple] Whether to allow multiple file selection for the field. Default:
 * `false`, unless the `multiple` option is enabled in a media library’s `config`.
 * @property {number} [min] Minimum number of files that can be selected. Ignored unless the
 * `multiple` option is set to `true`. Default: `0`.
 * @property {number} [max] Maximum number of files that can be selected. Ignored unless the
 * `multiple` option is set to `true`. Default: `Infinity`.
 * @property {string} [accept] File types that the field should accept. The value would be a
 * comma-separated list of unique file type specifiers, the format used for the HTML
 * [`accept`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/accept)
 * attribute. Default: any file for a File field; the supported image formats for an Image field,
 * including HEIC if a `heic` or `raster_image` transformation is defined. With Editorial Workflow,
 * a File field only lets an entry be published along with images, videos, audio files, documents
 * and archives by default; other types, such as `.json`, have to be listed here without a wildcard.
 * @property {boolean} [choose_url] Whether to show the URL input UI. Default: `true`.
 * @property {string} [media_folder] Internal media folder path for the field. Default: global or
 * collection-level `media_folder` value.
 * @property {string} [public_folder] Public media folder path for the field. Default:
 * `media_folder` option value.
 * @property {FieldLegacyMediaLibrary} [media_library] Legacy media storage option
 * that allows only one library. It overrides the global options of the same library in the same way
 * as `media_libraries`; without a `name`, it applies to the library named in the global
 * `media_library` option. Use `media_libraries` instead to support multiple libraries.
 * @property {FieldMediaLibraries} [media_libraries] Unified media storage option that supports
 * multiple libraries. Each library’s options, including `all`, are merged over the same library’s
 * global options, one level deep, so a field only needs to set what it overrides: nested objects
 * such as `config` are merged key by key, while other values, including arrays, are replaced.
 * `false` disables the library for the field. Libraries not defined here fall back to the global
 * configuration.
 * @see https://decapcms.org/docs/widgets/#File
 * @see https://decapcms.org/docs/widgets/#Image
 * @see https://sveltiacms.app/docs/fields/file
 * @see https://sveltiacms.app/docs/fields/image
 */

/**
 * Options for a field accepting multiple values.
 * @typedef {object} MultiValueFieldProps
 * @property {number} [min] Minimum number of items that can be added. Default: `0`.
 * @property {number} [max] Maximum number of items that can be added. Default: `Infinity`.
 */

/**
 * Options for a field showing multiple options.
 * @typedef {object} MultiOptionFieldProps
 * @property {boolean} [multiple] Whether to accept multiple values. Default: `false`.
 * @property {number} [min] Minimum number of items that can be selected. Ignored if `multiple` is
 * `false`. Default: `0`.
 * @property {number} [max] Maximum number of items that can be selected. Ignored if `multiple` is
 * `false`. Default: `Infinity`.
 * @property {number} [dropdown_threshold] Maximum number of options to be displayed as radio
 * buttons (single-select) or checkboxes (multi-select) rather than a dropdown list. Default: `5`.
 */

/**
 * Validation options for a field that can take multiple values.
 * @typedef {object} MultiValueFieldValidationProps
 * @property {[string | RegExp, string]} [pattern] Validation format. The first argument is a
 * regular expression matching pattern for a valid input value, and the second argument is an error
 * message to be displayed when the input value does not match the pattern. If the field takes
 * multiple values, like Decap CMS, the pattern is tested against all the values joined with commas,
 * e.g. `foo,bar,baz`, rather than against each value, and not at all while the field is empty.
 * Numbers are tested as strings, and a file just uploaded is tested by its name.
 */

/**
 * Variable type for List/Object fields.
 * @typedef {object} VariableFieldType
 * @property {string} name Unique identifier for the type.
 * @property {string} [label] Label of the type to be displayed in the editor UI. Default: `name`
 * field value.
 * @property {Record<LocaleCode, string>} [label_localized] Labels of the type for specific
 * locales, keyed by locale code, taking precedence over `label`.
 * @property {'object'} [widget] Field type. Only `object` is supported: another value is a
 * configuration error.
 * @property {string} [description] Short description of the type to be displayed below its label
 * in the menu of the Add button.
 * @property {string} [hint] Help message to be displayed above the subfields of an object of the
 * type. Limited Markdown formatting is supported, as with a field’s `hint` option. The hint is not
 * displayed while the field is read-only.
 * @property {Record<LocaleCode, string>} [hint_localized] Help messages of the type for specific
 * locales, keyed by locale code, taking precedence over `hint`.
 * @property {string} [summary] Template of a label to be displayed on a collapsed object.
 * @property {FieldListItem[]} [fields] Set of subfields. This option can be omitted; in that case,
 * only the `type` property will be saved.
 * @property {FieldGroup[]} [field_groups] Set of field groups, each shown as a tab in the editor,
 * to be used in place of the `fields` option.
 * @see https://decapcms.org/docs/variable-type-widgets/
 * @see https://sveltiacms.app/docs/fields/list#variable-type
 */

/**
 * Variable field properties.
 * @typedef {object} VariableFieldProps
 * @property {VariableFieldTypeListItem[]} types Set of nested Object fields to be selected or
 * added.
 * @property {string} [typeKey] Property name to store the type name in nested objects. Default:
 * `type`.
 * @see https://decapcms.org/docs/variable-type-widgets/
 * @see https://sveltiacms.app/docs/fields/list#variable-type
 */

/**
 * Options for a field with a simple input UI that allows for extra labels.
 * @typedef {object} AdjacentLabelProps
 * @property {string} [before_input] An extra label to be displayed before the input UI. Markdown is
 * supported. Default: empty string.
 * @property {string} [after_input] An extra label to be displayed after the input UI. Markdown is
 * supported. Default: empty string.
 * @see https://github.com/sveltia/sveltia-cms/issues/110
 */

/**
 * Options for a field with a string-type input UI that counts the number of characters.
 * @typedef {object} CharCountProps
 * @property {number} [minlength] Minimum number of characters that can be entered in the input.
 * Default: `0`.
 * @property {number} [maxlength] Maximum number of characters that can be entered in the input.
 * Default: `Infinity`.
 * @see https://github.com/sveltia/sveltia-cms/issues/141
 */

/**
 * Options for a field whose value can be required to be unique within the collection.
 * @typedef {object} UniqueValueProps
 * @property {boolean} [unique] Whether the value must be different from the value of the same
 * field in every other entry of the collection, like a `UNIQUE` constraint in a relational
 * database. An empty value is not checked; combine it with `required: true` to make sure every
 * entry has a distinct value. Only available in an entry collection, and ignored for a field that
 * takes multiple values, or a field in a List field or a rich text editor component. A Color field
 * value is compared regardless of case, a Number field value by its numeric value, and a File or
 * Image field value just uploaded isn’t compared, as it’s a new file. Default: `false`.
 * @see https://github.com/decaporg/decap-cms/issues/1069
 */

/**
 * Boolean field properties.
 * @typedef {object} BooleanFieldProps
 * @property {'boolean'} widget Field type.
 * @property {boolean} [default] Default value. Accepts `true` or `false`. Default: `false`.
 * @property {Record<LocaleCode, boolean>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for
 * details.
 * @see https://decapcms.org/docs/widgets/#Boolean
 * @see https://sveltiacms.app/docs/fields/boolean
 */

/**
 * Boolean field definition.
 * @typedef {CommonFieldProps & VisibleFieldProps & BooleanFieldProps & AdjacentLabelProps}
 * BooleanField
 */

/**
 * Code field properties.
 * @typedef {object} CodeFieldProps
 * @property {'code'} widget Field type.
 * @property {string | Record<string, string>} [default] Default value. It must be a string if
 * `output_code_only` is `true`. Otherwise it should be an object that matches the `keys` option,
 * like `{ code: 'let x = 1;', lang: 'js' }`; a string is used as the code.
 * @property {Record<LocaleCode, string | Record<string, string>>} [default_localized] Default
 * values for specific locales, keyed by locale code. A value given for a locale takes precedence
 * over `default` in that locale. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {string} [default_language] Default language to be selected, like `js`. See the [Shiki
 * documentation](https://shiki.style/languages) for a list of supported languages. Default: empty
 * string, which is plaintext.
 * @property {boolean} [allow_language_selection] Whether to show a language switcher so that users
 * can change the language mode. Default: `true` (the Decap CMS document is wrong).
 * @property {boolean} [output_code_only] Whether to save the code only, as a string, instead of an
 * object containing the code and the language. Default: `false`.
 * @property {{ code: string, lang: string }} [keys] Output property names. It has no effect if
 * `output_code_only` is `true`. Default: `{ code: 'code', lang: 'lang' }`.
 * @property {boolean} [wrap] Whether to wrap long lines in the editor. Users can still turn it on
 * or off with the switch on the editor’s toolbar. Default: `false`.
 * @see https://decapcms.org/docs/widgets/#Code
 * @see https://sveltiacms.app/docs/fields/code
 */

/**
 * Code field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & FieldValidationProps & CodeFieldProps}
 * CodeField
 */

/**
 * Color field properties.
 * @typedef {object} ColorFieldProps
 * @property {'color'} widget Field type.
 * @property {string} [default] Default value. Accepts a Hex color code in the six-value (`#RRGGBB`)
 * or eight-value (`#RRGGBBAA`) syntax.
 * @property {Record<LocaleCode, string>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for
 * details.
 * @property {boolean} [allowInput] Whether to show a textbox that allows users to manually edit the
 * value. Default: `false`.
 * @property {boolean} [enableAlpha] Whether to edit/save the alpha channel value. Default: `false`.
 * @see https://decapcms.org/docs/widgets/#color
 * @see https://sveltiacms.app/docs/fields/color
 */

/**
 * Color field definition.
 * @typedef {CommonFieldProps & VisibleFieldProps & FieldValidationProps & ColorFieldProps &
 * UniqueValueProps} ColorField
 */

/**
 * Compute field properties.
 * @typedef {object} ComputeFieldProps
 * @property {'compute'} widget Field type.
 * @property {string} value Value template, like `posts-{{fields.slug}}`. Besides the `fields.*`
 * tags, which support transformations like `{{fields.title | upper}}`, `{{index}}` is the position
 * of the item in a list, which is saved as a number when used alone, and `{{uuid}}`,
 * `{{uuid_short}}` and `{{uuid_shorter}}` generate a UUID, which is kept once the value is saved.
 * In a list item, a `*` in a `fields.*` tag stands for the current item, so
 * `{{fields.lines.*.price}}` is the price of the item the field is in. With a numeric
 * `value_type`, it’s an arithmetic expression instead, like `{{fields.price}} *
 * {{fields.quantity}}`, which can have numbers, template tags other than the UUID tags, the `+`,
 * `-`, `*`, `/` and `%` operators, parentheses, the `abs`, `ceil`, `floor` and `round` functions
 * and the `avg`, `count`, `max`, `min` and `sum` aggregate functions, in which the last `*` of a
 * tag stands for every item of the list, like `sum({{fields.lines.*.amount}})`, and empty values
 * are left out. The field is always hidden in the editor, and its value can’t be edited.
 * `{{locale}}`, `{{datetime}}` and the `{{author-email}}`, `{{author-login}}` and
 * `{{author-name}}` tags work like those of a Hidden field, but a field with a date or author tag
 * is updated each time the entry is saved rather than only when it’s created. In a new entry it’s
 * computed live, while in an existing one it’s left as is until then. In a rich text editor
 * component of an existing entry, it’s only computed when the component is inserted.
 * @property {'string' | 'int' | 'float' | 'int/string' | 'float/string'} [value_type] Type of the
 * value. `string` makes the `value` option a template and saves the result as a string. The other
 * types make it an arithmetic expression: `int` and `float` save the result as an integer or a
 * floating-point number, respectively, and `int/string` and `float/string` save it as a string.
 * An integer is rounded to the nearest one, and the result is left empty if a template tag resolves
 * to an empty value or something other than a number. Default: `string`.
 * @see https://github.com/sveltia/sveltia-cms/issues/111
 * @see https://github.com/sveltia/sveltia-cms/issues/122
 * @see https://github.com/sveltia/sveltia-cms/discussions/1086
 */

/**
 * Compute field definition.
 * @typedef {CommonFieldProps & VisibleFieldProps & ComputeFieldProps} ComputeField
 */

/**
 * DateTime input type. It’s based on the supported date/time input types defined in the HTML spec.
 * @typedef {'datetime-local' | 'date' | 'time'} DateTimeInputType
 */

/**
 * Property a DateTime field can hold with the `fields` option.
 * - `datetime`: the date and/or time itself.
 * - `timezone`: IANA name of the time zone the date/time was entered in, e.g. `Asia/Tokyo`, or
 * `UTC`.
 * @typedef {'datetime' | 'timezone'} DateTimePropertyName
 */

/**
 * Property of a DateTime field with its options.
 * @typedef {object} DateTimePropertyOptions
 * @property {string} name Key the property is saved under, e.g. `tz`.
 * @property {DateTimePropertyName} [property] Property to be saved. Default: the `name` option
 * value, which has to be a property name then.
 * @property {string} [label] Label of the property to be displayed in the editor UI. Default:
 * localized property name.
 * @property {Record<LocaleCode, string>} [label_localized] Labels for specific locales, keyed by
 * locale code, taking precedence over `label`.
 * @property {string} [hint] Help message to be displayed below the input UI.
 * @property {Record<LocaleCode, string>} [hint_localized] Help messages for specific locales, keyed
 * by locale code, taking precedence over `hint`.
 * @property {boolean} [readonly] Whether to prevent users from editing the property. Default:
 * `false`.
 * @property {string[]} [options] IANA time zone names users can choose from. `timezone` only.
 * Default: all the time zones.
 */

/**
 * DateTime field properties.
 * @typedef {object} DateTimeFieldProps
 * @property {'datetime'} widget Field type.
 * @property {string} [default] Default value. Accepts a date/time string that matches the `format`,
 * or `{{now}}` to populate the current date/time. Default: empty string.
 * @property {Record<LocaleCode, string>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for
 * details.
 * @property {DateTimeInputType} [type] The
 * [`type`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/input#input_types)
 * HTML attribute value for the date/time input. If `type` is set to `date`, the input will only
 * accept date values and the time part will be disabled. If `type` is set to `time`, the input will
 * only accept time values and the date part will be disabled. Default: `datetime-local`, which
 * accepts both date and time values.
 * @property {string} [min] The
 * [`min`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/min) HTML
 * attribute value for the date/time input. The expected format depends on the `type` option:
 * `YYYY-MM-DDTHH:mm` for `datetime-local`, `YYYY-MM-DD` for `date`, and `HH:mm` for `time`.
 * @property {string} [max] The
 * [`max`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/max) HTML
 * attribute value for the date/time input. The expected format depends on the `type` option:
 * `YYYY-MM-DDTHH:mm` for `datetime-local`, `YYYY-MM-DD` for `date`, and `HH:mm` for `time`.
 * Default: `9999-12-31T23:59` for `datetime-local`, `9999-12-31` for `date`, and none for `time`.
 * @property {number | 'any'} [step] The
 * [`step`](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/step) HTML
 * attribute value for the date/time input. Accepts a positive integer or `'any'`. For
 * `datetime-local` and `time` inputs, the integer represents the step in seconds (e.g. `300` for
 * 5-minute steps). For `date` inputs, the integer represents the step in days (e.g. `7` for weekly
 * steps). Default: `60` seconds for `datetime-local` and `time`; `1` day for `date`.
 * @property {string} [format] Storage format written in [Day.js
 * tokens](https://day.js.org/docs/en/display/format). Default: ISO 8601 format.
 * @property {string | boolean} [date_format] Date storage format written in [Day.js
 * tokens](https://day.js.org/docs/en/display/format) if the value is a string and the `format`
 * option is not defined. If `true`, ISO 8601 format is used unless the `format` option is defined.
 * If `false`, date input/output is disabled. This option is available for backward compatibility
 * with Netlify CMS; use the `format` or `type` option instead.
 * @property {string | boolean} [time_format] Time storage format written in [Day.js
 * tokens](https://day.js.org/docs/en/display/format) if the value is a string and the `format`
 * option is not defined. If `true`, ISO 8601 format is used unless the `format` option is defined.
 * If `false`, time input/output is disabled. This option is available for backward compatibility
 * with Netlify CMS; use the `format` or `type` option instead.
 * @property {boolean | LocaleCode} [localize_format] Whether to write the month and weekday names,
 * the AM/PM marker and other locale-dependent parts of the `format` in a language other than
 * English. If `true`, the locale of the content the value belongs to is used, so each locale of an
 * i18n-enabled entry gets the value in its own language, and a value copied to another locale, as
 * with the `duplicate` i18n strategy, is written again in that locale. A locale code like `de` or
 * `pt-BR` uses that locale for every value, which also works without i18n. The value is parsed in
 * the same locale. The locale data is loaded from a CDN, or bundled with the npm package; a locale
 * Day.js doesn’t support falls back to English. Ignored without a custom format, as an ISO 8601
 * value doesn’t depend on the locale. Default: `false`.
 * @property {boolean} [picker_utc] Whether to make the date input/output UTC. Default: `false`.
 * This option is available for backward compatibility with Netlify/Decap CMS. The newer
 * `input_timezone` and `output_utc` options provide more flexibility and supersede this option when
 * explicitly set. `picker_utc: true` is equivalent to `input_timezone: 'utc'`.
 * @property {'local' | 'utc' | string} [input_timezone] Timezone used by the date/time input. This
 * option supersedes `picker_utc`. If set to `local`, the browser’s local timezone is used. If set
 * to `utc`, UTC is used. A custom IANA timezone name such as `America/New_York` or `Asia/Tokyo` may
 * also be provided as a string. Default: `local`.
 * With the `fields` option including `timezone`, this is the initial time zone, filled in when a
 * date is first set, and users can then choose another.
 * @property {boolean} [output_utc] Whether to convert stored values to UTC. This option supersedes
 * `picker_utc`. If `false`, output values preserve the timezone semantics of `input_timezone`:
 * `local` omits timezone information, `utc` appends a `Z` suffix, and custom timezones preserve
 * their offset (e.g., `-05:00`). If `true`, the input value is converted to UTC for storage. When
 * no custom `format` is specified, a `Z` suffix is appended to the ISO 8601 output. When a custom
 * `format` is used, the value is stored in UTC but formatted according to that pattern — which
 * won’t include an explicit timezone indicator unless the format itself contains `Z`. Note that
 * `input_timezone: 'utc'` already implies UTC semantics, so `output_utc` has no additional effect
 * in that case. Default: `false`.
 * @property {(DateTimePropertyName | DateTimePropertyOptions)[]} [fields] Properties to be saved
 * along with the date/time, such as the time zone the user chooses. With this option, the field
 * value is an object holding the properties rather than a string. `datetime` is always saved. Not
 * compatible with `auto_now`. Default: none, so only the date/time is saved.
 * @property {boolean | DateTimeAutoNowStage[]} [auto_now] Whether to set the field to the current
 * date/time automatically when an entry is saved. `true` means both when an entry is created and
 * whenever it’s updated, `false` means neither, and an array like `[create]` or `[update]` picks
 * the stages. `create` also covers a value that hasn’t been set yet, such as one in a List item
 * added to an existing entry. `[create]` suits a creation date, and `true` a last modified date.
 * The value is formatted like the `{{now}}` default value, with seconds, but set at save time
 * rather than when a draft is created. The field is shown as text, isn’t validated, and is hidden
 * while an entry is being created. The time is shared by all locales. The option is ignored in a
 * rich text editor component. Default: `false`.
 * @see https://decapcms.org/docs/widgets/#Datetime
 * @see https://sveltiacms.app/docs/fields/datetime
 */

/**
 * Stage of an entry’s life at which a DateTime field is set to the current date/time: when the
 * entry is first saved, or whenever it’s saved after that.
 * @typedef {'create' | 'update'} DateTimeAutoNowStage
 */

/**
 * DateTime field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & FieldValidationProps &
 * DateTimeFieldProps & UniqueValueProps} DateTimeField
 */

/**
 * File field properties.
 * @typedef {object} FileFieldProps
 * @property {'file'} widget Field type.
 * @property {boolean} [select_folder] Whether to select a folder instead of a file. The public
 * path of the selected folder, e.g. `/images/gallery`, is saved as the field value. Only an asset
 * folder with a fixed path can be browsed, so entry-relative folders and folders with template tags
 * are not available, nor are external media storage providers. Default: `false`.
 * @see https://decapcms.org/docs/widgets/#File
 * @see https://sveltiacms.app/docs/fields/file
 */

/**
 * File field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & MultiValueFieldValidationProps &
 * MediaFieldProps & FileFieldProps & UniqueValueProps} FileField
 */

/**
 * Hidden field properties.
 * @typedef {object} HiddenFieldProps
 * @property {'hidden'} widget Field type.
 * @property {any} [default] Default value. Accepts any data type that can be stored with the
 * configured file format. A string can contain the `{{locale}}`, `{{datetime}}`, `{{uuid}}`,
 * `{{uuid_short}}`, `{{uuid_shorter}}`, `{{author-email}}`, `{{author-login}}` and
 * `{{author-name}}` tags, which are filled once when a new entry draft is created and never
 * updated afterwards. For a value updated at each save, use a Compute field.
 * @property {Record<LocaleCode, any>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for
 * details.
 * @see https://decapcms.org/docs/widgets/#Hidden
 * @see https://sveltiacms.app/docs/fields/hidden
 */

/**
 * Hidden field definition.
 * @typedef {CommonFieldProps & HiddenFieldProps} HiddenField
 */

/**
 * Property an Image field can hold with the `fields` option.
 * - `src`: image path or URL. Always required in the list.
 * - `alt`, `description` and `credit`: text filled in from the asset’s metadata, if it has any. The
 * credit can contain links in HTML.
 * - `title` and `caption`: text entered by the user.
 * - `width` and `height`: size of the image file in pixels, filled in when an image is selected,
 * and updated when the file is edited in the Asset Library, or replaced there or from another
 * entry, unless the entry is being edited in a pull request.
 * - `focus`: focal point as an object with the `x` and `y` percentages from the top left corner,
 * filled in from the asset’s metadata, and kept over the same spot when the image is edited in the
 * Asset Library. The center if not set.
 * - `created_date`: date and time the photo was taken, filled in from its Exif data, which an
 * image on an external location can’t be read from, and updated when the file is replaced with one
 * that has another date.
 * - `latitude` and `longitude`: GPS coordinates of where the photo was taken in decimal degrees,
 * filled in and updated the same way as the date. Keep in mind that they can reveal a private
 * location once the entry is published.
 * @typedef {'src' | 'alt' | 'title' | 'caption' | 'description' | 'credit' | 'width' | 'height' |
 * 'focus' | 'created_date' | 'latitude' | 'longitude'} ImagePropertyName
 */

/**
 * Property of an Image field with its options.
 * @typedef {object} ImagePropertyOptions
 * @property {string} name Key the property is saved under, e.g. `url`.
 * @property {ImagePropertyName} [property] Property to be saved. Default: the `name` option value,
 * which has to be a property name then.
 * @property {string} [label] Label of the property to be displayed in the editor UI. Default:
 * localized property name. For `src` of a single image, the label and the hint of the field itself
 * are displayed instead.
 * @property {Record<LocaleCode, string>} [label_localized] Labels for specific locales, keyed by
 * locale code, taking precedence over `label`.
 * @property {string} [hint] Help message to be displayed below the input UI.
 * @property {Record<LocaleCode, string>} [hint_localized] Help messages for specific locales, keyed
 * by locale code, taking precedence over `hint`.
 * @property {boolean | LocaleCode[]} [required] Whether the property has to be filled in once an
 * image is selected. Default: `false`. Ignored for `src`, which follows the field’s own `required`
 * option, for `focus`, and for a read-only property.
 * @property {boolean} [readonly] Whether to prevent users from editing the property. It’s still
 * filled in when an image is selected. Default: `false`.
 * @property {boolean} [use_ai] Whether to show a button that has an AI model write the text, or
 * find the subject of the image for the focal point. `alt`, `description` and `focus` only. The
 * image is only sent to the AI service when the user clicks the button, with their own API key or
 * the one an admin of Sveltia CMS Additions has shared. Default: `false`.
 * @property {FieldI18nStrategy} [i18n] I18n strategy of the property. Default: `true` for a text
 * property if the field has i18n enabled, so it can be translated even if the image is the same in
 * every locale; otherwise the same as the field. The focal point doesn’t support the
 * `duplicate_if_empty` strategy, so a point set by hand only applies to the locale it’s set in.
 * @property {[string | RegExp, string]} [pattern] Validation format of a text property: a regular
 * expression and an error message. Use the field’s own `pattern` option for `src`.
 * @property {string} [format] Storage format of `created_date` written in [Day.js
 * tokens](https://day.js.org/docs/en/display/format). Default: ISO 8601 format.
 */

/**
 * Property the built-in `image` component can hold with the `image_fields` option: those of the
 * Image field, and the following.
 * - `link`: URL the image is linked to.
 * - `class`: CSS class names, e.g. to align the image. Use the `options` option to let users choose
 * from a list.
 * @typedef {ImagePropertyName | 'link' | 'class'} RichTextImagePropertyName
 */

/**
 * Property of the built-in `image` component with its options.
 * @typedef {object} RichTextImagePropertyOptions
 * @property {string} name Name of the property, unless the `property` option is given.
 * @property {RichTextImagePropertyName} [property] Property to be edited. Default: the `name`
 * option value, which has to be a property name then.
 * @property {string} [label] Label of the property to be displayed in the editor UI. Default:
 * localized property name.
 * @property {Record<LocaleCode, string>} [label_localized] Labels for specific locales, keyed by
 * locale code, taking precedence over `label`.
 * @property {string} [hint] Help message to be displayed below the input UI.
 * @property {Record<LocaleCode, string>} [hint_localized] Help messages for specific locales, keyed
 * by locale code, taking precedence over `hint`.
 * @property {boolean} [required] Whether the property has to be filled in. Default: `false`.
 * Ignored for `src`, which is always required, for `focus`, and for a read-only property.
 * @property {boolean} [readonly] Whether to prevent users from editing the property. It’s still
 * filled in when an image is selected. Default: `false`.
 * @property {boolean} [use_ai] Whether to show a button that has an AI model write the text, or
 * find the subject of the image for the focal point. `alt`, `description` and `focus` only. The
 * image is only sent to the AI service when the user clicks the button, with their own API key or
 * the one an admin of Sveltia CMS Additions has shared. Default: `false`.
 * @property {[string | RegExp, string]} [pattern] Validation format of a text property: a regular
 * expression and an error message.
 * @property {string} [format] Storage format of `created_date` written in [Day.js
 * tokens](https://day.js.org/docs/en/display/format). Default: ISO 8601 format.
 * @property {(string | { label: string, value: string })[]} [options] Values to choose from.
 * `class` only. Default: none, so users can enter any class names.
 */

/**
 * Image field properties.
 * @typedef {object} ImageFieldProps
 * @property {'image'} widget Field type.
 * @property {(ImagePropertyName | ImagePropertyOptions)[]} [fields] Properties to be saved along
 * with the image, such as the alternative text. With this option, the field value is an object
 * holding the properties rather than a string, or a list of such objects if the field takes
 * multiple images. A value saved as a string is still read. Default: none, so only the path or URL
 * of the image is saved.
 * @see https://decapcms.org/docs/widgets/#Image
 * @see https://sveltiacms.app/docs/fields/image
 */

/**
 * Image field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & MultiValueFieldValidationProps &
 * MediaFieldProps & ImageFieldProps & UniqueValueProps} ImageField
 */

/**
 * KeyValue field properties compatible with Static CMS.
 * @typedef {object} KeyValueFieldProps
 * @property {'keyvalue'} widget Field type.
 * @property {Record<string, string>} [default] Default key-value pairs.
 * @property {Record<LocaleCode, Record<string, string>>} [default_localized] Default values for
 * specific locales, keyed by locale code. A value given for a locale takes precedence over
 * `default` in that locale. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {string} [key_label] Label for the key column. Default: Key or its localized version.
 * @property {string} [value_label] Label for the value column. Default: Value or its localized
 * version.
 * @property {string} [label_singular] Label to be displayed on the Add button. Default: `label`
 * field value.
 * @property {Record<LocaleCode, string>} [label_singular_localized] Singular labels for specific
 * locales, keyed by locale code, taking precedence over `label_singular`. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {boolean} [root] Whether to save the field value at the top-level of the data file
 * without the field name. It only works if the field is the only field in the collection or file.
 * If the `single_file` i18n structure is enabled, the key-value pairs will still be saved under
 * locale keys. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/fields/keyvalue#top-level-key-value-pairs) for
 * details.
 * @see https://staticjscms.netlify.app/docs/widget-keyvalue
 * @see https://sveltiacms.app/docs/fields/keyvalue
 */

/**
 * KeyValue field definition.
 * @typedef {BaseFieldProps & KeyValueFieldI18nProps & VisibleFieldProps & KeyValueFieldProps &
 * MultiValueFieldProps} KeyValueField
 */

/**
 * Sort options for a List field, which keep the items in order. Items with an empty or missing
 * value go last, and items with the same value keep their order.
 * @typedef {object} ListFieldSortOptions
 * @property {FieldKeyPath} [field] Subfield to sort the items by, e.g. `title` or `author.name`.
 * Required for a list with `fields`, `field_groups` or `types`. A list without subfields or with a
 * single `field` is sorted by its items, so it must be omitted there. The subfield can’t be a
 * List, Object, KeyValue, Map, Code, RichText, File or Image field, or take multiple values.
 * @property {'ascending' | 'descending'} [direction] Sort direction. Default: `ascending`.
 */

/**
 * List field properties.
 * @typedef {object} ListFieldProps
 * @property {'list'} widget Field type.
 * @property {any[]} [default] Default value. The format depends on how the field is configured,
 * with or without `field`, `fields` or `types`: strings for a simple list, values of the subfield
 * for a list with `field`, e.g. numbers for a Number subfield, or objects for a list with `fields`
 * or `types`. See the [documentation](https://sveltiacms.app/docs/fields/list) for details.
 * @property {Record<LocaleCode, any[]>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {string} [label_singular] Label to be displayed on the Add button. Default: `label`
 * field value.
 * @property {Record<LocaleCode, string>} [label_singular_localized] Singular labels for specific
 * locales, keyed by locale code, taking precedence over `label_singular`. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {ListFieldSortOptions} [sort_by] Keep the items sorted. They’re sorted when the focus
 * leaves the list and when the entry is saved, and users can’t reorder them by hand. Default: none,
 * so the items stay in the order users put them in.
 * @see https://decapcms.org/docs/widgets/#List
 * @see https://sveltiacms.app/docs/fields/list
 */

/**
 * Base properties for a List field.
 * @typedef {CommonFieldProps & VisibleFieldProps & ListFieldProps & MultiValueFieldProps}
 * ListFieldBaseProps
 */

/**
 * Simple List field properties.
 * @typedef {object} SimpleListFieldProps
 * @property {[string | RegExp, string]} [pattern] Validation format. The first argument is a
 * regular expression matching pattern for a valid input value, and the second argument is an error
 * message to be displayed when the input value does not match the pattern. Like Decap CMS, the
 * pattern is tested against all the list items joined with commas, e.g. `foo,bar,baz`, rather than
 * against each item, and not at all while the list is empty.
 * @property {boolean} [root] Whether to save the field value at the top-level of the data file
 * without the field name. It only works if the field is the only field in the collection or file,
 * and the file format is not TOML. If the `single_file` i18n structure is enabled, the lists will
 * still be saved under locale keys. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/fields/list#top-level-list) for details.
 */

/**
 * Simple List field definition with primitive item types.
 * @typedef {ListFieldBaseProps & SimpleListFieldProps} SimpleListField
 */

/**
 * Base properties for a complex List field with subfields or variable types.
 * @typedef {object} ComplexListFieldBaseProps
 * @property {boolean} [allow_add] Whether to allow users to add new items to the list. Default:
 * `true`.
 * @property {boolean} [allow_remove] Whether to allow users to remove items from the list. Default:
 * `true`.
 * @property {boolean} [allow_duplicate] Whether to allow users to duplicate items in the list.
 * Default: the value of `allow_add`. Set it to `true` to keep duplicating available when
 * `allow_add` is `false`.
 * @property {boolean} [allow_reorder] Whether to allow users to reorder items in the list. Default:
 * `true`.
 * @property {boolean} [add_to_top] Whether to add new items to the top of the list instead of the
 * bottom. Default: `false`.
 * @property {string} [summary] Template of a label to be displayed on a collapsed list item.
 * @property {string} [thumbnail] Subfield name to be used as a thumbnail image for a list item. It
 * will be displayed along with the summary label when the item is collapsed. The subfield must be
 * an Image or File field. Default: none.
 * @property {boolean | 'auto'} [collapsed] Whether to collapse the list items by default. Default:
 * `false`. If set to `auto`, the UI is collapsed if the item has any filled subfields and expanded
 * if all the subfields are empty.
 * @property {boolean | 'auto'} [minimize_collapsed] Whether to collapse the entire list. Default:
 * `false`. If set to `auto`, the UI is collapsed if the list has any items and expanded if it’s
 * empty.
 * @property {boolean} [root] Whether to save the field value at the top-level of the data file
 * without the field name. It only works if the field is the only field in the collection or file,
 * and the file format is not TOML, unless the `map_key_field` option stores the list as a map. If
 * the `single_file` i18n structure is enabled, the lists will still be saved under locale keys.
 * Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/fields/list#top-level-list) for details.
 */

/**
 * Properties for a complex List field with subfields or variable types.
 * @typedef {ListFieldBaseProps & ComplexListFieldBaseProps} ComplexListFieldProps
 */

/**
 * Properties for a List field with a single subfield.
 * @typedef {object} ListFieldSubFieldProps
 * @property {Field} field Single field to be included in a list item.
 */

/**
 * List field definition with a single subfield.
 * @typedef {ComplexListFieldProps & ListFieldSubFieldProps} ListFieldWithSubField
 */

/**
 * Properties for a List field with multiple subfields.
 * @typedef {object} ListFieldSubFieldsProps
 * @property {FieldListItem[]} fields Set of fields to be included in a list item.
 */

/**
 * Properties for a List field whose items can be stored as a map rather than an array.
 * @typedef {object} MapListFieldProps
 * @property {string} [map_key_field] Name of the subfield whose value becomes the key of each
 * item, so the list is stored as a map of the keys to the items, without the subfield, rather than
 * as an array, e.g. `{ harry: { title: … }, ron: { title: … } }`. The subfield must be a String
 * field, a Relation field or a Select field with string option values, without the `multiple`
 * option, that is required in every locale, and with variable types, every type must have it. Its
 * value must be unique within the list, and can’t be a whole number such as `1` or `2024`, as such
 * keys don’t keep their order. The items are kept in the order of the map. An existing array is
 * still loaded, and saved as a map. Default: none. See the
 * [documentation](https://sveltiacms.app/docs/fields/list#keyed-list) for details.
 * @see https://github.com/sveltia/sveltia-cms/issues/1077
 * @see https://github.com/sveltia/sveltia-cms/issues/1082
 */

/**
 * List field definition with multiple subfields.
 * @typedef {ComplexListFieldProps & ListFieldSubFieldsProps & MapListFieldProps}
 * ListFieldWithSubFields
 */

/**
 * Properties for a List field with field groups.
 * @typedef {object} ListFieldFieldGroupsProps
 * @property {FieldGroup[]} field_groups Set of field groups, each shown as a tab in every list
 * item, to be used in place of the `fields` option.
 */

/**
 * List field definition with field groups.
 * @typedef {ComplexListFieldProps & ListFieldFieldGroupsProps & MapListFieldProps}
 * ListFieldWithFieldGroups
 */

/**
 * List field definition with variable types.
 * @typedef {ComplexListFieldProps & VariableFieldProps & MapListFieldProps} ListFieldWithTypes
 */

/**
 * List field definition with complex items.
 * @typedef {ListFieldWithSubField | ListFieldWithSubFields | ListFieldWithFieldGroups |
 * ListFieldWithTypes} ComplexListField
 */

/**
 * List field definition.
 * @typedef {SimpleListField | ListFieldWithSubField | ListFieldWithSubFields |
 * ListFieldWithFieldGroups | ListFieldWithTypes} ListField
 */

// Note: the `typedef` above cannot be `SimpleListField | ComplexListField` because it’s not
// recognized by the YAML extension in VS Code due to the mixed properties of union types.

/**
 * Map field properties.
 * @typedef {object} MapFieldProps
 * @property {'map'} widget Field type.
 * @property {string} [default] Default value. Accepts a stringified single
 * [GeoJSON](https://geojson.org/) geometry object that contains `type` and `coordinates`
 * properties.
 * @property {Record<LocaleCode, string>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for
 * details.
 * @property {number} [decimals] Precision of coordinates to be saved. Default: `7`.
 * @property {'Point' | 'LineString' | 'Polygon'} [type] Geometry type. Default: `Point`.
 * @property {[number, number]} [center] Default center coordinates as `[longitude, latitude]`.
 * Default: `[0, 0]`.
 * @property {number} [zoom] Default zoom level. Default: `2`.
 * @see https://decapcms.org/docs/widgets/#Map
 * @see https://sveltiacms.app/docs/fields/map
 */

/**
 * Map field definition.
 * @typedef {CommonFieldProps & VisibleFieldProps & FieldValidationProps & MapFieldProps} MapField
 */

/**
 * Supported button name for the rich text editor. `underline` underlines text with the `<u>`
 * element, and `align` shows the text alignment menu. Both are only available with the `html`
 * format, as Markdown has no syntax for them. `task-list` creates a GitHub Flavored Markdown task
 * list, written as `- [ ] item` and `- [x] item` in Markdown. None of them are enabled by default;
 * add them to the `buttons` option to enable them.
 * @typedef {'bold' | 'italic' | 'underline' | 'strikethrough' | 'code' | 'link' | 'heading-one' |
 * 'heading-two' | 'heading-three' | 'heading-four' | 'heading-five' | 'heading-six' | 'quote' |
 * 'bulleted-list' | 'numbered-list' | 'task-list' | 'align'} RichTextEditorButtonName
 * @see https://decapcms.org/docs/widgets/#Markdown
 * @see https://sveltiacms.app/docs/fields/richtext
 */

/**
 * Built-in editor component name for the rich text editor. `table`, `hr` (horizontal rule) and
 * `more` (More Tag, written as `<!--more-->` to mark where the excerpt ends) are not enabled by
 * default; add them to the `editor_components` option to enable them.
 * @typedef {'code-block' | 'image' | 'table' | 'hr' | 'more'} RichTextEditorComponentName
 * @see https://decapcms.org/docs/widgets/#Markdown
 * @see https://sveltiacms.app/docs/fields/richtext
 */

/**
 * Supported mode name for the rich text editor.
 * @typedef {'rich_text' | 'raw'} RichTextEditorMode
 * @see https://decapcms.org/docs/widgets/#Markdown
 * @see https://sveltiacms.app/docs/fields/richtext
 */

/**
 * Value format of a RichText field.
 * @typedef {'markdown' | 'mdx' | 'html'} RichTextValueFormat
 * @see https://sveltiacms.app/docs/fields/richtext
 */

/**
 * What a link suggestion in the rich text editor fills in the URL field with.
 * @typedef {'url' | 'file'} RichTextLinkFormat
 * @see https://sveltiacms.app/docs/fields/richtext#link-suggestions
 */

/**
 * A custom menu on the rich text editor toolbar.
 * @typedef {object} RichTextToolbarMenu
 * @property {string} label Label of the menu button.
 * @property {string} [icon] Name of a [Material Symbols
 * icon](https://fontsource.org/fonts/material-symbols-outlined/glyphs) shown on the menu button in
 * place of the label.
 * @property {string[]} items Names of the buttons and editor components in the menu: `bold`,
 * `italic`, `underline`, `strikethrough`, `code`, `link`, `math` (the Insert Equation button of the
 * `math` option), `image`, `table`, `hr`, `more` and custom component names.
 * @see https://sveltiacms.app/docs/fields/richtext#toolbar-menus
 */

/**
 * RichText field base properties.
 * @typedef {object} RichTextFieldBaseProps
 * @property {string} [default] Default value.
 * @property {Record<LocaleCode, string>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for
 * details.
 * @property {boolean} [minimal] Whether to make the editor compact: it starts with the height of a
 * single line and stops growing at 240 pixels, making the content scrollable. Default: `false`.
 * @property {boolean} [math] Whether the content can have TeX equations, written as `$…$` within
 * a line and `$$…$$` on their own lines. The editor keeps them as written, and the preview renders
 * them. Default: `false`. It has no effect on the HTML output format.
 * @property {boolean} [multiline] Whether the content can span multiple paragraphs and lines.
 * Default: `true`. With `false`, the editor keeps the content in a single paragraph, which suits a
 * title or caption with inline formatting: the Enter key doesn’t start a new line, and the
 * paragraphs and lines of pasted text are joined with spaces. Only the inline formatting buttons
 * (`bold`, `italic`, `underline`, `strikethrough`, `code` and `link`) and inline editor components,
 * like `image`, can be used then, and the HTML output format has no raw mode. A stored value with
 * several paragraphs is kept as is until the content is edited.
 * @property {RichTextEditorButtonName[]} [buttons] Names of formatting buttons and menu items to be
 * enabled in the editor UI. Default: all the supported button names except `underline`, `align`
 * and `task-list`.
 * @property {(RichTextEditorComponentName | string)[]} [editor_components] Names of components to
 * be enabled in the editor UI. This may include custom component names. Default: all the built-in
 * and registered custom component names, except `table`, `hr` and `more`, which have to be listed
 * to enable them.
 * @property {RichTextToolbarMenu[]} [toolbar_menus] Custom menus on the editor toolbar, placed
 * before the Insert button in the given order. A button or component listed in a menu is moved
 * there from its usual place; it still has to be enabled with the `buttons` or `editor_components`
 * option. Block buttons, like headings and lists, `align` and `code-block` can’t be moved. Default:
 * no custom menus.
 * @property {boolean | 'exclude_self'} [allow_nested_components] Whether to allow nested rich text
 * editor components in the editor UI. If set to `'exclude_self'`, nested components are disabled if
 * the parent components include the current component; this is useful to prevent unexpected
 * behavior due to regex matching limitations. Default: `true`.
 * @property {RichTextEditorMode[]} [modes] Editor modes to be enabled. The first one is selected
 * initially, so with `[raw, rich_text]`, the editor opens in raw mode. Default: `[rich_text, raw]`.
 * @property {boolean} [sanitize_preview] Whether to sanitize the preview HTML. The preview of an
 * entry opened with values given in the URL is always sanitized. Default: `true`.
 * Note that Sveltia CMS has changed the default value from `false` to `true` to enhance security,
 * whereas Netlify/Decap CMS keeps it as `false`. We recommend keeping this option enabled unless
 * disabling it fixes a broken preview and you fully trust all users of your CMS. `javascript:`
 * URLs, e.g. in links, are removed from the preview either way.
 * @property {boolean} [linked_images] Whether to enable the linked images feature for the built-in
 * `image` component. Default: `true`. When enabled, the image component provides an additional text
 * field for specifying a URL to wrap the image as a link. The resulting Markdown output will be in
 * the format `[![alt](src)](link)`, where clicking the image navigates to the provided link. This
 * feature can be disabled if it causes conflicts with certain frameworks.
 * @property {boolean} [captioned_images] Whether to enable the image caption feature for the
 * built-in `image` component. Default: `true`. When enabled, the image component provides an
 * additional Caption field. Markdown has no syntax for a caption, so an image with a caption is
 * written as an HTML `<figure>` element with a `<figcaption>`, which can contain links and text
 * formatting. This feature can be disabled if your framework or theme doesn’t support such HTML,
 * or you don’t want editors to write it. A `<figure>` element is then left as raw HTML in
 * Markdown, and can only be edited in the raw mode with the `html` format.
 * @property {(RichTextImagePropertyName | RichTextImagePropertyOptions)[]} [image_fields]
 * Properties the built-in `image` component can hold, such as the size of the image. It takes the
 * place of the `linked_images` and `captioned_images` options: list `link` and `caption` to have
 * them. An image with any property Markdown has no syntax for is written as an HTML `<img>`
 * element: `class`, `width` and `height` as the attributes of the same name, `focus` as the
 * `object-position` style, and `credit`, `description`, `created_date`, `latitude` and `longitude`
 * as `data-*` attributes. Make sure that your framework or theme supports such HTML. Default:
 * `src`, `alt` and `title`, along with `link` and `caption` depending on those options.
 * @property {boolean} [use_emoji_autocomplete] Whether to enable emoji autocomplete in the rich
 * text editor. Default: `true`. When enabled, typing `:` followed by a few letters will show a list
 * of matching emojis that can be selected to insert into the text.
 * @property {boolean} [use_markdown_shortcuts] Whether to enable Markdown shortcuts in the rich
 * text editor. Default: `true`. When enabled, typing `-` or `*` at the start of a line creates a
 * bulleted list, `1.` creates a numbered list, `>` creates a blockquote, and `#`, `##`, `###`
 * create headings. Note that standard keyboard shortcuts like `Ctrl+B` for bold and `Ctrl+I` for
 * italic are always enabled regardless of this option.
 * @property {RichTextLinkFormat} [link_format] What a link suggestion fills in the URL field with.
 * With `url`, it’s the path of the page on the site, filled from the `link_path` or `preview_path`
 * option, like `/about/team`. With `file`, it’s the path of the entry’s source file relative to the
 * file being edited, like `./team.md` or `../pages/team.md`, which works in a Git repository viewer
 * or a code editor, and which the static site generator is expected to turn into the URL of the
 * page, e.g. with Eleventy’s `InputPathToUrlTransformPlugin`. The path of the
 * page is still used for an entry whose file isn’t a Markdown or HTML one, such as a YAML file.
 * Either way, only entries with a `link_path` or `preview_path` are suggested, and the path of the
 * page is used as well when the file being edited isn’t a Markdown or HTML one. Default: `url`.
 * @see https://decapcms.org/docs/widgets/#Markdown
 * @see https://sveltiacms.app/docs/fields/richtext
 */

/**
 * RichText field properties for the value format, which the Markdown field type doesn’t support.
 * @typedef {object} RichTextFieldFormatProps
 * @property {RichTextValueFormat | (string & {})} [format] Format of the field value: `markdown`,
 * `mdx`, `html`, or the name of a syntax registered with `CMS.registerEditorSyntax()`. Default:
 * `mdx` for the body of an `.mdx` file, the syntax with the file’s extension in its `extensions`
 * option, or `markdown` otherwise. With `mdx`, the MDX syntax, like a JSX tag, an expression or an
 * `import` statement, is shown as source in the rich text mode, where it can be removed but not
 * edited, and is kept as is. Any other `{` or `<` is escaped. A value with MDX syntax that can’t be
 * read can only be edited in the raw mode. The name of a registered syntax does the same for that
 * syntax, and can be given before the syntax is registered, until the field is shown. A name that
 * isn’t registered is reported in the browser console, and the field is edited as plain Markdown.
 * With `html`, the value is saved as HTML, and the raw mode shows the HTML source. Only the editor
 * components that support HTML with the `htmlSelector`, `fromBlockHTML` and `toBlockHTML` options
 * are available, including the built-in `code-block`, `image`, `table` and `hr` components. HTML
 * with an element the rich text mode cannot handle, like `<video>` without a component for it, can
 * only be edited in the raw mode. Attributes the editor doesn’t use, like `class`, are dropped once
 * the content is changed in the rich text mode.
 * @see https://sveltiacms.app/docs/api/editor-syntaxes
 * @see https://sveltiacms.app/docs/fields/richtext
 */

/**
 * RichText field properties.
 * @typedef {object} RichTextFieldProps
 * @property {'richtext'} widget Field type.
 */

/**
 * RichText field options other than the field type.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & FieldValidationProps &
 * RichTextFieldBaseProps & RichTextFieldFormatProps & UniqueValueProps} RichTextFieldOptions
 */

/**
 * RichText field definition.
 * @typedef {RichTextFieldOptions & RichTextFieldProps} RichTextField
 */

/**
 * Default options for the RichText and Markdown field types. The `format` option only applies to
 * the RichText field type, as the Markdown field type always holds Markdown.
 * @typedef {RichTextFieldBaseProps & RichTextFieldFormatProps} RichTextFieldDefaults
 */

/**
 * Markdown field properties.
 * @typedef {object} MarkdownFieldProps
 * @property {'markdown'} widget Field type.
 */

/**
 * Markdown field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & FieldValidationProps &
 * RichTextFieldBaseProps & MarkdownFieldProps & UniqueValueProps} MarkdownField
 */

/**
 * Number field properties.
 * @typedef {object} NumberFieldProps
 * @property {'number'} widget Field type.
 * @property {number | string} [default] Default value.
 * @property {Record<LocaleCode, number | string>} [default_localized] Default values for specific
 * locales, keyed by locale code. A value given for a locale takes precedence over `default` in that
 * locale. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {'int' | 'float' | 'int/string' | 'float/string'} [value_type] Type of the value. `int`
 * makes the input accept only an integer value and saves it as a number. `float` makes the input
 * accept only a floating-point value and saves it as a number. `int/string` and `float/string` make
 * the input accept only an integer or floating-point value, respectively, but save it as a string.
 * Default: `int`.
 * @property {number} [min] Minimum value that can be entered in the input. Default: `-Infinity`.
 * Setting it to `0` or higher also brings up a numeric keypad on mobile devices. Otherwise, the
 * full keyboard is shown, as the numeric keypad on iOS has no minus key.
 * @property {number} [max] Maximum value that can be entered in the input. Default: `Infinity`.
 * When both `min` and `max` are set, a slider is also shown, unless the range has fewer than 2 or
 * more than 1,000 steps.
 * @property {number} [step] Number to increase/decrease with the arrow key/button. Default: `1`.
 * Set to `-1` to hide the buttons and disable stepping with the arrow keys, for a number that isn’t
 * meant to be stepped, like an ID.
 * @property {boolean} [auto_increment] Whether to number the entries automatically, like an
 * `AUTO_INCREMENT` column in a relational database. A new entry is given the integer after the
 * highest one any entry of the collection has, or the `min` option if it’s higher, starting from
 * `1`, when it’s saved, so the number can be used in the `slug` template. An existing entry without
 * a number gets one the next time it’s saved. The field is read-only, and hidden while the entry
 * is being created. Only available in an entry collection, and ignored for a field in a List field
 * or a rich text editor component. Default: `false`.
 * @see https://github.com/decaporg/decap-cms/issues/2367
 * @see https://decapcms.org/docs/widgets/#Number
 * @see https://sveltiacms.app/docs/fields/number
 */

/**
 * Number field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & FieldValidationProps & NumberFieldProps &
 * AdjacentLabelProps & UniqueValueProps} NumberField
 */

/**
 * Object field properties.
 * @typedef {object} ObjectFieldProps
 * @property {'object'} widget Field type.
 * @property {Record<string, any>} [default] Default values.
 * @property {Record<LocaleCode, Record<string, any>>} [default_localized] Default values for
 * specific locales, keyed by locale code. A value given for a locale takes precedence over
 * `default` in that locale. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {boolean | 'auto'} [collapsed] Whether to collapse the object by default. Default:
 * `false`. If set to `auto`, the UI is collapsed if the object has any filled subfields and
 * expanded if all the subfields are empty.
 * @property {string} [summary] Template of a label to be displayed on a collapsed object.
 * @property {string} [thumbnail] Subfield name to be used as a thumbnail image for the object. It
 * will be displayed along with the summary label when the object is collapsed. The subfield must be
 * an Image or File field. Default: none.
 * @see https://decapcms.org/docs/widgets/#Object
 * @see https://sveltiacms.app/docs/fields/object
 */

/**
 * Base properties for a complex Object field with subfields or variable types.
 * @typedef {CommonFieldProps & VisibleFieldProps & ObjectFieldProps} ComplexObjectFieldProps
 */

/**
 * Properties for an Object field with multiple subfields.
 * @typedef {object} ObjectFieldSubFieldsProps
 * @property {FieldListItem[]} fields Set of fields to be included.
 */

/**
 * Object field definition with multiple subfields.
 * @typedef {ComplexObjectFieldProps & ObjectFieldSubFieldsProps} ObjectFieldWithSubFields
 */

/**
 * Properties for an Object field with field groups.
 * @typedef {object} ObjectFieldFieldGroupsProps
 * @property {FieldGroup[]} field_groups Set of field groups, each shown as a tab in the object, to
 * be used in place of the `fields` option.
 */

/**
 * Object field definition with field groups.
 * @typedef {ComplexObjectFieldProps & ObjectFieldFieldGroupsProps} ObjectFieldWithFieldGroups
 */

/**
 * Object field definition with variable types.
 * @typedef {ComplexObjectFieldProps & VariableFieldProps} ObjectFieldWithTypes
 */

/**
 * Object field definition.
 * @typedef {ObjectFieldWithSubFields | ObjectFieldWithFieldGroups | ObjectFieldWithTypes}
 * ObjectField
 */

/**
 * Entry filter options for a Relation field.
 * @typedef {object} RelationFieldFilterOptions
 * @property {FieldKeyPath} field Field name.
 * @property {any[]} values One or more values to be matched. A value can be a template tag, either
 * `{{fields.fieldName}}` or `{{slug}}`, which is replaced with the field value or the slug of the
 * entry being edited; a List field value is expanded into its items. A tag has to be the whole
 * value, not part of a longer string. Unresolvable tags (e.g. `{{slug}}` for a new, unsaved entry)
 * are ignored.
 * @property {boolean} [exclude] If `true`, entries matching this filter are excluded instead of
 * included. Default: `false`.
 */

/**
 * Sort options for a Relation field, which define the order of the options.
 * @typedef {object} RelationFieldSortOptions
 * @property {FieldKeyPath} field Field name in the referenced collection to sort the entries by. It
 * can also be `slug`, `commit_author`, `commit_date` or `_manual` (the manual order of a collection
 * with the `reorder` option).
 * @property {'ascending' | 'descending'} [direction] Sort direction. Default: `ascending`.
 */

/**
 * One of the collections of a Relation field with the `collections` option.
 * @typedef {object} RelationFieldCollection
 * @property {string} collection Referenced collection name. Use `_singletons` for the singleton
 * collection.
 * @property {string} [file] Referenced file identifier for a file/singleton collection. Required if
 * the referenced collection is a file/singleton collection.
 * @property {FieldKeyPath | string} [value_field] Field name to be stored as the value. See the
 * field’s `value_field` option.
 * @property {(FieldKeyPath | string)[]} [display_fields] Name of fields to be displayed.
 * @property {(FieldKeyPath | string)[]} [search_fields] Name of fields to be searched.
 * @property {RelationFieldFilterOptions[]} [filters] Entry filter options.
 * @property {RelationFieldSortOptions} [sort_by] Sort options for the referenced entries.
 */

/**
 * Relation field properties.
 * @typedef {object} RelationFieldProps
 * @property {'relation'} widget Field type.
 * @property {any | any[]} [default] Default value(s), which should match the options. When
 * `multiple` is `false`, it should be a single value that matches the `value_field` option.
 * @property {Record<LocaleCode, any | any[]>} [default_localized] Default values for specific
 * locales, keyed by locale code. A value given for a locale takes precedence over `default` in that
 * locale. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {string} [collection] Referenced collection name. Use `_singletons` for the singleton
 * collection. Either this or `collections` is required.
 * @property {string} [file] Referenced file identifier for a file/singleton collection. Required if
 * the referenced collection is a file/singleton collection. It goes with `collection` only.
 * @property {[string | RelationFieldCollection, ...(string | RelationFieldCollection)[]]}
 * [collections] Referenced collections, when one field refers to entries of more than one of them.
 * The options are listed in this order, grouped by collection. A string is short for an object with
 * the `collection` property. Each item can have its own `value_field`, `display_fields`,
 * `search_fields`, `filters` and `sort_by`, each replacing the field’s own entirely. If two
 * collections give the same value, the first one wins.
 * @property {FieldKeyPath | string} [value_field] Field name to be stored as the value, or
 * `{{slug}}` (entry slug). Note that `slug` without braces refers to a field named `slug`. It can
 * contain a locale prefix like `{{locale}}/{{slug}}` if i18n is enabled. A wildcard can be used for
 * a List subfield, like `cities.*.name`. Default: `{{slug}}`, or `{{collection}}/{{slug}}` with the
 * `collections` option, where `{{collection}}` is the name of the referenced collection. For a
 * collection with the `file` option, whose entry slug is the position in the array, it must refer
 * to a field instead.
 * @property {(FieldKeyPath | string)[]} [display_fields] Name of fields to be displayed. It can
 * contain string templates. Default: `value_field` field value or the referenced collection’s
 * `identifier_field`, which is `title` by default.
 * @property {(FieldKeyPath | string)[]} [search_fields] Name of fields to be searched. It can
 * contain string templates. Default: `display_fields` field value.
 * @property {RelationFieldFilterOptions[]} [filters] Entry filter options.
 * @property {RelationFieldSortOptions} [sort_by] Sort options for the referenced entries. Default:
 * the manual order for a collection with the `reorder` option, the order of the list items for a
 * referenced file, and the alphabetical order of the labels otherwise. Not applicable to a
 * referenced file.
 * @see https://decapcms.org/docs/widgets/#Relation
 * @see https://sveltiacms.app/docs/fields/relation
 */

/**
 * Relation field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & MultiValueFieldValidationProps &
 * RelationFieldProps & MultiOptionFieldProps & UniqueValueProps} RelationField
 */

/**
 * Select field option value.
 * @typedef {string | number | boolean | null} SelectFieldValue
 */

/**
 * Select field option with a label.
 * @typedef {object} SelectFieldOption
 * @property {string} label Label shown in the UI.
 * @property {SelectFieldValue} value Value saved in the entry.
 */

/**
 * Select field properties.
 * @typedef {object} SelectFieldProps
 * @property {'select'} widget Field type.
 * @property {SelectFieldValue | SelectFieldOption | (SelectFieldValue | SelectFieldOption)[]}
 * [default] Default value that matches one of the options. An option object with the `label` and
 * `value` properties can also be given, in which case its `value` is used. When `multiple` is
 * `true`, it should be an array of valid values.
 * @property {Record<LocaleCode, SelectFieldValue | SelectFieldOption | (SelectFieldValue |
 * SelectFieldOption)[]>} [default_localized] Default values for specific locales, keyed by locale
 * code. A value given for a locale takes precedence over `default` in that locale. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {SelectFieldValue[] | SelectFieldOption[]} options Options to choose from, given as a
 * list of values, or a list of objects with the `label` and `value` properties. The list cannot be
 * empty or contain duplicate values.
 * @see https://decapcms.org/docs/widgets/#Select
 * @see https://sveltiacms.app/docs/fields/select
 */

/**
 * Select field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & MultiValueFieldValidationProps &
 * SelectFieldProps & MultiOptionFieldProps & UniqueValueProps} SelectField
 */

/**
 * String field properties.
 * @typedef {object} StringFieldProps
 * @property {'string'} [widget] Field type.
 * @property {string} [default] Default value.
 * @property {Record<LocaleCode, string>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for
 * details.
 * @property {'text' | 'url' | 'email'} [type] Data type. It’s useful when the input value needs a
 * validation. Default: `text`.
 * @property {string} [prefix] A string to be prepended to the value unless it’s empty. Default:
 * empty string.
 * @property {string} [suffix] A string to be appended to the value unless it’s empty. Default:
 * empty string.
 * @property {boolean} [use_emoji_autocomplete] Whether to enable emoji autocomplete in the text
 * input. Default: `true` if the type is `text`. When enabled, typing `:` followed by a few letters
 * will show a list of matching emojis that can be selected to insert into the text.
 * @see https://decapcms.org/docs/widgets/#String
 * @see https://sveltiacms.app/docs/fields/string
 */

/**
 * String field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & FieldValidationProps & StringFieldProps &
 * AdjacentLabelProps & CharCountProps & UniqueValueProps} StringField
 */

/**
 * Text field properties.
 * @typedef {object} TextFieldProps
 * @property {'text'} widget Field type.
 * @property {string} [default] Default value.
 * @property {Record<LocaleCode, string>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for
 * details.
 * @property {boolean} [use_emoji_autocomplete] Whether to enable emoji autocomplete in the text
 * area. Default: `true`. When enabled, typing `:` followed by a few letters will show a list of
 * matching emojis that can be selected to insert into the text.
 * @see https://decapcms.org/docs/widgets/#Text
 * @see https://sveltiacms.app/docs/fields/text
 */

/**
 * Text field definition.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & FieldValidationProps & TextFieldProps &
 * CharCountProps & UniqueValueProps} TextField
 */

/**
 * Property an SEO field can hold.
 * - `title`: title of the page shown in search results.
 * - `description`: description of the page shown in search results.
 * - `image`: image shown when the page is shared on social media.
 * - `canonical`: canonical URL of the page.
 * - `noindex`: whether to hide the page from search engines, as a boolean.
 * - `keywords`: list of keywords.
 * @typedef {'title' | 'description' | 'image' | 'canonical' | 'noindex' | 'keywords'
 * } SeoPropertyName
 */

/**
 * Property of an SEO field with its options.
 * @typedef {object} SeoPropertyOptions
 * @property {string} name Key the property is saved under, e.g. `metaTitle`.
 * @property {SeoPropertyName} [property] Property to be saved. Default: the `name` option value,
 * which has to be a property name then.
 * @property {string} [label] Label of the property to be displayed in the editor UI. Default:
 * localized property name.
 * @property {Record<LocaleCode, string>} [label_localized] Labels for specific locales, keyed by
 * locale code, taking precedence over `label`.
 * @property {string} [hint] Help message to be displayed below the input UI.
 * @property {Record<LocaleCode, string>} [hint_localized] Help messages for specific locales, keyed
 * by locale code, taking precedence over `hint`.
 * @property {boolean | LocaleCode[]} [required] Whether the property has to be filled in. Default:
 * `false`. Ignored for a read-only property.
 * @property {boolean} [readonly] Whether to prevent users from editing the property. Default:
 * `false`.
 * @property {FieldI18nStrategy} [i18n] I18n strategy of the property. Default: the same as the
 * field.
 * @property {[string | RegExp, string]} [pattern] Validation format of a text property: a regular
 * expression and an error message.
 * @property {[number, number] | false} [length] Recommended minimum and maximum numbers of
 * characters, or `false` to hide the length bar. `title` and `description` only. Unlike the
 * `minlength` and `maxlength` options of the String and Text fields, a text out of the range can be
 * saved. A full-width character, such as a Chinese or Japanese one, counts as two. Default:
 * `[50, 60]` for `title`, `[120, 160]` for `description`.
 * @property {boolean} [use_ai] Whether to show a button that has an AI model write the text from
 * the title and the body of the entry. `title` and `description` only. The button is enabled once
 * the entry’s title field, which is the one the `identifier_field` option of the collection gives,
 * and a Markdown or RichText field, preferably `body`, are filled in. Only their text is sent to
 * the AI service, when the user clicks the button, with their own API key or the one an admin of
 * Sveltia CMS Additions has shared. Default: `false`.
 * @property {FieldKeyPath | FieldKeyPath[] | false} [fallback] Key path of the entry’s own field
 * the site uses when the property is empty, or a list of them in the order of precedence. Its value
 * is shown as a placeholder and in the preview, but never saved. `title` and `description` only.
 * `false` if there’s none. Default: the collection’s `identifier_field` for `title`, and
 * `description` for `description`.
 * @property {(ImagePropertyName | ImagePropertyOptions)[]} [fields] Properties to be saved along
 * with the image, the same as the `fields` option of the Image field. `image` only.
 * @property {string} [media_folder] Internal media folder path. `image` only.
 * @property {string} [public_folder] Public media folder path. `image` only.
 */

/**
 * SEO field properties.
 * @typedef {object} SeoFieldProps
 * @property {'seo'} widget Field type.
 * @property {(SeoPropertyName | SeoPropertyOptions | Field | FieldsetInclude)[]} [fields]
 * Properties to be saved. Each item is the name of a property, an object to give it options, or the
 * definition of an ordinary field, which needs the `widget` option, for anything else the site
 * uses. A fieldset of ordinary fields can be included as well. An empty optional value is never
 * saved. Default: `[title, description]`.
 * @property {string} [site_name] Name of the site to be shown in the preview. Default: host name of
 * the `site_url` option value.
 * @property {Record<string, any>} [default] Default values.
 * @property {Record<LocaleCode, Record<string, any>>} [default_localized] Default values for
 * specific locales, keyed by locale code. A value given for a locale takes precedence over
 * `default` in that locale. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for details.
 * @property {boolean | 'auto'} [collapsed] Whether to collapse the field by default. Default:
 * `false`. If set to `auto`, the UI is collapsed if any property is filled in and expanded if all
 * the properties are empty.
 * @see https://sveltiacms.app/docs/fields/seo
 */

/**
 * SEO field definition.
 * @typedef {CommonFieldProps & VisibleFieldProps & SeoFieldProps} SeoField
 */

/**
 * UUID field properties.
 * @typedef {object} UuidFieldProps
 * @property {'uuid'} widget Field type.
 * @property {string} [default] Default value.
 * @property {Record<LocaleCode, string>} [default_localized] Default values for specific locales,
 * keyed by locale code. A value given for a locale takes precedence over `default` in that locale.
 * See the [documentation](https://sveltiacms.app/docs/i18n/options#localized-field-options) for
 * details.
 * @property {string} [prefix] A string to be prepended to the value. Default: empty string.
 * @property {boolean} [use_b32_encoding] Whether to encode the value with Base32, which makes a
 * 26-character lowercase ID instead of a 36-character UUID. Default: `false`.
 * @property {boolean} [read_only] Whether to make the field read-only. Default: `true`. The
 * `readonly` common field option, which also defaults to `true` for the UUID field type, takes
 * precedence if both are set.
 * @see https://decapcms.org/docs/widgets/uuid/
 * @see https://sveltiacms.app/docs/fields/uuid
 */

/**
 * UUID field definition.
 * @typedef {CommonFieldProps & VisibleFieldProps & UuidFieldProps} UuidField
 */

/**
 * Property a Video field can hold with the `fields` option.
 * - `src`: video path or URL, or a YouTube value. Always required in the list.
 * - `title`: text filled in from the title of a YouTube video.
 * - `caption`: text entered by the user.
 * - `description` and `credit`: text filled in from the asset’s metadata, if it has any. The credit
 * can contain links in HTML.
 * - `width` and `height`: size of the video file in pixels, filled in when a video is selected, and
 * updated when the file is replaced. Unknown for a YouTube video.
 * - `duration`: length of the video file in whole seconds, filled in and updated the same way as
 * the size.
 * @typedef {'src' | 'title' | 'caption' | 'description' | 'credit' | 'width' | 'height' |
 * 'duration'} VideoPropertyName
 */

/**
 * Property of a Video field with its options.
 * @typedef {object} VideoPropertyOptions
 * @property {string} name Key the property is saved under, e.g. `url`.
 * @property {VideoPropertyName} [property] Property to be saved. Default: the `name` option value,
 * which has to be a property name then.
 * @property {string} [label] Label of the property to be displayed in the editor UI. Default:
 * localized property name. For `src` of a single video, the label and the hint of the field itself
 * are displayed instead.
 * @property {Record<LocaleCode, string>} [label_localized] Labels for specific locales, keyed by
 * locale code, taking precedence over `label`.
 * @property {string} [hint] Help message to be displayed below the input UI.
 * @property {Record<LocaleCode, string>} [hint_localized] Help messages for specific locales, keyed
 * by locale code, taking precedence over `hint`.
 * @property {boolean | LocaleCode[]} [required] Whether the property has to be filled in once a
 * video is selected. Default: `false`. Ignored for `src`, which follows the field’s own `required`
 * option, and for a read-only property.
 * @property {boolean} [readonly] Whether to prevent users from editing the property. It’s still
 * filled in when a video is selected. Default: `false`.
 * @property {FieldI18nStrategy} [i18n] I18n strategy of the property. Default: `true` for a text
 * property if the field has i18n enabled, so it can be translated even if the video is the same in
 * every locale; otherwise the same as the field.
 * @property {[string | RegExp, string]} [pattern] Validation format of a text property: a regular
 * expression and an error message. Use the field’s own `pattern` option for `src`.
 */

/**
 * Video field properties.
 * @typedef {object} VideoFieldProps
 * @property {'video'} widget Field type.
 * @property {(VideoPropertyName | VideoPropertyOptions)[]} [fields] Properties to be saved along
 * with the video, such as the title. With this option, the field value is an object holding the
 * properties rather than a string, or a list of such objects if the field takes multiple videos. A
 * value saved as a string is still read. Default: none, so only the video itself is saved.
 * @see https://sveltiacms.app/docs/fields/video
 */

/**
 * Video field definition. Like the Image field, it takes a video file, or a URL with the
 * `choose_url` option. Only video files are listed and accepted by default.
 * @typedef {SimpleCommonFieldProps & VisibleFieldProps & MultiValueFieldValidationProps &
 * MediaFieldProps & VideoFieldProps & UniqueValueProps} VideoField
 */

/**
 * Visible field types.
 * @typedef {BooleanField | CodeField | ColorField | ComputeField | DateTimeField | FileField |
 * ImageField | KeyValueField | ListField | MapField | MarkdownField | NumberField | ObjectField |
 * RelationField | RichTextField | SelectField | SeoField | StringField | TextField | UuidField |
 * VideoField} VisibleField
 */

/**
 * Entry field using a built-in field type.
 * @typedef {VisibleField | HiddenField} StandardField
 * @see https://decapcms.org/docs/widgets/
 * @see https://sveltiacms.app/docs/fields
 */

/**
 * Media field types.
 * @typedef {FileField | ImageField | VideoField} MediaField
 */

/**
 * Field types that have the `multiple` option.
 * @typedef {MediaField | RelationField | SelectField} MultiValueField
 */

/**
 * Field types that have the `min` and `max` options.
 * @typedef {MultiValueField | DateTimeField | KeyValueField | ListField | NumberField}
 * MinMaxValueField
 */

/**
 * Field types that have subfields.
 * @typedef {ListFieldWithSubFields | ObjectFieldWithSubFields} FieldWithSubFields
 */

/**
 * Field types that support variable types.
 * @typedef {ListFieldWithTypes | ObjectFieldWithTypes} FieldWithTypes
 */

/**
 * Built-in field type name. Sveltia CMS supports all the built-in field types provided by Decap CMS
 * as well as some new field types.
 * @typedef {'boolean' | 'code' | 'color' | 'compute' | 'datetime' | 'file' | 'hidden' | 'image' |
 * 'keyvalue' | 'list' | 'map' | 'markdown' | 'number' | 'object' | 'relation' | 'richtext' |
 * 'select' | 'seo' | 'string' | 'text' | 'uuid' | 'video'} BuiltInFieldType
 * @see https://decapcms.org/docs/widgets/
 * @see https://sveltiacms.app/docs/fields
 */

/**
 * Custom field properties.
 * @typedef {object} CustomFieldProps
 * @property {string} widget Field type. It can’t be empty or the name of a built-in field type.
 * @see https://decapcms.org/docs/custom-widgets/
 * @see https://sveltiacms.app/docs/api/field-types
 */

/**
 * Entry field using a custom field type.
 * @typedef {CommonFieldProps & VisibleFieldProps & CustomFieldProps & Record<string, any>}
 * CustomField
 */

/**
 * Entry field.
 * @typedef {StandardField | CustomField} Field
 */

/**
 * Include of a fieldset, which is replaced by the fields defined under its name in the `fieldsets`
 * option. It can be used in the `fields` option of a collection, a collection file, a singleton or
 * a List or Object field, and in the `types` option of a List or Object field.
 * @typedef {object} FieldsetInclude
 * @property {string} include Name of the fieldset.
 * @property {number} [max_depth] Most times the fieldset can appear on one path, counting the
 * outermost use, as an integer from 2 to 10. It lets a fieldset include itself, directly or through
 * other ones, within a List or Object field: set it on the include that closes the loop, which is
 * enough for the whole loop. An include beyond the limit gives nothing, and a field or variable
 * type left without subfields or types by that is removed, as is a field whose `condition` names a
 * removed one. It has no effect on an include that isn’t in its own fieldset.
 * @see https://sveltiacms.app/docs/fieldsets
 */

// The published types, and the JSON schema generated from them, also allow a `FieldsetInclude` as
// an item of the two kinds below, see `allowFieldsetIncludes()`. The app itself only deals with
// fields and variable types, as the includes are replaced before the configuration is parsed

/**
 * Item of a list of fields: a field, or an include of a fieldset.
 * @typedef {Field} FieldListItem
 */

/**
 * Item of a list of variable types: a variable type, or an include of a fieldset.
 * @typedef {VariableFieldType} VariableFieldTypeListItem
 */

/**
 * Group of fields, shown as a tab in the entry editor. It can be used with the `field_groups`
 * option of a collection, a collection file, a singleton, an index file, a List or Object field, a
 * variable type or an editor component, in place of the `fields` option. The fields of every group
 * are saved together, as if they were listed in the `fields` option, so their names must be unique
 * across the groups. A group can’t hold groups of its own.
 * @typedef {object} FieldGroup
 * @property {string} name Unique identifier for the group among its sibling groups.
 * @property {string} [label] Label to be displayed in the editor UI. Default: `name` option value.
 * @property {FieldListItem[]} fields Set of fields to be included in the group.
 * @property {boolean} [hidden] Whether to hide the group and its fields from the editor. The values
 * of the fields are kept, their default values still apply, and they’re not validated, as they
 * can’t be changed. Default: `false`.
 * @property {boolean} [readonly] Whether to make every field in the group read-only. Default:
 * `false`.
 * @see https://sveltiacms.app/docs/field-groups
 */

/**
 * Reusable sets of fields, keyed by name.
 * @typedef {{ [name: string]: FieldListItem[] }} Fieldsets
 * @see https://sveltiacms.app/docs/fieldsets
 */

/**
 * Internationalization (i18n) file structure type.
 * @typedef {'single_file' | 'single_file_default_root' | 'multiple_files' | 'multiple_folders' |
 * 'multiple_root_folders'} I18nFileStructure
 * @see https://decapcms.org/docs/i18n/
 * @see https://sveltiacms.app/docs/i18n
 * @see https://github.com/decaporg/decap-cms/pull/7400
 * @see https://github.com/sveltia/sveltia-cms/issues/730
 */

/**
 * Global, collection-level or collection file-level i18n options. See the
 * [documentation](https://sveltiacms.app/docs/i18n) for details.
 * @typedef {object} I18nOptions
 * @property {I18nFileStructure} [structure] File structure for entry collections. Default:
 * `single_file`. An entry collection can instead say where the locale folder goes with
 * the `{{locale}}` placeholder in the `folder` option, like `content/{{locale}}/posts`, which is
 * useful when the locale folders sit between the site’s content folder and the collection folders.
 * File/singleton collection must define the structure using `{{locale}}` in the `file` option.
 * See the [documentation](https://sveltiacms.app/docs/i18n/structures) for details.
 * @property {LocaleCode[]} [locales] List of all available locales. **Required for the global i18n
 * options**.
 * @property {LocaleCode} [default_locale] Default locale. Default: first locale in the `locales`
 * option.
 * @property {LocaleCode[] | 'all' | 'default'} [initial_locales] Locales to be enabled when
 * creating a new entry draft. If this option is used, users will be able to disable the output of
 * non-default locales through the UI. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#disabling-non-default-locale-content)
 * for details.
 * @property {{ key?: string, value?: string }} [canonical_slug] Property name and value template
 * used to add a canonical slug to entry files, which helps Sveltia CMS and some frameworks to link
 * localized files when entry slugs are localized. The default property name is `translationKey`
 * used in Hugo’s multilingual support, and the default value is the default locale’s slug. See the
 * [documentation](https://sveltiacms.app/docs/i18n/slugs#localizing-entry-slugs) for details.
 * @property {boolean} [omit_default_locale_from_file_path] Whether to exclude the default locale
 * from entry file paths. Default: `false`. This option applies to entry collections with the
 * `multiple_files`, `multiple_folders` or `multiple_root_folders` structure, or with the
 * `{{locale}}` placeholder in the `folder` option, and to collection files with the placeholder in
 * the `file` option. The placeholder must be used where it can be removed along with a separator:
 * as a whole folder or file name, like `content/{{locale}}/about.md`, or as a dot-separated part of
 * a file name, like `about.{{locale}}.md` or `{{locale}}.about.md`. A placeholder in any other
 * position, like `i18n/{{locale}}.yaml` or `settings_{{locale}}.json`, can’t be removed, so the
 * default locale is kept in that path and a configuration warning is shown. If the placeholder
 * appears more than once, only the first occurrence is removed. It aims to support
 * [Zola’s multilingual sites](https://www.getzola.org/documentation/content/multilingual/).
 * @property {boolean} [omit_default_locale_from_preview_path] Whether to exclude the default locale
 * from preview URL paths. Default: `false`. This option helps to create cleaner URLs for the
 * default locale when generating preview links for multilingual content. The `{{locale}}`
 * placeholder is removed in the same positions as with the `omit_default_locale_from_file_path`
 * option, e.g. `/{{locale}}/posts/{{slug}}` becomes `/posts/{{slug}}` and `/{{locale}}` becomes
 * `/`; anywhere else, the locale is kept.
 * @property {boolean} [fallback_placeholders] Whether to show the default locale’s value as the
 * placeholder of a String, Text or Number field with the `i18n` option set to `true` that is left
 * empty in another locale where it’s not required. Default: `false`. This is useful when the site
 * falls back to the default locale’s value for an empty translation: the placeholder shows what the
 * site displays there, while the field stays empty. In a List item, it requires the items to be the
 * same in every locale, e.g. with the `i18n` option of the List field set to `duplicate`, and in a
 * value with a variable type, the type to be the same as in the default locale. It doesn’t apply to
 * a field in a rich text editor component or a read-only field. See the
 * [documentation](https://sveltiacms.app/docs/i18n/options#showing-fallback-values) for details.
 * @see https://decapcms.org/docs/i18n/
 * @see https://sveltiacms.app/docs/i18n
 * @see https://github.com/decaporg/decap-cms/issues/6932
 */

/**
 * Body field options for front matter formats.
 * @typedef {object} BodyFieldOptions
 * @property {string} [key] Field name to store the body content when using a front matter format.
 * Default: `body`.
 * @property {boolean} [inline] Whether to store the body content in the front matter as a field
 * along with other fields. If `false`, the body content is stored as the main content of the file,
 * after the front matter block. Default: `false`.
 */

/**
 * Single file in a file/singleton collection.
 * @typedef {object} CollectionFile
 * @property {string} name Unique identifier for the file.
 * @property {string} [label] Label to be displayed in the editor UI. Default: `name` option value.
 * @property {string} [icon] Name of a [Material Symbols
 * icon](https://fontsource.org/fonts/material-symbols-outlined/glyphs) to be displayed in the
 * collection file list and other places. See the
 * [documentation](https://sveltiacms.app/docs/collections#icons) for details.
 * @property {string} [summary] Summary template displayed in the file list of a file collection in
 * place of the label, e.g. `Home Page ({{locales}})`. It can use the file’s fields and the same
 * special tags and transformations as an entry collection’s `summary` option; `{{title}}` falls
 * back to the label without a `title` field. Default: the `label` option value.
 * @property {string} file File path relative to the project root.
 * @property {FieldListItem[]} fields Set of fields to be included in the file. Either this or the
 * `field_groups` option is required.
 * @property {FieldGroup[]} [field_groups] Set of field groups, each shown as a tab in the editor,
 * to be used in place of the `fields` option.
 * @property {string} [media_folder] Internal media folder path for the collection. This overrides
 * the global or collection-level `media_folder` option.
 * @property {string} [public_folder] Public media folder path for the file. This overrides the
 * global or collection-level `public_folder` option. Default: `media_folder` option value.
 * @property {FileFormat} [format] File format. This overrides the collection-level `format` option.
 * Default: detected from the file extension, e.g. `yaml` for `.yml` and `frontmatter` for `.md`.
 * @property {string | string[]} [frontmatter_delimiter] Delimiters to be used for the front matter
 * format. This overrides the collection-level `frontmatter_delimiter` option. Default: depends on
 * the front matter type.
 * @property {BodyFieldOptions} [body_field] Body field options for front matter formats.
 * @property {I18nOptions | boolean} [i18n] I18n options. Default: `false`. It has no effect unless
 * i18n is also set up with the global option and, for a file collection, the collection-level
 * option.
 * @property {string} [preview_path] Preview URL path template, appended to the site URL or the
 * deploy preview URL to link to the entry. Without it, a published entry has no link, while an
 * unpublished Editorial Workflow entry links to the root of its deploy preview. The entry’s path is
 * also suggested when a link is added in a rich text editor. See the
 * [documentation](https://sveltiacms.app/docs/collections/files#preview-path) for details.
 * @property {string} [link_path] Path template to suggest the entry as a link in a rich text
 * editor, filled like `preview_path` and used as it is, e.g. `/blog/{{slug}}` for Hugo without the
 * locale or `@/blog/{{slug}}.md` for a Zola internal link. Default: the `preview_path` option. See
 * the [documentation](https://sveltiacms.app/docs/fields/richtext#link-suggestions) for details.
 * @property {string} [preview_path_date_field] Name of a top-level DateTime field used to fill the
 * date and time tags in `preview_path`. Default: the first DateTime field.
 * @property {boolean} [show_preview_links] Whether to show links to the entry on the live site and
 * on deploy previews. Default: the collection-level `show_preview_links` option value, or the
 * global one if the collection doesn’t have it.
 * @property {EditorOptions} [editor] Editor view options.
 * @property {boolean} [readonly] Whether to make the file read-only. Default: `false`. The file can
 * be viewed but not edited, and its assets stored in a file-level media folder can’t be changed.
 * It’s also read-only if the collection-level or global `readonly` option is `true`.
 * @property {boolean} [admin] Whether to list the file in the Site Settings section of the
 * Administration page instead of the collection list. Default: `false`. Only for singletons. With
 * Sveltia CMS Additions, only users with the `admin` role see the file; this hides it in the UI and
 * isn’t access control.
 * @see https://decapcms.org/docs/collection-file/
 * @see https://decapcms.org/docs/deploy-preview-links/
 * @see https://sveltiacms.app/docs/collections/files
 */

/**
 * Supported file extension. Actually it can be any string.
 * @typedef {'yml' | 'yaml' | 'toml' | 'json' | 'md' | 'markdown' | 'html' | 'txt' | string}
 * FileExtension
 * @see https://decapcms.org/docs/configuration-options/#extension-and-format
 * @see https://sveltiacms.app/docs/collections/entries/formats
 */

/**
 * Supported Markdown front matter format.
 * @typedef {'yaml-frontmatter' | 'toml-frontmatter' | 'json-frontmatter'} FrontMatterFormat
 * @see https://decapcms.org/docs/configuration-options/#extension-and-format
 * @see https://sveltiacms.app/docs/collections/entries/formats
 */

/**
 * Supported file format. Actually it can be any string because of custom formats.
 * @typedef {'yml' | 'yaml' | 'toml' | 'json' | 'frontmatter' | FrontMatterFormat | 'raw' | string}
 * FileFormat
 * @see https://decapcms.org/docs/configuration-options/#extension-and-format
 * @see https://sveltiacms.app/docs/collections/entries/formats
 */

/**
 * Collection filter options.
 * @typedef {object} CollectionFilter
 * @property {FieldKeyPath} field Field name.
 * @property {any | any[]} [value] Field value. `null` can be used to match an undefined field.
 * Multiple values can be defined with an array. This option or `pattern` is required.
 * @property {string | RegExp} [pattern] Regular expression matching pattern.
 * @see https://decapcms.org/docs/collection-folder/#filtered-folder-collections
 * @see https://sveltiacms.app/docs/collections/entries/listings#filtering-entries
 * @see https://github.com/decaporg/decap-cms/issues/7347
 */

/**
 * The default options for the sortable fields.
 * @typedef {object} SortableFieldsDefaultOptions
 * @property {FieldKeyPath} field A field name to be sorted by default.
 * @property {'ascending' | 'descending' | 'Ascending' | 'Descending' | 'None'} [direction] Default
 * sort direction. Title case values are supported for Static CMS compatibility. However, `None` is
 * the same as `ascending`. Default: `ascending`.
 */

/**
 * A sortable field definition in the `sortable_fields` list, which is compatible with Decap CMS.
 * It can be mixed with field names in the same list.
 * @typedef {object} SortableField
 * @property {FieldKeyPath} field A field name to be sorted by, or a template using the same tags
 * and transformations as the `summary` option, e.g. `{{dirname}}` or
 * `{{date | date('YYYY-MM')}}`. A single field or metadata tag without transformations, like
 * `{{date}}`, is the same as the name. Any other template is sorted as a string.
 * @property {string} [label] Label of the field in the Sort menu. Default: the field’s label.
 * @property {'asc' | 'desc' | boolean} [default_sort] Whether to sort the entries by this field by
 * default, and in which direction: `asc` or `true` for ascending, `desc` for descending. Only one
 * field can have this option. The user’s own sort choice, which is remembered, takes precedence.
 * @see https://decapcms.org/docs/configuration-options/#sortable_fields
 */

/**
 * A collection’s advanced sortable fields definition, which is compatible with Static CMS.
 * @typedef {object} SortableFields
 * @property {FieldKeyPath[]} fields A list of sortable field names. Each can also be a template;
 * see {@link SortableField}.
 * @property {SortableFieldsDefaultOptions} [default] Default sort settings. See the
 * [documentation](https://sveltiacms.app/docs/collections/entries/views#sorting) for details.
 * @see https://staticjscms.netlify.app/docs/collection-overview#sortable-fields
 */

/**
 * A value that a view filter or group compares the field value with. A string can contain the
 * `{{now}}` tag for the current date and time, the `{{today}}` tag for the current date in the
 * `YYYY-MM-DD` format, or the `{{year}}`, `{{month}}`, `{{day}}`, `{{hour}}`, `{{minute}}` and
 * `{{second}}` tags for the parts of the current date and time, all in the user’s local time zone.
 * The tags are resolved whenever the entry list is updated, and every minute while such a filter or
 * group is applied, so a filter like “Upcoming events” keeps working without a change to the
 * configuration. For a date and time field, a date-only value or `{{today}}` stands for that day in
 * the field’s time zone (`input_timezone`), starting at midnight there; the `{{today}}` date itself
 * is still the user’s local date.
 * @typedef {string | number | boolean} ViewComparisonValue
 * @see https://sveltiacms.app/docs/collections/entries/views#filtering
 */

/**
 * Comparison options for a view filter or group, which can be combined with each other and with
 * `pattern`. An entry has to satisfy all of them. The field value is compared as a date if the
 * field is a DateTime field, as a number if both the value and the given value are numeric, or as a
 * string otherwise. For a DateTime field, a given date should be in the same format as the field
 * value, or be the `{{now}}` or `{{today}}` tag; `{{today}}` is the one to use with a date-only
 * field, so that an entry dated today is included in a `gte` comparison.
 * @typedef {object} ViewComparisonOptions
 * @property {ViewComparisonValue} [eq] Value the field value has to be equal to.
 * @property {ViewComparisonValue} [ne] Value the field value has to be different from. An entry
 * without a value for the field also matches.
 * @property {ViewComparisonValue} [lt] Value the field value has to be less than, e.g. `{{now}}`
 * for past events.
 * @property {ViewComparisonValue} [lte] Value the field value has to be less than or equal to.
 * @property {ViewComparisonValue} [gt] Value the field value has to be greater than.
 * @property {ViewComparisonValue} [gte] Value the field value has to be greater than or equal to,
 * e.g. `{{today}}` for upcoming events.
 * @property {ViewComparisonValue[]} [in] Values one of which the field value has to be equal to.
 * @property {ViewComparisonValue[]} [not_in] Values the field value has to be different from. An
 * entry without a value for the field also matches.
 * @property {boolean} [empty] Whether the field value has to be empty (`true`) or not (`false`). A
 * value is empty if the field is missing from the entry, e.g. because it was added to the
 * configuration after the entry was created, or if it’s `null`, an empty string, an empty list, or
 * an Object field whose subfields are all empty. This works in every configuration format,
 * including TOML, which has no `null`.
 * @see https://sveltiacms.app/docs/collections/entries/views#filtering
 * @see https://github.com/sveltia/sveltia-cms/issues/1004
 */

/**
 * View filter properties.
 * @typedef {object} ViewFilterProps
 * @property {string} [name] Unique identifier for the filter. Required when filters are defined
 * with the `filters` option, so that the `default` option can refer to it.
 * @property {string} [label] Label of the filter to be displayed in the entry list UI. Required for
 * a filter with a `pattern` or a comparison option. A value filter, which has neither, can omit it
 * to use the label of the field.
 * @property {FieldKeyPath} field Field name. In an entry collection with i18n enabled, this can
 * also be `_locales`, which stands for the list of locale codes an entry exists in. An entry
 * satisfies `eq`, `in` or `pattern` when any of its locales does, and `ne` or `not_in` when
 * none does. A template using the same tags and transformations as the `summary` option, e.g.
 * `{{dirname}}`, can also be given, except for a value filter.
 * @property {string | RegExp | boolean} [pattern] Regular expression matching pattern or exact
 * value. A filter without this and any comparison option is a value filter, which lets the user
 * pick among the values the entries have for the field.
 * @see https://decapcms.org/docs/configuration-options/#view_filters
 * @see https://sveltiacms.app/docs/collections/entries/views#filtering
 */

/**
 * View filter. There are two kinds:
 *
 * - A fixed filter has a `pattern` or a comparison option, and a `label`, and is either on or off.
 * - A value filter has a `field` but no `pattern` or comparison option, e.g. `{ field: 'category'
 * }`. The user picks among the values the entries have for the field. Several choices in one
 * field match any of them, while filters on different fields all have to match. The supported
 * field types are Boolean, Relation, Select, String, and List without subfields. A value filter
 * can’t be the `default` filter, and metadata keys such as `slug`, as well as `_locales`, can’t
 * be used with it.
 * @typedef {ViewFilterProps & ViewComparisonOptions} ViewFilter
 */

/**
 * A collection’s advanced filter definition, which is compatible with Static CMS.
 * @typedef {object} ViewFilters
 * @property {ViewFilter[]} filters A list of view filters.
 * @property {string} [default] Default filter name. It can’t name a value filter, which has no
 * value to apply.
 * @see https://staticjscms.netlify.app/docs/collection-overview#view-filters
 * @see https://sveltiacms.app/docs/collections/entries/views#filtering
 */

/**
 * View group properties.
 * @typedef {object} ViewGroupProps
 * @property {string} [name] Unique identifier for the group. Required when groups are defined with
 * the `groups` option, so that the `default` option and the `reorder.group` option can refer to it.
 * @property {string} label Label of the group to be displayed in the entry list UI. With a
 * comparison option, the entries satisfying the condition are grouped under this label, and the
 * other entries under “Other”.
 * @property {FieldKeyPath} field Field name. In an entry collection with i18n enabled, this can
 * also be `_locales`, which stands for the list of locale codes an entry exists in. An entry
 * satisfies `eq` or `in` when any of its locales does, and `ne` or `not_in` when none does.
 * Without a `pattern` or a comparison option, entries are grouped by their combination of locales.
 * A template using the same tags and transformations as the `summary` option, e.g.
 * `{{date | date('YYYY-MM')}}`, can also be given.
 * @property {string | RegExp | boolean} [pattern] Regular expression matching pattern or exact
 * value. Entries are grouped by the matched part of the field value. Without a `pattern` or a
 * comparison option, entries are grouped by the field value itself.
 * @property {boolean} [collapsed] Whether to collapse the groups by default. Default: `false`. If
 * set to `true`, every group, including one that appears later, starts collapsed unless the user
 * has expanded it. The user’s own choice to expand or collapse a group is remembered.
 * @see https://decapcms.org/docs/configuration-options/#view_groups
 * @see https://sveltiacms.app/docs/collections/entries/views#grouping
 */

/**
 * View group.
 * @typedef {ViewGroupProps & ViewComparisonOptions} ViewGroup
 */

/**
 * A collection’s advanced group definition, which is compatible with Static CMS.
 * @typedef {object} ViewGroups
 * @property {ViewGroup[]} groups A list of view groups.
 * @property {string} [default] Default group name.
 * @see https://staticjscms.netlify.app/docs/collection-overview#view-groups
 * @see https://sveltiacms.app/docs/collections/entries/views#grouping
 */

/**
 * A collection’s advanced entry reordering options.
 * @typedef {object} ReorderOptions
 * @property {string} [key] Property name used to save the numeric order of each entry. Default:
 * `order`.
 * @property {string} [group] The `name` of one of the collection’s `view_groups`, e.g.
 * `categories`. Entries are grouped by it in reorder mode and can only be reordered within their
 * own group, with the order field numbered group by group. Default: no grouping, so the entry list
 * becomes a single flat sequence while reordering.
 * @see https://sveltiacms.app/docs/collections/entries/operations#reordering-entries
 */

/**
 * A column of the entry list’s table view.
 * @typedef {object} TableColumn
 * @property {FieldKeyPath} field Field name, e.g. `title`, which can be a nested field name in dot
 * notation, e.g. `author.name`, one of the special keys: `_summary` for the entry summary, `slug`,
 * `commit_author` and `commit_date`, or a template like the `summary` option’s, which can use the
 * same tags and transformations, e.g. `{{locales}}` or `{{dirname}}/{{filename}}.{{extension}}`.
 * @property {string} [label] Column header. Default: the field’s `label` option, or a localized
 * label for a special key.
 * @see https://sveltiacms.app/docs/collections/entries/views#table-view
 */

/**
 * A collection’s advanced bulk editing options.
 * @typedef {object} BulkEditOptions
 * @property {FieldKeyPath[]} [fields] Names of the top-level fields to show as columns in the bulk
 * editor, in that order. Only a Boolean, Color, DateTime, Number, Relation, Select or String field
 * can be edited in bulk, as long as it isn’t read-only, doesn’t have the `multiple` option enabled
 * and isn’t set automatically on save. Default: every such field, in the configured order.
 * @see https://sveltiacms.app/docs/collections/entries/operations#bulk-editing-entries
 */

/**
 * Options for the AI Assistant.
 * @typedef {object} AssistantOptions
 * @property {string} [instructions] Instructions for the AI model, such as a style guide, which are
 * added to every request. The instructions for a collection or file are added to those for the
 * whole site.
 * @property {boolean} [web_search] Whether to let users have the AI model search the web, using
 * their own API key for a search service. Default: `true`.
 */

/**
 * Viewport size offered in the responsive design mode of the preview pane.
 * @typedef {object} EditorPreviewSize
 * @property {string} label Name shown in the size menu.
 * @property {number} width Width of the viewport in pixels, from 50 to 5000.
 * @property {number} [height] Height of the viewport in pixels, from 50 to 5000. Default: the
 * height of the preview pane.
 */

/**
 * Editor options.
 * @typedef {object} EditorOptions
 * @property {boolean} [preview] Whether to show the preview pane. Default: `true`.
 * @property {boolean} [second_pane] Whether to show the second pane, which holds the preview or
 * another locale’s editor next to the first pane. If `false`, the editor has a single pane, where
 * the preview, if enabled, takes turns with the editor. Default: `true`.
 * @property {boolean | AssistantOptions} [assistant] Whether to offer the AI Assistant panel in the
 * editor sidebar, where users can chat with an AI model about the entry, using their own API key,
 * or the options for it. Default: `true`.
 * @property {EditorPreviewSize[]} [preview_sizes] Viewport sizes offered in the responsive design
 * mode of the preview pane, which is available with a custom preview template, preview style or
 * live preview. The list replaces the built-in Mobile, Tablet and Desktop sizes; an empty list, or
 * one without a valid size, keeps them.
 * @property {boolean} [live_preview] Whether to show the entry’s own page in the preview pane,
 * updated as the entry is edited. It needs the `preview_path` option, and either a renderer worker
 * (`<link rel="cms-preview-renderer">` on the admin page) or a page that accepts drafts. The
 * built-in preview is used when neither is available. Default: `false`.
 * @see https://decapcms.org/docs/configuration-options/#editor
 * @see https://sveltiacms.app/docs/ui/content-editor/previews#disabling-previews
 * @see https://sveltiacms.app/docs/ui/content-editor/live-preview
 */

/**
 * Asset Library options.
 * @typedef {object} AssetLibraryOptions
 * @property {boolean} [readonly] Whether to make the Asset Library read-only. Default: `false`.
 * Assets in the repository and on cloud storage services can be viewed, copied and downloaded but
 * not uploaded, edited, replaced, renamed, moved or deleted there, and folders can’t be managed
 * either. The same goes for the other places where a change is committed on its own, not with an
 * entry: the Create menu in the global toolbar, the asset list next to a collection’s entries, and
 * the New Folder button for repository folders in the Select File/Image dialog. Files can still be
 * uploaded with an entry through its fields. It doesn’t apply to Cloudinary and ImageKit, whose own
 * widgets are used to manage files.
 * @property {boolean} [rename] Whether files can be renamed in the Asset Library. Default: `true`.
 * Set it to `false` to keep file paths fixed, e.g. when site templates or stylesheets, which the
 * CMS can’t see, refer to them. Uploading, replacing, editing and deleting files still work, and
 * replacing a file keeps its path. Renaming a folder changes the path of every file in it, so it
 * takes both this option and `move`. It applies to files in the repository and on cloud storage
 * services, but not to Cloudinary and ImageKit, whose own widgets are used to manage files. Files
 * moved by saving an entry are unaffected.
 * @property {boolean} [move] Whether files can be moved to another folder in the Asset Library,
 * including by dragging them onto a folder. Default: `true`. Set it to `false` to keep file paths
 * fixed; see `rename` for what else it affects.
 * @see https://sveltiacms.app/docs/ui/asset-library
 */

/**
 * Entry list options for a folder in a collection with nested entries, which override the
 * collection’s own options while the folder is being browsed. An option that’s left out falls back
 * to the closest parent folder’s, then to the collection’s.
 * @typedef {object} NestedFolderOptions
 * @property {string} path Folder path relative to the collection folder, e.g. `news`. The options
 * also apply to the folder’s subfolders, e.g. `news/2026`, unless a deeper folder has its own.
 * @property {string} [summary] Entry summary template for the entries listed in the folder. It’s
 * also used wherever else these entries are shown, such as search results.
 * @property {(FieldKeyPath | SortableField)[] | SortableFields} [sortable_fields] Custom sortable
 * fields. A default given here takes precedence over the manual order of a collection with the
 * `reorder` option.
 * @property {ViewFilter[] | ViewFilters} [view_filters] View filters.
 * @property {ViewGroup[] | ViewGroups} [view_groups] View groups.
 * @property {(FieldKeyPath | TableColumn)[]} [table_columns] Columns of the table view.
 * @see https://sveltiacms.app/docs/collections/entries/nested#folder-options
 */

/**
 * Nested entry options.
 * @typedef {object} NestedEntryOptions
 * @property {number} [depth] Maximum number of path segments below the collection folder, which is
 * both the depth of the collection tree and the depth at which entry files are looked up. Default:
 * `Infinity`.
 * @property {string} [summary] Summary template for a tree item, which overrides the collection’s
 * `summary` option. Default: the collection’s `summary` option value.
 * @property {boolean} [subfolders] Whether each entry is stored as an index file in its own
 * subfolder. If `false`, entries are regular files placed directly in the folders. Default: `true`.
 * @property {NestedFolderOptions[]} [folders] Entry list options for specific folders, e.g. to show
 * and sort by the date only in a news section.
 * @see https://decapcms.org/docs/collection-nested/
 * @see https://sveltiacms.app/docs/collections/entries/nested#nested-entry-options
 */

/**
 * Collection meta data’s path options.
 * @typedef {object} CollectionMetaDataPath
 * @property {string} [index_file] File name, without an extension, shared by every entry in the
 * collection, e.g. `_index`. If omitted, each entry keeps its own file name.
 * @see https://decapcms.org/docs/collection-nested/
 * @see https://sveltiacms.app/docs/collections/entries/nested#choosing-a-parent-folder
 */

/**
 * Collection meta data.
 * @typedef {object} CollectionMetaData
 * @property {CollectionMetaDataPath} [path] Entry path options.
 * @see https://decapcms.org/docs/collection-nested/
 * @see https://sveltiacms.app/docs/collections/entries/nested#choosing-a-parent-folder
 */

/**
 * Index file inclusion options. See the
 * [documentation](https://sveltiacms.app/docs/collections/entries/listings#managing-hugo-s-special-index-file)
 * for details.
 * @typedef {object} CollectionIndexFile
 * @property {string} [name] Index file name without a locale or file extension. Default: `_index`,
 * which is used for Hugo’s special index file.
 * @property {FileExtension} [extension] File extension of the index file, if it differs from the
 * entries’. Default: the collection’s `extension`, or the one that goes with `format` if given.
 * This allows an Eleventy [directory data file](https://www.11ty.dev/docs/data-template-dir/) like
 * `posts/posts.json` to be managed beside the Markdown entries in the same folder.
 * @property {FileFormat} [format] File format of the index file, if it differs from the entries’.
 * Default: detected from `extension` if given, or the collection’s `format`.
 * @property {string} [label] Label to be displayed in the editor UI. Default: Index File or its
 * localized version.
 * @property {string} [icon] Name of a [Material Symbols
 * icon](https://fontsource.org/fonts/material-symbols-outlined/glyphs) to be displayed in the
 * editor UI. Default: `home`.
 * @property {string} [summary] Summary template displayed in place of the label in the entry list,
 * search results and other places where the collection’s `summary` option applies to the entries,
 * e.g. `{{title}} ({{locales}})`. It can use the index file’s fields and the same special tags and
 * transformations as the collection’s `summary` option; `{{title}}` falls back to the label without
 * a `title` field. Default: the `label` option value.
 * @property {FieldListItem[]} [fields] Set of fields for the index file. If omitted, the regular
 * entry collection `fields` will be used instead.
 * @property {FieldGroup[]} [field_groups] Set of field groups for the index file, each shown as a
 * tab in the editor, to be used in place of the `fields` option.
 * @property {EditorOptions} [editor] Editor view options.
 * @see https://github.com/decaporg/decap-cms/issues/7381
 */

/**
 * A divider in the collection list and singleton list. See the
 * [documentation](https://sveltiacms.app/docs/collections#dividers) for details.
 * @typedef {object} CollectionDivider
 * @property {string} [name] Unique identifier for the divider. Can be omitted. This property is
 * included here because in the previous version of Sveltia CMS, a divider was defined as a
 * collection with the `divider` option set to `true`, and the `name` option was required.
 * @property {boolean} divider Whether to make this collection a divider UI in the collection list.
 * It must be `true` to be used as a divider.
 */

/**
 * Group of collections and singletons, shown under a heading of its own in the collection list. The
 * collections and singletons behave as if they were listed in the `collections` and `singletons`
 * options, so their names must be unique across the groups and those options. A group can’t hold
 * groups of its own.
 * @typedef {object} CollectionGroup
 * @property {string} name Unique identifier for the group among its sibling groups.
 * @property {string} [label] Label of the group heading. Default: `name` option value.
 * @property {(Collection | CollectionDivider)[]} [collections] Set of collections, which can
 * include dividers.
 * @property {(CollectionFile | CollectionDivider)[]} [singletons] Set of singleton files, which can
 * include dividers.
 * @see https://sveltiacms.app/docs/collections#groups
 */

/**
 * Base collection properties.
 * @typedef {object} BaseCollectionProps
 * @property {string} name Unique identifier for the collection.
 * @property {string} [label] Label of the collection to be displayed in the editor UI. Default:
 * `name` option value.
 * @property {string} [icon] Name of a [Material Symbols
 * icon](https://fontsource.org/fonts/material-symbols-outlined/glyphs) to be displayed in the
 * collection list.
 * @property {boolean} [readonly] Whether to make the collection read-only. Default: `false`. Its
 * entries or files can be viewed but not created, edited, duplicated, reordered, deleted or moved
 * through the Editorial Workflow stages, and assets can’t be uploaded to, changed or deleted from
 * its media folders. For an asset collection, assets can’t be uploaded to, changed or deleted
 * from the folder. It’s also read-only if the global `readonly` option is `true`. For a file
 * collection, each file can also be made read-only with its own `readonly` option.
 */

/**
 * Common collection properties.
 * @typedef {object} CommonCollectionProps
 * @property {CollectionCommitMessages} [commit_messages] Custom commit messages for the entries of
 * the collection, which override the backend’s `commit_messages` option. See the
 * [documentation](https://sveltiacms.app/docs/backends/commit-messages) for details.
 * @property {string} [label_singular] Singular UI label. It will be Blog Post if the `label` is
 * Blog Posts, for example. Default: `label` option value.
 * @property {string} [description] Short description of the collection to be displayed in the
 * editor UI.
 * @property {string} [media_folder] Internal media folder path for the collection. This overrides
 * the global `media_folder` option. It can be a relative path from the project root if it starts
 * with a slash. Otherwise it’s a path relative to the entry, or to the file for a file collection.
 * If this option is omitted, the global `media_folder` option value is used, except for an entry
 * collection with the `path` option, where the entry’s own folder is used.
 * See the
 * [documentation](https://sveltiacms.app/docs/media/internal/folders#collection-level-configuration) for
 * details.
 * @property {string} [public_folder] Public media folder path for the collection. This overrides
 * the global `public_folder` option. Default: `media_folder` option value.
 * @property {boolean} [hide] Whether to hide the collection in the UI. Default: `false`.
 * @property {PublishModeType | PublishModeOptions} [publish_mode] Publish mode for the collection.
 * This overrides the global `publish_mode` option, so Editorial Workflow can be enabled for some
 * collections only, or turned off for a collection when it’s enabled globally. In the object form,
 * each option overrides the global one of the same name, and the others are inherited. Default:
 * global `publish_mode` option value. Note that a contributor working on a fork with Open Authoring
 * always goes through Editorial Workflow, regardless of this option.
 * @property {boolean} [publish] Whether to show the publishing control UI for Editorial Workflow
 * and Preview Workflow. Default: `true`. Set this to `false` to let editors move an entry through
 * the review stages without being able to publish it themselves. It has no effect unless the
 * `editorial_workflow` or `preview` publish mode is enabled.
 * @property {FileFormat} [format] File format. It should match the file extension. Default:
 * detected from the file extension: `frontmatter` for Markdown files like `.md`, which reads
 * YAML, TOML or JSON front matter and writes YAML front matter, `yaml` for `.yml`/`.yaml`, `toml`
 * for `.toml`, `json` for `.json`, `raw` for `.astro`, and `yaml-frontmatter` otherwise.
 * @property {string | string[]} [frontmatter_delimiter] Delimiters to be used for the front matter
 * format. Default: depends on the front matter type.
 * @property {BodyFieldOptions} [body_field] Body field options for front matter formats.
 * @property {I18nOptions | boolean} [i18n] I18n options. Default: `false`.
 * @property {string} [preview_path] Preview URL path template, appended to the site URL or the
 * deploy preview URL to link to the entry. Without it, a published entry has no link, while an
 * unpublished Editorial Workflow entry links to the root of its deploy preview. The paths of the
 * entries are also suggested when a link is added in a rich text editor. For a file collection,
 * define it on each file instead. See the
 * [documentation](https://sveltiacms.app/docs/collections/entries/previews) for details.
 * @property {string} [link_path] Path template to suggest the entries as links in a rich text
 * editor, filled like `preview_path` and used as it is, e.g. `/blog/{{slug}}` for Hugo without the
 * locale or `@/blog/{{slug}}.md` for a Zola internal link. Default: the `preview_path` option. For
 * a file collection, define it on each file instead. See the
 * [documentation](https://sveltiacms.app/docs/fields/richtext#link-suggestions) for details.
 * @property {string} [preview_path_date_field] Name of a top-level DateTime field used to fill the
 * date and time tags in `preview_path`. Default: the first DateTime field. For a file collection,
 * define it on each file instead.
 * @property {boolean} [show_preview_links] Whether to show links to the entries on the live site
 * and on deploy previews. Default: global `show_preview_links` option value. For a file
 * collection, it can also be overridden on each file.
 * @property {EditorOptions} [editor] Editor view options.
 * @see https://decapcms.org/docs/configuration-options/#collections
 * @see https://sveltiacms.app/docs/collections/entries
 * @see https://sveltiacms.app/docs/collections/files
 */

/**
 * A companion file of an entry collection, given with the `companion_files` option: another file of
 * each entry, with its own fields, edited in a tab of its own.
 * @typedef {object} CompanionFile
 * @property {string} name Unique identifier for the file within the collection.
 * @property {string} [label] Label of the file’s tab. Default: `name`.
 * @property {string} path File path template, relative to the collection `folder`, without the file
 * extension. `{{slug}}` is the only supported template tag, and it’s required.
 * @property {FileExtension} [extension] File extension. Default: the same as for a collection.
 * @property {FileFormat} [format] File format. Default: the same as for a collection.
 * @property {string | string[]} [frontmatter_delimiter] Delimiters to be used for the front matter.
 * @property {BodyFieldOptions} [body_field] Options for the field that holds the Markdown body.
 * @property {I18nOptions | boolean} [i18n] I18n options, like those of a collection file, on top of
 * the collection’s. Default: `false`, a file that’s not localized.
 * @property {FieldListItem[]} fields Fields of the file.
 * @property {FieldGroup[]} [field_groups] Named groups of fields, shown in the editor as tabs. Use
 * it instead of `fields`.
 */

/**
 * Entry collection properties.
 * @typedef {object} EntryCollectionProps
 * @property {string} [folder] Base folder path relative to the project root. It can contain
 * slashes to create subfolders. With i18n enabled, it can also contain the `{{locale}}` placeholder
 * as a whole folder name, like `content/{{locale}}/posts`, to say where each locale’s folder goes.
 * The placeholder takes precedence over the `structure` i18n option: the collection then has one
 * folder per locale wherever the placeholder is, and the `omit_default_locale_from_file_path`
 * option leaves the default locale’s folder out. See the
 * [documentation](https://sveltiacms.app/docs/i18n/structures) for details. Either this or the
 * `file` option is required.
 * @property {string} [file] Path to a JSON file, relative to the project root, that stores all the
 * entries of the collection as an array of objects, instead of one file per entry in a `folder`.
 * Each object in the array is an entry, and the entries can be reordered with a drag-and-drop UI,
 * which changes the order of the objects in the array. Saving an entry rewrites the whole file.
 * Options that assume one file per entry, like `path`, `slug`, `extension`, `nested` and
 * `index_file`, are not available, and Editorial Workflow is not supported, including a Relation
 * field referring to a collection with Editorial Workflow. With i18n enabled,
 * each object holds all the translations with the `single_file` structure, or the
 * `single_file_default_root` structure if it’s configured; the `{{locale}}` placeholder is not
 * supported. The slug of an entry is its position in the array, so a Relation field referring to
 * the collection must store a field value with the `value_field` option, and the `preview_path`
 * and `thumbnail` options can’t contain the `{{slug}}` tag. Either this or the `folder` option is
 * required.
 * @property {FieldListItem[]} fields Set of fields to be included in entries. Either this or the
 * `field_groups` option is required.
 * @property {FieldGroup[]} [field_groups] Set of field groups, each shown as a tab in the editor,
 * to be used in place of the `fields` option.
 * @property {CompanionFile[]} [companion_files] Other files of each entry, each with its own
 * fields, format and i18n, edited in tabs next to the main file. All the files of an entry are
 * saved together. Not supported with the `file`, `nested` or `meta.path` option. `{{slug}}` is then
 * the only template tag allowed in the collection’s `path`, and it’s required.
 * @property {string} [path] File path relative to `folder`, without a file extension. It can
 * contain slashes to create subfolders. Default: `{{slug}}`. To use Hugo’s page bundle, set this to
 * `{{slug}}/index`.
 * @property {CollectionFilter} [filter] Entry filter.
 * @property {boolean | PaginationOptions} [pagination] Whether to split the entry list into pages,
 * rather than loading the entries as the list is scrolled. `true` or an object enables it. It can’t
 * be overridden for a folder of a nested collection. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/collections/entries/views#pagination) for details.
 * @property {(FieldKeyPath | string)[]} [search_fields] Fields to be searched with the content
 * search, e.g. `[title, author.name, tags]`. Only these are searched, rather than every field and
 * the entry summary. A field name can contain `*` wildcards for List field items, like
 * `authors.*.name`, and an Object or List field covers everything inside it. `_summary` for the
 * entry summary and `slug` can also be listed. Stored values are searched, so a Relation or Select
 * field is matched by its value rather than its label. Default: all fields.
 * @property {boolean} [create] Whether to allow users to create entries in the collection. Default:
 * `true`. Note that the default value is `false` in Netlify/Decap CMS, whereas Sveltia CMS sets it
 * to `true` to provide a better out-of-the-box experience.
 * @property {boolean} [delete] Whether to allow users to delete entries in the collection. Default:
 * `true`.
 * @property {boolean} [duplicate] Whether to allow users to duplicate entries in the collection.
 * Default: `true`.
 * @property {boolean | ReorderOptions} [reorder] Whether to allow users to reorder entries in the
 * collection. Default: `false`. If set to `true`, entries can be reordered with a drag-and-drop UI,
 * and the numeric order starting from 1 is saved in an automatically generated `order` field. An
 * object can be provided instead to customize the behavior, e.g. `{ key: 'weight', group:
 * 'categories' }`.
 * @property {(FieldKeyPath | TableColumn)[]} [table_columns] Columns of the entry list’s table
 * view, each given as a field name or an object with a custom header label, e.g. `[title, date, {
 * field: author.name, label: Author }]`. A field name can also be one of the special keys:
 * `_summary` for the entry summary, `slug`, `commit_author` and `commit_date`, or a template like
 * the `summary` option’s, e.g. `{{locales}}`. The table view is only offered, as the default view
 * of the entry list, if at least one column is given. If none of them can be shown, the entry
 * summary and the sortable fields are shown instead.
 * @property {FieldKeyPath[]} [summary_fields] An alias of the `table_columns` option for Static CMS
 * compatibility, where `summary` stands for the entry summary. Ignored if `table_columns` is
 * defined.
 * @property {boolean | BulkEditOptions} [bulk_edit] Whether to allow users to edit the simple
 * top-level fields of many entries at once in a spreadsheet-like table, saving the changes in a
 * single commit. Default: `false`. Like reordering, it writes to the configured branch directly,
 * even if the Editorial Workflow is enabled. An object can be provided instead to choose the
 * fields, e.g. `{ fields: [title, draft] }`.
 * @property {FileExtension} [extension] File extension. Default: derived from the `format` option
 * value, e.g. `yml` for `yaml` and `txt` for `raw`, or `md` otherwise.
 * @property {FieldKeyPath} [identifier_field] Field name to be used as the title and slug of an
 * entry. Default: `title`.
 * @property {string | CollectionSlugOptions} [slug] Item slug template, or an object with the
 * template and the options to let users edit the slug. Default: `identifier_field` option value.
 * The template cannot contain slashes; to organize entries in subfolders, use the `path` option
 * instead. It’s possible to [localize the
 * slug](https://sveltiacms.app/docs/i18n/slugs#localizing-entry-slugs) or [use a random
 * ID](https://sveltiacms.app/docs/collections/entries/slugs#slug-template-tags). To show a slug
 * editor in new entry drafts, use the object form with the `editable` and `i18n` options.
 * @property {string} [summary] Entry summary template displayed in the entry list, e.g.
 * `{{title}} ({{date | date('YYYY-MM-DD')}})`. Default: the value of the `identifier_field`,
 * `title`, `name` or `label` field, or the first heading in the `body` field.
 * @property {(FieldKeyPath | SortableField)[] | SortableFields} [sortable_fields] Custom sortable
 * fields. Default: `title`, `name`, `date`, `author` and `description`, or the `identifier_field`
 * in place of `title`, as long as the fields exist. For a Git backend, `commit_author` and
 * `commit_date` are also available, and added to the list if `author` and `date` are not included.
 * Each list item can be a field name, a template like `{{dirname}}`, or a {@link SortableField}
 * object. See the
 * [documentation](https://sveltiacms.app/docs/collections/entries/views#sorting) for details.
 * @property {ViewFilter[] | ViewFilters} [view_filters] View filters to be used in the entry list.
 * @property {ViewGroup[] | ViewGroups} [view_groups] View groups to be used in the entry list.
 * @property {NestedEntryOptions} [nested] Options for a collection with nested entries, which shows
 * the entries in a folder tree and lets the user organize them in subfolders.
 * @property {CollectionMetaData} [meta] Meta data for a collection with nested entries, which
 * enables the entry path editor. It has no effect without the `nested` option.
 * @property {CollectionIndexFile | boolean} [index_file] Index file inclusion options. If `true`,
 * the default index file name is `_index`, which is used for Hugo’s special index file. See the
 * [documentation](https://sveltiacms.app/docs/collections/entries/listings#managing-hugo-s-special-index-file)
 * for details.
 * @property {boolean | FieldKeyPath | FieldKeyPath[]} [thumbnail] Whether to show entry thumbnails
 * in the entry list. Default: `true` (auto-detect image/file fields). Set to `false` to disable, or
 * provide a field key path (e.g., `heroImage.src`) or an array of paths for fallbacks. Supports
 * nested fields with dot notation and wildcards (e.g., `images.*.src`). A value starting with a
 * slash is a file path instead, resolved like an Image field value, which can contain template tags
 * like the `preview_path` option, e.g. `/images/thumbnails/{{slug}}.webp`. Date and time tags are
 * filled from the field named with the `preview_path_date_field` option, or the first DateTime
 * field. An empty array equals `false`.
 * @property {number} [limit] The maximum number of entries that can be created in the collection.
 * Default: `Infinity`.
 * @property {string} [default_template] ID of the entry template that pre-fills a new entry, which
 * is the file name without extension of `.sveltia/templates/<collection name>/<id>.json`. Without
 * it, a new entry is blank unless the user picks a template. Index files don’t use templates.
 * @property {FieldKeyPath | boolean} [aliases_field] Property name used to store URL aliases
 * (redirects) from an entry’s previous paths to its current path. Default: `aliases`, which is what
 * Hugo and Zola support out of the box. Whenever an entry’s path on the live site changes, e.g.
 * because its slug, its folder or a field used in the `preview_path` option is edited, the previous
 * published path is appended to this property. Set this to `false` to skip the processing. It has
 * no effect unless the `preview_path` option is also defined, because that option is what tells the
 * CMS an entry’s path on the live site, or if that option has a `{{uuid}}` tag or the like. It also
 * has no effect if a field with the same name is defined in the `fields` option, in which case the
 * property is left to the editor to manage.
 * @property {FieldKeyPath | boolean} [permalink_field] Property name used to store the entry’s path
 * on the live site, filled from the `preview_path` option each time the entry is saved, so a static
 * site generator can build the page at that path. Default: `false`. Set this to `true` to use
 * `permalink`, which is what Eleventy reads; its value must then end with a slash or a file
 * extension, e.g. `portfolio/{{slug}}/`. A value other than a string, such as `false`, which tells
 * Eleventy not to build the page, is left untouched. It has no effect unless the `preview_path`
 * option is also defined, or if a field with the same name is defined in the `fields` option, in
 * which case the property is left to the editor to manage.
 * @property {FieldKeyPath | boolean} [slug_field] Property name used to store a localized slug, so
 * every locale’s file of an entry has the same name. Default: `false`. Set this to `true` to use
 * the `slug` property, which is what Hugo builds a page’s URL from. Every locale’s file is named
 * after the default locale’s slug, and the slug of each other locale is stored in this property of
 * that locale’s file, unless it’s the same as the default one. With it, `{{slug}}` in
 * `preview_path` stands for the localized slug. Files named after localized slugs are renamed when
 * their entry is next saved. It only has an effect with localized slugs, enabled with the `i18n`
 * slug option or the `localize` flag in the slug template, along with an i18n structure that has a
 * file for each locale. Collections with nested entries are not supported. It also has no effect if
 * a field with the same name is defined in the `fields` option, in which case the property is left
 * to the editor to manage.
 * @see https://gohugo.io/content-management/urls/#slug
 * @see https://www.11ty.dev/docs/permalinks/
 * @see https://decapcms.org/docs/collection-folder/
 * @see https://sveltiacms.app/docs/collections/entries
 * @see https://sveltiacms.app/docs/ui/content-library#content-search
 */

/**
 * Stage of an entry’s life at which its slug can be edited: when the entry is created, or once it
 * has been saved.
 * @typedef {'create' | 'update'} SlugEditableStage
 */

/**
 * Entry slug options for an entry collection. Not to be confused with the global `slug` option,
 * which defines how slugs are formatted across the site.
 * @typedef {object} CollectionSlugOptions
 * @property {string} [template] Slug template. Default: `identifier_field` option value. It cannot
 * contain slashes; to organize entries in subfolders, use the `path` option instead.
 * @property {boolean | SlugEditableStage[]} [editable] Whether users can edit the slug. `true`
 * means both when an entry is created and once it has been saved, `false` means neither, and an
 * array like `[create]` or `[update]` picks the stages. Default: `true`. When the slug is editable
 * on creation, a new entry draft shows a slug field, prefilled with the slug the template fills,
 * whose value takes over from the template once it’s typed in. If the option is set to allow it
 * without a `template`, the slug has to be typed in.
 * @property {boolean | 'duplicate'} [i18n] Whether each locale has a slug of its own. `true` lets
 * users edit the slug for each locale, and fills every field tag in the template with the locale’s
 * own value. `duplicate` (default) and `false` share the default locale’s slug with the other
 * locales. It only has an effect with the `multiple_files`, `multiple_folders` or
 * `multiple_root_folders` i18n structure, or the `{{locale}}` placeholder in the `folder` option.
 * @property {boolean} [auto_increment] Whether to number the entries automatically, like an
 * `AUTO_INCREMENT` column in a relational database. A new entry’s slug is the integer after the
 * highest one among the slugs of the collection’s entries, starting from `1`, when it’s saved. The
 * `template` option is ignored. When the slug is editable on creation, the slug field is prefilled
 * with the next number, and a slug typed in takes over from it. Default: `false`.
 * @property {string} [hint] Short description shown at the top of the entry sidebar’s Slug panel.
 * @property {[string | RegExp, string]} [pattern] Validation format of the slug. The first argument
 * is a regular expression matching pattern for a valid slug, and the second argument is an error
 * message to be displayed when the slug does not match the pattern.
 * @see https://github.com/sveltia/sveltia-cms/issues/999
 * @see https://github.com/sveltia/sveltia-cms/issues/1072
 */

/**
 * Entry collection definition. In Netlify/Decap CMS, an entry collection is called a folder
 * collection.
 * @typedef {BaseCollectionProps & CommonCollectionProps & EntryCollectionProps} EntryCollection
 */

/**
 * File collection properties.
 * @typedef {object} FileCollectionProps
 * @property {CollectionFile[]} files A set of files.
 * @see https://decapcms.org/docs/collection-file/
 * @see https://sveltiacms.app/docs/collections/files
 */

/**
 * File collection definition.
 * @typedef {BaseCollectionProps & CommonCollectionProps & FileCollectionProps} FileCollection
 */

/**
 * Collection definition.
 * @typedef {EntryCollection | FileCollection} Collection
 */

/**
 * Properties for an asset collection.
 * @typedef {object} AssetCollectionProps
 * @property {string} media_folder Internal media folder path for the collection, relative to the
 * project root.
 * @property {string} [public_folder] Public media folder path for the asset collection. Default:
 * `media_folder` option value.
 */

/**
 * Asset collection definition.
 * @typedef {BaseCollectionProps & AssetCollectionProps} AssetCollection
 */

/**
 * Supported Git backend name.
 * @typedef {'github' | 'gitlab' | 'gitea' | 'forgejo'} GitBackendName
 */

/**
 * Supported backend name.
 * @typedef {GitBackendName | 'test-repo'} BackendName
 */

/**
 * Custom commit messages of a collection, which override the backend’s `commit_messages` option key
 * by key. The `create`, `update` and `delete` templates, here or in the backend, can have field
 * tags like `{{fields.title}}`, with transformations, e.g. `{{fields.date | date('YYYY')}}`. They
 * are filled from the first entry in the commit.
 * @typedef {object} CollectionCommitMessages
 * @property {string} [create] Message to be used when a new entry is created.
 * @property {string} [update] Message to be used when existing entries are updated.
 * @property {string} [delete] Message to be used when existing entries are deleted.
 * @see https://sveltiacms.app/docs/backends/commit-messages
 */

/**
 * Custom commit messages. The `create`, `update` and `delete` templates can have field tags like
 * `{{fields.title}}`.
 * @typedef {object} CommitMessages
 * @property {string} [create] Message to be used when a new entry is created.
 * @property {string} [update] Message to be used when existing entries are updated.
 * @property {string} [delete] Message to be used when existing entries are deleted.
 * @property {string} [uploadMedia] Message to be used when new files are uploaded/updated.
 * @property {string} [updateMedia] Message to be used when the metadata of existing files, such as
 * the credit or alternative text, is updated. Default: `Update “{{path}}”`.
 * @property {string} [deleteMedia] Message to be used when existing files are deleted.
 * @property {string} [saveTemplate] Message to be used when an entry template is created, replaced
 * or renamed. Default: `Save entry template “{{path}}”`.
 * @property {string} [deleteTemplate] Message to be used when an entry template is deleted.
 * Default: `Delete entry template “{{path}}”`.
 * @property {string} [resave] Message to be used when all the content is saved again with the
 * current configuration. Default: `Re-save content with the current configuration`.
 * @property {string} [openAuthoring] Message to be used when committed via a forked repository.
 * @see https://decapcms.org/docs/configuration-options/#commit-message-templates
 * @see https://sveltiacms.app/docs/backends/commit-messages
 */

/**
 * Authentication method name for Git backends.
 * @typedef {'oauth' | 'token'} AuthMethodName
 */

/**
 * Git backend properties.
 * @typedef {object} GitBackendProps
 * @property {string} [branch] Git branch name. If omitted, the default branch, usually `main` or
 * `master`, will be automatically detected and used.
 * @property {boolean | string[]} [other_branches] Whether users can work on a branch other than
 * `branch`, which is chosen with the `branch` URL parameter, e.g. `/admin/?branch=staging`, or with
 * the branch menu. `true` allows any branch, while a list allows only the branches it names, which
 * may contain `*` as a wildcard, e.g. `['staging', 'release/*']`. The `branch` itself is always
 * allowed. The public configuration is still the one served by the site, and Open Authoring doesn’t
 * support it. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/backends#multiple-branches) for details.
 * @property {string} [root_dir] Directory in the repository that the CMS treats as the root, such
 * as the directory of a site in a monorepo, e.g. `apps/blog`. Every path in the configuration,
 * like a collection’s `folder` or the `media_folder`, is then relative to this directory, and files
 * outside it are not shown. Editorial Workflow branches are named after it as well, so the sites in
 * a monorepo don’t share them; with Editorial Workflow, no part of the path can start with a dot,
 * end with `.lock` or contain a space or a character Git doesn’t allow in a branch name, such as
 * `:` or `*`. Default: the repository root. See the
 * [documentation](https://sveltiacms.app/docs/backends#monorepos) for details.
 * @property {string} [private_config] Path to a private configuration file in the repository,
 * relative to the project’s root directory, e.g. `.sveltia/config.yml`. Once a user has signed in,
 * the CMS reads the file with the user’s credentials and merges it into this configuration, so the
 * collections and other options it holds don’t have to be published along with the CMS. The file
 * can be in YAML, TOML or JSON format, told by its extension. Its `backend` option is ignored.
 * Without the file, this configuration only needs the `backend` option. It keeps the content model
 * private only if the repository is private, and the file mustn’t be published with the site. See
 * the [documentation](https://sveltiacms.app/docs/config-basics/private) for
 * details.
 * @property {string} [site_domain] Site domain used for OAuth, which will be included in the
 * `site_id` param to be sent to the API endpoint. Default: [current
 * hostname](https://developer.mozilla.org/en-US/docs/Web/API/Location/hostname) (or
 * `cms.netlify.com` on `localhost`).
 * @property {CommitMessages} [commit_messages] Custom commit messages.
 * @property {boolean} [skip_ci] Whether to enable or disable automatic deployments with any
 * connected CI/CD provider, such as GitHub Actions or Cloudflare Pages. If `true`, the `[skip ci]`
 * prefix will be added to commit messages, except for deletions. Setting it to either `true` or
 * `false` also lets users trigger a deployment manually and toggle the prefix for each save.
 * Default: `undefined`. See the
 * [documentation](https://sveltiacms.app/docs/deployments/manual#skipping-automatic-deployments) for
 * details.
 * @property {boolean} [rebuild_on_future_dates] Whether to rebuild the site when the date of an
 * entry dated in the future comes, for a site builder that leaves such entries out until then, e.g.
 * Hugo or Jekyll. It only works with `auth_type: additions`: [Sveltia CMS
 * Additions](https://github.com/sveltia/sveltia-cms-additions) calls the deploy hook set in its
 * shared credentials at each date. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/additions/scheduling#rebuilding-on-future-dates) for
 * details.
 * @property {boolean | 'prefix' | 'suffix'} [prompt_commit_messages] Whether to ask the user for a
 * commit message every time changes are committed. If `true`, the user can replace the message
 * made from the `commit_messages` template, which the text box is filled in with. If `prefix` or
 * `suffix`, the text the user enters, e.g. an issue number, is added before or after that message,
 * with a space in between. The message made from the template is used as is if the text box is
 * left empty. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/backends/commit-messages) for details.
 * @property {boolean} [signoff_commits] Whether to add a `Signed-off-by: Name <email>` trailer
 * to every commit the CMS makes, with the name and email of the signed-in user, as required by
 * projects that enforce the [Developer Certificate of Origin](https://developercertificate.org/).
 * The merge commit made when an Editorial Workflow entry is published doesn’t get the trailer. If
 * the Git host doesn’t share the user’s email, e.g. on GitHub for a user without a public email,
 * the trailer is left out with a warning in the browser console. Default: `false`.
 * @property {AuthMethodName[]} [auth_methods] Allowed authentication methods. Default: both `oauth`
 * and `token` are allowed. To restrict sign-in options, specify only the methods you want to
 * enable, e.g. `[oauth]` to disable access token sign-in, or `[token]` to disable OAuth sign-in. An
 * empty array is invalid and will result in a configuration error.
 * @property {boolean} [include_credentials] Whether to include credentials in API requests.
 * Default: `false`. If set to `true`, credentials such as cookies will be included in API requests.
 * This is only necessary when using cookie-based authentication with a self-hosted Git backend.
 * @see https://decapcms.org/docs/backends-overview/
 * @see https://sveltiacms.app/docs/backends
 */

/**
 * Rewrite of the URL a hosting provider reports for a deployment, for one that reports the URL of
 * its build page rather than of the deployed site. It works like JavaScript’s
 * `String.prototype.replace()` with a regular expression, and applies to both deploy previews and
 * the production deployment, once the build has finished. A build with a matching URL is taken for
 * a deployment of the site, whatever its name.
 * @typedef {object} PreviewURLFormatter
 * @property {string | RegExp} pattern Regular expression matching the reported URL. Only the
 * matched part is replaced, so it should match the whole URL with `^` and `$`. A URL that doesn’t
 * match is left as it is.
 * @property {string} replacement Replacement string, which can refer to capturing groups in the
 * pattern, like `$1` or `$<name>`. The resulting URL must be an HTTPS URL, or it’s not used.
 * @see https://sveltiacms.app/docs/deployments/previews
 * @see https://github.com/decaporg/decap-cms/issues/3964
 */

/**
 * GitHub backend properties.
 * @typedef {object} GitHubBackendProps
 * @property {'github'} name Backend name.
 * @property {string} repo Repository identifier: organization/user name and repository name joined
 * by a slash, e.g. `owner/repo`.
 * @property {string} [api_root] REST API endpoint for the backend. Required when using GitHub
 * Enterprise Server, for which `https://HOSTNAME/api/v3` or just `https://HOSTNAME` can be given.
 * Default: `https://api.github.com`.
 * @property {string} [graphql_api_root] GraphQL API endpoint for the backend. Default: inferred
 * from the `api_root` option value: `https://api.github.com/graphql` for GitHub.com, and
 * `https://HOSTNAME/api/graphql` for GitHub Enterprise Server.
 * @property {string} [base_url] OAuth base URL origin. Required when using an OAuth client other
 * than Netlify, including [Sveltia CMS Authenticator](https://github.com/sveltia/sveltia-cms-auth).
 * With `auth_type: additions`, it’s the URL of the Sveltia CMS Additions service. Default:
 * `https://api.netlify.com`.
 * @property {'' | 'additions'} [auth_type] OAuth grant type. The default is an empty string, which
 * is authorization code grant. `pkce` is not yet supported due to GitHub’s limitations.
 * `additions` signs users in with [Sveltia CMS
 * Additions](https://github.com/sveltia/sveltia-cms-additions) instead of GitHub: it manages the
 * accounts and roles, and hands out GitHub tokens, so users don’t need a GitHub account.
 * @property {string} [auth_endpoint] OAuth base URL path. Default: `auth`.
 * @property {string} [app_id] OAuth application ID. Not used at this time; reserved for PKCE
 * authorization, which is not yet supported with GitHub.
 * @property {string} [cms_label_prefix] Pull request label prefix used when writing Editorial
 * Workflow labels. Default: `sveltia-cms/`. When reading labels, the `sveltia-cms/`, `netlify-cms/`
 * and `decap-cms/` prefixes are also recognized, so unpublished entries created with a different
 * prefix or with Netlify/Decap CMS remain editable.
 * @property {boolean} [squash_merges] Whether to use squash merge for Editorial Workflow. Default:
 * `false`.
 * @property {string} [preview_context] Name of the commit status context or deployment environment
 * that carries the deploy preview URL, matched as a case-insensitive substring. Default: any
 * context or environment that looks like a deploy preview. See the
 * [documentation](https://sveltiacms.app/docs/deployments/previews) for details.
 * @property {PreviewURLFormatter} [preview_url_formatter] Rewrite of the deploy preview URL, for
 * a hosting provider that reports the URL of its build page rather than of the deployed site. See
 * the [documentation](https://sveltiacms.app/docs/deployments/previews) for details.
 * @property {boolean} [open_authoring] Whether to enable Open Authoring, which lets a contributor
 * without write access to the repository propose changes from a fork. It requires the
 * `editorial_workflow` publish mode. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/workflows/open) for details.
 * @property {'repo' | 'public_repo' | ('repo' | 'public_repo' | 'workflow')[]} [auth_scope] OAuth
 * scope to request when signing in, or a list of scopes, which must include `repo` or
 * `public_repo`. Default: `repo`. With Open Authoring on a public repository, `public_repo` is
 * enough and asks the contributor for a narrower grant. A private repository always needs `repo`.
 * Adding `workflow` lets the CMS keep a contributor’s fork in sync when your GitHub Actions
 * workflow files change, at the cost of letting the token change workflows in every repository
 * the contributor can push to. See the
 * [documentation](https://sveltiacms.app/docs/workflows/open/setup#authentication-scope) for details.
 * @see https://decapcms.org/docs/github-backend/
 * @see https://decapcms.org/docs/editorial-workflows/
 * @see https://decapcms.org/docs/open-authoring/
 * @see https://sveltiacms.app/docs/backends/github
 * @see https://sveltiacms.app/docs/workflows/editorial
 * @see https://sveltiacms.app/docs/workflows/open
 */

/**
 * GitHub backend.
 * @typedef {GitBackendProps & GitHubBackendProps} GitHubBackend
 */

/**
 * GitLab backend properties.
 * @typedef {object} GitLabBackendProps
 * @property {'gitlab'} name Backend name.
 * @property {string} repo Repository identifier: namespace and project name joined by a slash, e.g.
 * `group/project` or `group/subgroup/project`.
 * @property {string} [api_root] REST API endpoint for the backend. Required when using a
 * self-hosted GitLab instance. Default: `https://gitlab.com/api/v4`.
 * @property {string} [graphql_api_root] GraphQL API endpoint for the backend. Default: inferred
 * from the `api_root` option value by replacing the path after `/api/` with `graphql`, e.g.
 * `https://gitlab.com/api/graphql`.
 * @property {string} [base_url] OAuth base URL origin. With authorization code grant, it’s required
 * when using an OAuth client other than Netlify, including [Sveltia CMS
 * Authenticator](https://github.com/sveltia/sveltia-cms-auth). With PKCE authorization, it’s the
 * URL of the GitLab instance, including the subpath if it’s served under one, which is not inferred
 * from `api_root`, so it’s required for a self-hosted instance. Default: `https://api.netlify.com`,
 * or `https://gitlab.com` when `auth_type` is `pkce`.
 * @property {'' | 'pkce' | 'additions'} [auth_type] OAuth grant type. The default is an empty
 * string, which is authorization code grant. `pkce` is recommended for better security and easier
 * setup. `implicit` is not supported in Sveltia CMS. `additions` signs users in with [Sveltia CMS
 * Additions](https://github.com/sveltia/sveltia-cms-additions) instead: it manages the accounts and
 * roles, and hands out the project’s tokens, so users don’t need a GitLab account. `base_url` is
 * then the URL of the service.
 * @property {string} [auth_endpoint] OAuth base URL path. Default: `auth`, or `oauth/authorize`
 * when `auth_type` is `pkce`.
 * @property {string} [app_id] OAuth application ID. Required when using PKCE authorization.
 * @property {string} [cms_label_prefix] Merge request label prefix used when writing Editorial
 * Workflow labels. Default: `sveltia-cms/`. When reading labels, the `sveltia-cms/`, `netlify-cms/`
 * and `decap-cms/` prefixes are also recognized, so unpublished entries created with a different
 * prefix or with Netlify/Decap CMS remain editable.
 * @property {boolean} [squash_merges] Whether to use squash merge for Editorial Workflow. Default:
 * `false`.
 * @property {string} [preview_context] Name of the commit status context or deployment environment
 * that carries the deploy preview URL, matched as a case-insensitive substring. Default: any
 * context or environment that looks like a deploy preview. See the
 * [documentation](https://sveltiacms.app/docs/deployments/previews) for details.
 * @property {PreviewURLFormatter} [preview_url_formatter] Rewrite of the deploy preview URL, for
 * a hosting provider that reports the URL of its build page rather than of the deployed site. See
 * the [documentation](https://sveltiacms.app/docs/deployments/previews) for details.
 * @property {boolean} [open_authoring] Whether to enable Open Authoring, which lets a contributor
 * without write access to the project propose changes from a fork. It requires the
 * `editorial_workflow` publish mode. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/workflows/open) for details.
 * @see https://decapcms.org/docs/gitlab-backend/
 * @see https://decapcms.org/docs/editorial-workflows/
 * @see https://sveltiacms.app/docs/backends/gitlab
 * @see https://sveltiacms.app/docs/workflows/editorial
 * @see https://sveltiacms.app/docs/workflows/open
 */

/**
 * GitLab backend.
 * @typedef {GitBackendProps & GitLabBackendProps} GitLabBackend
 */

/**
 * Gitea/Forgejo backend properties that differ from those of the Forgejo backend.
 * @typedef {object} GiteaBackendProps
 * @property {'gitea'} name Backend name.
 * @property {string} [api_root] REST API endpoint for the backend. Required when using a
 * self-hosted Gitea/Forgejo instance. Default: `https://gitea.com/api/v1`.
 * @property {string} [base_url] OAuth base URL, which is the URL of the Gitea/Forgejo instance,
 * including the subpath if it’s served under one, as OAuth sign-in always uses PKCE authorization
 * without an OAuth client. It’s not inferred from `api_root`, so it’s required when using a
 * self-hosted instance or Codeberg.
 * Default: `https://gitea.com`.
 * @see https://decapcms.org/docs/gitea-backend/
 * @see https://sveltiacms.app/docs/backends/gitea-forgejo
 */

/**
 * Properties shared by the Gitea/Forgejo and Forgejo backends.
 * @typedef {object} GiteaForgejoBackendProps
 * @property {string} repo Repository identifier: organization/user name and repository name joined
 * by a slash, e.g. `owner/repo`.
 * @property {string} [auth_endpoint] OAuth base URL path. Default: `login/oauth/authorize`.
 * @property {string} [app_id] OAuth application ID. Required for OAuth sign-in; without one, users
 * can still sign in with a personal access token.
 * @property {'' | 'pkce' | 'additions'} [auth_type] Sign-in method. The default is an empty string,
 * which is OAuth sign-in with PKCE or a personal access token. `pkce` means the same, as OAuth
 * sign-in on Gitea and Forgejo always uses PKCE. `additions` signs users in with [Sveltia CMS
 * Additions](https://github.com/sveltia/sveltia-cms-additions) instead: it manages the accounts and
 * roles, and hands out tokens of the site’s bot accounts, so users don’t need an account on the
 * instance. `base_url` is then the URL of the service.
 * @property {string} [cms_label_prefix] Pull request label prefix used when writing Editorial
 * Workflow labels. Default: `sveltia-cms/`. When reading labels, the `sveltia-cms/`, `netlify-cms/`
 * and `decap-cms/` prefixes are also recognized, so unpublished entries created with a different
 * prefix or with Netlify/Decap CMS remain editable.
 * @property {boolean} [squash_merges] Whether to use squash marge for Editorial Workflow. Default:
 * `false`.
 * @property {string} [preview_context] Name of the commit status context that carries the deploy
 * preview URL, matched as a case-insensitive substring. Default: any context that looks like a
 * deploy preview. See the
 * [documentation](https://sveltiacms.app/docs/deployments/previews) for details.
 * @property {PreviewURLFormatter} [preview_url_formatter] Rewrite of the deploy preview URL, for
 * a hosting provider that reports the URL of its build page rather than of the deployed site. See
 * the [documentation](https://sveltiacms.app/docs/deployments/previews) for details.
 * @property {boolean} [open_authoring] Whether to enable Open Authoring, which lets a contributor
 * without write access to the repository propose changes from a fork. It requires the
 * `editorial_workflow` publish mode. Default: `false`. See the
 * [documentation](https://sveltiacms.app/docs/workflows/open) for details.
 * @see https://decapcms.org/docs/gitea-backend/
 * @see https://sveltiacms.app/docs/backends/gitea-forgejo
 * @see https://sveltiacms.app/docs/workflows/editorial
 * @see https://sveltiacms.app/docs/workflows/open
 */

/**
 * Gitea/Forgejo backend.
 * @typedef {GitBackendProps & GiteaBackendProps & GiteaForgejoBackendProps} GiteaBackend
 */

/**
 * Forgejo backend properties that differ from those of the Gitea/Forgejo backend.
 * @typedef {object} ForgejoBackendProps
 * @property {'forgejo'} name Backend name.
 * @property {string} api_root REST API endpoint of the Forgejo instance, e.g.
 * `https://codeberg.org/api/v1`.
 * @property {string} [base_url] OAuth base URL, which is the URL of the Forgejo instance, including
 * the subpath if it’s served under one. Default: `api_root` without the `/api/v1` path, e.g.
 * `https://codeberg.org`.
 * @see https://decapcms.org/docs/gitea-backend/#forgejo-backend
 * @see https://sveltiacms.app/docs/backends/gitea-forgejo
 */

/**
 * Forgejo backend, as named in Decap CMS. It’s the same as the Gitea/Forgejo backend, except that
 * the `api_root` option is required and the OAuth base URL is derived from it.
 * @typedef {GitBackendProps & ForgejoBackendProps & GiteaForgejoBackendProps} ForgejoBackend
 */

/**
 * Git-based backend.
 * @typedef {GitHubBackend | GitLabBackend | GiteaBackend | ForgejoBackend} GitBackend
 */

/**
 * Test backend.
 * @typedef {object} TestBackend
 * @property {'test-repo'} name Backend name.
 * @property {string} [root_dir] Directory in the repository that the CMS treats as the root, such
 * as the directory of a site in a monorepo, e.g. `apps/blog`. Every path in the configuration,
 * like a collection’s `folder` or the `media_folder`, is then relative to this directory, and files
 * outside it are not shown. Default: the repository root. See the
 * [documentation](https://sveltiacms.app/docs/backends#monorepos) for details.
 * @property {string} [private_config] Path to a private configuration file in the repository,
 * relative to the project’s root directory, e.g. `.sveltia/config.yml`. Once a user has signed in,
 * the CMS reads the file with the user’s credentials and merges it into this configuration, so the
 * collections and other options it holds don’t have to be published along with the CMS. The file
 * can be in YAML, TOML or JSON format, told by its extension. Its `backend` option is ignored.
 * Without the file, this configuration only needs the `backend` option. It keeps the content model
 * private only if the repository is private, and the file mustn’t be published with the site. See
 * the [documentation](https://sveltiacms.app/docs/config-basics/private) for
 * details.
 * @see https://decapcms.org/docs/test-backend/
 * @see https://sveltiacms.app/docs/backends/test
 */

/**
 * Backend options.
 * @typedef {GitBackend | TestBackend} Backend
 */

/**
 * Custom logo options.
 * @typedef {object} LogoOptions
 * @property {string} [src] Absolute URL or absolute path to the site logo that will be displayed on
 * the entrance page, and in the browser’s tab unless the `favicon` option is set. A square image
 * works best. Falls back to the deprecated `logo_url` option.
 * @property {boolean} [show_in_header] Whether to show the logo in the header. It has no effect
 * unless a custom logo is set with `src`. Default: `true`.
 */

/**
 * Colors for the light and dark themes.
 * @typedef {object} ThemeColorPair
 * @property {string} light Color for the light theme, in any CSS format.
 * @property {string} dark Color for the dark theme, in any CSS format.
 */

/**
 * Opaque color in any CSS format, e.g. `#7c3aed` or `rgb(124 58 237)`, or an object with the
 * `light` and `dark` options to use a different color in each theme.
 * @typedef {string | ThemeColorPair} ThemeColor
 */

/**
 * Theme color options. The other colors in the UI are derived from these, with enough contrast kept
 * for text, controls and focus indicators.
 * @typedef {object} ThemeColorOptions
 * @property {ThemeColor} [accent] Accent color used for buttons, links, selected items and so on.
 * Default: blue.
 * @property {ThemeColor} [neutral] Color to tint the grays with, which are used for text,
 * backgrounds and borders. Only its hue and saturation matter, and the saturation is limited to
 * 15%. Default: slightly bluish.
 * @property {ThemeColor} [background] Background color of the app, seen behind the header, the
 * sidebar and the sign-in page. It’s also used for the title bar of the browser or the installed
 * app where it can be colored. The text and buttons on it are black or white, whichever is easier
 * to read. The page content has its own background. Default: none, so it’s a shade of gray.
 */

/**
 * Theme font options. Each is a CSS font family list, e.g. `Inter, sans-serif`. The fonts have to
 * be installed on the user’s device or loaded on the admin page, e.g. with a `<link>` to a style
 * sheet.
 * @typedef {object} ThemeFontOptions
 * @property {string} [body] Fonts used throughout the UI. Default: `Source Sans 3`.
 * @property {string} [heading] Fonts used for headings. Default: `body` option value.
 * @property {string} [monospace] Fonts used for code. Default: `Noto Sans Mono`.
 */

/**
 * Theme options, which change the appearance of the CMS.
 * @typedef {object} ThemeOptions
 * @property {ThemeColorOptions} [colors] Color options.
 * @property {ThemeFontOptions} [fonts] Font options.
 * @property {number} [border_radius] Radius of the rounded corners of buttons, fields, menus,
 * dialogs and so on, in pixels. Use `0` for square corners. Default: `4`, or `5` on touch devices.
 */

/**
 * Entry slug options.
 * @typedef {object} SlugOptions
 * @property {'unicode' | 'ascii'} [encoding] Encoding option. Default: `unicode`.
 * @property {boolean} [clean_accents] Whether to remove accents. Default: `false`.
 * @property {string} [transliterate_locale] Locale whose transliteration rules are used with
 * `clean_accents` where a slug has no locale of its own: on a site or in a collection without i18n
 * support, for a slug shared by every locale, and for an uploaded file name slugified with
 * `slugify_filename`. A locale code like `sv` or `de-AT`. An entry locale takes precedence.
 * Default: none, which applies the library’s default rules. See
 * https://github.com/sindresorhus/transliterate#supported-locales for supported locales.
 * @property {string} [sanitize_replacement] String to replace sanitized characters. Default: `-`.
 * @property {number} [maxlength] The maximum number of characters allowed for an entry slug.
 * Default: `Infinity`.
 * @property {boolean} [trim] Whether to trim leading and trailing replacement characters. Default:
 * `true`.
 * @property {boolean} [lowercase] Whether to convert the slug to lowercase. Default: `true`.
 * @property {'utc' | 'local'} [timezone] Timezone to be used for date-based slug template tags,
 * such as `{{day}}` and `{{hour}}`. Default is `utc` for backward compatibility with Netlify/Decap
 * CMS. Use `local` to generate slugs based on the local time of the user’s browser, which is more
 * intuitive in most cases.
 * @see https://decapcms.org/docs/configuration-options/#slug-type
 * @see https://sveltiacms.app/docs/collections/entries/slugs#global-slug-options
 */

/**
 * JSON format options.
 * @typedef {object} JsonFormatOptions
 * @property {'space' | 'tab'} [indent_style] Indent style. Default: `space`.
 * @property {number} [indent_size] Number of spaces or tabs per indent level. Default: `2` for
 * spaces, `1` for tabs.
 * @see https://sveltiacms.app/docs/data-output#controlling-data-output
 */

/**
 * YAML format options.
 * @typedef {object} YamlFormatOptions
 * @property {number} [indent_size] Indent size. Default: `2`.
 * @property {boolean} [indent_sequences] Whether to indent block sequences. Default: `true`.
 * @property {'none' | 'single' | 'double'} [quote] Default quote type for string values. `none`
 * leaves strings unquoted unless quotes are required. Default: `none`.
 * @property {boolean | 'literal' | 'folded'} [block_quote] How to write multi-line strings when
 * `quote` is `none`. `true` or `literal` uses a literal block scalar (`|`), `folded` uses a folded
 * block scalar (`>`), and `false` uses a quoted string instead of a block scalar. The block
 * chomping indicator (`-` or `+`) depends on the trailing line breaks of the value. Default:
 * `true`.
 * @see https://sveltiacms.app/docs/data-output#controlling-data-output
 * @see https://eemeli.org/yaml/#tostring-options
 */

/**
 * Data output options. See the
 * [documentation](https://sveltiacms.app/docs/data-output#controlling-data-output) for details.
 * @typedef {object} OutputOptions
 * @property {boolean} [omit_empty_optional_fields] Whether to prevent fields with `required: false`
 * and an empty value from being included in entry data output. Default: `false`.
 * @property {boolean} [unset_optional_fields] Whether an optional field, with `required: false`,
 * can be left unset, without a property in the entry. A property missing from an existing entry
 * stays missing, a new entry only gets the fields with a `default` value, and the field menu offers
 * an Unset option. A List field item can’t be left unset, and neither can a Compute, Hidden or UUID
 * field. Default: `false`.
 * @property {boolean} [encode_file_path] Whether to encode the file path in File/Image fields.
 * Default: `false`. This is useful when a file path contains special characters that need to be
 * URL-encoded, such as spaces and parentheses. For example, `Hello World (1).webp` would be
 * `Hello%20World%20%281%29.webp`. In general, File/Image fields should contain the original file
 * path, and web-specific encoding should be done in the front-end code.
 * @property {JsonFormatOptions} [json] JSON format options.
 * @property {YamlFormatOptions} [yaml] YAML format options.
 * @see https://sveltiacms.app/docs/data-output#controlling-data-output
 */

/**
 * Default options for fields. These options will be applied to all fields of the specified type
 * unless they are overridden by field-specific options.
 * @typedef {object} FieldDefaults
 * @property {RichTextFieldDefaults} [richtext] Default options for the RichText and Markdown
 * field types.
 */

/**
 * Publish mode. `simple` commits each change to the configured branch right away. `preview` saves
 * each change to a pull request, so it can be previewed on a deploy preview before it’s published,
 * without any review stages. `editorial_workflow` saves each change to a pull request that moves
 * through review stages before it can be published.
 * @typedef {'simple' | 'preview' | 'editorial_workflow'} PublishModeType
 * @see https://sveltiacms.app/docs/workflows
 */

/**
 * Editorial Workflow review stage.
 * @typedef {'draft' | 'pending_review' | 'pending_publish'} PublishModeStage
 */

/**
 * Publish mode options, the object form of the `publish_mode` option.
 * @typedef {object} PublishModeOptions
 * @property {PublishModeType} [type] Publish mode. Default: `simple` at the global level, and the
 * global publish mode at the collection level.
 * @property {PublishModeStage[]} [stages] Review stages an unpublished entry moves through, in
 * order. The list must start with `draft`. An entry can be published once it reaches the last
 * stage, so `[draft, pending_publish]` drops the In Review stage. Default: `[draft,
 * pending_review, pending_publish]`. It only applies to the `editorial_workflow` publish mode.
 * @property {boolean} [direct_publish] Whether to let users save and publish an entry in one go,
 * bypassing the review: the change is committed straight to the configured branch, or the entry’s
 * pull request is merged once the change is saved to it. The option is not offered for a collection
 * with `publish: false`, or to an Open Authoring contributor. Default: `false`. It only applies to
 * the `editorial_workflow` and `preview` publish modes.
 * @property {boolean} [direct_asset_changes] Whether to let the Asset Library commit uploads
 * straight to the configured branch, bypassing the review. Otherwise a batch of uploaded files is
 * saved to a pull request of its own, `cms/=assets/*`, which is published or discarded from the
 * asset details. The site-level option applies to the global media
 * folder, and a collection-level one to the media folder of the collection. Default: `false`. It
 * only applies to the `editorial_workflow` and `preview` publish modes.
 * @property {boolean} [change_sets] Whether users can group changes to several entries and assets
 * in a change set, a branch of its own that is reviewed and published as a whole with one pull
 * request. Default: `false`. It only applies to the site-level option, with the
 * `editorial_workflow` or `preview` publish mode. An Open Authoring contributor’s change set is a
 * branch in their fork, and its pull request is opened when the set is handed over for review.
 * @property {boolean} [allow_incomplete_drafts] Whether an entry in the `draft` stage can be saved
 * with its required fields left empty. The fields have to be filled in before the entry moves on
 * or is published. Default: `true`. It only applies to the `editorial_workflow` and `preview`
 * publish modes.
 * @property {boolean} [external_review] Whether pull requests are reviewed and merged on the Git
 * service rather than in the CMS. The Publish control is replaced with a link to the pull request
 * once the entry has left the drafting stage, and nothing covered can be merged from the CMS. The
 * `direct_publish` option is then ignored. Default: `false`. It only applies to the
 * `editorial_workflow` publish mode with a stage after `draft`, as a draft pull request can’t be
 * merged.
 * @see https://sveltiacms.app/docs/workflows
 * @see https://github.com/decaporg/decap-cms/issues/1929
 */

/**
 * API format of an AI model’s endpoint, as in the `apiType` option of VS Code’s
 * `chatLanguageModels.json`: the OpenAI Chat Completions API, the OpenAI Responses API or the
 * Anthropic Messages API.
 * @typedef {'chat-completions' | 'responses' | 'messages'} AiApiType
 * @see https://code.visualstudio.com/docs/agent-customization/model-providers
 */

/**
 * Reasoning effort level of an AI model.
 * @typedef {'none' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'} AiReasoningEffort
 */

/**
 * AI model of a provider in the `ai_providers` option, in the format of VS Code’s
 * `chatLanguageModels.json`, so a model configured for VS Code can be copied as is. The options VS
 * Code uses for its agent, such as `editTools` or `streaming`, are accepted but ignored.
 * @typedef {object} AiModelConfig
 * @property {string} id Model identifier sent to the API, e.g. `llama3.1:8b`.
 * @property {string} [name] Display name shown in the model picker. Default: the `id` option.
 * @property {string} [url] Endpoint URL. If it doesn’t end with the path of the API type, i.e.
 * `/chat/completions`, `/responses` or `/messages`, the path is appended, after `/v1` if the URL
 * doesn’t end with a version segment, e.g. `http://localhost:11434` becomes
 * `http://localhost:11434/v1/chat/completions`. Default: the provider-level `url` option. Required
 * for a custom endpoint unless the provider has a `url`.
 * @property {AiApiType} [apiType] API type of the endpoint. Default: the provider-level `apiType`
 * option, or else the type the `url` ends with, or else `chat-completions`.
 * @property {number} [maxOutputTokens] Maximum number of output tokens the model generates. A
 * request asks for no more than this, and usually for 16,000 tokens at most. The AI Assistant asks
 * for more, up to this number, if the entry has a value too long to be given back within 16,000,
 * and sends a single value of the entry up to this length, between 20,000 characters and the limit
 * for all the values, if the input limit of the model is known.
 * @property {boolean} [thinking] Whether the model thinks before answering. With the Messages API,
 * thinking is turned off for a translation unless the model takes a reasoning effort. Default:
 * `false`.
 * @property {AiReasoningEffort[]} [supportsReasoningEffort] Reasoning effort levels the model
 * accepts. A translation asks for the lowest one. Without this option, no reasoning effort is sent.
 * @property {AiApiType} [reasoningEffortFormat] Body shape used to send the reasoning effort:
 * `chat-completions` sends a top-level `reasoning_effort`, `responses` a nested `reasoning.effort`
 * and `messages` an `output_config.effort`. Default: the model’s API type.
 * @property {Record<string, any>} [modelOptions] Request parameters sent with every request to the
 * model, such as `temperature`.
 * @property {Record<string, string>} [requestHeaders] Additional HTTP headers sent with every
 * request to the model. `${apiKey}` in a value is replaced with the API key. A well-known
 * authentication header, such as `Authorization` or `api-key`, replaces the default one, which is
 * `x-api-key` for the Messages API and `Authorization: Bearer` for the others.
 * @property {boolean} [toolCalling] Whether the model can call tools, which the AI Assistant needs
 * to search the web. Default: `true`.
 * @property {boolean} [vision] Whether the model accepts images, so it can be picked to describe an
 * image or to find its focal point. Default: `false`.
 * @property {number} [maxInputTokens] Maximum number of input tokens the model takes. The AI
 * Assistant sends half as many characters of the values of the entry, between 100,000 and 200,000.
 * Without it or `contextWindow`, up to 100,000 characters are sent, and 20,000 of a single value.
 * @property {number} [contextWindow] Total number of tokens of the input and the output. Without
 * `maxInputTokens`, the input limit is this minus `maxOutputTokens`, or minus 16,000 without it.
 * @property {string[]} [editTools] Ignored.
 * @property {boolean} [streaming] Ignored. Responses are never streamed.
 * @property {boolean} [zeroDataRetentionEnabled] Ignored.
 * @property {boolean} [statefulResponses] Ignored. Responses are never stored.
 * @see https://code.visualstudio.com/docs/agent-customization/model-providers
 */

/**
 * AI provider in the `ai_providers` option, in the format of VS Code’s `chatLanguageModels.json`.
 * @typedef {object} AiProviderConfig
 * @property {'customendpoint' | 'anthropic' | 'deepseek' | 'gemini' | 'mistral' | 'openai'} vendor
 * Provider. `customendpoint` adds a provider with an endpoint compatible with the Chat Completions,
 * Responses or Messages API, such as a gateway or a local model served by Ollama. A built-in
 * provider adds its `models` to the ones Sveltia CMS knows, e.g. a model released after the CMS.
 * @property {string} [name] Display name of the provider. Required for a custom endpoint, and
 * unique; ignored for a built-in provider.
 * @property {string} [apiKey] Whether the provider takes an API key, written as an input variable
 * like `${input:myApiKey}`. Each user then enters their own key in the AI settings, where it’s kept
 * in the browser. The key is tied to the hosts of the endpoints, so it has to be entered again once
 * a model’s URL points to another host. A key written in the configuration would be readable by
 * anyone who can read the file, so it’s not used. Without this option, no key is sent. Ignored for
 * a built-in provider.
 * @property {AiApiType} [apiType] Default API type of the provider’s models. Default:
 * `chat-completions`. Ignored for a built-in provider.
 * @property {string} [url] Default endpoint URL of the provider’s models. Unlike VS Code, models
 * are not discovered from it, so they have to be listed in `models`. Ignored for a built-in
 * provider.
 * @property {AiModelConfig[]} [models] Models of the provider. For a custom endpoint, the first
 * one is used for translation unless the user picks another, and the first one with the `vision`
 * option for images. A model added to a built-in
 * provider uses the provider’s endpoint: its `url`, `apiType`, `reasoningEffortFormat` and
 * `requestHeaders` options are ignored, so a user’s API key is never sent anywhere else.
 * @see https://code.visualstudio.com/docs/agent-customization/model-providers
 */

/**
 * Pagination options of the entry list.
 * @typedef {object} PaginationOptions
 * @property {number} [per_page] Number of entries on a page, a positive integer. Users can pick
 * another size, among 25, 50, 100 and this one. Default: `25`.
 * @see https://sveltiacms.app/docs/collections/entries/views#pagination
 */

/**
 * CMS configuration.
 * @typedef {object} CmsConfig
 * @property {boolean} [load_config_file] Whether to load YAML/JSON CMS configuration file(s) when
 * [manually initializing the CMS](https://sveltiacms.app/docs/api/initialization). This works
 * only in the `CMS.init()` method’s `config` option. Default: `true`.
 * @property {Backend} backend Backend options.
 * @property {string} [locale] Initial UI language, as a language tag like `fa` or `pt-BR`. The
 * Netlify/Decap CMS codes, like `zh_Hans`, are accepted as well. Users can change the language in
 * the Settings dialog at any time. Default: the browser’s language.
 * @property {'' | PublishModeType | PublishModeOptions} [publish_mode] Publish mode, or an object
 * with the publish mode and its options. An empty string is the same as `simple`. Default:
 * `simple`. It can be overridden for each collection with the collection-level `publish_mode`
 * option. Note that Editorial Workflow and Preview Workflow are currently supported with the
 * GitHub, GitLab and Gitea/Forgejo backends only. See the
 * [documentation](https://sveltiacms.app/docs/workflows) for details.
 * @property {string} [media_folder] Global internal media folder path, relative to the project’s
 * root directory. Required unless a cloud media storage is configured.
 * @property {string} [public_folder] Global public media folder path, relative to the project’s
 * public URL, e.g. `/images/uploads`. A leading slash is added if missing, while a relative path
 * starting with `./` or `../` and a full URL are not allowed. Default: `/` followed by the
 * `media_folder` option value.
 * @property {GlobalLegacyMediaLibrary} [media_library] Legacy media storage option
 * that allows only one library. Use `media_libraries` instead to support multiple storage
 * providers. If both options define the same library, `media_libraries` takes precedence.
 * @property {MediaLibraries} [media_libraries] Unified media storage option that supports multiple
 * libraries. See the [documentation](https://sveltiacms.app/docs/media#configuration) for
 * details.
 * @property {string} [app_title] Custom title for the CMS, which will be displayed on the login
 * page and the browser’s tab. Default: `Sveltia CMS`.
 * @property {string} [site_url] Site URL. Default: current site’s origin
 * ([`location.origin`](https://developer.mozilla.org/en-US/docs/Web/API/Location/origin)).
 * @property {string} [display_url] Site URL linked from the UI. Default: `site_url` option value.
 * @property {string} [logo_url] Absolute URL or absolute path to the site logo that will be
 * displayed on the entrance page and the browser’s tab (favicon). A square image works best.
 * Default: Sveltia logo.
 * DEPRECATED: This option is superseded by the new `logo.src` option. See the documentation
 * https://sveltiacms.app/docs/customization/branding#logo for details.
 * @property {LogoOptions} [logo] Site logo options.
 * @property {string} [favicon] Absolute URL or absolute path to the icon displayed in the browser’s
 * tab. If the configuration is split with the `backend.private_config` option, put it in the public
 * file to have the icon on the sign-in page as well. Default: the logo.
 * @property {ThemeOptions} [theme] Theme options to customize the colors, fonts and corners of the
 * UI. If the configuration is split with the `backend.private_config` option, put it in the public
 * file to have the theme on the sign-in page as well.
 * @property {string} [logout_redirect_url] URL to redirect users to after logging out. Default:
 * none, so users stay on the CMS sign-in page.
 * @property {string} [service_worker] Path to a service worker script on the site, relative to the
 * admin page, e.g. `sw.js`, which lets the CMS start without an internet connection from the files
 * and content it has loaded before. The script has to load the service worker of the CMS with
 * `importScripts()`. Removing the option removes the service worker. Default: none, so the CMS
 * can’t be started offline. See the [documentation](https://sveltiacms.app/docs/ui/offline)
 * for details.
 * @property {boolean} [show_preview_links] Whether to show links to entries on the live site and
 * on deploy previews. Default: `true`. It can be overridden for a collection, a collection file or
 * a singleton with their own `show_preview_links` option.
 * @property {SlugOptions} [slug] Slug options, which apply to entry slugs and to the names of entry
 * folders created or renamed in a collection with nested entries. They also apply to uploaded asset
 * file names and new asset folder names if the `slugify_filename` media library option is enabled.
 * @property {(Collection | CollectionDivider)[]} [collections] Set of collections. The list can
 * also contain dividers, which are used to group collections in the collection list. At least one
 * of the `collections`, `singletons` or `collection_groups` options must be defined.
 * @property {(CollectionFile | CollectionDivider)[]} [singletons] Set of singleton files, such as
 * the CMS configuration file or the homepage file. They are not part of any collection and can be
 * accessed directly through the collection list. The list can also contain dividers. See the
 * [documentation](https://sveltiacms.app/docs/collections/singletons) for details.
 * @property {CollectionGroup[]} [collection_groups] Set of collection groups, each shown under a
 * heading of its own in the collection list, after the ungrouped `collections`. They can be used
 * along with the `collections` and `singletons` options. See the
 * [documentation](https://sveltiacms.app/docs/collections#groups) for details.
 * @property {AssetCollection[]} [asset_collections] Set of asset collections.
 * @property {I18nOptions} [i18n] Global i18n options.
 * @property {EditorOptions} [editor] Editor view options.
 * @property {AssetLibraryOptions} [asset_library] Asset Library options.
 * @property {OutputOptions} [output] Data output options. See the
 * [documentation](https://sveltiacms.app/docs/data-output#controlling-data-output) for details.
 * @property {Fieldsets} [fieldsets] Reusable sets of fields, keyed by name. The fields can be
 * included wherever fields are defined with `include: <name>`. A set can include other sets. See
 * the [documentation](https://sveltiacms.app/docs/fieldsets) for details.
 * @property {FieldDefaults} [field_defaults] Default options for fields.
 * @property {AiProviderConfig[]} [ai_providers] Additional AI providers and models, which can be
 * used for translation, and to describe images with the `vision` model option, in the format of VS
 * Code’s `chatLanguageModels.json`. See the
 * [documentation](https://sveltiacms.app/docs/integrations/ai/custom-models#adding-models-for-everyone)
 * for details.
 * @property {boolean} [readonly] Whether to make the whole CMS read-only, e.g. while the site is
 * under maintenance. Default: `false`. All the collections, files and asset folders can be viewed
 * but not changed, as if they all had the `readonly` option set to `true`. The same goes for the
 * files on cloud storage services, except in the Cloudinary and ImageKit widgets. Collections and
 * files can also be made read-only individually with their own `readonly` option, and the Asset
 * Library with the `asset_library.readonly` option.
 * @see https://decapcms.org/docs/configuration-options/
 * @see https://decapcms.org/docs/i18n/
 * @see https://sveltiacms.app/docs/i18n
 */

/**
 * Entry file parser for a custom file format. It receives the file content, trimmed and with line
 * breaks normalized to `\n`, and returns the entry content as an object.
 * @typedef {(text: string) => any | Promise<any>} FileParser
 * @see https://decapcms.org/docs/custom-formatters/
 * @see https://sveltiacms.app/docs/api/file-formats
 */

/**
 * Context passed to a custom file formatter.
 * @typedef {object} FileFormatterContext
 * @property {(value: any) => Promise<string>} serialize Function to format the given entry content
 * with the built-in formatter for the format, using the same options as when no custom formatter
 * is registered, e.g. the front matter delimiters and the `output` options. The given content
 * isn’t modified. Only available for a custom format registered under a built-in name, such as
 * `yaml-frontmatter`; otherwise it throws an error.
 */

/**
 * Entry file formatter for a custom file format. It receives the entry content as an object and
 * returns the file content. The output is trimmed and a trailing line break is added.
 * @typedef {(value: any, context: FileFormatterContext) => string | Promise<string>} FileFormatter
 * @see https://decapcms.org/docs/custom-formatters/
 * @see https://sveltiacms.app/docs/api/file-formats
 */

/**
 * Piece of a syntax in Markdown, read by the `readToken` function of an {@link EditorSyntax}.
 * @typedef {object} EditorSyntaxToken
 * @property {'statement' | 'expression' | 'comment' | 'tag'} type Type: a block of statements, like
 * the `import` and `export` statements of MDX, an expression like `{a * b}`, a comment like
 * `<!-- Note -->`, or a tag like `<Callout type="info">`.
 * @property {number} start Start index.
 * @property {number} end End index, which is exclusive.
 * @property {string} [name] Name of a tag, which is empty for a fragment.
 * @property {'open' | 'close' | 'self-closing'} [kind] Kind of a tag. An `open` tag without a
 * `close` one is reported as a problem.
 * @property {string} [variant] Form of a tag, if the syntax has more than one for the same tag,
 * like `<` and `%` of `{{< a >}}` and `{{% a %}}` in Hugo. It’s given to `formatTag`.
 * @see https://sveltiacms.app/docs/api/editor-syntaxes
 */

/**
 * Value of an attribute of a tag: what a literal of the syntax stands for, like `"a"`, `{1}`,
 * `{true}`, `{["a"]}` or `{{ a: 1 }}` in MDX. An array or an object holds values of the same kinds,
 * typed `unknown`, as the type alias of a `@typedef` can’t refer to itself.
 * @typedef {string | number | boolean | null | unknown[] | { [key: string]: unknown }}
 * EditorSyntaxValue
 * @see https://sveltiacms.app/docs/api/editor-syntaxes
 */

/**
 * Tag read from its source by the `tags.read` function of an {@link EditorSyntax}.
 * @typedef {object} EditorSyntaxTag
 * @property {string} name Name of the tag, which is empty for a fragment.
 * @property {'open' | 'self-closing'} kind Kind: `self-closing` for a tag without content, like
 * `<A />`, or `open` for a tag with a closing tag.
 * @property {Record<string, EditorSyntaxValue>} attributes Values of the attributes, in the order
 * they are written. An attribute without a name is named by its position, starting with `0`. An
 * attribute without a value, like `b` in `<A b>`, is `true`.
 * @property {string} [variant] Form of the tag, if the syntax has more than one for the same tag.
 * @property {string} [content] Source between the opening tag and the closing tag, as written.
 * Only for an `open` tag.
 * @see https://sveltiacms.app/docs/api/editor-syntaxes
 */

/**
 * Tag to be written as source by the `tags.write` function of an {@link EditorSyntax}.
 * @typedef {object} EditorSyntaxTagParts
 * @property {string} name Name of the tag.
 * @property {Record<string, EditorSyntaxValue | undefined>} attributes Values of the attributes,
 * written in this order. One that is `undefined` is left out. A numeric name, like `0`, is a
 * position.
 * @property {string} [children] Source to put between the opening and the closing tag. A tag
 * without any is self-closing.
 * @property {boolean} [inline] Whether the tag is within a paragraph, so the children are on the
 * same line. Otherwise, the tags are on lines of their own.
 * @property {string} [variant] Form of the tag. Default: the first form of the syntax.
 * @see https://sveltiacms.app/docs/api/editor-syntaxes
 */

/**
 * How a syntax reads and writes the tags that editor components can be written as.
 * @typedef {object} EditorSyntaxTags
 * @property {(source: string) => EditorSyntaxTag | undefined} read Function to read the source of
 * an element: a self-closing tag, or an opening tag and its closing tag with the content between
 * them. It returns `undefined` if the source is anything else, or has an attribute that can’t be
 * read as a value, like a reference to a variable.
 * @property {(parts: EditorSyntaxTagParts) => string} write Function to write an element.
 * @property {(text: string, options: { inline: boolean }) => string} [escapeContent] Function to
 * escape plain text to be put between the tags, so it isn’t read as syntax.
 * @property {(text: string) => string} [unescapeContent] Function to restore the text escaped with
 * `escapeContent`.
 * @see https://sveltiacms.app/docs/api/editor-syntaxes
 */

/**
 * Syntax of a template language, like MDX, that the rich text editor keeps intact, registered with
 * `CMS.registerEditorSyntax()` and used with the `format` option of a RichText field. The syntax is
 * shown as source in the rich text mode, where it can be removed but not edited, and is saved as
 * written. Any other text that would be read as the syntax is escaped.
 * @typedef {object} EditorSyntax
 * @property {string} [name] Name of the syntax. It is always the name given to
 * `CMS.registerEditorSyntax()`, so it can be omitted.
 * @property {string} [label] Name to show in messages, like `MDX`. Default: the name.
 * @property {string} startCharacters Characters a token can start with, like `<{`. Statements are
 * also read at the start of each block, whatever its first character.
 * @property {(text: string, index: number, context: { isBlockStart: boolean }) =>
 * EditorSyntaxToken | null | undefined} readToken Function to read the token at the given index of
 * the text: `null` for none, or `undefined` for syntax that can’t be read, like an expression that
 * isn’t closed, in which case the rich text mode is unavailable. `isBlockStart` is `true` at the
 * start of a block at the top level, where a statement can be read.
 * @property {string} [escapeCharacters] Characters that start syntax, which are escaped with a
 * backslash where they are text, like `{`.
 * @property {(markdown: string) => string} [escape] Function to escape what `escapeCharacters`
 * can’t, for example with a character reference, after the characters have been escaped. It’s
 * given the Markdown of text that has any of `escapeCharacters` or `startCharacters`.
 * @property {boolean} [hasHtml] Whether the Markdown has HTML blocks besides the syntax, so a `<`
 * may start one. Default: `true`.
 * @property {(name: string, kind: 'open' | 'close', variant?: string) => string} [formatTag]
 * Function to format a tag as shown in a warning, given the `variant` of its token if it has one,
 * e.g. `%` for `{{% note %}}`. Default: `<name>` and `</name>`.
 * @property {boolean} [allowSplitTags] Whether an opening tag and its closing tag can be in
 * different paragraphs, which JSX tags can’t. Default: `false`.
 * @property {boolean} [readsLinkDestinations] Whether a link or an image can have syntax as its
 * destination, like `{{< ref "a.md" >}}` in `[a]({{< ref "a.md" >}})`, though it has whitespace
 * that a destination can’t. The link text stays editable, and the destination is saved as written.
 * By default, the destination of a link is skipped, so syntax in it isn’t read. Default: `false`.
 * @property {string[]} [extensions] File extensions, without a dot, like `['svx']`, whose body gets
 * the syntax when the RichText field has no `format` option, as the body of an `.mdx`
 * file gets MDX. Such a file is also a Markdown file with front matter, so the `frontmatter`
 * format is detected from its content, and an `index_file` with the extension is recognized. A
 * syntax registered after the configuration is parsed counts as soon as it’s registered. The
 * extension of a data file can’t be used, and `mdx` stays MDX’s. If more than one syntax has an
 * extension, the first registered one gets it.
 * @property {EditorSyntaxTags} [tags] How to read and write a tag, for editor components that are
 * written as tags of the syntax.
 * @property {(args: {
 * component: EditorComponentDefinition & { tag?: TagComponentOptions, jsx?: JsxComponentOptions },
 * statements: string[],
 * }) => string[] | undefined} [onInsertComponent] Function called when an editor component is
 * inserted from the toolbar into a multi-line field, to add what the component needs to the
 * statements of the field, like the `import` statement of an MDX component, or a `<script>` block.
 * `component` is the definition of the component, with its `tag` if it’s written as a tag (its
 * `id` has the `x-` prefix if it’s a custom one), and
 * `statements` the source of each top-level block the syntax reads as a `statement`, wherever it is
 * in the field, which may be none. It returns the source of every block there should be. They’re
 * matched by position, so keep the existing ones in order and add new ones at the end: a block
 * whose source has changed is replaced, extra ones are added after the last block, or at the top of
 * the field if there is none, and missing ones are removed. Return `undefined` to leave the
 * statements as they are. The change is made along with the insertion, so undoing one undoes the
 * other. It isn’t called for a field whose value is a single line.
 * @see https://sveltiacms.app/docs/api/editor-syntaxes
 */

/**
 * Context passed to a custom string transformation function.
 * @typedef {object} StringTransformerContext
 * @property {(string | number)[]} args Arguments given to the transformation in the template, e.g.
 * `[10, '…']` for `{{title | shorten(10, '…')}}`. A quoted argument is a string; an unquoted one
 * is a number. Empty if the transformation is used without arguments. Like with the `default` and
 * `ternary` transformations, template tags in a string argument, like `'{{fields.title}}'`, are
 * replaced with the field values.
 * @property {string | undefined} locale Locale code of the entry content being processed, e.g.
 * `en`, or `undefined` if i18n isn’t enabled for the collection.
 */

/**
 * Custom string transformation function registered with `CMS.registerStringTransformation()`. It
 * receives the value of the template tag, or the output of the previous transformation in a chain,
 * and returns the transformed string. The value is the field’s display value in most cases, such
 * as the label of a Select or Relation field option, but it may be of another type, e.g. a boolean
 * in a Compute field’s `value` template. The function must be synchronous; a return value other
 * than a string is converted to one, with `null` and `undefined` resulting in an empty string.
 * @typedef {(value: any, context: StringTransformerContext) => unknown} StringTransformer
 * @see https://sveltiacms.app/docs/api/string-transformations
 */

/**
 * Custom editor component mode.
 * @typedef {'block' | 'dialog' | 'inline'} EditorComponentMode
 */

/**
 * Delimiters of a pattern-based editor component.
 * @typedef {object} EditorComponentDelimiters
 * @property {string | RegExp} open What an instance starts with. A string is matched literally. The
 * `g` and `y` flags of a RegExp are ignored. A RegExp with `^` or `$` needs the `m` flag to match
 * at the start or end of a line rather than of the whole text.
 * @property {string | RegExp} close What an instance ends with, like `open`.
 */

/**
 * Custom rich text editor component options.
 * @typedef {object} EditorComponentDefinition
 * @property {string} id Unique identifier for the component.
 * @property {string} [label] Label of the component to be displayed in the editor UI. Default: the
 * `id` value.
 * @property {string} [icon] Name of a [Material Symbols
 * icon](https://fontsource.org/fonts/material-symbols-outlined/glyphs) to be displayed in the
 * editor UI.
 * @property {'menuitem' | 'button'} [trigger] Trigger UI of the component. Default: `menuitem`. A
 * menu item is placed under the Insert menu, while a button is placed directly on the toolbar.
 * @property {boolean} [collapsed] Whether to collapse the object by default (`block` mode only).
 * Default: `false`.
 * @property {EditorComponentMode} [mode] Editing mode for the component. `block` (default) renders
 * the component within the rich text editor with an expandable field list. `dialog` renders a
 * compact placeholder that opens a dialog when clicked. `inline` renders the field’s own control,
 * like a date picker, right within the text, without a label or dialog; the component can be
 * removed with the Backspace key like a character. The `inline` mode requires the `fields` option
 * to have a single Boolean, Color, DateTime, Number, Relation, Select or String field, and a
 * Relation or Select field can’t have the `multiple` option enabled. Use a `pattern` matching a
 * single line, so the component is inline in Markdown as well.
 * @property {string} [summary] Template for the placeholder text when `mode` is `dialog`, or for
 * the summary shown while the component is collapsed when `mode` is `block`, e.g.
 * `{{title}} - {{videoId}}`. Like the Object field’s `summary` option, it supports nested field
 * names and transformations. Text without placeholders is shown as is. If the summary is empty,
 * it falls back to the first String/Text field value, then to the label in `dialog` mode only,
 * as the header of a collapsed block shows the label already.
 * @property {string} [thumbnail] Name of an Image or File field whose image is displayed as a 20×20
 * thumbnail in the placeholder when `mode` is `dialog`, or before the summary of a collapsed
 * component when `mode` is `block`, e.g. `icon`. A nested field can be named with a key path like
 * `mobile.src`. The placeholder shows the thumbnail along with the summary, or only the thumbnail
 * if the summary and String/Text field values are empty. The label is shown instead if the image
 * fails to load. Default: none.
 * @property {Field[]} fields Set of fields to be displayed in the component. Either this or the
 * `field_groups` option is required.
 * @property {FieldGroup[]} [field_groups] Set of field groups, each shown as a tab in the
 * component, to be used in place of the `fields` option.
 * @property {RegExp} pattern Regular expression to search a block from Markdown document. The
 * component is treated as a block if the pattern has the `m` or `s` flag, or contains `[\s\S]`;
 * otherwise it’s an inline component that matches text within a paragraph. The `g` flag is
 * ignored.
 * @property {EditorComponentDelimiters} [delimiters] Opening and closing delimiters of an instance,
 * which let the component be nested in itself, e.g.
 * `{ open: '<details>', close: '</details>' }`. An instance runs from an `open` to the `close` that
 * balances it, counting the pairs in between, and `pattern` is then matched against that part
 * alone: it has to match the whole of it, so `^` and `$` are its start and end. A block component,
 * as told by its `pattern`, takes whole lines: an instance starts a line, and only spaces and tabs
 * follow it on its last line. An inline one is within a line. A delimiter within a code block or
 * code span is skipped, unless the code starts the instance. An `open` without a matching `close`,
 * or one whose part `pattern` doesn’t match, is left as text. Where an `open` and a `close`
 * overlap, the one starting first wins; if they start at the same place, the longer one does, or
 * the `close` if they’re of the same length. Not to be used with `jsx`, `tag` or an inline `type`.
 * @property {(match: RegExpMatchArray) => Record<string, any>} [fromBlock] Function to convert the
 * matching result to field values. This can be omitted if the `pattern` regex contains named
 * capturing groups, which are then used as the field values.
 * @property {(props: Record<string, any>) => string} toBlock Function to convert field values to
 * Markdown content. It’s also called once with an empty object when the component is first used in
 * a rich text editor or preview, so it must handle missing values.
 * @property {string} [htmlSelector] CSS selector to find the component’s element in HTML
 * content, the counterpart of `pattern` for a RichText field with the `html` format, e.g.
 * `aside.note`. A component is only available in such a field if this, `fromBlockHTML` and
 * `toBlockHTML` are all defined. Each selector in a list has to name the element type it matches,
 * e.g. `a:has(> img), img`, as the editor finds the component by those tag names; `.note` is
 * invalid. The outermost matching element is the component, including its content. An element
 * of the named types that isn’t a component instance, e.g. an `<aside>` without the class for
 * `aside.note`, is handled as if there was no component: the editor imports it if it can, e.g. as
 * a link for `a`, or the field can only be edited in the raw mode otherwise.
 * @property {(element: HTMLElement) => Record<string, any> | undefined} [fromBlockHTML] Function
 * to convert an element matching `htmlSelector` to field values, the counterpart of `fromBlock`,
 * e.g. by reading its attributes with `getAttribute()`, which returns decoded values. It can return
 * `undefined` if the element is not an instance of the component after all, e.g. a link that has
 * more than an image, which a selector cannot tell. The element comes from content edited by
 * users, so read it as data: inserting the element itself into the page would bypass the preview
 * sanitization.
 * @property {(props: Record<string, any>) => string | HTMLElement} [toBlockHTML] Function to
 * convert field values to HTML content, the counterpart of `toBlock`. It should return a single
 * element matching `htmlSelector`, either as an HTML string, escaping the field values as needed,
 * or as an `HTMLElement` created with `document.createElement()`. The latter is safer, as values
 * set with `setAttribute()` or `textContent` don’t have to be escaped. The output is also used
 * when the component is copied to the clipboard in the editor, in a Markdown field as well.
 * @property {(props: Record<string, any>, getAsset: GetAsset, fields: List<MapOf<Record<string,
 * any>>> | undefined) => string | HTMLElement | ReactElement} [toPreview] Function to convert field
 * values to the component preview. Like `toBlock`, it’s also called once with an empty object when
 * the component is first used in a rich text editor or preview. The second argument is a function
 * that returns the asset item for a file path, e.g. an image field value, so the preview can
 * display a file that hasn’t been published yet; the media folders of editor component fields are
 * also searched. The third argument is the component’s `fields` as an Immutable List, for
 * compatibility with Netlify/Decap CMS; it’s `undefined` until Immutable.js, which is loaded on
 * demand when a component whose `toPreview` takes three parameters is registered, is available. A
 * string is parsed as Markdown/HTML and sanitized unless the `sanitize_preview` field option is
 * disabled, while an `HTMLElement` (e.g. an element with a Svelte or Vue component mounted on it)
 * or a React element is inserted as is without sanitization, so the developer is responsible for
 * escaping any user-provided content. An `HTMLElement` preview receives an `Unmount` event once
 * it’s removed from the preview pane or the preview is closed, which can be used to destroy the
 * mounted component. A preview is reused while the component’s Markdown is unchanged, except that
 * it’s computed again once an asset it got with `getAsset` has been retrieved, as the asset’s `url`
 * is then replaced with the blob URL. If the function is omitted or returns another type of value,
 * nothing is shown in the preview, except that the HTML of a component is shown as is in a RichText
 * field with the `html` format if the function is omitted. The value of a nested RichText or
 * Markdown field is passed verbatim, including any nested component syntax; use
 * `CMS.renderRichText()` to render it within an `HTMLElement` preview.
 * @property {(context: EditorComponentInsertContext) => Record<string, any> | null | undefined}
 * [onInsert] Function called when the component is inserted from the toolbar in the rich text
 * mode, returning the values the new component starts with, e.g. `{ text: selectedText }` to use
 * the selected text, which the component replaces, as the value of the `text` field. Use
 * `selectedMarkdown` instead for a RichText or Markdown field, to keep the formatting. A top-level
 * field that’s not in the returned object gets its default value, and so do all the fields if the
 * function returns `null` or `undefined`. Unlike the `onInsert` function of an
 * {@link InlineEditorComponentDefinition}, it must be synchronous and can’t cancel the insertion,
 * as the component’s own fields are there to edit the values, in a dialog in the `dialog` mode.
 * Not called in the plain text mode.
 * @see https://decapcms.org/docs/custom-widgets/#registereditorcomponent
 * @see https://sveltiacms.app/docs/api/editor-components
 */

/**
 * Options for an editor component written as a JSX element.
 * @typedef {object} JsxComponentOptions
 * @property {string} name Name of the element, e.g. `Callout` or `Tabs.Item`.
 * @property {string} [import] `import` statement the element needs, e.g. `import Callout from
 * '../components/Callout.astro'`. When the component is inserted from the toolbar in the rich text
 * mode of a field holding MDX, the statement is added to the top of the field, unless the name is
 * already imported there.
 * @property {boolean} [inline] Whether the element is within a line of text, e.g. an icon or a
 * badge, rather than a block on lines of its own. Default: `false`.
 */

/**
 * Options for an editor component written as a tag of a syntax.
 * @typedef {object} TagComponentOptions
 * @property {string} syntax Name of the syntax the tag is written in, like `mdx`, or one registered
 * with `CMS.registerEditorSyntax()`, which must have `tags`. The component is only available in the
 * fields with this syntax. The syntax can be registered after the component.
 * @property {string} name Name of the tag, e.g. `note` for `{{< note >}}`.
 * @property {string[]} [positional] Names of the fields that are written as parameters without a
 * name, in their order, for a syntax that has them, like `['id']` for `{{< youtube "ID" >}}`. Any
 * other field is an attribute with the name of the field. Default: none.
 * @property {boolean} [inline] Whether the tag is within a line of text, e.g. an icon or a badge,
 * rather than a block on lines of its own. Default: `false`.
 * @property {string} [variant] Form of the tag, if the syntax has more than one, e.g. `%` for
 * `{{% note %}}` in Hugo. A tag already in the field is written back in the form it was read in,
 * and one inserted from the toolbar takes this one, or the first form of the syntax. Without it,
 * only a tag with no form is available, so give it for a syntax that writes every tag in a form,
 * like Hugo. Default: none.
 * @see https://sveltiacms.app/docs/api/editor-components
 */

/**
 * Custom rich text editor component written as a tag of a syntax, like `{{< note >}}` of Hugo or
 * `<Callout type="info">` of MDX. It has the same options as an {@link EditorComponentDefinition},
 * but the `tag` option takes the place of `pattern`, `fromBlock` and `toBlock`: each field is an
 * attribute with the same name, unless it’s listed in `tag.positional`, while a field named
 * `children` is the content between the tags. A tag can contain itself. One with anything that
 * can’t be edited with the fields, e.g. an attribute without a field, is left as it is. It’s only
 * available in the RichText fields with the syntax of the tag.
 * @typedef {Omit<
 * EditorComponentDefinition,
 * 'pattern' | 'delimiters' | 'fromBlock' | 'toBlock'
 * > &
 * { tag: TagComponentOptions }} TagEditorComponentDefinition
 * @see https://sveltiacms.app/docs/api/editor-components
 */

/**
 * Custom rich text editor component written as a JSX element, like `<Callout type="info">`. It has
 * the same options as an {@link EditorComponentDefinition}, but the `jsx` option takes the place of
 * `pattern`, `fromBlock` and `toBlock`: each field is an attribute with the same name, while a
 * field named `children` is the content between the tags. An element can contain itself. An element
 * with anything that can’t be edited with the fields, e.g. `{...props}`, an expression other than a
 * literal, or an attribute without a field, is left as it is. It’s the same as the `tag` option
 * with the `mdx` syntax, but only `jsx` takes an `import` statement. Not to be used
 * with `tag`.
 * @typedef {Omit<
 * EditorComponentDefinition,
 * 'pattern' | 'delimiters' | 'fromBlock' | 'toBlock'
 * > &
 * { jsx: JsxComponentOptions }} JsxEditorComponentDefinition
 * @see https://sveltiacms.app/docs/api/editor-components
 */

/**
 * Context passed to the `onInsert` function of an editor component.
 * @typedef {object} EditorComponentInsertContext
 * @property {string} selectedText Text selected in the rich text editor when the component is
 * inserted, which the component replaces. An empty string if nothing is selected. Any formatting,
 * like bold or a link, is left out, and paragraphs are separated by line breaks, which a field
 * matched by a single-line `pattern` can’t have.
 * @property {string} selectedMarkdown Same content as Markdown, with the formatting, links and
 * components in it, e.g. to use as the value of a RichText or Markdown field. It’s Markdown in a
 * field with the `html` format as well. The syntax of a block, like a heading or a list item, is
 * left out if the selection is within the block, but kept if it spans multiple blocks.
 */

/**
 * Context passed to the `onInsert` function of an inline editor component, which is the same as for
 * a field-based one.
 * @typedef {EditorComponentInsertContext} InlineEditorComponentInsertContext
 */

/**
 * Context passed to the `onEdit` function of an inline editor component.
 * @typedef {object} InlineEditorComponentEditContext
 * @property {Record<string, any>} data Current data of the component.
 */

/**
 * Pattern-based inline editor component options, compatible with Decap CMS. Unlike the
 * {@link EditorComponentDefinition}, the component has no fields to edit: its data comes from the
 * Markdown it matches within a paragraph, and the editor shows its preview right within the text.
 * The data can be changed with the `onInsert` and `onEdit` functions, e.g. to pick a page to link
 * to in a custom dialog. Such a component is available in a RichText or Markdown field with the
 * default `markdown` format, but not with the `html` format.
 * @typedef {object} InlineEditorComponentDefinition
 * @property {string} id Unique identifier for the component.
 * @property {string} [label] Label of the component to be displayed in the editor UI. Default: the
 * `id` value.
 * @property {string} [icon] Name of a [Material Symbols
 * icon](https://fontsource.org/fonts/material-symbols-outlined/glyphs) to be displayed in the
 * editor UI.
 * @property {'inline'} type Component type, which must be `inline`.
 * @property {RegExp} pattern Regular expression to find the component within a paragraph, e.g.
 * `/\[\[(?<page>[^\]]+)\]\]/` for a wikilink. A leading `^` is ignored, and so are the `g` and
 * `y` flags. Use a non-greedy quantifier, like `.+?`, or a specific character class, so the match
 * doesn’t run on to the next instance on the same line.
 * @property {string} [trigger] Literal text every instance starts with, e.g. `[[` or `@`. If
 * given, the editor finds the instances by looking for this text, and only matches the `pattern`
 * where it’s found, instead of running the pattern across the paragraph. Unlike the `trigger`
 * option of a {@link EditorComponentDefinition}, it doesn’t choose the toolbar UI: the component
 * is always placed under the Insert menu.
 * @property {(match: RegExpMatchArray) => Record<string, any>} [fromInline] Function to convert
 * the matching result to the component data. This can be omitted if the `pattern` regex contains
 * named capturing groups, which are then used as the data.
 * @property {(data: Record<string, any>) => string} toInline Function to convert the component
 * data to Markdown content. It’s called with an empty object for a component inserted without
 * `onInsert`, so it must handle missing values.
 * @property {(data: Record<string, any>, getAsset: GetAsset) => string | HTMLElement |
 * ReactElement} [toPreview] Function to convert the component data to its preview, which is shown
 * both within the text in the rich text editor and in the preview pane. A string is
 * parsed as inline Markdown/HTML and sanitized in the editor; the preview pane handles the value
 * like the one of an {@link EditorComponentDefinition}. Without this function, the editor shows the
 * output of `toInline` as plain text.
 * @property {(context: InlineEditorComponentInsertContext) => Promise<Record<string, any> | null |
 * undefined> | Record<string, any> | null | undefined} [onInsert] Function called when the
 * component is inserted from the toolbar in the rich text mode, returning the data of the new
 * component. The component replaces the selected text. Return `null` or `undefined` to cancel the
 * insertion, which leaves the selected text as is. Without this function, the component is
 * inserted with empty data. In the plain text mode, the output of `toInline` for empty data is
 * inserted instead.
 * @property {(context: InlineEditorComponentEditContext) => Promise<Record<string, any> | null |
 * undefined> | Record<string, any> | null | undefined} [onEdit] Function called when the component
 * is clicked in the rich text editor, or activated with the Enter or Space key, returning the new
 * data of the component. Return `null` or `undefined` to leave the component unchanged. Without
 * this function, the component can’t be edited in the rich text mode, only removed.
 * @see https://decapcms.org/docs/custom-widgets/#registereditorcomponent
 * @see https://sveltiacms.app/docs/api/editor-components
 */

/**
 * Custom rich text editor component options passed to `CMS.registerEditorComponent()`: either a
 * field-based component, one written as a tag with the `tag` option, or as a JSX element with the
 * `jsx` option, or a pattern-based inline component with the `type` option set to `inline`.
 * @typedef {EditorComponentDefinition | TagEditorComponentDefinition |
 * JsxEditorComponentDefinition | InlineEditorComponentDefinition}
 * CustomEditorComponentDefinition
 */

/**
 * Options for the `CMS.renderRichText()` API.
 * @typedef {object} RenderRichTextOptions
 * @property {Partial<RichTextFieldOptions>} [fieldConfig] RichText field options other than
 * `widget` to be applied to the preview, such as `editor_components` and `sanitize_preview`.
 * Options not given here fall back to the `field_defaults.richtext` option, except for
 * `sanitize_preview`: the output is sanitized unless it’s explicitly set to `false` here. It’s
 * always sanitized for an entry opened with values given in the URL.
 * @see https://sveltiacms.app/docs/api/editor-components
 */

/**
 * Supported event type. The `preSave` and `postSave` events are fired when an entry is saved. The
 * `prePublish` and `postPublish` events are fired when an Editorial Workflow entry is published,
 * while the `preUnpublish` and `postUnpublish` events are fired when an Editorial Workflow entry
 * marked for deletion is published, which deletes the entry.
 * @typedef {'prePublish' | 'postPublish' | 'preUnpublish' | 'postUnpublish' | 'preSave' |
 * 'postSave'} AppEventType
 * @see https://decapcms.org/docs/registering-events/
 * @see https://sveltiacms.app/docs/api/events
 */

/**
 * Author information for an event.
 * @typedef {object} AppEventAuthor
 * @property {string} login Author login name. An empty string if unavailable.
 * @property {string} name Author display name. An empty string if unavailable.
 */

/**
 * Event entry media file data.
 * @typedef {object} ApiEntryMedia
 * @property {string} id Media file ID, which is the Git object SHA-1 hash.
 * @property {string} path Media file path relative to the project root.
 * @property {string} name Media file name.
 * @property {string | undefined} url Blob URL of the media file, if it’s been retrieved.
 * @property {string | undefined} displayURL Same as `url`.
 * @property {number} size Media file size in bytes.
 * @property {File | undefined} file Media file object, if the file has not been saved yet.
 */

/**
 * Entry data passed to event handlers, preview templates and custom field types, which is wrapped
 * in an Immutable Map, along with the nested objects and arrays.
 * @typedef {object} ApiEntry
 * @property {Record<string, any>} data Entry content. For event handlers and `getCollection`, it’s
 * the default locale’s content; for preview templates and custom field types, it’s the content of
 * the locale being previewed or edited.
 * @property {Record<string, { data: Record<string, any> }>} i18n Content of the other locales,
 * keyed by locale code, e.g. `entry.getIn(['i18n', 'fr', 'data', 'title'])`.
 * @property {string} slug Entry slug. An empty string for a new entry in a preview.
 * @property {string} path Entry file path. An empty string for a new entry in a preview.
 * @property {boolean} newRecord Whether the entry is newly created. Always `false` outside event
 * handlers.
 * @property {string} collection Name of the collection.
 * @property {ApiEntryMedia[]} mediaFiles Media files associated with the entry. For event
 * handlers, the files used in the entry’s File/Image fields that are stored in a collection-level
 * or field-level media folder, excluding those in the global media folder; elsewhere, all the
 * files in the collection’s media folder.
 * @property {{ path: string }} meta Entry meta data.
 * @property {null} isModification Unknown. Always `null`.
 * @property {null} label Unknown. Always `null`.
 * @property {boolean} partial Unknown. Always `false`.
 * @property {string} author Unknown. Always an empty string.
 * @property {string} raw Unknown. Always an empty string.
 * @property {string} status Unknown. Always an empty string.
 * @property {string} updatedOn Unknown. Always an empty string.
 */

/**
 * Event listener properties.
 * @typedef {object} AppEventListener
 * @property {AppEventType} name Event type.
 * @property {(args: { author: AppEventAuthor, entry: MapOf<ApiEntry> }) => void | MapOf<ApiEntry> |
 * MapOf<Record<string, any>> | Promise<void | MapOf<ApiEntry> | MapOf<Record<string, any>>>}
 * handler Event handler. Handlers are called one after another, each receiving the changes made by
 * the previous one. For the `preSave` and `prePublish` events, the handler can return a modified
 * entry Map, or a modified `data` Map like `entry.get('data').set('title', 'New Title')`, to change
 * the content before it’s saved or published; only `data` and `i18n.*.data` are applied. For other
 * events, the return value is ignored.
 * @see https://decapcms.org/docs/registering-events/
 * @see https://sveltiacms.app/docs/api/events
 */

/**
 * Arguments passed to a validator registered with `CMS.registerValidator()`. The values are plain
 * copies, which the validator can change freely.
 * @typedef {object} CustomValidatorArgs
 * @property {RawEntryContent} data Content of the entry in the locale, without the fields hidden by
 * a `condition`.
 * @property {LocaleCode} locale Locale of the content being validated, as given to custom field
 * controls.
 * @property {LocaleCode} defaultLocale Default locale.
 * @property {Record<LocaleCode, { data: RawEntryContent }>} i18n Content of the other enabled
 * locales.
 * @property {string} slug Slug of the saved entry, or an empty string for a new one.
 * @property {boolean} isNew Whether the entry is new.
 * @property {string} collection Collection name.
 * @property {string | undefined} file File name, or `undefined` for an entry collection.
 * @property {AbortSignal} signal Aborted once the result is no longer needed, e.g. because the
 * entry has been edited.
 */

/**
 * Result of a validator registered with `CMS.registerValidator()`. The entry is valid if the result
 * is `undefined`, `null`, `true` or an empty object. An object maps dotted field key paths to error
 * messages, where the key path `''` means the whole entry. A string is an error message about the
 * whole entry, and `false` is one with a generic message.
 * @typedef {undefined | null | boolean | string |
 * Record<FieldKeyPath, string | string[]>} CustomValidatorResult
 */

/**
 * Validator registered with `CMS.registerValidator()`.
 * @typedef {object} CustomValidator
 * @property {string} [collection] Name of the collection whose entries are validated, or
 * `_singletons` for the singleton collection. Default: all collections.
 * @property {string} [file] Name of the file to be validated in the file/singleton collection given
 * with the `collection` option. Default: all files in the collection.
 * @property {(args: CustomValidatorArgs) => CustomValidatorResult |
 * Promise<CustomValidatorResult>} validate Function that validates an entry, called once for each
 * enabled locale when the entry is saved. An error thrown, or a rejected promise, is an error about
 * the whole entry with the error message.
 * @see https://sveltiacms.app/docs/api/validators
 */

/**
 * Entry given to a default value provider by `getEntries()`, as a plain copy.
 * @typedef {object} CustomDefaultValueProviderEntry
 * @property {string} slug Entry slug, or the file name in a file/singleton collection.
 * @property {RawEntryContent} data Content in the default locale.
 * @property {Record<LocaleCode, { data: RawEntryContent }>} i18n Content of the other locales.
 */

/**
 * Arguments passed to a default value provider registered with
 * `CMS.registerDefaultValueProvider()`.
 * @typedef {object} CustomDefaultValueProviderArgs
 * @property {LocaleCode} locale Locale the values are for.
 * @property {LocaleCode} defaultLocale Default locale.
 * @property {string} collection Collection name.
 * @property {string | undefined} file File name, or `undefined` for an entry collection.
 * @property {{ login: string, name: string, email: string }} user Signed-in user. A property is an
 * empty string if unknown.
 * @property {(collectionName: string) => Promise<CustomDefaultValueProviderEntry[]>} getEntries
 * Function that resolves to the entries of a collection. It rejects if the collection doesn’t
 * exist.
 * @property {AbortSignal} signal Aborted once the result is no longer needed, e.g. because the user
 * has left the editor.
 */

/**
 * Result of a default value provider: an object mapping dotted field key paths to values, or
 * `undefined` or `null` for none. `undefined` values are ignored.
 * @typedef {undefined | null | Record<FieldKeyPath, any>} CustomDefaultValueProviderResult
 */

/**
 * Default value provider registered with `CMS.registerDefaultValueProvider()`.
 * @typedef {object} CustomDefaultValueProvider
 * @property {string} [collection] Name of the collection whose new entries get the values, or
 * `_singletons` for the singleton collection. Default: all collections.
 * @property {string} [file] Name of the file in the file/singleton collection given with the
 * `collection` option. Default: all files in the collection.
 * @property {(args: CustomDefaultValueProviderArgs) => CustomDefaultValueProviderResult |
 * Promise<CustomDefaultValueProviderResult>} getValues Function that returns the values, called for
 * each locale when a new entry is created. An error thrown, or a rejected promise, is logged, and
 * the provider is skipped.
 * @see https://sveltiacms.app/docs/api/default-values
 */

/**
 * Asset data returned by the API.
 * @typedef {object} ApiAsset
 * @property {string} url Asset URL. It’s initially the public path unless the asset’s blob URL is
 * available, and replaced with the blob URL once the file has been retrieved.
 * @property {string} path Public path of the asset, e.g. `/images/photo.jpg`.
 * @property {any} field Unknown. Always `undefined`.
 * @property {File | undefined} fileObj Asset file object, if the file has not been saved yet.
 * @property {() => string} toString Function that returns `url`.
 * @property {() => Promise<string>} toBase64 Function that resolves to the Base64-encoded content
 * of the asset. It rejects with an error if the file cannot be retrieved.
 */

/**
 * Function that returns the asset item for a given path: an asset in the repository, a file added
 * to the entry draft but not saved yet, which a field value refers to with its blob URL, or a file
 * on an external location, which a field value refers to with its URL. It returns `undefined` if
 * the asset is not found. The `field` argument of Netlify/Decap CMS, the configuration of the field
 * the path comes from, is accepted but not used; the asset is looked up in the media folders that
 * apply to the entry.
 * @typedef {(path: string, field?: any) => ApiAsset | undefined} GetAsset
 */

/**
 * Widget preview data returned by `widgetsFor`.
 * @typedef {object} WidgetsForData
 * @property {unknown} data Raw values for the list item or object, as an Immutable collection or a
 * primitive value.
 * @property {MapOf<Record<string, ReactElement>>} widgets Immutable Map of field preview elements
 * keyed by subfield name. Empty for a list item that is a primitive value.
 */

/**
 * Return value of the `widgetsFor` callback.
 * @typedef {Array<MapOf<WidgetsForData>> | MapOf<WidgetsForData> | string | number | boolean | null
 * | undefined} WidgetsForResult
 */

/**
 * Shared component props for {@link CustomPreviewTemplate} and {@link CustomFieldPreview}.
 * @typedef {object} CustomPreviewBaseProps
 * @property {MapOf<ApiEntry>} entry Entry data for the preview, wrapped in an Immutable Map. Read
 * the entry content from `entry.getIn(['data', 'fieldName'])`.
 * @property {GetAsset} getAsset Function that returns the asset item for a given path. Returns
 * `undefined` if the asset is not found.
 * @property {MapOf<Record<string, any>>} fieldsMetaData Immutable Map of metadata from all fields
 * in the entry, keyed by field name. The metadata of a field in an Object or List field is nested
 * under the parent field’s name, merging all the List items, and the single subfield of a List
 * field is keyed by its own name, e.g. `fieldsMetaData.getIn(['details', 'author'])`. For a
 * Relation field, it contains the referenced entry content in the
 * `{ [collectionName]: { [value]: content } }` structure, where `content` is a nested Immutable
 * Map, e.g. `content.getIn(['address', 'city'])`. The metadata of a nested field is also available
 * under its flattened key path without a trailing List item index, e.g. `details.author`,
 * `books.0.author` or `tags` for the single subfield of a List field, but this is deprecated.
 * @property {LocaleCode | undefined} locale Locale code of the content being previewed, e.g.
 * `en`. It’s `undefined` if i18n isn’t configured.
 * @see https://decapcms.org/docs/customization/#accessing-metadata
 */

/**
 * Base props for custom preview template React components.
 * @typedef {object} CustomPreviewTemplateBaseProps
 * @property {Record<string, any>} data Content of the entry in the locale being previewed, as a
 * plain nested object, e.g. `data.title` or `data.authors`. It’s an empty object if there is no
 * content. It’s the plain equivalent of `entry.get('data').toJS()`.
 * @property {(keyPath: FieldKeyPath) => ReactElement | null} renderField Function that returns the
 * built-in preview of the field at the key path, e.g. `body` or `authors.0.description`, or `null`
 * if the key path doesn’t point to a configured field. Same as `widgetFor`.
 * @property {(keyPath: FieldKeyPath) => Record<string, any> | Record<string, any>[] | undefined}
 * getReference Function that returns the content of the entry a Relation field refers to, as a
 * plain nested object, e.g. `getReference('author')` or `getReference('books.0.author')`. It
 * returns `undefined` if there is no value or no matching entry. For a field with the `multiple`
 * option, it returns an array of objects in the order of the values, leaving out the values with no
 * matching entry, or an empty array if there is no value; a single value can be read with an index,
 * e.g. `authors.0`. It returns `undefined` if the key path doesn’t point to a Relation field.
 * @property {(keyPath: FieldKeyPath) => ReactElement | null} widgetFor Function that returns a
 * React element mounting a Svelte field preview for the given field key path, or `null` if the key
 * path doesn’t point to a configured field. `renderField` is the same function under a simpler
 * name.
 * @property {(keyPath: FieldKeyPath) => WidgetsForResult} widgetsFor Function that returns widget
 * data for the given field key path, which can point to a nested field, e.g. `about.links` or
 * `sections.0.items`. For a List field, it returns an array of Immutable Maps; for an Object field,
 * a single Immutable Map; and for other fields, the raw value. Each Map has `data` (raw values) and
 * `widgets` (React preview elements) entries. If there’s no value at the key path, it returns
 * `undefined`. Reading the plain `data` object, along with `renderField`, is a simpler
 * alternative.
 * @property {(collectionName: string, slug?: string) => Promise<(MapOf<ApiEntry>[] |
 * MapOf<ApiEntry>)>} getCollection Async function that returns entries from a specified collection.
 * Each entry is an Immutable Map with a `data` property containing the default locale’s content.
 * When `slug` is provided, it returns the matching entry, or an entry with empty `data` and `slug`
 * if there is no match; otherwise it returns the full list of entries. It rejects with an error if
 * the collection is not found.
 * @property {Document} document The preview iframe’s Document object, allowing access to the
 * preview DOM. React components should use this instead of the global `document`.
 * @property {Window} window The preview iframe’s Window object, allowing access to the preview
 * window context. React components should use this instead of the global `window`.
 * @property {(keyPath: FieldKeyPath, value: any) => void} setValue Function that changes the value
 * of a field of the entry in the locale being previewed, e.g. `setValue('body', '...')` or
 * `setValue('items.0.title', 'New')`. The key path is the same as the one `widgetFor` takes. The
 * value can be an Immutable collection. Nothing is changed, and a warning is logged, if the field
 * doesn’t exist, the list item doesn’t exist, or the user can’t change the value in the Edit Pane,
 * e.g. because it’s read-only. When a whole List or Object is written, its content isn’t checked
 * against the subfields’ options such as `readonly`, so existing values like a UUID have to be
 * carried over, and a new item needs its own. Items can’t be added, removed or moved this way in a
 * List holding both translatable values and values duplicated or synced between locales.
 * @see https://decapcms.org/docs/customization/#registerpreviewtemplate
 * @see https://sveltiacms.app/docs/api/preview-templates
 */

/**
 * Props for custom preview template React components.
 * @typedef {CustomPreviewBaseProps & CustomPreviewTemplateBaseProps} CustomPreviewTemplateProps
 */

/**
 * Custom preview template React component: a function or class component, or a component wrapped
 * with `memo()` or `forwardRef()`.
 * Hooks such as `useState` work when taken from the React instance bundled with the CMS, which is
 * available as `CMS.React` or the `React` export of the npm package, not from another copy of
 * React.
 * @typedef {ComponentType<CustomPreviewTemplateProps>} CustomPreviewTemplate
 */

/**
 * Props for custom entry summary React components.
 * @typedef {object} CustomEntrySummaryProps
 * @property {Record<string, any>} data Content of the entry as a plain nested object, e.g.
 * `data.title` or `data.authors`, in the default locale, or another locale if the entry has no
 * content in the default one. It’s an empty object if there is no content.
 * @property {string} summary Text summary of the entry, formatted with the collection’s `summary`
 * option if defined, as shown in the entry list without a custom summary.
 * @property {string} collection Collection name.
 * @property {string} slug Entry slug.
 * @property {LocaleCode | undefined} locale Locale code of the content, e.g. `en`. It’s
 * `undefined` if i18n isn’t configured.
 * @property {'list' | 'grid' | 'table'} viewType View type of the entry list.
 * @property {GetAsset} getAsset Function that returns the asset item for a given path. Returns
 * `undefined` if the asset is not found, the path is empty, or the row hasn’t been shown yet; the
 * component is rendered again once it has been, and once the asset’s blob URL is available.
 */

/**
 * Custom entry summary React component, which replaces the text of an entry in the entry list: a
 * function or class component, or a component wrapped with `memo()` or `forwardRef()`.
 * Hooks such as `useState` work when taken from the React instance bundled with the CMS, which is
 * available as `CMS.React` or the `React` export of the npm package, not from another copy of
 * React.
 * @typedef {ComponentType<CustomEntrySummaryProps>} CustomEntrySummary
 * @see https://sveltiacms.app/docs/api/entry-summaries
 */

/**
 * Options for `CMS.registerEntrySummary()`.
 * @typedef {object} CustomEntrySummaryOptions
 * @property {string} collection Name of the entry collection whose entries are shown with the
 * component.
 * @property {CustomEntrySummary} component React component.
 * @see https://sveltiacms.app/docs/api/entry-summaries
 */

/**
 * Options for the `addFile` prop of a custom field control.
 * @typedef {object} CustomFieldAddFileOptions
 * @property {string} [name] File name, including the extension. Required when a `Blob` is given
 * instead of a `File`; otherwise it overrides the file’s own name. The name is sanitized and, if
 * another asset in the target folder already has it, made unique when the entry is saved, unless
 * `replace` is enabled.
 * @property {boolean} [replace] Whether the file replaces an existing asset with the same name in
 * the target folder, instead of being saved with a unique name next to it. This suits a file a
 * control regenerates under a fixed name, such as a thumbnail, so that each change doesn’t leave
 * the previous version behind. The file is saved under its own name, without applying the
 * `filename_template` option. If no asset has the name, the file is created as usual. Default:
 * `false`.
 */

/**
 * Options for the `pickFile` prop of a custom field control.
 * @typedef {object} CustomFieldPickFileOptions
 * @property {'image' | 'video' | 'file'} [kind] Kind of asset to pick. `image` limits the dialog
 * to images and `video` to videos, the way a built-in Image or Video field does. If omitted, the
 * dialog is limited to images or videos when `accept` only lists those types, and offers any file
 * otherwise.
 * @property {string} [accept] Comma-separated list of accepted file types, such as `image/*` or
 * `.pdf,.docx`, applied to files uploaded through the dialog. Same as the `accept` option of a
 * built-in File/Image field.
 * @property {boolean} [multiple] Whether to let the user pick several files at once. Default:
 * `false`.
 * @property {boolean} [allowURL] Whether to let the user enter a URL instead of picking a file.
 * Same as the `choose_url` option of a built-in File/Image field. Default: `true`.
 */

/**
 * A file picked with the `pickFile` prop of a custom field control.
 * @typedef {object} CustomFieldPickedFile
 * @property {string} value Value to be stored in the field, exactly what a built-in File/Image
 * field would store for the same pick: the public path of an existing asset, a temporary blob URL
 * for a file to be uploaded along with the entry, which is replaced with the public path of the
 * file when the entry is saved, or an external URL entered by the user or given by a stock photo
 * service.
 * @property {Blob | undefined} file Contents of the file, for a control that needs the bytes, such
 * as one deriving a thumbnail. It’s `undefined` for an external URL.
 * @property {string | undefined} credit Attribution HTML for a stock photo, including the
 * photographer and service links, if the pick comes from a stock photo service, or is an existing
 * asset whose metadata has a credit.
 */

/**
 * Props for custom field control React components.
 * @typedef {object} CustomFieldControlProps
 * @property {any} value Current field value. The widget should display this value and call
 * `onChange` when the user modifies it.
 * @property {MapOf<CustomField>} field Immutable Map of current field configuration from the CMS
 * config, containing all field properties including `name`, `label`, `widget`, and custom
 * properties. Use `field.get('name')` or similar methods to access individual properties.
 * @property {string} forID HTML `id` attribute that should be used for the main input element to
 * enable proper label association and accessibility.
 * @property {string} classNameWrapper CSS class name that can be applied to the input element for
 * consistent styling with built-in widgets.
 * @property {MapOf<ApiEntry> | undefined} entry Data of the entry being edited, wrapped in an
 * Immutable Map. Read the entry content from `entry.getIn(['data', 'fieldName'])`. This is useful
 * for a control that shows values derived from other fields in the same entry, such as dynamically
 * generated select options. The prop is updated whenever any field in the entry is updated. It’s
 * `undefined` if the control is rendered outside an entry draft.
 * @property {GetAsset | undefined} getAsset Function that returns
 * the asset item for a given path, e.g. a file path stored in the value, or `undefined` if not
 * found. Use its `url` property to display the file in the control. It’s the same as the `getAsset`
 * prop of a preview. It’s `undefined` if the control is rendered outside an entry draft.
 * @property {LocaleCode | undefined} locale Locale code of the content being edited, e.g. `en`.
 * It’s `undefined` if i18n isn’t configured.
 * @property {(value: any) => void} onChange Callback function that must be called with the new
 * value whenever the user changes the field. This updates the entry draft.
 * @property {(file: File | Blob, options?: CustomFieldAddFileOptions) => Promise<string>} addFile
 * Function to add a file to the entry draft, so that the file is committed along with the entry
 * when the entry is saved, in the same way as a file picked in a built-in File/Image field. It
 * resolves to a temporary blob URL, which should be stored in the field value with `onChange`,
 * either as the value itself or anywhere within an object or array value. When the entry is saved,
 * the blob URL is replaced with the public path of the uploaded file. The file goes to the field’s
 * own `media_folder` if the option is defined, otherwise to the collection’s or the global one, and
 * the field’s or the global `media_library` options, such as `max_file_size` and `transformations`,
 * are applied. It rejects with an error if the file cannot be used. Files that are added but no
 * longer referenced in the value when the entry is saved are discarded.
 * @property {(options?: CustomFieldPickFileOptions) => Promise<CustomFieldPickedFile |
 * CustomFieldPickedFile[] | null>} pickFile Function to open the same Select Assets dialog as a
 * built-in File/Image field, so that the user can pick an existing asset, upload a new file, enter
 * a URL or choose a stock photo. It resolves to the picked file, or to an array of files when the
 * `multiple` option is enabled, once the dialog is closed with the Insert button, and to `null`
 * when the dialog is dismissed or none of the picked files can be used. The `value` of a picked
 * file is what should be stored in the field value with `onChange`, either as the value itself or
 * anywhere within an object or array value. The dialog lists the asset folders a File/Image field
 * in the same place would offer, and files uploaded through it are handled exactly like files given
 * to `addFile`, including the `media_library` options. Files that are oversized or cannot be
 * decoded are reported to the user in a dialog. It rejects with an error if the contents of a
 * picked asset cannot be retrieved.
 * @property {(instance: any) => void} [ref] Ref callback the CMS reads an `isValid` method from. A
 * function component can expose the method by passing this prop to the `useImperativeHandle` hook.
 * A class component, or one wrapped with `forwardRef()`, receives the ref the usual way instead.
 * @see https://decapcms.org/docs/custom-widgets/#registerwidget
 * @see https://sveltiacms.app/docs/api/field-types
 */

/**
 * Custom field control React component: a function or class component, or a component wrapped
 * with `memo()` or `forwardRef()`.
 * Hooks such as `useState` work when taken from the React instance bundled with the CMS, which is
 * available as `CMS.React` or the `React` export of the npm package, not from another copy of
 * React.
 *
 * The control may optionally implement an `isValid` method for custom validation: as an instance
 * method of a class component, or, in a function component, on the handle it exposes with the
 * `useImperativeHandle` hook, given the `ref` prop or the ref of `forwardRef()`. It’s called with
 * the field value and the field configuration as an Immutable Map, and should return:
 * - `true` when valid.
 * - `false` or `{ error: { message: "text" } }` when invalid.
 * - A Promise that resolves to any of the above formats.
 *
 * A thrown error also makes the field invalid, with the error message shown to the user.
 * @typedef {ComponentType<CustomFieldControlProps>} CustomFieldControl
 * @see https://decapcms.org/docs/custom-widgets/#advanced-field-validation
 * @see https://sveltiacms.app/docs/api/field-types#custom-validation
 */

/**
 * Base props for custom field preview React components.
 * @typedef {object} CustomFieldPreviewBaseProps
 * @property {any} value Current field value to display in the preview.
 * @property {MapOf<CustomField>} field Immutable Map of current field configuration. Use
 * `field.get('name')` to access properties.
 * @property {MapOf<any>} metadata Immutable Map of any available metadata for the current field,
 * extracted from `fieldsMetaData` with the names of the field and its parent fields, e.g.
 * `['details', 'author']` for a field nested in an Object field, `['authors', 'name']` for one in
 * a List item, or `['tags', 'tag']` for the subfield `tag` of a List field with a single `field`.
 * For relation fields, contains referenced entry data. It’s an empty Map if there is no metadata.
 * @property {(value: any) => void} [onChange] Callback function that changes the field value, like
 * the `onChange` prop of a control. The value can be an Immutable collection. Nothing is changed,
 * and a warning is logged, if the user can’t change the value in the Edit Pane. When a whole List
 * or Object is written, its content isn’t checked against the subfields’ options such as
 * `readonly`, so existing values like a UUID have to be carried over, and a new item needs its own.
 * It’s not given to a summary component, which is read-only.
 * @see https://decapcms.org/docs/custom-widgets/#registerwidget
 * @see https://sveltiacms.app/docs/api/field-types
 */

/**
 * Props for custom field preview React components.
 * @typedef {CustomPreviewBaseProps & CustomFieldPreviewBaseProps} CustomFieldPreviewProps
 */

/**
 * Custom field preview React component: a function or class component, or a component wrapped with
 * `memo()` or `forwardRef()`.
 * Hooks such as `useState` work when taken from the React instance bundled with the CMS, which is
 * available as `CMS.React` or the `React` export of the npm package, not from another copy of
 * React.
 * @typedef {ComponentType<CustomFieldPreviewProps>} CustomFieldPreview
 */

/**
 * Custom field summary React component, which draws the summary of a collapsed List field item
 * when the List field has a single subfield of the custom field type, given with the `field`
 * option. It takes the place of the text made from the `summary` option, but not of the thumbnail
 * made from the `thumbnail` option, which is still shown beside it. The text is still used where
 * plain text is needed, such as the label of a dragged item. It receives the same props as a
 * {@link CustomFieldPreview}, with `value` being the value of the item.
 * Hooks such as `useState` work when taken from the React instance bundled with the CMS, which is
 * available as `CMS.React` or the `React` export of the npm package, not from another copy of
 * React.
 * @typedef {ComponentType<CustomFieldPreviewProps>} CustomFieldSummary
 * @see https://sveltiacms.app/docs/api/field-types
 */

/**
 * Custom field schema definition, which is a [JSON Schema](https://json-schema.org/) (draft-07)
 * object used to validate the field type’s configuration options in the CMS configuration. Other
 * keywords, such as `required`, can also be used. Options not described in the schema are always
 * allowed. An invalid schema is ignored with a warning.
 * @typedef {object} CustomFieldSchema
 * @property {Record<string, any>} properties Map of the field type’s option names to their JSON
 * Schema definitions.
 * @see https://decapcms.org/docs/custom-widgets/#registerwidget
 * @see https://sveltiacms.app/docs/api/field-types
 */

/**
 * Default value of a custom field type, used for a field that has no `default` option in the CMS
 * configuration, e.g. in a new entry or list item. It can be any value the control can store, or a
 * function that receives the field configuration as an Immutable Map and returns such a value. The
 * function can be called several times for one field, such as once for each locale, so it should
 * return the same value for the same configuration, and it can’t be async. If it throws, the error
 * is logged and the field is left empty. A field with `default: null` is left empty as well.
 * @typedef {any | ((field: MapOf<CustomField>) => any)} CustomFieldDefault
 * @see https://decapcms.org/docs/custom-widgets/#default-value
 * @see https://sveltiacms.app/docs/api/field-types
 */

/**
 * Field type definition returned by the `CMS.getFieldType()` API. A custom field type can reuse
 * these components to build a new field type on top of an existing one, such as a Select field with
 * dynamically generated options.
 * @typedef {object} FieldTypeDefinition
 * @property {CustomFieldControl | undefined} control React component for the edit pane. It’s
 * `undefined` if the field type has been registered without a valid control, or if it’s a built-in
 * field type that can’t be reused. The reusable built-in field types are Boolean, Color, DateTime,
 * Map, Number, Select, String, Text and UUID. For a built-in field
 * type, it accepts the same props as a custom field control, where `field` can be either an
 * Immutable Map or a plain object, plus the optional `locale`, `keyPath`, `required`, `readonly`
 * and `invalid` props, which default to the state of the custom field that renders it.
 * @property {CustomFieldPreview | undefined} preview React component for the preview pane. It’s
 * `undefined` if the field type has been registered without a preview. For a built-in field type,
 * it accepts the `value` and `field` props, plus the optional `locale` and `keyPath` props.
 * @property {CustomFieldSummary} [summary] React component for the summary of a collapsed List
 * field item, if the field type has been registered with one. Built-in field types don’t provide
 * a summary component.
 * @property {CustomFieldSchema} [schema] Field schema, if the field type has been registered with
 * one. Built-in field types don’t provide a schema.
 * @see https://sveltiacms.app/docs/api/field-types
 */

/**
 * Definition of a custom field type, which can be given to the `CMS.registerFieldType()` API in
 * place of the positional arguments. The same format is accepted by Netlify/Decap CMS’s
 * `CMS.registerWidget()`, except for the `summaryComponent` option.
 * @typedef {object} CustomFieldTypeDefinition
 * @property {string} name Field type name, which cannot be the name of a built-in field type.
 * @property {CustomFieldControl | string} controlComponent React component for the edit pane, or
 * the name of another custom field type whose control is reused.
 * @property {CustomFieldPreview} [previewComponent] React component for the preview pane. If
 * omitted, no preview is rendered for the field.
 * @property {CustomFieldSummary} [summaryComponent] React component for the summary of a collapsed
 * List field item, when the List field has a single subfield of this field type. If omitted, the
 * summary is the text made from the List field’s `summary` option.
 * @property {CustomFieldSchema} [schema] JSON schema to validate the field type’s options in the
 * CMS configuration.
 * @property {CustomFieldDefault} [default] Default value of a field that has no `default` option in
 * the CMS configuration. If omitted, and the control is reused from another custom field type, the
 * default value of that type is used.
 * @see https://decapcms.org/docs/custom-widgets/
 * @see https://sveltiacms.app/docs/api/field-types
 */

/**
 * Options shared by all the custom page definitions.
 * @typedef {object} CustomPageBaseDefinition
 * @property {string} id Unique identifier for the page, consisting of alphanumeric characters,
 * hyphens and underscores. The page is opened at `#/pages/{id}`.
 * @property {string} label Label of the page, displayed as the page title and the tooltip of the
 * page’s button.
 * @property {string} [icon] Name of a [Material Symbols
 * icon](https://fontsource.org/fonts/material-symbols-outlined/glyphs) to be displayed on the
 * page’s button. Default: `extension`.
 * @see https://sveltiacms.app/docs/api/custom-pages
 */

/**
 * Options of a custom page rendered with a React component. The component receives no props.
 * Hooks such as `useState` work when taken from the React instance bundled with the CMS, which is
 * available as `CMS.React` or the `React` export of the npm package, not from another copy of
 * React.
 * @typedef {object} CustomComponentPageOptions
 * @property {ComponentType} component React component rendering the page content: a function
 * or class component, or a component wrapped with `memo()` or `forwardRef()`.
 * @property {never} [url] Not available with `component`.
 * @property {never} [newTab] Not available with `component`.
 */

/**
 * Custom page rendered with a React component.
 * @typedef {CustomPageBaseDefinition & CustomComponentPageOptions} CustomComponentPageDefinition
 * @see https://sveltiacms.app/docs/api/custom-pages
 */

/**
 * Options of a custom page showing a web page.
 * @typedef {object} CustomURLPageOptions
 * @property {string} url URL of the web page. A relative URL is resolved against the current page
 * URL. Only `http` and `https` URLs are supported. To embed a page from another site, the site must
 * allow it, as many sites prevent their pages from being embedded with the `X-Frame-Options` or
 * `Content-Security-Policy` response header.
 * @property {boolean} [newTab] Whether to open the web page in a new browser tab instead of
 * embedding it in the CMS. Default: `false`.
 * @property {never} [component] Not available with `url`.
 */

/**
 * Custom page showing a web page, either embedded in an iframe or opened in a new browser tab. A
 * page embedded from the same origin as the CMS has full access to it, including the signed-in
 * user’s access token, so only embed a page you trust.
 * @typedef {CustomPageBaseDefinition & CustomURLPageOptions} CustomURLPageDefinition
 * @see https://sveltiacms.app/docs/api/custom-pages
 */

/**
 * Custom page definition for the `CMS.registerCustomPage()` API. Either `component` or `url` has to
 * be given.
 * @typedef {CustomComponentPageDefinition | CustomURLPageDefinition} CustomPageDefinition
 * @see https://sveltiacms.app/docs/api/custom-pages
 */

/**
 * Arguments of the `CMS.validateContent()` API.
 * @typedef {object} ValidateContentArgs
 * @property {CmsConfig} [config] CMS configuration. Required when `CMS.init()` hasn’t been called,
 * and not allowed once it has, as the configuration of the running CMS is used.
 * @property {string} collection Collection name.
 * @property {string} [file] File name. Required for a file collection and `_singletons`.
 * @property {LocaleCode} [locale] Locale of the content. Default: the default locale.
 * @property {Record<string, any> | any[]} data Parsed content of one locale, nested, including
 * `body` for a front matter file. It’s an array only for a file whose only field is a List field
 * with the `root` option.
 */

/**
 * An error found by the `CMS.validateContent()` API.
 * @typedef {object} ContentValidationError
 * @property {FieldKeyPath} keyPath Key path of the field, e.g. `author.name`, or an empty string
 * for an error about the whole entry.
 * @property {string} type Kind of error, named after the properties of the DOM `ValidityState`:
 * `valueMissing`, `tooShort`, `tooLong`, `rangeUnderflow`, `rangeOverflow`, `patternMismatch`,
 * `typeMismatch`, `optionMismatch` for a value or variable type name that isn’t configured,
 * `mapKeyDuplicate`, `mapKeyNumeric`, or `customError` for a message of a custom validator.
 * @property {string} message Message in English, or in the language of the running CMS.
 */

/**
 * Result of the `CMS.validateContent()` API.
 * @typedef {object} ContentValidationResult
 * @property {boolean} valid Whether there’s no error.
 * @property {ContentValidationError[]} errors Errors.
 */

export {};
