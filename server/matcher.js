// Shared matching logic: a message matches when its text contains any of the
// search terms (case-insensitive). Terms are trimmed; empty terms are ignored.

export function normalizeTerms(terms) {
  if (!Array.isArray(terms)) return [];
  const seen = new Set();
  const out = [];
  for (const t of terms) {
    const v = String(t ?? '').trim();
    if (v && !seen.has(v.toLowerCase())) {
      seen.add(v.toLowerCase());
      out.push(v);
    }
  }
  return out;
}

/** Returns the list of terms found in the text (empty array = no match). */
export function findMatches(text, terms) {
  if (!text || !terms?.length) return [];
  const hay = String(text).toLowerCase();
  return terms.filter((t) => hay.includes(t.toLowerCase()));
}

/**
 * Filters messages.
 *  scope: 'all' | 'matches' (only messages that contain one of the search terms)
 *  q:     extra free-text filter (text, chat name, sender name or number)
 *  chatId: optional, restrict to one chat
 */
export function filterMessages(messages, { scope = 'all', terms = [], q = '', chatId = '' } = {}) {
  const query = String(q || '').trim().toLowerCase();
  const out = [];
  for (const m of messages) {
    if (chatId && m.chatId !== chatId) continue;
    let matched = [];
    if (scope === 'matches') {
      matched = findMatches(m.body, terms);
      if (!matched.length) continue;
    }
    if (query) {
      const hay = `${m.body}\n${m.chatName}\n${m.senderName}\n${m.senderNumber}`.toLowerCase();
      if (!hay.includes(query)) continue;
    }
    out.push(scope === 'matches' ? { ...m, matchedTerms: matched } : m);
  }
  return out;
}
