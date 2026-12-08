// Optional password protection for the API, needed as soon as the server is reachable
// from outside your computer (for example when the UI runs on Vercel).
import crypto from 'node:crypto';

export const ACCESS_TOKEN = process.env.ACCESS_TOKEN || '';

export function tokenMatches(given) {
  if (!ACCESS_TOKEN) return true;
  const a = Buffer.from(String(given || ''));
  const b = Buffer.from(ACCESS_TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function tokenFromRequest(req) {
  const h = req.headers.authorization || '';
  if (h.startsWith('Bearer ')) return h.slice(7);
  return req.query?.token; // for plain links: downloads and Google sign-in
}

// Paths that must work without the token (Google redirects here itself).
const PUBLIC = new Set(['/api/google/callback', '/api/health']);

export function requireToken(req, res, next) {
  if (!ACCESS_TOKEN || PUBLIC.has(req.path) || !req.path.startsWith('/api/')) return next();
  if (tokenMatches(tokenFromRequest(req))) return next();
  res.status(401).json({ error: 'unauthorized' });
}

export function socketAuth(socket, next) {
  if (tokenMatches(socket.handshake.auth?.token)) return next();
  next(new Error('unauthorized'));
}

export function isLocalHost(host) {
  return ['127.0.0.1', 'localhost', '::1'].includes(host);
}
