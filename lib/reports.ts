import { createHmac, timingSafeEqual } from 'node:crypto';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import r2Client, { appUrl, isImageKey } from '@/lib/r2-client';
import type { Reason } from '@/lib/report-reasons';

export interface Report {
  reason: Reason;
  note: string;
  count: number;
  reportedAt: string;
  open: boolean;
  kept: boolean;
}

const reportPath = (key: string) => `reports/${key}.json`;

export async function getReport(key: string): Promise<Report | null> {
  try {
    const { Body } = await r2Client.send(
      new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: reportPath(key) })
    );
    return Body ? JSON.parse(await Body.transformToString()) : null;
  } catch (error) {
    if ((error as Error).name === 'NoSuchKey') return null;
    throw error;
  }
}

export async function saveReport(key: string, report: Report) {
  await r2Client.send(
    new PutObjectCommand({
      Bucket: process.env.R2_BUCKET_NAME!,
      Key: reportPath(key),
      Body: JSON.stringify(report),
      ContentType: 'application/json',
    })
  );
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
