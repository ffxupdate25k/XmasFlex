const { Pool } = require('pg');
const { categorizeTask } = require('./srv-task-rules');
const pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_URL && !/localhost|127\.0\.0\.1/.test(process.env.DATABASE_URL) ? { rejectUnauthorized:false } : false });
const query=(sql,args=[])=>pool.query(sql,args);
// Run fn(q) on ONE dedicated connection inside a transaction (pool.query would use a different connection per call).
async function tx(fn){const c=await pool.connect();try{await c.query('BEGIN');const out=await fn((sql,args=[])=>c.query(sql,args));await c.query('COMMIT');return out}catch(e){try{await c.query('ROLLBACK')}catch{}throw e}finally{c.release()}}
async function audit(adminId,action,detail=''){try{await query('INSERT INTO xf_audit(admin_id,action,detail) VALUES($1,$2,$3)',[adminId,action,String(detail).slice(0,300)])}catch(e){console.error('audit:',e.message)}}
async function init(){
 await query(`CREATE TABLE IF NOT EXISTS xf_users(id BIGINT PRIMARY KEY,first_name TEXT DEFAULT '',last_name TEXT DEFAULT '',username TEXT DEFAULT '',balance BIGINT NOT NULL DEFAULT 0,total_earned BIGINT NOT NULL DEFAULT 0,referrals INT NOT NULL DEFAULT 0,referred_by BIGINT,tasks_completed TEXT[] NOT NULL DEFAULT '{}',banned BOOLEAN NOT NULL DEFAULT FALSE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS xf_settings(key TEXT PRIMARY KEY,value JSONB NOT NULL);
 CREATE TABLE IF NOT EXISTS xf_tasks(id BIGSERIAL PRIMARY KEY,title TEXT NOT NULL,description TEXT DEFAULT '',reward BIGINT NOT NULL DEFAULT 0,link TEXT DEFAULT '',task_type TEXT NOT NULL DEFAULT 'once',active BOOLEAN NOT NULL DEFAULT TRUE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS xf_withdrawals(id BIGSERIAL PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES xf_users(id),network TEXT NOT NULL,phone TEXT NOT NULL,amount BIGINT NOT NULL,status TEXT NOT NULL DEFAULT 'pending',admin_note TEXT DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),reviewed_at TIMESTAMPTZ);
 CREATE TABLE IF NOT EXISTS xf_activity(id BIGSERIAL PRIMARY KEY,user_id BIGINT NOT NULL REFERENCES xf_users(id),title TEXT NOT NULL,description TEXT DEFAULT '',amount BIGINT NOT NULL DEFAULT 0,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS xf_gift_codes(code TEXT PRIMARY KEY,reward BIGINT NOT NULL,uses_left INT NOT NULL,active BOOLEAN NOT NULL DEFAULT TRUE,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS xf_gift_claims(code TEXT REFERENCES xf_gift_codes(code),user_id BIGINT REFERENCES xf_users(id),created_at TIMESTAMPTZ DEFAULT NOW(),PRIMARY KEY(code,user_id));`);
 await query(`ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS last_seen TIMESTAMPTZ DEFAULT NOW();
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS photo_url TEXT NOT NULL DEFAULT '';
 CREATE TABLE IF NOT EXISTS xf_admins(id BIGINT PRIMARY KEY,added_by BIGINT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS xf_broadcasts(id BIGSERIAL PRIMARY KEY,admin_id BIGINT,text TEXT NOT NULL,photo_url TEXT DEFAULT '',buttons JSONB NOT NULL DEFAULT '[]',total INT NOT NULL DEFAULT 0,sent INT NOT NULL DEFAULT 0,failed INT NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'running',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS xf_audit(id BIGSERIAL PRIMARY KEY,admin_id BIGINT,action TEXT NOT NULL,detail TEXT DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`);

 // Safety net: make sure every column the admin panel reads exists, even if the tables were first created by an older version of this app.
 await query(`ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS banned BOOLEAN NOT NULL DEFAULT FALSE;
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS referred_by BIGINT;
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS referrals INT NOT NULL DEFAULT 0;
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS total_earned BIGINT NOT NULL DEFAULT 0;
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS tasks_completed TEXT[] NOT NULL DEFAULT '{}';
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
 ALTER TABLE xf_tasks ADD COLUMN IF NOT EXISTS link TEXT DEFAULT '';
 ALTER TABLE xf_tasks ADD COLUMN IF NOT EXISTS task_type TEXT NOT NULL DEFAULT 'once';
 ALTER TABLE xf_tasks ADD COLUMN IF NOT EXISTS active BOOLEAN NOT NULL DEFAULT TRUE;
 ALTER TABLE xf_withdrawals ADD COLUMN IF NOT EXISTS admin_note TEXT DEFAULT '';
 ALTER TABLE xf_withdrawals ADD COLUMN IF NOT EXISTS reviewed_at TIMESTAMPTZ;
 ALTER TABLE xf_withdrawals ADD COLUMN IF NOT EXISTS fee_percent NUMERIC(5,2) NOT NULL DEFAULT 0;
 ALTER TABLE xf_withdrawals ADD COLUMN IF NOT EXISTS fee_amount BIGINT NOT NULL DEFAULT 0;
 ALTER TABLE xf_withdrawals ADD COLUMN IF NOT EXISTS payout_amount BIGINT NOT NULL DEFAULT 0;`);
 // Task system (ported from NexBit): verification type, countdown, channel check, order, completion limit, phase.
 await query(`ALTER TABLE xf_tasks ADD COLUMN IF NOT EXISTS verify_type TEXT NOT NULL DEFAULT 'timer';
 ALTER TABLE xf_tasks ADD COLUMN IF NOT EXISTS chat_id TEXT NOT NULL DEFAULT '';
 ALTER TABLE xf_tasks ADD COLUMN IF NOT EXISTS timer_seconds INT NOT NULL DEFAULT 10;
 ALTER TABLE xf_tasks ADD COLUMN IF NOT EXISTS sort_order INT NOT NULL DEFAULT 0;
 ALTER TABLE xf_tasks ADD COLUMN IF NOT EXISTS max_completions INT NOT NULL DEFAULT 0;
 ALTER TABLE xf_tasks ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'external';
 ALTER TABLE xf_tasks DROP CONSTRAINT IF EXISTS xf_tasks_verify_type_check;
 ALTER TABLE xf_tasks ADD CONSTRAINT xf_tasks_verify_type_check CHECK (verify_type IN ('timer','auto','screenshot','referral'));
 CREATE TABLE IF NOT EXISTS xf_task_submissions(id BIGSERIAL PRIMARY KEY,task_id BIGINT NOT NULL REFERENCES xf_tasks(id) ON DELETE CASCADE,user_id BIGINT NOT NULL REFERENCES xf_users(id),status TEXT NOT NULL CHECK(status IN('pending','approved','rejected')),image BYTEA,mime TEXT,note TEXT DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),reviewed_at TIMESTAMPTZ,reviewed_by BIGINT);
 CREATE UNIQUE INDEX IF NOT EXISTS xf_submissions_active_uniq ON xf_task_submissions(task_id,user_id) WHERE status IN ('pending','approved');
 CREATE INDEX IF NOT EXISTS xf_submissions_status_idx ON xf_task_submissions(status,id);
 UPDATE xf_tasks SET sort_order=id WHERE sort_order=0;`);
 // Referral steps + Telegram alerts (v2).
 await query(`ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS ref_stage SMALLINT NOT NULL DEFAULT 0;
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS entered_at TIMESTAMPTZ;
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS pending_ref BIGINT;
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS bot_started BOOLEAN NOT NULL DEFAULT FALSE;
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS notify_on BOOLEAN NOT NULL DEFAULT TRUE;
 CREATE INDEX IF NOT EXISTS xf_users_referred_by_idx ON xf_users(referred_by);`);
 if(!(await query("SELECT 1 FROM xf_settings WHERE key='refs_v2'")).rowCount){ // one time: everyone already in the app is "entered", and referrals paid under the old rules are finished
  await query('UPDATE xf_users SET entered_at=created_at WHERE entered_at IS NULL');
  await query('UPDATE xf_users SET ref_stage=2 WHERE referred_by IS NOT NULL');
  await query("INSERT INTO xf_settings(key,value) VALUES('refs_v2','true') ON CONFLICT(key) DO NOTHING");
 }
 const migrated=await query("SELECT 1 FROM xf_settings WHERE key='tasks_v2'");
 if(!migrated.rowCount){ // one time: the old 'referral' task type becomes the 'referral' verification
  await query("UPDATE xf_tasks SET verify_type='referral' WHERE task_type='referral'");
  await query("INSERT INTO xf_settings(key,value) VALUES('tasks_v2','true') ON CONFLICT(key) DO NOTHING");
 }
 for(const t of (await query('SELECT id,verify_type,link FROM xf_tasks')).rows){const c=categorizeTask(t);await query('UPDATE xf_tasks SET category=$2 WHERE id=$1 AND category<>$2',[t.id,c])}
 await query("UPDATE xf_broadcasts SET status='error' WHERE status='running'");
 await query(`ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS last_ip TEXT NOT NULL DEFAULT '';
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS ban_reason TEXT NOT NULL DEFAULT '';
 ALTER TABLE xf_users ADD COLUMN IF NOT EXISTS multi_exempt BOOLEAN NOT NULL DEFAULT FALSE;
 CREATE TABLE IF NOT EXISTS xf_devices(device_id TEXT NOT NULL,user_id BIGINT NOT NULL,ip TEXT NOT NULL DEFAULT '',first_seen TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(device_id,user_id));`);
 const hasRef=await query("SELECT 1 FROM information_schema.columns WHERE table_name='xf_users' AND column_name='ref_paid'");
 if(!hasRef.rowCount)await tx(async q=>{
  await q('ALTER TABLE xf_users ADD COLUMN ref_paid BIGINT NOT NULL DEFAULT 0, ADD COLUMN ref_left BIGINT NOT NULL DEFAULT 0, ADD COLUMN ref_channels JSONB');
  // existing referrals: estimate what was paid from the current reward settings, and treat today's channels as joined
  const v={};(await q('SELECT key,value FROM xf_settings')).rows.forEach(x=>{v[x.key]=x.value});
  const n=x=>Math.max(0,Math.floor(Number(x)||0)),two=v.referral_mode==='two';
  await q('UPDATE xf_users SET ref_paid=CASE WHEN ref_stage=1 THEN $1::bigint ELSE $2::bigint END WHERE referred_by IS NOT NULL AND ref_stage>=1',[n(v.referral_step1_bonus),two?n(v.referral_step1_bonus)+n(v.referral_step2_bonus):n(v.referral_bonus??50)]);
  const keys=(Array.isArray(v.required_channels)?v.required_channels:[]).map(c=>typeof c==='string'?'@'+c.replace(/^@/,''):String(c.id||(c.username?'@'+String(c.username).replace(/^@/,''):''))).filter(Boolean);
  await q('UPDATE xf_users SET ref_channels=$1::jsonb WHERE referred_by IS NOT NULL AND ref_stage>=1',[JSON.stringify(keys)]);
 });
 const defaults={maintenance:false,referral_bonus:50,daily_withdrawal_limit:5000,minimum_withdrawal:300,minimum_tasks:0,withdrawal_cooldown_minutes:0,withdrawals_enabled:true,contest_active:false,contest_started_at:null,contest_ended_at:null,welcome_text:'Earn airtime by completing tasks and inviting friends.',app_name:'Xmas Flex',required_channels:[],referral_mode:'one',referral_step1_bonus:25,referral_step2_bonus:25,referral_tasks_required:3};
 for(const [k,v] of Object.entries(defaults)) await query('INSERT INTO xf_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[k,JSON.stringify(v)]);
 await query("UPDATE xf_settings SET value='\"Xmas Flex\"'::jsonb WHERE key='app_name' AND value='\"Revolt Airtime\"'::jsonb");
 const seeded=await query("SELECT 1 FROM xf_settings WHERE key='tasks_seeded'");
 if(!seeded.rowCount){
  const c=await query('SELECT COUNT(*)::int n FROM xf_tasks');
  if(!c.rows[0].n) await query('INSERT INTO xf_tasks(title,description,reward,task_type,verify_type,sort_order) VALUES ($1,$2,$3,$4,$5,1),($6,$7,$8,$9,$10,2)', ['Welcome to Xmas Flex','Explore your new rewards app.',25,'once','timer','Invite a friend','Invite at least one friend to Xmas Flex.',50,'referral','referral']);
  await query("INSERT INTO xf_settings(key,value) VALUES('tasks_seeded','true') ON CONFLICT(key) DO NOTHING");
 }
 // One-time: every current task pays ₦50, and ₦50 per completed task is taken back from each user (never below 0).
 await tx(async q=>{
  const first=await q("INSERT INTO xf_settings(key,value) VALUES('task_reward_50_applied','true') ON CONFLICT(key) DO NOTHING RETURNING key");
  if(!first.rowCount)return;
  await q('UPDATE xf_tasks SET reward=50');
  await q(`INSERT INTO xf_activity(user_id,title,description,amount) SELECT id,'Task reward correction',cardinality(tasks_completed)||' tasks x 50',-LEAST(balance,50*cardinality(tasks_completed)) FROM xf_users WHERE cardinality(tasks_completed)>0 AND balance>0`);
  await q('UPDATE xf_users SET balance=GREATEST(0,balance-50*cardinality(tasks_completed)),total_earned=GREATEST(0,total_earned-50*cardinality(tasks_completed)) WHERE cardinality(tasks_completed)>0');
 });
}
async function setting(k,d=null){const r=await query('SELECT value FROM xf_settings WHERE key=$1',[k]);return r.rowCount?r.rows[0].value:d;}
async function setSetting(k,v){await query('INSERT INTO xf_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[k,JSON.stringify(v)]);}
module.exports={pool,query,tx,init,setting,setSetting,audit};
