import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';
import { detectImageType } from '@/lib/image-types';
import r2Client, { findImage } from '@/lib/r2-client';
import { GET, HEAD } from '@/app/[id]/route';
import { GET as getFossTools } from '@/app/api/foss-tools/route';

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

test('handles HEAD via 12-byte range check while validating magic bytes', async () => {
  const fullLength = 4096;
  let requestedRange: string | undefined;

  mock.method(r2Client, 'send', async (cmd: { input: { Range?: string } }) => {
    requestedRange = cmd.input.Range;
    return {
      Body: {
        transformToWebStream: () => new Blob([new Uint8Array(PNG.subarray(0, 12))]).stream(),
      },
      ContentLength: 12,
      ContentRange: `bytes 0-11/${fullLength}`,
      ETag: '"abc123"',
    };
  });

  const res = await HEAD(new Request('http://localhost/', { method: 'HEAD' }), {
    params: Promise.resolve({ id: 'abcdefghij' }),
  });

  assert.equal(requestedRange, 'bytes=0-11');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('content-type'), 'image/png');
  assert.equal(res.headers.get('content-length'), String(fullLength));
  assert.equal(res.headers.get('etag'), '"abc123"');
  assert.equal((await res.arrayBuffer()).byteLength, 0);
});

test('returns 404 on HEAD when range is unsatisfiable or payload is not an image', async () => {
  mock.method(r2Client, 'send', async () => {
    throw Object.assign(new Error('InvalidRange'), {
      name: 'InvalidRange',
      $metadata: { httpStatusCode: 416 },
    });
  });

  const res = await HEAD(new Request('http://localhost/', { method: 'HEAD' }), {
    params: Promise.resolve({ id: 'abcdefghij' }),
  });
  assert.equal(res.status, 404);
});

test('returns 304 Not Modified when If-None-Match matches ETag', async () => {
  mock.method(r2Client, 'send', async () => ({
    Body: { transformToWebStream: () => new Blob([new Uint8Array(PNG)]).stream() },
    ContentLength: PNG.length,
    ETag: '"deadbeef"',
  }));

  for (const header of ['"deadbeef"', 'W/"deadbeef"', '"other", "deadbeef"', '*']) {
    const res = await GET(
      new Request('http://localhost/', { headers: { 'if-none-match': header } }),
      { params: Promise.resolve({ id: 'abcdefghij' }) }
    );
    assert.equal(res.status, 304, header);
    assert.equal(res.headers.get('etag'), '"deadbeef"');
    assert.equal(res.headers.get('content-length'), null);
    assert.equal((await res.arrayBuffer()).byteLength, 0);
  }
});

test('findImage fast-paths live objects with a single HeadObject call', async () => {
  const checkedKeys: string[] = [];
  mock.method(r2Client, 'send', async (cmd: { input: { Key: string } }) => {
    checkedKeys.push(cmd.input.Key);
    return {};
  });

  assert.equal(await findImage('abcdefghij'), 'live');
  assert.deepEqual(checkedKeys, ['abcdefghij']);
});

test('foss-tools route returns cached tool list without sync disk errors', async () => {
  const res = await getFossTools();
  assert.equal(res.status, 200);
  assert.ok(res.headers.get('cache-control')?.includes('s-maxage=3600'));
  const data = await res.json();
  assert.ok(Array.isArray(data.tools) && data.tools.length > 0);
});
