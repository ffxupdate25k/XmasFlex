// Task engine. Four ways to verify a task (verify_type):
//   timer       user opens the link, a server-side countdown runs, the reward is credited when it ends
//   auto        the bot checks the user is a member of the task's channel/group
//   screenshot  user uploads a screenshot, an admin approves or rejects it  (NEW, not in NexBit)
//   referral    the user must have invited at least one friend
// "Done" is always recorded in xf_users.tasks_completed (so the old counters keep working);
// xf_task_submissions holds in-progress timers and screenshot proofs.
const cfg = require('./srv-config');
const { query, tx } = require('./srv-db');
const { HttpError } = require('./srv-errors');
const { call } = require('./srv-telegram');
const { notifyUser } = require('./srv-notify');const {message}=require('./srv-messages');
const referral = require('./srv-referral');

const notify = (id, text) => call('sendMessage', { chat_id: id, text }).catch(() => {}); // admins only
const alertUser = notifyUser; // users: honours their notification switch
const naira = (n) => '₦' + Number(n || 0).toLocaleString('en-NG');
const limitError = () => { const e = new HttpError(404, 'This task has reached its completion limit.'); e.limitReached = true; return e; };

async function claimsOf(q, taskId) {
  const r = await q('SELECT COUNT(*)::int n FROM xf_users WHERE $1 = ANY(tasks_completed)', [String(taskId)]);
  return r.rows[0].n;
}

// Locks the task row so two users can't both take the last slot.
async function lockTask(q, taskId, requireActive = true) {
  const r = await q(`SELECT * FROM xf_tasks WHERE id=$1 ${requireActive ? 'AND active' : ''} FOR UPDATE`, [taskId]);
  if (!r.rowCount) throw new HttpError(404, 'Task is no longer available.');
  const t = r.rows[0];
  const lim = Number(t.max_completions || 0);
  if (lim > 0 && (await claimsOf(q, t.id)) >= lim) throw limitError();
  return t;
}

// Runs fn inside a transaction. A task that has used up its slots is deleted AFTER the commit
// (deleting inside a transaction that then throws would just be rolled back).
async function run(taskId, fn) {
  let out;
  try { out = await tx(fn); }
  catch (e) { if (e.limitReached) await query('DELETE FROM xf_tasks WHERE id=$1', [taskId]).catch(() => {}); throw e; }
  if (out && out.refEvent) referral.announce(out.refEvent);
  if (out && out.exhausted) await query('DELETE FROM xf_tasks WHERE id=$1', [taskId]).catch(() => {});
  return out;
}

async function pay(q, task, userId, submissionId) {
  if (submissionId) {
    await q("UPDATE xf_task_submissions SET status='approved',reviewed_at=NOW() WHERE id=$1", [submissionId]);
  } else {
    try { await q("INSERT INTO xf_task_submissions(task_id,user_id,status,reviewed_at) VALUES($1,$2,'approved',NOW())", [task.id, userId]); }
    catch (e) { if (e.code === '23505') throw new HttpError(409, 'You already completed this task.'); throw e; }
  }
  const up = await q('UPDATE xf_users SET balance=balance+$2,task_balance=task_balance+$2,total_earned=total_earned+$2,tasks_completed=array_append(tasks_completed,$3) WHERE id=$1 AND NOT ($3=ANY(tasks_completed)) RETURNING balance', [userId, task.reward, String(task.id)]);
  if (!up.rowCount) throw new HttpError(409, 'Task already claimed.');
  await q("INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,'Task reward',$2,$3)", [userId, task.title, task.reward]);
  const lim = Number(task.max_completions || 0);
  const exhausted = lim > 0 && (await claimsOf(q, task.id)) >= lim;
  const refEvent = await referral.afterTask(q, userId); // two-step referrals: pays the inviter once enough tasks are done
  return { balance: Number(up.rows[0].balance), reward: Number(task.reward), exhausted, refEvent };
}

// auto / referral: nothing to wait for, check then pay.
const completeDirect = (task, userId, precheck) => run(task.id, async (q) => { const t = await lockTask(q, task.id); if (precheck) await precheck(q, t); return pay(q, t, userId, null); });

async function isMember(chatId, userId) {
  let m;
  try { m = await call('getChatMember', { chat_id: chatId, user_id: Number(userId) }); }
  catch (e) { console.error('Membership check failed:', e.message); throw new HttpError(503, "We couldn't check this task right now. Please try again later."); }
  return ['creator', 'administrator', 'member'].includes(m.status) || (m.status === 'restricted' && m.is_member);
}

async function alreadyDone(userId, taskId) {
  const r = await query('SELECT 1 FROM xf_users WHERE id=$1 AND $2=ANY(tasks_completed)', [userId, String(taskId)]);
  return r.rowCount > 0;
}
async function assertSlotLeft(task) {
  const lim = Number(task.max_completions || 0);
  if (lim > 0 && (await claimsOf(query, task.id)) >= lim) { await query('DELETE FROM xf_tasks WHERE id=$1', [task.id]).catch(() => {}); throw limitError(); }
}

// ----- timer -----
async function startTimer(task, userId) {
  if (await alreadyDone(userId, task.id)) throw new HttpError(400, 'Task already claimed.');
  const find = () => query("SELECT created_at FROM xf_task_submissions WHERE task_id=$1 AND user_id=$2 AND status IN ('pending','approved')", [task.id, userId]);
  const ex = await find();
  if (ex.rowCount) return ex.rows[0].created_at;
  await assertSlotLeft(task);
  try { return (await query("INSERT INTO xf_task_submissions(task_id,user_id,status) VALUES($1,$2,'pending') RETURNING created_at", [task.id, userId])).rows[0].created_at; }
  catch (e) { if (e.code === '23505') { const again = await find(); if (again.rowCount) return again.rows[0].created_at; } throw e; }
}
const completeTimer = (task, userId) => run(task.id, async (q) => {
  const t = await lockTask(q, task.id);
  const r = await q("SELECT id,EXTRACT(EPOCH FROM (NOW()-created_at)) waited FROM xf_task_submissions WHERE task_id=$1 AND user_id=$2 AND status='pending' FOR UPDATE", [task.id, userId]);
  if (!r.rowCount) throw new HttpError(400, 'Open the task first, then wait for the countdown.');
  const waited = Number(r.rows[0].waited), need = Number(t.timer_seconds);
  if (waited + 1 < need) throw new HttpError(400, `Please wait ${Math.ceil(need - waited)} more second(s).`);
  return pay(q, t, userId, r.rows[0].id);
});

// ----- screenshot -----
async function adminIds() {
  const r = await query('SELECT id FROM xf_admins').catch(() => ({ rows: [] }));
  return [...new Set([...cfg.ADMIN_IDS, ...r.rows.map((x) => String(x.id))])];
}
async function submitScreenshot(task, user, image, mime) {
  if (await alreadyDone(user.id, task.id)) throw new HttpError(400, 'Task already claimed.');
  await assertSlotLeft(task);
  try {
    await query("INSERT INTO xf_task_submissions(task_id,user_id,status,image,mime) VALUES($1,$2,'pending',$3,$4)", [task.id, user.id, image, mime]);
  } catch (e) {
    if (e.code === '23505') throw new HttpError(409, 'Your screenshot for this task is already waiting for review.');
    throw e;
  }
  adminIds().then((ids) => ids.forEach((id) => notify(id, `📸 New screenshot to review\nTask: ${task.title}\nFrom: ${user.first_name || 'User'}${user.username ? ' @' + user.username : ''}\nOpen the Admin panel → Proofs.`)));
}
async function reviewScreenshot(id, adminId, action, note) {
  const info = {};
  const out = await run(0, async (q) => {
    const r = await q("SELECT * FROM xf_task_submissions WHERE id=$1 AND status='pending' AND image IS NOT NULL FOR UPDATE", [id]);
    if (!r.rowCount) throw new HttpError(404, 'Pending screenshot not found (it may already be reviewed).');
    const s = r.rows[0];
    info.userId = s.user_id; info.taskId = s.task_id;
    if (action === 'reject') {
      const tt = await q('SELECT title FROM xf_tasks WHERE id=$1', [s.task_id]);
      info.title = tt.rows[0] ? tt.rows[0].title : 'task';
      await q("UPDATE xf_task_submissions SET status='rejected',reviewed_at=NOW(),reviewed_by=$2,note=$3 WHERE id=$1", [id, adminId, note]);
      return { rejected: true };
    }
    const t = await lockTask(q, s.task_id, false);
    info.title = t.title; info.reward = Number(t.reward);
    await q('UPDATE xf_task_submissions SET reviewed_by=$2 WHERE id=$1', [id, adminId]);
    const paid = await pay(q, t, s.user_id, id);
    if (paid.exhausted) info.exhausted = true;
    return { ...paid, exhausted: false };
  }).catch(async (e) => { if (e.limitReached && info.taskId) await query('DELETE FROM xf_tasks WHERE id=$1', [info.taskId]).catch(() => {}); throw e; });
  if (info.exhausted) await query('DELETE FROM xf_tasks WHERE id=$1', [info.taskId]).catch(() => {});
  if (action === 'reject') alertUser(info.userId, `❌ Your screenshot for “${info.title}” was rejected.${note ? '\n\nReason: ' + note : ''}\n\nYou can upload a new screenshot from the Earn page.`);
  else { const msg=await message('task_approved_message',{task:info.title,reward:naira(info.reward)}); alertUser(info.userId,msg.text,msg.entities?.length?{entities:msg.entities}:{}); }
  return out;
}

module.exports = { isMember, completeDirect, startTimer, completeTimer, submitScreenshot, reviewScreenshot, alreadyDone, assertSlotLeft };
