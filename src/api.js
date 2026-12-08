// Where the server runs. Empty = same origin (local `npm run dev` / `npm start`).
// On Vercel set VITE_API_URL to the address of the server, e.g. https://leadsmng.up.railway.app
export const API_URL = (import.meta.env.VITE_API_URL || '').replace(/\/$/, '');

const TOKEN_KEY = 'leadsmng-token';
export const getToken = () => localStorage.getItem(TOKEN_KEY) || '';
export const setToken = (t) => (t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY));

export class AuthError extends Error {}

export async function api(path, options = {}) {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 401) throw new AuthError('נדרשת סיסמה');
  if (!res.ok) {
    let msg = res.statusText;
    try {
      msg = (await res.json()).error || msg;
    } catch {
      /* ignore */
    }
    throw new Error(msg);
  }
  return res.json();
}

/** Full URL for links the browser opens directly (downloads, Google sign-in). */
export function apiHref(path, params = {}) {
  const p = new URLSearchParams(params);
  const token = getToken();
  if (token) p.set('token', token);
  const qs = p.toString();
  return `${API_URL}${path}${qs ? `${path.includes('?') ? '&' : '?'}${qs}` : ''}`;
}

export function exportUrl({ scope, q, chatId }) {
  const p = { scope };
  if (q) p.q = q;
  if (chatId) p.chatId = chatId;
  return apiHref('/api/export', p);
}
