export async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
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

export function exportUrl({ scope, q, chatId }) {
  const p = new URLSearchParams({ scope });
  if (q) p.set('q', q);
  if (chatId) p.set('chatId', chatId);
  return `/api/export?${p}`;
}
