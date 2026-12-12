import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveWebsiteApiBaseUrl, API_VERSION_PREFIX } from '../src/services/apiBaseUrl.ts';
import { plans, findPlan, formatRupees } from '../src/data/plans.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const websiteRoot = path.resolve(__dirname, '..');

test('resolveWebsiteApiBaseUrl normalizes configured origins and preview/prod defaults', () => {
  assert.equal(resolveWebsiteApiBaseUrl(undefined, false), '');
  // Production calls Render directly so rate limits see real client IPs (not Vercel's egress IP).
  assert.equal(resolveWebsiteApiBaseUrl(undefined, true), 'https://ride-assist-dz9a.onrender.com/api/v1');
  assert.equal(resolveWebsiteApiBaseUrl('/api/v1', true), API_VERSION_PREFIX);
  assert.equal(
    resolveWebsiteApiBaseUrl('https://api.rideassist.test/', true),
    'https://api.rideassist.test/api/v1'
  );
  assert.equal(
    resolveWebsiteApiBaseUrl('https://api.rideassist.test/api/v1/', true),
    'https://api.rideassist.test/api/v1'
  );
});

test('subscription plans match backend plan codes and Rupee formatting', () => {
  assert.equal(plans.length, 2);
  assert.deepEqual(
    plans.map((p) => p.code),
    ['monthly_199', 'yearly_1999']
  );
  assert.equal(findPlan('monthly')?.price, 199);
  assert.equal(findPlan('yearly')?.days, 365);
  assert.equal(findPlan('nonexistent'), undefined);
  assert.match(formatRupees(1999), /^₹1,999$/);
});

test('SEO metadata, robots.txt, and sitemap.xml have no rideassist.example placeholders', () => {
  const indexHtml = fs.readFileSync(path.join(websiteRoot, 'index.html'), 'utf8');
  const robotsTxt = fs.readFileSync(path.join(websiteRoot, 'public', 'robots.txt'), 'utf8');
  const sitemapXml = fs.readFileSync(path.join(websiteRoot, 'public', 'sitemap.xml'), 'utf8');

  for (const [name, content] of [
    ['index.html', indexHtml],
    ['robots.txt', robotsTxt],
    ['sitemap.xml', sitemapXml],
  ]) {
    assert.equal(
      content.includes('rideassist.example'),
      false,
      `${name} must not contain rideassist.example placeholder`
    );
  }

  assert.match(indexHtml, /https:\/\/rideassist-theta\.vercel\.app/);
  assert.match(robotsTxt, /Sitemap:\s+https:\/\/rideassist-theta\.vercel\.app\/sitemap\.xml/);
  assert.match(sitemapXml, /<loc>https:\/\/rideassist-theta\.vercel\.app\/pricing<\/loc>/);
});

test('checkout, payment polling, legal routes, and contact form preserve backend contracts', () => {
  const checkoutSrc = fs.readFileSync(path.join(websiteRoot, 'src', 'pages', 'CheckoutPage.tsx'), 'utf8');
  const successSrc = fs.readFileSync(path.join(websiteRoot, 'src', 'pages', 'PaymentSuccessPage.tsx'), 'utf8');
  const appSrc = fs.readFileSync(path.join(websiteRoot, 'src', 'App.tsx'), 'utf8');
  const paymentSvc = fs.readFileSync(path.join(websiteRoot, 'src', 'services', 'payment.service.ts'), 'utf8');
  const supportSvc = fs.readFileSync(path.join(websiteRoot, 'src', 'services', 'support.service.ts'), 'utf8');

  assert.match(paymentSvc, /\/website\/payments\/create-order/);
  assert.match(paymentSvc, /\/website\/payments\/verify/);
  assert.match(paymentSvc, /\/website\/payments\/failure/);
  assert.match(paymentSvc, /idempotencyKey/);
  assert.match(checkoutSrc, /getAttemptIdempotencyKey/);
  assert.match(checkoutSrc, /verifySubscriptionPayment/);
  assert.match(checkoutSrc, /reportPaymentFailure/);
  assert.match(successSrc, /getOrderStatus/);
  assert.match(supportSvc, /\/website\/support/);
  assert.match(appSrc, /path="\/privacy"/);
  assert.match(appSrc, /path="\/terms"/);
});

test('payment result page never claims success before the backend issued a verified code', async () => {
  const { describePurchaseOutcome } = await import('../src/lib/purchaseOutcome.ts');
  assert.equal(describePurchaseOutcome('Network error', undefined).success, false);
  assert.equal(describePurchaseOutcome(undefined, undefined).success, false);
  assert.equal(describePurchaseOutcome(undefined, { status: 'failed', couponCode: null }).success, false);
  assert.equal(describePurchaseOutcome(undefined, { status: 'created', couponCode: null }).success, false);
  const ok = describePurchaseOutcome(undefined, { status: 'captured', couponCode: '123456' });
  assert.equal(ok.success, true);
  assert.equal(ok.title, 'Payment Successful!');
});

test('order access token is remembered per order and sent only for that order', async () => {
  const { rememberOrderAccessToken, orderAccessHeaders } = await import('../src/lib/orderAccess.ts');
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  rememberOrderAccessToken('order_A', 'secret-token-a', storage);
  assert.deepEqual(orderAccessHeaders('order_A', storage), { 'X-Order-Access-Token': 'secret-token-a' });
  assert.deepEqual(orderAccessHeaders('order_B', storage), {});
  assert.deepEqual(orderAccessHeaders('order_A', null), {});
});

test('captured order with a withheld code still reports a successful payment', async () => {
  const { describePurchaseOutcome } = await import('../src/lib/purchaseOutcome.ts');
  const r = describePurchaseOutcome(undefined, { status: 'captured', couponCode: null, couponWithheld: true });
  assert.equal(r.success, true);
});
