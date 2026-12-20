const { Pool } = require('pg');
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
 CREATE TABLE IF NOT EXISTS xf_admins(id BIGINT PRIMARY KEY,added_by BIGINT,created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS xf_broadcasts(id BIGSERIAL PRIMARY KEY,admin_id BIGINT,text TEXT NOT NULL,photo_url TEXT DEFAULT '',buttons JSONB NOT NULL DEFAULT '[]',total INT NOT NULL DEFAULT 0,sent INT NOT NULL DEFAULT 0,failed INT NOT NULL DEFAULT 0,status TEXT NOT NULL DEFAULT 'running',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());
 CREATE TABLE IF NOT EXISTS xf_audit(id BIGSERIAL PRIMARY KEY,admin_id BIGINT,action TEXT NOT NULL,detail TEXT DEFAULT '',created_at TIMESTAMPTZ NOT NULL DEFAULT NOW());`);
 await query("UPDATE xf_broadcasts SET status='error' WHERE status='running'");
 const defaults={maintenance:false,referral_bonus:50,daily_withdrawal_limit:5000,minimum_tasks:0,withdrawals_enabled:true,welcome_text:'Earn airtime by completing tasks and inviting friends.',app_name:'Xmas Flex',required_channels:[]};
 for(const [k,v] of Object.entries(defaults)) await query('INSERT INTO xf_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[k,JSON.stringify(v)]);
 await query("UPDATE xf_settings SET value='\"Xmas Flex\"'::jsonb WHERE key='app_name' AND value='\"Revolt Airtime\"'::jsonb");
 const c=await query('SELECT COUNT(*)::int n FROM xf_tasks');
 if(!c.rows[0].n) await query('INSERT INTO xf_tasks(title,description,reward,task_type) VALUES ($1,$2,$3,$4),($5,$6,$7,$8)', ['Welcome to Xmas Flex','Explore your new rewards app.',25,'once','Invite a friend','Invite at least one friend to Xmas Flex.',50,'referral']);
}
async function setting(k,d=null){const r=await query('SELECT value FROM xf_settings WHERE key=$1',[k]);return r.rowCount?r.rows[0].value:d;}
async function setSetting(k,v){await query('INSERT INTO xf_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[k,JSON.stringify(v)]);}
module.exports={pool,query,tx,init,setting,setSetting,audit};
