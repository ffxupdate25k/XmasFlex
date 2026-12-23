// Lets the Bot Store make ONE buyer the admin of this copy, after payment.
const crypto = require('crypto');
const router = require('express').Router();
const { query, audit } = require('./srv-db');

const same = (a, b) => {
  const x = crypto.createHash('sha256').update(a).digest();
  const y = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(x, y);
};

router.post('/', async (req, res) => {
  try {
    const key = process.env.GRANT_KEY || '';
    if (key.length < 24 || !same(key, String(req.get('x-store-key') || ''))) return res.status(401).json({ ok: false, error: 'Wrong key.' });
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
