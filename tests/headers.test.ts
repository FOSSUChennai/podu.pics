import assert from 'node:assert/strict';
import { test } from 'node:test';
import nextConfig from '@/next.config';

test('configures baseline and review security headers', async () => {
  assert.equal(typeof nextConfig.headers, 'function');
  const rules = await nextConfig.headers!();

  const sources = rules.map((rule) => rule.source);
  const catchAllIndex = sources.indexOf('/(.*)');
  assert.notEqual(catchAllIndex, -1);

  const bySource = new Map(rules.map((rule) => [rule.source, rule.headers]));
  const headerMap = (source: string) => {
    const entries = bySource.get(source);
    assert.ok(entries, `missing header rule for ${source}`);
    return new Map(entries.map((h) => [h.key.toLowerCase(), h.value]));
  };

  const base = headerMap('/(.*)');
  assert.equal(base.get('x-content-type-options'), 'nosniff');
  assert.equal(base.get('x-frame-options'), 'DENY');
  assert.equal(base.get('referrer-policy'), 'strict-origin-when-cross-origin');
  assert.ok(base.has('permissions-policy'));

  for (const reviewRoute of ['/review/:path*', '/api/review/:path*']) {
    // Review rules must follow catch-all /(.*) so Referrer-Policy overrides it.
    assert.ok(
      sources.indexOf(reviewRoute) > catchAllIndex,
      `${reviewRoute} must appear after /(.*)`
    );
    const review = headerMap(reviewRoute);
    assert.equal(review.get('referrer-policy'), 'no-referrer');
    assert.equal(review.get('x-robots-tag'), 'noindex, nofollow');
    assert.equal(review.get('x-frame-options'), 'DENY');
  }
});
