import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  CopyObjectCommand,
  DeleteObjectCommand,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

const r2Client = new S3Client({
  region: 'auto',
  endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID!,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
  },
});

const PREFIXES = { live: '', held: 'held/', removed: 'temp/' };

export type ImageState = keyof typeof PREFIXES;

export const isImageState = (state: unknown): state is ImageState =>
  typeof state === 'string' && Object.hasOwn(PREFIXES, state);

export const isImageKey = (key: string) => /^[\w-][\w.-]*$/.test(key);

export const imagePath = (key: string, state: ImageState) => PREFIXES[state] + key;

export const appUrl = () => process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000';

export interface PresignedUpload {
  uploadUrl: string;
  key: string;
  publicUrl: string;
}

export async function generatePresignedUpload(
  key: string,
  contentType: string,
  size: number
): Promise<PresignedUpload> {
  const command = new PutObjectCommand({
    Bucket: process.env.R2_BUCKET_NAME!,
    Key: key,
    ContentType: contentType,
    ContentLength: size,
    CacheControl: 'public, max-age=31536000, immutable',
  });

  const uploadUrl = await getSignedUrl(r2Client, command, {
    expiresIn: 60,
    signableHeaders: new Set(['host', 'content-type', 'content-length']),
  });

  return {
    uploadUrl,
    key,
    publicUrl: `${appUrl()}/${key}`,
  };
}

export async function getFromR2(key: string) {
  const response = await r2Client.send(
    new GetObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME!,
      Key: key,
    })
  );

  if (!response.Body) {
    throw new Error('Image not found');
  }

  return { body: response.Body.transformToWebStream(), size: response.ContentLength };
}

async function exists(path: string) {
  try {
    await r2Client.send(new HeadObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: path }));
    return true;
  } catch (error) {
    if ((error as Error).name === 'NotFound') return false;
    throw error;
  }
}

export async function findImage(key: string): Promise<ImageState | null> {
  const states = Object.keys(PREFIXES) as ImageState[];
  const found = await Promise.all(states.map((state) => exists(imagePath(key, state))));
  return states[found.indexOf(true)] ?? null;
}

export async function moveImage(key: string, from: ImageState, to: ImageState) {
  if (from === to) return;

  const Bucket = process.env.R2_BUCKET_NAME!;
  await r2Client.send(
    new CopyObjectCommand({
      Bucket,
      Key: imagePath(key, to),
      CopySource: `${Bucket}/${imagePath(key, from)}`,
    })
  );
  await r2Client.send(new DeleteObjectCommand({ Bucket, Key: imagePath(key, from) }));
}

export default r2Client;
