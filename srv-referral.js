// Referral rewards, paid to the person who invited the user.
//
//   One step  (referral_mode = 'one'): the whole reward (referral_bonus) drops once, when the invited user
//             opens the Mini App, joins every required channel and reaches the dashboard.
//   Two steps (referral_mode = 'two'): step 1 (referral_step1_bonus) drops at that same moment;
//             step 2 (referral_step2_bonus) drops after the invited user has completed
//             referral_tasks_required tasks.
//
// xf_users.ref_stage tracks how far each invited user is: 0 = nothing paid yet, 1 = step 1 paid, 2 = finished.
// xf_users.referrals counts QUALIFIED invites (stage 1 or 2), so the "invite a friend" task can't be gamed.
const { tx } = require('./srv-db');
const { notifyUser } = require('./srv-notify');const {message}=require('./srv-messages');

const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
const whole = (v) => Math.max(0, Math.floor(Number(v) || 0));
const KEYS = ['referral_mode', 'referral_bonus', 'referral_step1_bonus', 'referral_step2_bonus', 'referral_tasks_required'];

// q = the query function to use. Inside a transaction pass the transaction's own q so no second connection is taken.
async function getConfig(q) {
  const r = await q('SELECT key,value FROM xf_settings WHERE key = ANY($1)', [KEYS]);
  const v = {}; r.rows.forEach((x) => { v[x.key] = x.value; });
  return {
    mode: v.referral_mode === 'two' ? 'two' : 'one',
    oneStep: whole(v.referral_bonus ?? 50),
    step1: whole(v.referral_step1_bonus),
    step2: whole(v.referral_step2_bonus),
    tasksRequired: Math.max(1, whole(v.referral_tasks_required ?? 3)),
  };
}

async function credit(q, userId, amount, title, description) {
  if (amount <= 0) return;
  await q('UPDATE xf_users SET balance=balance+$2,total_earned=total_earned+$2 WHERE id=$1', [userId, amount]);
  await q('INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,$2,$3,$4)', [userId, title, description, amount]);
}
const who = (u) => u.first_name || (u.username ? '@' + u.username : 'A friend');

// Stage 2 (two-step mode only). Runs on the caller's transaction; the invited user's row is already locked.
async function stage2(q, u, cfg) {
  if (cfg.mode !== 'two' || Number(u.ref_stage) !== 1 || Number(u.done) < cfg.tasksRequired || Number(u.ref_left) > 0) return null;
  await credit(q, u.referred_by, cfg.step2, 'Referral reward (step 2)', `${who(u)} completed ${cfg.tasksRequired} tasks`);
  await q('UPDATE xf_users SET ref_stage=2,ref_paid=ref_paid+$2 WHERE id=$1', [u.id, cfg.step2]);
  return { referrerId: String(u.referred_by), text: `🎁 ${who(u)} completed ${cfg.tasksRequired} tasks.${cfg.step2 > 0 ? ' ' + naira(cfg.step2) + ' was added to your balance.' : ''}` };
}

// Called when a user reaches the dashboard (after the channel check). Safe to call on every open: it pays at most once.
async function onEnter(userId) {
  const event = await tx(async (q) => {
    const cfg = await getConfig(q);
    const r = await q('SELECT id,first_name,username,referred_by,ref_stage,ref_left,entered_at,cardinality(tasks_completed)::int AS done FROM xf_users WHERE id=$1 FOR UPDATE', [userId]);
    if (!r.rowCount) return null;
    const u = r.rows[0];
    if (!u.entered_at) await q('UPDATE xf_users SET entered_at=NOW() WHERE id=$1', [userId]);
    if (!u.referred_by) return null;
    if (Number(u.ref_stage) >= 1) return stage2(q, u, cfg);
    const one = cfg.mode === 'one', amount = one ? cfg.oneStep : cfg.step1;
    await q('UPDATE xf_users SET referrals=referrals+1 WHERE id=$1', [u.referred_by]);
    await credit(q, u.referred_by, amount, one ? 'Referral bonus' : 'Referral reward (step 1)', `${who(u)} joined using your link`);
    await q('UPDATE xf_users SET ref_stage=$2,ref_paid=$3 WHERE id=$1', [userId, one ? 2 : 1, amount]);
    const money = amount > 0 ? ` ${naira(amount)} was added to your balance.` : '';
    const more = !one && cfg.step2 > 0 ? ` You'll get ${naira(cfg.step2)} more when they complete ${cfg.tasksRequired} tasks.` : '';
    const msg=await message('referral_message',{friend:who(u),reward:naira(amount),more});return { referrerId: String(u.referred_by), text: msg.text, entities:msg.entities };
  });
  announce(event);
  return !!event;
}

// Called inside the task-payment transaction right after a task is credited. Returns an event to announce AFTER commit.
async function afterTask(q, userId) {
  const cfg = await getConfig(q);
  if (cfg.mode !== 'two') return null;
  const r = await q('SELECT id,first_name,username,referred_by,ref_stage,ref_left,cardinality(tasks_completed)::int AS done FROM xf_users WHERE id=$1', [userId]);
  if (!r.rowCount || !r.rows[0].referred_by) return null;
  return stage2(q, r.rows[0], cfg);
}

function announce(event) { if (event) notifyUser(event.referrerId, event.text, event.entities?.length?{entities:event.entities}:{}); }

module.exports = { getConfig, onEnter, afterTask, announce };
