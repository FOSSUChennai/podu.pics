import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { NextRequest } from 'next/server';
import r2Client, { findImage } from '@/lib/r2-client';
import { getReport, reviewToken } from '@/lib/reports';
import { GET as getImage } from '@/app/[id]/route';
import { POST as report } from '@/app/api/report/route';
import { GET as getReviewImage, POST as review } from '@/app/api/review/[id]/route';

const KEY = 'aB3xK9mQ2z';
const LINK = `podu.pics/${KEY}`;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

let objects: Map<string, Buffer>;
let emails: { subject: string; html: string; text: string; to: string[] }[];
let emailStatus: number;

beforeEach(() => {
  Object.assign(process.env, {
    R2_BUCKET_NAME: 'bucket',
    NEXT_PUBLIC_APP_URL: 'https://www.podu.pics',
    REPORT_SECRET: 'test',
    RESEND_API_KEY: 'test',
    REPORT_EMAIL_FROM: 'reports@example.com',
    REPORT_EMAIL_TO: 'one@example.com, two@example.com',
  });
  objects = new Map([[KEY, PNG]]);
  emails = [];
  emailStatus = 200;

  mock.method(console, 'error', () => {});
  mock.method(globalThis, 'fetch', async (_url: string, init: RequestInit) => {
    if (emailStatus === 200) emails.push(JSON.parse(String(init.body)));
    return new Response(null, { status: emailStatus });
  });
  mock.method(r2Client, 'send', async (command: { constructor: { name: string }; input: Record<string, string> }) => {
    const { Key, Body, CopySource } = command.input;
    const missing = (name: string) => Object.assign(new Error(name), { name });

    switch (command.constructor.name) {
      case 'HeadObjectCommand':
        if (!objects.has(Key)) throw missing('NotFound');
        return {};
      case 'GetObjectCommand': {
        const data = objects.get(Key);
        if (!data) throw missing('NoSuchKey');
        return {
          Body: {
            transformToString: async () => data.toString(),
            transformToWebStream: () => new Blob([new Uint8Array(data)]).stream(),
          },
          ContentLength: data.length,
        };
      }
      case 'PutObjectCommand':
        objects.set(Key, Buffer.from(Body));
        return {};
      case 'CopyObjectCommand':
        objects.set(Key, objects.get(CopySource.replace('bucket/', ''))!);
        return {};
      case 'DeleteObjectCommand':
        objects.delete(Key);
        return {};
    }
    throw new Error(`Unexpected ${command.constructor.name}`);
  });
});

afterEach(() => mock.restoreAll());

const send = (body: unknown) =>
  report(new NextRequest('http://localhost/api/report', { method: 'POST', body: JSON.stringify(body) }));

const reviewUrl = (token: string) => `http://localhost/api/review/${KEY}?token=${token}`;
const context = { params: Promise.resolve({ id: KEY }) };

const move = (to: unknown, token = reviewToken(KEY), undo = false) =>
  review(new NextRequest(reviewUrl(token), { method: 'POST', body: JSON.stringify({ to, undo }) }), context);

const openPublicly = (id: string) =>
  getImage(new Request('http://localhost/'), { params: Promise.resolve({ id }) });

test('accepts the different ways people paste a link', async () => {
  for (const link of [LINK, ` https://podu.pics/${KEY} `, `http://www.podu.pics/${KEY}/`, `${LINK}?a=1`]) {
    assert.equal((await send({ link, reason: 'other' })).status, 200, link);
  }
});

test('rejects links that are not images on this site', async () => {
  for (const link of ['', KEY, 'podu.pics', 'podu.pics/missing123', `evil.com/${KEY}`, `podu.pics/reports/${KEY}.json`]) {
    assert.equal((await send({ link, reason: 'other' })).status, 404, link);
  }
  assert.equal(emails.length, 0);
});

test('rejects malformed reports', async () => {
  const bad = [null, {}, { link: LINK }, { link: LINK, reason: 'toString' }, { link: 5, reason: 'other' }];
  for (const body of [...bad, { link: LINK, reason: 'other', note: 'a'.repeat(501) }]) {
    assert.equal((await send(body)).status, 400, JSON.stringify(body));
  }
});

test('emails once while a report is open and keeps the image up', async () => {
  const res = await send({ link: LINK, reason: 'nudity', note: '<b>school</b>' });
  assert.deepEqual(await res.json(), { success: true, hidden: false });
  await send({ link: LINK, reason: 'violence' });

  assert.equal(emails.length, 1);
  assert.deepEqual(emails[0].to, ['one@example.com', 'two@example.com']);
  assert.equal(emails[0].subject, 'Reported: nudity or sexual content');
  assert.ok(emails[0].text.includes(`https://www.podu.pics/review/${KEY}?token=${reviewToken(KEY)}`));
  assert.ok(!emails[0].html.includes('<b>school'));
  assert.equal((await getReport(KEY))?.count, 2);
  assert.equal((await openPublicly(KEY)).status, 200);
});

test('hides child safety reports at once, and emails even if a report is open', async () => {
  await send({ link: LINK, reason: 'nudity' });
  const res = await send({ link: LINK, reason: 'child' });

  assert.deepEqual(await res.json(), { success: true, hidden: true });
  assert.equal(emails.length, 2);
  assert.ok(emails[1].text.includes('The link is already off.'));
  assert.equal(await findImage(KEY), 'held');
  for (const id of [KEY, `held/${KEY}`, `held%2F${KEY}`]) {
    assert.equal((await openPublicly(id)).status, 404, id);
  }

  await send({ link: LINK, reason: 'other' });
  assert.equal((await getReport(KEY))?.reason, 'child');
});

test('does not hide an image again after it was kept', async () => {
  await send({ link: LINK, reason: 'child' });
  await move('live');
  assert.equal((await openPublicly(KEY)).status, 200);

  const res = await send({ link: LINK, reason: 'child' });
  assert.deepEqual(await res.json(), { success: true, hidden: false });
  assert.equal(emails.length, 2);
  assert.equal(await findImage(KEY), 'live');
});

test('does not report success when the email fails, and a retry sends it', async () => {
  emailStatus = 500;
  assert.equal((await send({ link: LINK, reason: 'child' })).status, 500);
  assert.equal(await findImage(KEY), 'held');

  emailStatus = 200;
  assert.equal((await send({ link: LINK, reason: 'child' })).status, 200);
  assert.equal(emails.length, 1);
});

test('takes an image down and brings it back', async () => {
  await send({ link: LINK, reason: 'nudity' });
  assert.equal((await move('removed')).status, 200);
  assert.equal((await openPublicly(KEY)).status, 404);
  assert.equal((await send({ link: LINK, reason: 'nudity' })).status, 404);

  assert.equal((await move('live')).status, 200);
  const res = await openPublicly(KEY);
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), PNG);

  await move('removed');
  objects.delete(`temp/${KEY}`);
  assert.equal((await move('live')).status, 404);
});

test('undo puts the report back to waiting for a decision', async () => {
  await send({ link: LINK, reason: 'nudity' });

  for (const decision of ['removed', 'live']) {
    await move(decision);
    assert.equal((await getReport(KEY))?.open, false, decision);
    await move('live', reviewToken(KEY), true);
    const report = await getReport(KEY);
    assert.equal(report?.open, true, decision);
    assert.equal(report?.kept, false, decision);
  }

  const res = await send({ link: LINK, reason: 'child' });
  assert.equal((await res.json()).hidden, true);
});

test('needs the right token to see or change an image', async () => {
  await send({ link: LINK, reason: 'child' });
  for (const token of ['', 'wrong', reviewToken('otherimage')]) {
    assert.equal((await move('live', token)).status, 404);
    assert.equal((await getReviewImage(new NextRequest(reviewUrl(token)), context)).status, 404);
  }
  assert.equal(await findImage(KEY), 'held');

  const res = await getReviewImage(new NextRequest(reviewUrl(reviewToken(KEY))), context);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'private, no-store');
  assert.equal((await move('elsewhere')).status, 400);
});
