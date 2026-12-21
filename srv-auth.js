const crypto=require('crypto'); const cfg=require('./srv-config'); const {query,setting}=require('./srv-db'); const {HttpError}=require('./srv-errors');
function verify(raw){if(!cfg.BOT_TOKEN||!raw)throw new HttpError(401,'Open Xmas Flex inside Telegram.');const p=new URLSearchParams(raw),hash=p.get('hash');if(!hash)throw new HttpError(401,'Invalid Telegram session.');p.delete('hash');const data=[...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join('\n');const secret=crypto.createHmac('sha256','WebAppData').update(cfg.BOT_TOKEN).digest();const calc=crypto.createHmac('sha256',secret).update(data).digest('hex');const a=Buffer.from(calc,'hex'),b=Buffer.from(hash,'hex');if(a.length!==b.length||!crypto.timingSafeEqual(a,b))throw new HttpError(401,'Telegram verification failed.');const age=Date.now()/1000-Number(p.get('auth_date')||0);if(age<0||age>86400)throw new HttpError(401,'Telegram session expired. Reopen the app.');let user;try{user=JSON.parse(p.get('user')||'null')}catch{}if(!user?.id)throw new HttpError(401,'Telegram user missing.');user.__start=p.get('start_param')||'';return user;}

// Every request: verify Telegram, make sure the user row exists, and attach the inviter.
// A user can be attached to an inviter only until they first reach the dashboard (entered_at), so existing users
// can't be re-assigned, but someone who opened the app earlier and never got past the channel check still counts.
// The reward itself is NOT paid here: it is paid by srv-referral.onEnter once they join all channels and enter the dashboard.
async function auth(req,res,next){try{
  const raw=(req.headers.authorization||'').replace(/^tma\s+/i,'');
  const tg=verify(raw),id=String(tg.id);
  const start=tg.__start||req.headers['x-telegram-start-param']||'';
  const m=/^ref_(\d{1,15})$/.exec(start);
  await query("INSERT INTO xf_users(id,first_name,last_name,username,photo_url) VALUES($1,$2,$3,$4,$5) ON CONFLICT(id) DO UPDATE SET last_seen=NOW(),first_name=EXCLUDED.first_name,last_name=EXCLUDED.last_name,username=EXCLUDED.username,photo_url=CASE WHEN EXCLUDED.photo_url<>'' THEN EXCLUDED.photo_url ELSE xf_users.photo_url END",[id,tg.first_name||'',tg.last_name||'',tg.username||'',tg.photo_url||'']);
  let u=(await query('SELECT * FROM xf_users WHERE id=$1',[id])).rows[0];
  if(!u.entered_at&&!u.referred_by){
    const cand=(m&&m[1]!==id)?m[1]:(u.pending_ref&&String(u.pending_ref)!==id?String(u.pending_ref):null);
    if(cand){
      const up=await query('UPDATE xf_users SET referred_by=$2 WHERE id=$1 AND referred_by IS NULL AND entered_at IS NULL AND EXISTS(SELECT 1 FROM xf_users r WHERE r.id=$2 AND r.referred_by IS DISTINCT FROM $1::bigint) RETURNING *',[id,cand]);
      if(up.rowCount)u=up.rows[0];
    }
  }
  req.user=u;req.tgUser=tg;req.isEnvAdmin=cfg.ADMIN_IDS.includes(id);
  req.isAdmin=req.isEnvAdmin||(await query('SELECT 1 FROM xf_admins WHERE id=$1',[id])).rowCount>0;
  if(!req.isAdmin&&await setting('maintenance',false))throw new HttpError(503,'Xmas Flex is under maintenance. Please check back soon.');
  // One account per device: the first account seen on a device keeps it, later ones are banned.
  // IP is only recorded for the admin: many people share one mobile network IP, so it never bans by itself.
  const ip=String(req.ip||'').slice(0,64),device=String(req.headers['x-device-id']||'');
  await query('UPDATE xf_users SET last_ip=$2 WHERE id=$1',[id,ip]);
  if(!req.isAdmin&&/^[a-f0-9-]{16,64}$/i.test(device)){
    await query('INSERT INTO xf_devices(device_id,user_id,ip) VALUES($1,$2,$3) ON CONFLICT(device_id,user_id) DO UPDATE SET ip=EXCLUDED.ip',[device,id,ip]);
    if(!u.banned&&!u.multi_exempt){
      const first=(await query('SELECT user_id FROM xf_devices WHERE device_id=$1 ORDER BY first_seen,user_id LIMIT 1',[device])).rows[0];
      if(String(first.user_id)!==id){await query("UPDATE xf_users SET banned=TRUE,ban_reason=$2 WHERE id=$1",[id,'Multiple accounts on one device (first account: '+first.user_id+')']);u.banned=true}
    }
  }
  if(req.user.banned)throw new HttpError(403,'Your account is restricted.');
  next();
}catch(e){next(e)}}
function admin(req,res,next){if(!req.isAdmin)return next(new HttpError(403,'Admin access only.'));next();}
module.exports={auth,admin};
