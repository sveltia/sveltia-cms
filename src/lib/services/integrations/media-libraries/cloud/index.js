import azureBlobStorage from './azure-blob-storage';
import cloudinary from './cloudinary';
import imagekit from './imagekit';
import awsS3 from './s3/aws-s3';
import backblazeB2 from './s3/backblaze-b2';
import bunnyStorage from './s3/bunny-storage';
import cloudflareR2 from './s3/cloudflare-r2';
import digitaloceanSpaces from './s3/digitalocean-spaces';
import neonObjectStorage from './s3/neon-object-storage';
import scaleway from './s3/scaleway';
import supabase from './s3/supabase';
import uploadcare from './uploadcare';

/**
 * @import { MediaLibraryService } from '$lib/types/private';
 * @import { CloudMediaLibraryName } from '$lib/types/public';
 */

/**
 * List of all the supported cloud storage services.
 * @type {Record<string, MediaLibraryService>}
 */
export const allCloudStorageServices = {
  aws_s3: awsS3,
  azure_blob_storage: azureBlobStorage,
  backblaze_b2: backblazeB2, // S3-compatible
  bunny_storage: bunnyStorage, // S3-compatible
  cloudflare_r2: cloudflareR2, // S3-compatible
  cloudinary,
  digitalocean_spaces: digitaloceanSpaces, // S3-compatible
  imagekit,
  neon_object_storage: neonObjectStorage, // S3-compatible
  scaleway_object_storage: scaleway, // S3-compatible
  supabase_storage: supabase, // S3-compatible
  uploadcare,
};

/**
 * List of all supported cloud media library names.
 * @type {CloudMediaLibraryName[]}
 */
export const CLOUD_MEDIA_LIBRARY_NAMES = /** @type {any} */ (Object.keys(allCloudStorageServices));
