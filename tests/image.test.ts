import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { detectImageType } from '@/lib/image-types';
import r2Client from '@/lib/r2-client';
import { GET } from '@/app/[id]/route';

afterEach(() => mock.restoreAll());

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

function store(contentType: string, data: Buffer, chunkSize = data.length) {
  mock.method(r2Client, 'send', async () => ({
    Body: {
      transformToWebStream: () =>
        new ReadableStream({
          start(controller) {
            for (let i = 0; i < data.length; i += chunkSize) {
              controller.enqueue(new Uint8Array(data.subarray(i, i + chunkSize)));
            }
            controller.close();
          },
        }),
    },
    ContentType: contentType,
    ContentLength: data.length,
  }));
}

const getImage = () =>
  GET(new Request('http://localhost/'), { params: Promise.resolve({ id: 'abcdefghij' }) });

test('detects each allowed format', () => {
  const files: [string | null, Buffer][] = [
    ['image/jpeg', Buffer.from('ffd8ffe000104a4649460001', 'hex')],
    ['image/png', PNG],
    ['image/gif', Buffer.from('GIF87a------')],
    ['image/gif', Buffer.from('GIF89a------')],
    ['image/webp', Buffer.from('RIFF\x10\x00\x00\x00WEBP')],
    [null, Buffer.from('RIFF\x10\x00\x00\x00WAVE')],
    [null, Buffer.from('\x00\x00\x00\x18ftypmp42')],
    [null, Buffer.from('')],
  ];
  for (const [type, data] of files) {
    assert.equal(detectImageType(data), type);
  }
});

test('serves an image unchanged, however it is chunked', async () => {
  const data = Buffer.concat([PNG, Buffer.alloc(5000, 7)]);

  for (const chunkSize of [1, 5, 12, 100, data.length]) {
    store('image/png', data, chunkSize);
    const res = await getImage();
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-length'), String(data.length));
    assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await res.arrayBuffer()), data);
    mock.restoreAll();
  }
});

test('uses the type found in the file, not the stored one', async () => {
  store('text/html', PNG);
  assert.equal((await getImage()).headers.get('content-type'), 'image/png');
});

test('does not serve files that are not images', async () => {
  for (const type of ['image/png', 'text/html', 'video/mp4']) {
    store(type, Buffer.from('<script>alert(1)</script>'));
    assert.equal((await getImage()).status, 404, type);
    mock.restoreAll();
  }
});

test('returns 404 when the image does not exist', async () => {
  mock.method(console, 'error', () => {});
  mock.method(r2Client, 'send', async () => {
    throw new Error('NoSuchKey');
  });
  assert.equal((await getImage()).status, 404);
});
