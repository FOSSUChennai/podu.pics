import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { afterEach, beforeEach, mock, test } from 'node:test';
import { NextRequest } from 'next/server';
import r2Client, { findImage } from '@/lib/r2-client';
import { getReport, reviewToken } from '@/lib/reports';
import { GET as getImage } from '@/app/[id]/route';
import { POST as report } from '@/app/api/report/route';
import ReviewPage from '@/app/review/[id]/page';
import { GET as getReviewImage, POST as review } from '@/app/api/review/[id]/route';

const KEY = 'aB3xK9mQ2z';
const LINK = `podu.pics/${KEY}`;
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

let objects: Map<string, Buffer>;
type Email = { from: { address: string }; subject: string; html: string; text: string; to: string[] };
let emails: Email[];
let emailStatus: number;
let bounced: boolean;

beforeEach(() => {
  Object.assign(process.env, {
    R2_BUCKET_NAME: 'bucket',
    NEXT_PUBLIC_APP_URL: 'https://www.podu.pics',
    REPORT_SECRET: 'test',
    EMAIL_ACCOUNT_ID: 'mail-account',
    EMAIL_API_TOKEN: 'mail-token',
    REPORT_EMAIL_FROM: 'reports@example.com',
    REPORT_EMAIL_TO: 'one@example.com, two@example.com',
  });
  objects = new Map([[KEY, PNG]]);
  emails = [];
  bounced = false;
  emailStatus = 200;

  mock.method(console, 'error', () => {});
  mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    assert.equal(url, 'https://api.cloudflare.com/client/v4/accounts/mail-account/email/sending/send');
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer mail-token');
    if (emailStatus !== 200) return new Response(null, { status: emailStatus });

    const email: Email = JSON.parse(String(init.body));
    if (!bounced) emails.push(email);
    return Response.json({ result: { delivered: [], queued: bounced ? [] : email.to } });
  });
  mock.method(r2Client, 'send', async (command: { constructor: { name: string }; input: Record<string, string> }) => {
    const { Key, Body, CopySource, IfMatch, IfNoneMatch } = command.input;
    const etag = (data?: Buffer) => data && createHash('md5').update(data).digest('hex');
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
          ETag: etag(data),
        };
      }
      case 'PutObjectCommand':
        if ((IfNoneMatch && objects.has(Key)) || (IfMatch && IfMatch !== etag(objects.get(Key)))) {
          throw Object.assign(missing('PreconditionFailed'), { $metadata: { httpStatusCode: 412 } });
        }
        objects.set(Key, Buffer.from(Body));
        return {};
      case 'CopyObjectCommand': {
        const source = objects.get(CopySource.replace('bucket/', ''));
        if (!source) throw missing('NoSuchKey');
        objects.set(Key, source);
        return {};
      }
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
  assert.equal(emails[0].from.address, 'reports@example.com');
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
  const saved = await getReport(KEY);
  assert.equal(saved?.reason, 'child');
  assert.equal(saved?.open, true);
  assert.equal(saved?.emailed, false);

  emailStatus = 200;
  assert.equal((await send({ link: LINK, reason: 'other' })).status, 200);
  assert.equal(emails.length, 1);
  assert.equal(emails[0].subject, 'Reported: a child is being harmed');
  assert.equal((await getReport(KEY))?.emailed, true);
});

test('treats an email that reached nobody as failed', async () => {
  bounced = true;
  assert.equal((await send({ link: LINK, reason: 'child' })).status, 500);
  assert.equal((await getReport(KEY))?.emailed, false);
});

test('emails again if an earlier attempt never finished', async () => {
  await send({ link: LINK, reason: 'nudity' });
  const saved = await getReport(KEY);
  const unfinished = { ...saved, emailed: false, emailStartedAt: Date.now() - 61_000 };
  objects.set(`reports/${KEY}.json`, Buffer.from(JSON.stringify(unfinished)));

  await send({ link: LINK, reason: 'nudity' });
  assert.equal(emails.length, 2);
});

test('counts every report and emails once when many arrive together', async () => {
  const responses = await Promise.all(
    Array.from({ length: 5 }, () => send({ link: LINK, reason: 'nudity' }))
  );
  assert.deepEqual(responses.map((res) => res.status), [200, 200, 200, 200, 200]);
  assert.equal(emails.length, 1);
  assert.equal((await getReport(KEY))?.count, 5);
});

test('undo keeps an earlier decision to keep the image', async () => {
  await send({ link: LINK, reason: 'nudity' });
  await move('live');
  await send({ link: LINK, reason: 'child' });

  for (const decision of ['live', 'removed']) {
    await move(decision);
    await move('live', reviewToken(KEY), true);
    assert.equal((await getReport(KEY))?.kept, true, decision);
  }
  const res = await send({ link: LINK, reason: 'child' });
  assert.deepEqual(await res.json(), { success: true, hidden: false });
});

test('opening the review link again shows the decision and can still undo it', async () => {
  const open = async () => {
    const page = await ReviewPage({
      params: Promise.resolve({ id: KEY }),
      searchParams: Promise.resolve({ token: reviewToken(KEY) }),
    });
    const { decided, restoreTo } = page.props.children.props;
    return { decided, restoreTo };
  };

  await send({ link: LINK, reason: 'child' });
  assert.deepEqual(await open(), { decided: false, restoreTo: 'held' });
  await move('live');
  assert.deepEqual(await open(), { decided: true, restoreTo: 'held' });
  await move('held', reviewToken(KEY), true);
  assert.deepEqual(await open(), { decided: false, restoreTo: 'held' });
  await move('live');
  await send({ link: LINK, reason: 'other' });
  assert.deepEqual(await open(), { decided: false, restoreTo: 'live' });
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

  const viaHeader = await review(
    new NextRequest(`http://localhost/api/review/${KEY}`, {
      method: 'POST',
      headers: { 'x-review-token': reviewToken(KEY) },
      body: JSON.stringify({ to: 'live', undo: false }),
    }),
    context
  );
  assert.equal(viaHeader.status, 200);
  assert.equal(await findImage(KEY), 'live');
});

test('converges cleanly when moderation actions race on moving the image', async () => {
  await send({ link: LINK, reason: 'nudity' });

  // Two concurrent takedowns see 'live' before either deletes it; the second hits NoSuchKey.
  const responses = await Promise.all([move('removed'), move('removed')]);
  assert.deepEqual(
    responses.map((res) => res.status),
    [200, 200]
  );
  assert.equal(await findImage(KEY), 'removed');

  // If moved from live -> held mid-request (e.g. a concurrent child report), takedown still moves held -> removed.
  objects.clear();
  objects.set(`held/${KEY}`, PNG);
  const delegate = r2Client.send.bind(r2Client) as (command: unknown) => Promise<unknown>;
  let injectedStaleState = false;
  mock.method(r2Client, 'send', async (cmd: { constructor: { name: string }; input: Record<string, string> }) => {
    if (!injectedStaleState && cmd.constructor.name === 'HeadObjectCommand' && cmd.input.Key === KEY) {
      injectedStaleState = true;
      return {};
    }
    return delegate(cmd);
  });
  assert.equal((await move('removed')).status, 200);
  assert.equal(await findImage(KEY), 'removed');

  // If deleted concurrently before copy runs, returns 404 instead of 500.
  objects.delete(`temp/${KEY}`);
  injectedStaleState = false;
  assert.equal((await move('removed')).status, 404);
});

test('ignores empty report objects and filters blank email recipients', async () => {
  objects.set(`reports/${KEY}.json`, Buffer.alloc(0));
  assert.equal(await getReport(KEY), null);

  process.env.REPORT_EMAIL_TO = 'one@example.com, , two@example.com, ';
  assert.equal((await send({ link: LINK, reason: 'other' })).status, 200);
  assert.deepEqual(emails[0].to, ['one@example.com', 'two@example.com']);

  process.env.REPORT_EMAIL_TO = ' , ';
  assert.equal((await send({ link: LINK, reason: 'child' })).status, 500);
});
