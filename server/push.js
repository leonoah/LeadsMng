// Web Push: lets the phone app show a notification and the red number on its icon
// even when the app is closed.
import fs from 'node:fs';
import path from 'node:path';
import webpush from 'web-push';
import { DATA_DIR } from './paths.js';

const KEYS_FILE = path.join(DATA_DIR, 'vapid.json');
const SUBS_FILE = path.join(DATA_DIR, 'push-subscriptions.json');

function readJson(file, fallback) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
}
function writeJson(file, data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(file, JSON.stringify(data));
}

let keys = readJson(KEYS_FILE, null);
if (!keys?.publicKey) {
  keys = webpush.generateVAPIDKeys();
  writeJson(KEYS_FILE, keys);
}
webpush.setVapidDetails(process.env.PUSH_CONTACT || 'mailto:admin@leadsmng.local', keys.publicKey, keys.privateKey);

let subs = readJson(SUBS_FILE, []);

export const publicKey = () => keys.publicKey;

export function subscribe(sub) {
  if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) throw new Error('Invalid subscription');
  subs = [...subs.filter((s) => s.endpoint !== sub.endpoint), { endpoint: sub.endpoint, keys: sub.keys }];
  writeJson(SUBS_FILE, subs);
}

export function unsubscribe(endpoint) {
  subs = subs.filter((s) => s.endpoint !== endpoint);
  writeJson(SUBS_FILE, subs);
}

export const count = () => subs.length;

/** Sends { title, body, tag, url, badge } to every subscribed device; drops expired ones. */
export async function send(payload) {
  if (!subs.length) return;
  const data = JSON.stringify(payload);
  const gone = [];
  await Promise.all(
    subs.map((s) =>
      webpush.sendNotification(s, data, { TTL: 60 * 60 * 24 }).catch((err) => {
        if (err.statusCode === 404 || err.statusCode === 410) gone.push(s.endpoint);
        else console.warn('[push] send failed:', err.statusCode || err.message);
      }),
    ),
  );
  if (gone.length) {
    subs = subs.filter((s) => !gone.includes(s.endpoint));
    writeJson(SUBS_FILE, subs);
  }
}
