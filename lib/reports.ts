import { createHmac, timingSafeEqual } from 'node:crypto';
import { setTimeout } from 'node:timers/promises';
import { GetObjectCommand, PutObjectCommand, type S3ServiceException } from '@aws-sdk/client-s3';
import r2Client, { appUrl, isImageKey } from '@/lib/r2-client';
import type { Reason } from '@/lib/report-reasons';

export interface Report {
  reason: Reason;
  note: string;
  count: number;
  reportedAt: string;
  open: boolean;
  kept: boolean;
  keptBefore: boolean;
  emailed: boolean;
  emailStartedAt: number;
}

const MAX_WRITE_ATTEMPTS = 10;

const reportPath = (key: string) => `reports/${key}.json`;

async function readReport(key: string): Promise<{ report: Report | null; etag?: string }> {
  try {
    const { Body, ETag } = await r2Client.send(
      new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: reportPath(key) })
    );
    const raw = Body ? await Body.transformToString() : '';
    return { report: raw ? JSON.parse(raw) : null, etag: ETag };
  } catch (error) {
    if ((error as Error).name === 'NoSuchKey') return { report: null };
    throw error;
  }
}

export const getReport = async (key: string) => (await readReport(key)).report;

const isWriteConflict = (error: unknown) =>
  [409, 412, 429].includes((error as S3ServiceException).$metadata?.httpStatusCode ?? 0);

export async function updateReport(key: string, change: (current: Report | null) => Report | null) {
  for (let attempt = 1; ; attempt++) {
    const { report, etag } = await readReport(key);
    const next = change(report);
    if (!next) return null;

    try {
      await r2Client.send(
        new PutObjectCommand({
          Bucket: process.env.R2_BUCKET_NAME!,
          Key: reportPath(key),
          Body: JSON.stringify(next),
          ContentType: 'application/json',
          ...(etag ? { IfMatch: etag } : { IfNoneMatch: '*' }),
        })
      );
      return next;
    } catch (error) {
      if (attempt === MAX_WRITE_ATTEMPTS || !isWriteConflict(error)) throw error;
      await setTimeout(Math.random() * 100 * attempt);
    }
  }
}

export function parseImageLink(link: string): string | null {
  const withScheme = /^https?:\/\//i.test(link) ? link : `https://${link}`;
  if (!URL.canParse(withScheme)) return null;

  const { host, pathname } = new URL(withScheme);
  const withoutWww = (name: string) => name.replace(/^www\./, '');
  if (withoutWww(host) !== withoutWww(new URL(appUrl()).host)) return null;

  const key = pathname.slice(1).replace(/\/$/, '');
  return isImageKey(key) ? key : null;
}

export function reviewToken(key: string) {
  const secret = process.env.REPORT_SECRET;
  if (!secret) throw new Error('REPORT_SECRET is not set');
  return createHmac('sha256', secret).update(key).digest('base64url');
}

export function isReviewToken(key: string, token: unknown) {
  if (typeof token !== 'string') return false;
  const expected = Buffer.from(reviewToken(key));
  const actual = Buffer.from(token);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export const formatReportTime = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Asia/Kolkata',
  }).format(new Date(iso));
