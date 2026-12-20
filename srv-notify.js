// User-facing Telegram alerts. Respects the user's notification switch (Profile → Telegram alerts).
// Turning alerts off never breaks anything else: this just stays quiet. A failed send (user blocked the bot,
// never started it) is swallowed and remembered so the app can ask them to start the bot again.
const { query } = require('./srv-db');
const { call } = require('./srv-telegram');

const BLOCKED = /blocked|deactivated|chat not found|can't initiate|forbidden/i;

async function notifyUser(userId, text, extra = {}) {
  try {
    const r = await query('SELECT notify_on FROM xf_users WHERE id=$1', [userId]);
    if (r.rowCount && !r.rows[0].notify_on) return false;
    await call('sendMessage', { chat_id: userId, text, ...extra });
    return true;
  } catch (e) {
    if (BLOCKED.test(e.message || '')) await query('UPDATE xf_users SET bot_started=FALSE WHERE id=$1', [userId]).catch(() => {});
    return false;
  }
}

module.exports = { notifyUser };
