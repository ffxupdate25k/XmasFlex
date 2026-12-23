// Lets the Bot Store make ONE buyer the admin of this copy, after payment.
const crypto = require('crypto');
const router = require('express').Router();
const { query, audit } = require('./srv-db');

const same = (a, b) => {
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
};

// The store sends the key; we save it only after the store confirms it issued it.
const STORE_URL = process.env.STORE_URL || 'https://bot-store-u8sf.onrender.com';
const table = () => query('CREATE TABLE IF NOT EXISTS xf_store_key(one INT PRIMARY KEY, key TEXT NOT NULL)');
const savedKey = async () => { await table(); return (await query('SELECT key FROM xf_store_key WHERE one=1')).rows[0]?.key || process.env.GRANT_KEY || ''; };
const valid = async req => { const k = await savedKey(); return k.length >= 24 && same(k, String(req.get('x-store-key') || '')); };

let why = 'no key has been sent since the app restarted';
router.post('/key', async (req, res) => {
  const key = String(req.body?.key || '');
  if (key.length < 24 || key.length > 200) return res.status(400).json({ ok: false });
  res.json({ ok: true });
  try {
    why = 'still waiting for ' + STORE_URL;
    const r = await fetch(STORE_URL + '/key/check', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key }), signal: AbortSignal.timeout(90000) });
    const text = await r.text();
    let ok = false;
    try { ok = JSON.parse(text).ok === true; } catch (e) {}
    if (!ok) { why = STORE_URL + '/key/check answered ' + r.status + ': ' + text.slice(0, 80); return; }
    await table();
    await query('INSERT INTO xf_store_key(one,key) VALUES(1,$1) ON CONFLICT(one) DO UPDATE SET key=$1', [key]);
    why = 'key saved';
  } catch (e) { why = 'error: ' + e.message; console.error('key sync:', e.message); }
});

router.post('/status', async (req, res) => {
  try { res.json({ ok: await valid(req), why }); } catch (e) { res.status(500).json({ ok: false }); }
});

router.post('/', async (req, res) => {
  try {
    if (!(await valid(req))) return res.status(401).json({ ok: false, error: 'Wrong key.' });
    const user = String(req.body?.user || ''), order = String(req.body?.order || '').slice(0, 80);
    if (!/^\d{5,15}$/.test(user) || !order) return res.status(400).json({ ok: false, error: 'Invalid Telegram ID or order.' });
    await query('CREATE TABLE IF NOT EXISTS xf_owner(one INT PRIMARY KEY, order_ref TEXT NOT NULL, user_id BIGINT NOT NULL)');
    await query('INSERT INTO xf_owner(one,order_ref,user_id) VALUES(1,$1,$2) ON CONFLICT(one) DO NOTHING', [order, user]);
    const o = (await query('SELECT * FROM xf_owner WHERE one=1')).rows[0];
    if (o.order_ref !== order || String(o.user_id) !== user) return res.status(409).json({ ok: false, error: 'This copy already has an owner.' });
    await query('INSERT INTO xf_admins(id,added_by) VALUES($1,$1) ON CONFLICT(id) DO NOTHING', [user]);
    await audit(user, 'Owner granted by store', 'order ' + order);
    res.json({ ok: true });
  } catch (e) {
    console.error('grant:', e);
    res.status(500).json({ ok: false, error: 'Server error.' });
  }
});
module.exports = router;
