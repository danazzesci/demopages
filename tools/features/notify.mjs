#!/usr/bin/env node
// Run after a successful deployment. Secrets are read only from the CI environment.
import { createHash } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const APP_ID = 'a058ed41-75da-4806-9e43-73f90883f9a8';
const ORIGIN = 'https://danschaupner.com';
const ENDPOINT = 'https://api.onesignal.com/notifications?c=push';
const PREVIEW = `${ORIGIN}/assets/images/previews/home-sharp-v4.png`;

// RFC 9562 UUID v5, using the standard URL namespace. Retries for one feature
// keep the same key; the durable ledger also prevents sends after key expiry.
export function notificationKey(id) {
  const namespace = Buffer.from('6ba7b8119dad11d180b400c04fd430c8', 'hex');
  const bytes = createHash('sha1').update(namespace).update(id).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function validateFeed(feed) {
  if (feed?.version !== 'https://jsonfeed.org/version/1.1' || !Array.isArray(feed.items)) {
    throw new Error('Expected the generated JSON Feed 1.1 features/feed.json.');
  }
  const seen = new Set();
  for (const item of feed.items) {
    if (typeof item.id !== 'string' || !item.id.startsWith(`${ORIGIN}/features/#`) || seen.has(item.id)) {
      throw new Error('Feature IDs must be unique, stable feature URLs.');
    }
    seen.add(item.id);
    let url;
    try { url = new URL(item.url); } catch { throw new Error('Feature links must be absolute HTTPS URLs.'); }
    if (url.origin !== ORIGIN || url.hash || url.search || url.pathname === '/') {
      throw new Error('Feature notifications require stable public paths on danschaupner.com.');
    }
    if (typeof item.title !== 'string' || !item.title.trim() || typeof item.summary !== 'string' || !item.summary.trim()) {
      throw new Error('Each feature needs a title and summary.');
    }
    if (!Number.isFinite(Date.parse(item.date_published))) {
      throw new Error('Each feature needs a valid publication date.');
    }
  }
  return feed.items;
}

export function notificationPayload(item) {
  return {
    app_id: APP_ID,
    target_channel: 'push',
    included_segments: ['Subscribed Users'],
    isAnyWeb: true,
    headings: { en: `New feature: ${item.title}` },
    contents: { en: item.summary },
    web_url: item.url,
    idempotency_key: notificationKey(item.id),
  };
}

function decodeHTML(value) {
  return value.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-f]+);/gi, entity => {
    const key = entity.slice(1, -1).toLowerCase();
    if (key.startsWith('#x')) return String.fromCodePoint(parseInt(key.slice(2), 16));
    if (key.startsWith('#')) return String.fromCodePoint(parseInt(key.slice(1), 10));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[key];
  });
}

export function validateSharingHTML(html, item) {
  const attributes = tag => Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)]
    .map(match => [match[1].toLowerCase(), decodeHTML(match[2] ?? match[3])]));
  const tags = [...html.matchAll(/<meta\b[^>]*>/gi)].map(match => attributes(match[0]));
  const values = name => tags.filter(tag => tag.property === name || tag.name === name).map(tag => tag.content);
  const links = [...html.matchAll(/<link\b[^>]*>/gi)].map(match => attributes(match[0]));
  const title = html.match(/<title\b[^>]*>([^<]*)<\/title>/i)?.[1];
  const canonical = links.find(link => link.rel === 'canonical')?.href;
  const images = values('og:image');
  if (!title?.trim() || !values('og:title')[0]?.trim() || !values('og:description')[0]?.trim() || canonical !== item.url || values('og:url')[0] !== item.url) {
    throw new Error(`The live feature page is missing its own title, description, or canonical metadata: ${item.url}`);
  }
  const expectedImage = item.url === `${ORIGIN}/wed-not-wet/` ? `${ORIGIN}/assets/images/wed-not-wet-preview.jpg` : PREVIEW;
  if (images.length !== 1 || images[0] !== expectedImage || values('twitter:image')[0] !== expectedImage || values('twitter:card')[0] !== 'summary_large_image') {
    throw new Error(`The live feature page has an incorrect sharing preview: ${item.url}`);
  }
  if (!values('og:image:alt')[0]?.trim() || !values('og:image:type')[0]?.startsWith('image/') || !(Number(values('og:image:width')[0]) > 0) || !(Number(values('og:image:height')[0]) > 0)) {
    throw new Error(`The live feature page is missing preview image details: ${item.url}`);
  }
  if (expectedImage === PREVIEW && (values('og:image:type')[0] !== 'image/png' || Number(values('og:image:width')[0]) !== 1731 || Number(values('og:image:height')[0]) !== 909)) {
    throw new Error(`The shared preview image dimensions or type are incorrect: ${item.url}`);
  }
  return expectedImage;
}

export async function notify({
  feed, baseline, state = null, send = false, apiKey,
  fetchImpl = fetch, saveState = async () => {},
  log = console.log, now = () => new Date().toISOString(), verifyLive = false,
}) {
  const items = validateFeed(feed);
  if (baseline?.schemaVersion !== 1 || !Array.isArray(baseline.ids) || baseline.ids.some(id => typeof id !== 'string')) {
    throw new Error('The fixed migration baseline is missing or invalid.');
  }
  const bootstrap = state === null;
  if (!bootstrap && (state.schemaVersion !== 1 || !state.entries || typeof state.entries !== 'object' || Array.isArray(state.entries))) {
    throw new Error('Notification ledger is invalid; refusing to risk duplicate announcements.');
  }
  const ledger = state ? structuredClone(state) : { schemaVersion: 1, entries: {} };
  for (const id of baseline.ids) {
    if (!Object.hasOwn(ledger.entries, id)) ledger.entries[id] = { status: 'baseline' };
  }
  for (const entry of Object.values(ledger.entries)) {
    if (!entry || !['baseline', 'pending', 'sent'].includes(entry.status)) {
      throw new Error('Notification ledger contains an unknown delivery status.');
    }
  }
  const pending = items.filter(item => !Object.hasOwn(ledger.entries, item.id) || ledger.entries[item.id].status === 'pending');
  const payloads = pending.map(notificationPayload);
  if (!send) {
    log(`Dry run: ${pending.length} new feature update(s); no state changes or network requests.`);
    return { state: ledger, payloads, sent: [], bootstrap };
  }
  for (const item of pending) {
    if (!Object.hasOwn(ledger.entries, item.id)) {
      ledger.entries[item.id] = { status: 'pending', queuedAt: now(), idempotencyKey: notificationKey(item.id) };
    }
  }
  await saveState(ledger);
  if (bootstrap) {
    log(`Established the migration baseline without sending announcements. ${pending.length} new feature update(s) queued.`);
    return { state: ledger, payloads, sent: [], bootstrap };
  }
  if (!pending.length) {
    log('No new feature IDs; no announcements to send.');
    return { state: ledger, payloads, sent: [], bootstrap };
  }
  if (!apiKey?.trim()) {
    log('::warning::Feature updates are queued. Add ONESIGNAL_REST_API_KEY to GitHub Actions repository secrets to enable delivery.');
    return { state: ledger, payloads, sent: [], bootstrap, missingKey: true };
  }
  if (verifyLive) {
    const response = await fetchImpl(`${ORIGIN}/features/feed.json`, {
      headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Live features feed is unavailable (HTTP ${response.status}); updates remain queued.`);
    const liveItems = validateFeed(await response.json());
    const sameItem = (expected, live) => ['id', 'url', 'title', 'summary', 'content_text', 'date_published'].every(key => expected[key] === live[key]);
    if (pending.some(item => !liveItems.some(live => sameItem(item, live)))) {
      throw new Error('The live features feed does not contain this deployment yet; updates remain queued.');
    }
    const previewImages = new Set();
    for (const item of pending) {
      const page = await fetchImpl(item.url, { headers: { 'Cache-Control': 'no-cache' }, signal: AbortSignal.timeout(30_000) });
      if (page.status !== 200) throw new Error(`The live feature page is unavailable (HTTP ${page.status}): ${item.url}`);
      previewImages.add(validateSharingHTML(await page.text(), item));
    }
    for (const url of previewImages) {
      const image = await fetchImpl(url, { method: 'HEAD', signal: AbortSignal.timeout(30_000) });
      if (!image.ok || !image.headers.get('content-type')?.startsWith('image/')) {
        throw new Error('The feature preview image is not publicly available; updates remain queued.');
      }
    }
  }
  const sent = [];
  for (const item of pending) {
    const payload = notificationPayload(item);
    // The same key is reused across workflow retries. Do not print credentials,
    // headers, or raw service responses, which can contain subscriber details.
    let response;
    try {
      response = await fetchImpl(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Key ${apiKey.trim()}` },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(60_000),
      });
    } catch {
      throw new Error(`OneSignal could not confirm delivery of ${item.id}; rerun the workflow to retry with the same idempotency key.`);
    }
    if (!response.ok) throw new Error(`OneSignal rejected ${item.id} (HTTP ${response.status}); updates remain queued.`);
    let result;
    try { result = await response.json(); } catch { throw new Error(`OneSignal returned an invalid response for ${item.id}; the update remains queued.`); }
    if (typeof result.id !== 'string' || !result.id) {
      throw new Error(`OneSignal did not create a notification for ${item.id}; check the subscribed audience and retry.`);
    }
    ledger.entries[item.id] = { ...ledger.entries[item.id], status: 'sent', sentAt: now(), notificationId: result.id };
    await saveState(ledger);
    sent.push(item.id);
    log(`Created subscriber update for ${item.title}.`);
  }
  return { state: ledger, payloads, sent, bootstrap };
}

async function main() {
  const args = process.argv.slice(2);
  const flags = new Set(['--send', '--verify-live']);
  const values = { '--feed': 'features/feed.json', '--baseline': 'tools/features/notification-baseline.json', '--state': '.feature-notifications/state.json' };
  for (let i = 0; i < args.length; i++) {
    if (flags.has(args[i])) continue;
    if (!Object.hasOwn(values, args[i]) || !args[i + 1] || args[i + 1].startsWith('--')) throw new Error(`Unknown or incomplete argument: ${args[i]}`);
    values[args[i]] = args[++i];
  }
  const readJSON = async path => JSON.parse(await readFile(path, 'utf8'));
  let state = null;
  try { state = await readJSON(values['--state']); } catch (error) { if (error.code !== 'ENOENT') throw error; }
  await notify({
    feed: await readJSON(values['--feed']), baseline: await readJSON(values['--baseline']), state,
    send: args.includes('--send'), verifyLive: args.includes('--verify-live'), apiKey: process.env.ONESIGNAL_REST_API_KEY,
    saveState: async ledger => {
      await mkdir(dirname(values['--state']), { recursive: true });
      await writeFile(values['--state'], JSON.stringify(ledger, null, 2) + '\n');
    },
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => { console.error(error.message); process.exitCode = 1; });
}
