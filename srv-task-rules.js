// Pure helpers shared by the database setup, the admin API and the user API (no dependencies).
// Copied from the NexBit task system: a task's phase is never picked by hand, it is derived
// from how the task is verified and from its link.
//   telegram      auto-verified channel/group tasks, and links to a channel, group or invite
//   telegram_bot  links that open a Telegram bot (username ends in "bot")
//   external      any other https:// link (or no link)
function categorizeTask(t) {
  if ((t.verify_type || 'timer') === 'auto') return 'telegram';
  const url = String(t.link || '').trim();
  const m = url.match(/^https?:\/\/(?:www\.)?(?:t|telegram)\.me\/([^/?#]+)/i);
  if (!m) return 'external';
  const seg = m[1];
  if (/^(joinchat|\+)/i.test(seg)) return 'telegram';
  if (/bot$/i.test(seg)) return 'telegram_bot';
  return 'telegram';
}

// "@name", "name" or a t.me link -> "@name"; a numeric chat ID stays numeric; anything else -> null.
function normalizeChat(raw) {
  let s = String(raw || '').trim().replace(/^https?:\/\/(www\.)?(t|telegram)\.me\//i, '').replace(/[?#/].*$/, '');
  if (/^-?\d{5,20}$/.test(s)) return s;
  s = s.replace(/^@/, '');
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(s) ? '@' + s : null;
}

// "@name" / "name" -> https://t.me/name so the Open button always works.
function normalizeLink(raw) {
  const v = String(raw || '').trim().slice(0, 500);
  if (/^@?[A-Za-z0-9_]{5,32}$/.test(v)) return 'https://t.me/' + v.replace(/^@/, '');
  if (/^(t|telegram)\.me\//i.test(v)) return 'https://' + v;
  return v;
}

const VERIFY_TYPES = ['timer', 'auto', 'screenshot', 'referral'];
module.exports = { categorizeTask, normalizeChat, normalizeLink, VERIFY_TYPES };
