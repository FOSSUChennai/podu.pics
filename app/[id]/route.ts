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

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;

    if (!id) {
      return NextResponse.json({ error: 'Image ID is required' }, { status: 400 });
    }

    const { body, size } = await getFromR2(id);
    const reader = body.getReader();
    const head = await readHead(reader);
    const contentType = detectImageType(head);

    if (!contentType) {
      await reader.cancel();
      return NextResponse.json({ error: 'Image not found' }, { status: 404 });
    }

    const headers = new Headers({
      'Content-Type': contentType,
      'Cache-Control': 'public, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
    });
    if (size !== undefined) {
      headers.set('Content-Length', String(size));
    }

    return new NextResponse(streamFrom(head, reader), { headers });

  } catch (error) {
    console.error('Image fetch error:', error);
    return NextResponse.json({ error: 'Image not found' }, { status: 404 });
  }
}
