import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NextRequest } from 'next/server';

process.env.R2_ACCOUNT_ID = 'test';
process.env.R2_ACCESS_KEY_ID = 'test';
process.env.R2_SECRET_ACCESS_KEY = 'test';
process.env.R2_BUCKET_NAME = 'test';

const MB = 1024 * 1024;

async function requestUpload(body: unknown) {
  const { POST } = await import('@/app/api/upload/route');
  return POST(
    new NextRequest('http://localhost/api/upload', {
      method: 'POST',
      body: JSON.stringify(body),
    })
  );
}

test('signs the type and size into the upload URL', async () => {
  const res = await requestUpload({ contentType: 'image/png', size: 10 * MB });
  assert.equal(res.status, 200);

  const { uploadUrl } = await res.json();
  const signed = new URL(uploadUrl).searchParams.get('X-Amz-SignedHeaders');
  assert.equal(signed, 'content-length;content-type;host');
});

test('rejects types that are not allowed', async () => {
  for (const contentType of [undefined, 'video/mp4', 'text/html', 'image/svg+xml']) {
    const res = await requestUpload({ contentType, size: 1024 });
    assert.equal(res.status, 400, String(contentType));
  }
});

test('rejects missing, invalid and oversized sizes', async () => {
  for (const size of [undefined, null, '1024', 0, -1, 1.5, 10 * MB + 1]) {
    const res = await requestUpload({ contentType: 'image/png', size });
    assert.equal(res.status, 400, String(size));
  }
});

test('rejects malformed or non-object request bodies with 400', async () => {
  const { POST } = await import('@/app/api/upload/route');
  for (const rawBody of ['', '{', 'null', '[]']) {
    const res = await POST(
      new NextRequest('http://localhost/api/upload', {
        method: 'POST',
        body: rawBody,
      })
    );
    assert.equal(res.status, 400, rawBody);
  }
});
