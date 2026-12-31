import { NextResponse } from 'next/server';
import { detectImageType, HEAD_SIZE } from '@/lib/image-types';
import { getFromR2 } from '@/lib/r2-client';

async function readHead(reader: ReadableStreamDefaultReader<Uint8Array>) {
  let head = new Uint8Array();

  while (head.length < HEAD_SIZE) {
    const { done, value } = await reader.read();
    if (done) break;
    head = Buffer.concat([head, value]);
  }

  return head;
}

function streamFrom(head: Uint8Array, reader: ReadableStreamDefaultReader<Uint8Array>) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(head);
    },
    async pull(controller) {
      const { done, value } = await reader.read();
      if (done) {
        controller.close();
      } else {
        controller.enqueue(value);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
}

export interface ImageResponseOptions {
  headOnly?: boolean;
  ifNoneMatch?: string | null;
}

const normalizeEtag = (tag: string) =>
  tag.trim().replace(/^W\//i, '').replace(/^"(.*)"$/, '$1');

function etagMatches(ifNoneMatch: string | null | undefined, etag?: string) {
  if (!ifNoneMatch || !etag) return false;
  if (ifNoneMatch.trim() === '*') return true;
  const target = normalizeEtag(etag);
  return ifNoneMatch.split(',').some((candidate) => normalizeEtag(candidate) === target);
}

const isRangeNotSatisfiable = (error: unknown) =>
  (error as { $metadata?: { httpStatusCode?: number }; name?: string })?.$metadata?.httpStatusCode === 416 ||
  (error as { name?: string })?.name === 'InvalidRange';

export async function imageResponse(
  key: string,
  cacheControl: string,
  options?: ImageResponseOptions
) {
  const headOnly = options?.headOnly === true;
  let object;
  try {
    object = await getFromR2(
      key,
      headOnly ? { range: `bytes=0-${HEAD_SIZE - 1}` } : undefined
    );
  } catch (error) {
    if (headOnly && isRangeNotSatisfiable(error)) {
      return NextResponse.json({ error: 'Image not found' }, { status: 404 });
    }
    throw error;
  }

  const { body, size, etag } = object;
  const reader = body.getReader();
  const head = await readHead(reader);
  const contentType = detectImageType(head);

  if (!contentType) {
    await reader.cancel();
    return NextResponse.json({ error: 'Image not found' }, { status: 404 });
  }

  const headers = new Headers({
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
  });
  if (etag) {
    headers.set('ETag', etag);
  }

  if (etagMatches(options?.ifNoneMatch, etag)) {
    await reader.cancel();
    return new NextResponse(null, { status: 304, headers });
  }

  if (size !== undefined) {
    headers.set('Content-Length', String(size));
  }

  if (headOnly) {
    await reader.cancel();
    return new NextResponse(null, { status: 200, headers });
  }

  return new NextResponse(streamFrom(head, reader), { headers });
}
