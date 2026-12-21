// Admin API. Every route here is already behind auth + admin guard (see srv-index.js).
const express=require('express'),router=express.Router();
const cfg=require('./srv-config');const {query,tx,setting,setSetting,audit}=require('./srv-db');const {HttpError}=require('./srv-errors');
const {call}=require('./srv-telegram');const broadcast=require('./srv-broadcast');
const taskSvc=require('./srv-tasks');const {categorizeTask,normalizeChat,normalizeLink}=require('./srv-task-rules');
const wrap=fn=>(req,res,next)=>fn(req,res).catch(next);
const {notifyUser}=require('./srv-notify');const {message}=require('./srv-messages'); // honours the user's alerts switch
const isId=v=>/^\d{1,15}$/.test(String(v));
const clean=(v,n)=>String(v??'').trim().slice(0,n);

// ---------- Overview ----------
router.get('/overview',wrap(async(req,res)=>{
  const [u,wd,tk,gc,days,top,pp]=await Promise.all([
    query(`SELECT COUNT(*)::int users,
      COUNT(*) FILTER(WHERE created_at>NOW()-INTERVAL '24 hours')::int new24,
      COUNT(*) FILTER(WHERE last_seen>NOW()-INTERVAL '24 hours')::int active24,
      COUNT(*) FILTER(WHERE banned)::int banned,
      COALESCE(SUM(balance),0)::bigint balance,COALESCE(SUM(total_earned),0)::bigint earned,COALESCE(SUM(referrals),0)::int referrals FROM xf_users`),
    query("SELECT status,COUNT(*)::int n,COALESCE(SUM(amount),0)::bigint amount FROM xf_withdrawals GROUP BY status"),
    query('SELECT COUNT(*)::int n FROM xf_tasks WHERE active'),
    query('SELECT COUNT(*)::int n FROM xf_gift_codes WHERE active AND uses_left>0'),
    query(`SELECT to_char(d,'Dy') AS day,COUNT(u.id)::int AS n FROM generate_series(CURRENT_DATE-6,CURRENT_DATE,'1 day') d LEFT JOIN xf_users u ON u.created_at::date=d::date GROUP BY d ORDER BY d`),
    query('SELECT id,first_name,username,referrals FROM xf_users WHERE referrals>0 ORDER BY referrals DESC LIMIT 5'),
    query("SELECT COUNT(*)::int AS n FROM xf_task_submissions WHERE status='pending' AND image IS NOT NULL")
  ]);
  const by=s=>{const r=wd.rows.find(x=>x.status===s);return{count:r?r.n:0,amount:r?Number(r.amount):0}};
  const x=u.rows[0];
  res.json({users:x.users,new24:x.new24,active24:x.active24,banned:x.banned,totalBalance:Number(x.balance),totalEarned:Number(x.earned),referrals:x.referrals,
    pending:by('pending'),approved:by('approved'),rejected:by('rejected'),activeTasks:tk.rows[0].n,pendingProofs:pp.rows[0].n,activeCodes:gc.rows[0].n,signups:days.rows,topReferrers:top.rows});
}));

// ---------- Settings ----------
const SETTING_KEYS=['referral_mode','referral_bonus','referral_step1_bonus','referral_step2_bonus','referral_tasks_required','daily_withdrawal_limit','minimum_withdrawal','withdrawal_amounts','minimum_tasks','withdrawal_cooldown_minutes','withdrawals_enabled','maintenance','welcome_text','app_name','withdrawal_fee_percent','geodnatech_network_ids','contest_active','contest_started_at','contest_ended_at','start_message','referral_message','withdrawal_message','task_approved_message','loading_profile_photo'];
router.get('/settings',wrap(async(req,res)=>{const o={};for(const k of SETTING_KEYS)o[k]=await setting(k);const defaults={MTN:'1',Glo:'2','9mobile':'3',Airtel:'4'};o.geodnatech_network_ids={...defaults,...(o.geodnatech_network_ids||{})};o.geodnatech_token_set=!!(await setting('geodnatech_api_token',''));o.geodnatech_api_token='';res.json(o)}));
router.post('/settings',wrap(async(req,res)=>{
  const b=req.body||{};
  if(b.referral_mode!==undefined){if(!['one','two'].includes(b.referral_mode))throw new HttpError(400,'Referral reward must be one step or two steps.');await setSetting('referral_mode',b.referral_mode)}
  if(b.referral_tasks_required!==undefined){const v=Number(b.referral_tasks_required);if(!Number.isSafeInteger(v)||v<1)throw new HttpError(400,'Required tasks must be 1 or more.');await setSetting('referral_tasks_required',v)}
  for(const k of ['referral_bonus','referral_step1_bonus','referral_step2_bonus','daily_withdrawal_limit','minimum_withdrawal','minimum_tasks','withdrawal_fee_percent','withdrawal_cooldown_minutes'])if(b[k]!==undefined){const v=Number(b[k]);if(!Number.isSafeInteger(v)||v<0||(k==='withdrawal_fee_percent'&&v>100))throw new HttpError(400,k==='withdrawal_fee_percent'?'Withdrawal fee must be between 0 and 100%.':'Numeric settings must be zero or higher.');await setSetting(k,v)}
  for(const k of ['withdrawals_enabled','maintenance'])if(b[k]!==undefined)await setSetting(k,!!b[k]);
  if(b.geodnatech_api_token!==undefined){const token=clean(b.geodnatech_api_token,300);if(token)await setSetting('geodnatech_api_token',token)}
  if(b.geodnatech_network_ids!==undefined){const ids=b.geodnatech_network_ids||{};const out={};for(const n of ['MTN','Airtel','Glo','9mobile']){const v=String(ids[n]??'').trim();if(v&&!/^\d{1,10}$/.test(v))throw new HttpError(400,'Network IDs must be numeric.');out[n]=v}await setSetting('geodnatech_network_ids',out)}
  if(b.withdrawal_amounts!==undefined){const list=Array.isArray(b.withdrawal_amounts)?b.withdrawal_amounts.map(Number):[];if(!list.length||list.length>8||list.some(v=>!Number.isSafeInteger(v)||v<1))throw new HttpError(400,'Enter 1 to 8 whole amounts, separated by commas.');await setSetting('withdrawal_amounts',[...new Set(list)].sort((x,y)=>x-y))}
  if(b.welcome_text!==undefined)await setSetting('welcome_text',clean(b.welcome_text,500));
  if(b.loading_profile_photo!==undefined){const photo=String(b.loading_profile_photo||'');if(photo&&(!/^data:image\/(jpeg|png|webp);base64,/i.test(photo)||photo.length>900000))throw new HttpError(400,'Loading photo must be a JPG, PNG or WebP image under 650 KB.');await setSetting('loading_profile_photo',photo)}
  for(const k of ['start_message','referral_message','withdrawal_message','task_approved_message'])if(b[k]!==undefined)await setSetting(k,String(b[k]).slice(0,1500));
  if(b.app_name!==undefined)await setSetting('app_name',clean(b.app_name,60)||'Xmas Flex');
  await audit(req.user.id,'Settings updated',Object.keys(b).join(', '));
  res.json({ok:true});
}));

// ---------- Required channels ----------
const chanName=raw=>String(raw||'').trim().replace(/^https?:\/\/(www\.)?(t|telegram)\.me\//i,'').replace(/^@/,'').replace(/[?#/].*$/,'');
// Stored channels can be objects ({id,username,title,inviteLink}) or, from older versions, plain strings.
const chanOf=raw=>typeof raw==='string'?{id:'',username:chanName(raw),title:chanName(raw)}:(raw||{});
const chanId=c=>String(c.id||'').trim().toLowerCase();
const chanUser=c=>String(c.username||'').replace(/^@/,'').trim().toLowerCase();
// The identity of a channel exactly as it is STORED (what Remove must send back).
const chanKey=raw=>{const c=chanOf(raw);return chanId(c)||chanUser(c)||String(c.title||'').trim().toLowerCase()};
const sameChannel=(a,b)=>{a=chanOf(a);b=chanOf(b);return (!!chanId(a)&&chanId(a)===chanId(b))||(!!chanUser(a)&&chanUser(a)===chanUser(b))};
router.get('/channels',wrap(async(req,res)=>{
  const list=await setting('required_channels',[]);let me=null;try{me=await call('getMe')}catch{}
  const out=await Promise.all(list.map(async raw=>{const c=chanOf(raw);const key=chanKey(raw);const chatId=c.id||(c.username?'@'+String(c.username).replace(/^@/,''):'');
    if(!chatId)return{...c,key,title:c.title||'Channel',found:false,botAdmin:false};
    try{const chat=await call('getChat',{chat_id:chatId});let botAdmin=false;if(me){try{const m=await call('getChatMember',{chat_id:chatId,user_id:me.id});botAdmin=['administrator','creator'].includes(m.status)}catch{}}return{...c,key,id:String(c.id||chat.id||''),username:String(c.username||chat.username||''),title:String(c.title||chat.title||c.username||'Channel'),found:true,botAdmin}}
    catch{return{...c,key,title:c.title||c.username||c.id||'Channel',found:false,botAdmin:false}}}));
  res.json({channels:out});
}));
router.post('/channels',wrap(async(req,res)=>{
  const rawId=String(req.body.id||'').trim(),username=chanName(req.body.username||req.body.channel||''),display=String(req.body.title||'').trim(),inviteLink=String(req.body.inviteLink||'').trim();
  if(!rawId&&!username)throw new HttpError(400,'Enter a Telegram channel ID or public username.');
  if(username&&!/^[A-Za-z][A-Za-z0-9_]{3,31}$/.test(username))throw new HttpError(400,'Enter a valid public channel username.');
  if(rawId&&!/^-100\d{5,}$/.test(rawId))throw new HttpError(400,'Channel ID should be a Telegram supergroup/channel ID starting with -100.');
  if(inviteLink&&!/^https?:\/\//i.test(inviteLink))throw new HttpError(400,'The invite link must start with https://');
  const chatId=rawId||'@'+username;let chat;try{chat=await call('getChat',{chat_id:chatId})}catch{throw new HttpError(400,"Telegram can't find this channel. Check the ID/username and make sure the bot can access it.")}
  const item={id:String(rawId||chat.id),username:username||chat.username||'',title:display||chat.title||username||rawId,inviteLink};
  const list=await setting('required_channels',[]);
  if(list.some(x=>sameChannel(x,item)))throw new HttpError(400,'That channel is already added.');
  if(list.length>=30)throw new HttpError(400,'Maximum 30 channels.');
  await setSetting('required_channels',[...list,item]);await audit(req.user.id,'Channel added',item.title);res.json({ok:true,channel:item});
}));
router.delete('/channels/:name',wrap(async(req,res)=>{
  let target=String(req.params.name||'');try{target=decodeURIComponent(target)}catch{}
  target=target.replace(/^@/,'').trim().toLowerCase();
  if(!target)throw new HttpError(400,'No channel was given.');
  const list=await setting('required_channels',[]);
  const hit=(x)=>{const c=chanOf(x);return chanId(c)===target||chanUser(c)===target||(!chanId(c)&&!chanUser(c)&&String(c.title||'').trim().toLowerCase()===target)};
  let kept=list.filter(x=>!hit(x));
  if(kept.length===list.length){
    // Older entries were saved with only a username, but the admin list shows the numeric ID Telegram reports for them. Match through Telegram.
    const drop=await Promise.all(list.map(async x=>{const c=chanOf(x);if(chanId(c)||!chanUser(c))return false;try{const chat=await call('getChat',{chat_id:'@'+chanUser(c)});return String(chat.id).toLowerCase()===target}catch{return false}}));
    kept=list.filter((_,i)=>!drop[i]);
  }
  if(kept.length===list.length)throw new HttpError(404,'That channel was not found. It may already have been removed.');
  await setSetting('required_channels',kept);await audit(req.user.id,'Channel removed',target);
  res.json({ok:true,removed:list.length-kept.length,channels:kept});
}));

// ---------- Users ----------
router.get('/users',wrap(async(req,res)=>{
  const q=clean(req.query.q,60),filter=req.query.filter==='banned'?'AND banned':'';
  const sort={balance:'balance DESC',referrals:'referrals DESC',active:'last_seen DESC NULLS LAST'}[req.query.sort]||'created_at DESC';
  const offset=Math.max(0,Number(req.query.offset)||0);
  const where=`WHERE ($1='' OR id::text ILIKE '%'||$1||'%' OR username ILIKE '%'||$1||'%' OR first_name ILIKE '%'||$1||'%') ${filter}`;
  const [r,c]=await Promise.all([
    query(`SELECT id,first_name,last_name,username,balance,total_earned,referrals,banned,ban_reason,created_at,last_seen FROM xf_users ${where} ORDER BY ${sort} LIMIT 25 OFFSET $2`,[q,offset]),
    query(`SELECT COUNT(*)::int n FROM xf_users ${where}`,[q])]);
  res.json({users:r.rows,total:c.rows[0].n});
}));
router.get('/users/:id',wrap(async(req,res)=>{
  if(!isId(req.params.id))throw new HttpError(400,'Invalid user ID.');
  const r=await query('SELECT * FROM xf_users WHERE id=$1',[req.params.id]);
  if(!r.rowCount)throw new HttpError(404,'User not found.');
  const u=r.rows[0];
  const [acts,ws,inv,adm]=await Promise.all([
    query('SELECT title,description,amount,created_at FROM xf_activity WHERE user_id=$1 ORDER BY id DESC LIMIT 15',[u.id]),
    query('SELECT id,network,phone,amount,status,created_at FROM xf_withdrawals WHERE user_id=$1 ORDER BY id DESC LIMIT 10',[u.id]),
    u.referred_by?query('SELECT id,first_name,username FROM xf_users WHERE id=$1',[u.referred_by]):{rows:[]},
    query('SELECT 1 FROM xf_admins WHERE id=$1',[u.id])]);
  const [dev,sameIp]=await Promise.all([
    query('SELECT DISTINCT u2.id,u2.first_name FROM xf_devices a JOIN xf_devices b ON b.device_id=a.device_id AND b.user_id<>a.user_id JOIN xf_users u2 ON u2.id=b.user_id WHERE a.user_id=$1 LIMIT 20',[u.id]),
    u.last_ip?query('SELECT id,first_name FROM xf_users WHERE last_ip=$1 AND id<>$2 LIMIT 20',[u.last_ip,u.id]):{rows:[]}]);
  res.json({sameDevice:dev.rows,sameIp:sameIp.rows,user:{...u,balance:Number(u.balance),total_earned:Number(u.total_earned),tasks_completed:u.tasks_completed.length},activities:acts.rows,withdrawals:ws.rows,inviter:inv.rows[0]||null,
    isAdmin:adm.rowCount>0||cfg.ADMIN_IDS.includes(String(u.id)),isEnvAdmin:cfg.ADMIN_IDS.includes(String(u.id))});
}));
router.get('/referral-check',wrap(async(req,res)=>res.json(await require('./srv-refcheck').summary())));
router.post('/referral-check',wrap(async(req,res)=>{const rc=require('./srv-refcheck');rc.sweep().catch(e=>console.error(e.message));res.json(await rc.summary())}));
router.post('/users/balance',wrap(async(req,res)=>{
  const id=String(req.body.userId||''),amount=Number(req.body.amount),note=clean(req.body.note,80);
  if(!isId(id)||!Number.isSafeInteger(amount)||amount===0)throw new HttpError(400,'Enter a user ID and non-zero whole-number amount.');
  const bal=await tx(async q=>{
    const r=await q('UPDATE xf_users SET balance=CASE WHEN $2<0 THEN LEAST(balance,GREATEST(0,balance+$2)) ELSE balance+$2 END,total_earned=CASE WHEN $2>0 THEN total_earned+$2 ELSE total_earned END WHERE id=$1 RETURNING balance',[id,amount]);
    if(!r.rowCount)throw new HttpError(404,'User not found.');
    await q('INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,$2,$3,$4)',[id,amount>0?'Admin credit':'Admin balance adjustment',note||'Balance adjusted by admin',amount]);
    return Number(r.rows[0].balance);
  });
  await audit(req.user.id,amount>0?'Balance added':'Balance removed',`user ${id}: ${amount}${note?' ('+note+')':''}`);
  res.json({ok:true,balance:bal});
}));
router.post('/users/:id/ban',wrap(async(req,res)=>{
  if(!isId(req.params.id))throw new HttpError(400,'Invalid user ID.');
  const banned=!!req.body.banned;
  if(banned&&(String(req.user.id)===req.params.id||cfg.ADMIN_IDS.includes(req.params.id)))throw new HttpError(400,'You cannot ban an admin account.');
  const r=await query("UPDATE xf_users SET banned=$2::boolean,ban_reason='',multi_exempt=(multi_exempt OR NOT $2::boolean) WHERE id=$1 RETURNING id,banned",[req.params.id,banned]);
  if(!r.rowCount)throw new HttpError(404,'User not found.');
  await audit(req.user.id,banned?'User banned':'User unbanned','user '+req.params.id);res.json({ok:true,user:r.rows[0]});
}));
router.post('/users/:id/message',wrap(async(req,res)=>{
  const text=clean(req.body.text,1000);if(!text)throw new HttpError(400,'Write a message first.');
  if(!isId(req.params.id))throw new HttpError(400,'Invalid user ID.');
  try{await call('sendMessage',{chat_id:req.params.id,text})}catch(e){throw new HttpError(400,'Could not deliver: '+e.message)}
  await audit(req.user.id,'Message sent','user '+req.params.id);res.json({ok:true});
}));

// ---------- Tasks ----------
// verify_type: timer (countdown), auto (bot checks channel/group), screenshot (admin reviews an upload), referral (needs 1+ invite).
async function validateTask(b){
  const title=clean(b.title,120),description=clean(b.description,500),reward=Number(b.reward);
  const verify=['timer','auto','screenshot','referral'].includes(b.verify_type)?b.verify_type:'timer';
  const link=normalizeLink(b.link),active=b.active!==false;
  const max=Math.max(0,Math.floor(Number(b.max_completions??0)));
  if(!title)throw new HttpError(400,'Enter a task title.');
  if(!Number.isSafeInteger(reward)||reward<0||reward>1000000)throw new HttpError(400,'Enter a valid whole-number reward.');
  if(!Number.isFinite(max))throw new HttpError(400,'Enter a valid completion limit.');
  if(link&&!/^https?:\/\//i.test(link))throw new HttpError(400,'The link must start with https://');
  let chat_id='',timer_seconds=10;
  if(verify==='auto'){
    chat_id=normalizeChat(b.chat_id);
    if(chat_id===null)throw new HttpError(400,'Enter the channel or group as @username (private chats need their numeric ID).');
    try{const me=await call('getMe');const m=await call('getChatMember',{chat_id,user_id:me.id});if(!['administrator','creator'].includes(m.status))throw new HttpError(400,'Make the bot an admin in that channel or group first.')}
    catch(e){if(e instanceof HttpError)throw e;throw new HttpError(400,"The bot can't access that channel or group. Add it as an admin, then try again.")}
  }else if(verify==='timer'||verify==='screenshot'){
    if(!link)throw new HttpError(400,'Add the link users should open for this task.');
  }
  if(verify==='timer'){
    timer_seconds=Math.round(Number(b.timer_seconds));
    if(!Number.isFinite(timer_seconds)||timer_seconds<3||timer_seconds>86400)throw new HttpError(400,'Countdown must be between 3 and 86400 seconds.');
  }
  // The phase is always computed from the link / verify type, never taken from the request.
  return{title,description,reward,link,verify_type:verify,chat_id,timer_seconds,active,max_completions:max,category:categorizeTask({verify_type:verify,link}),task_type:verify==='referral'?'referral':'once'};
}
const TASK_COLS='title,description,reward,link,verify_type,chat_id,timer_seconds,active,max_completions,category,task_type';
const taskArgs=t=>[t.title,t.description,t.reward,t.link,t.verify_type,t.chat_id,t.timer_seconds,t.active,t.max_completions,t.category,t.task_type];
router.get('/tasks',wrap(async(req,res)=>{
  const r=await query(`SELECT t.*,(SELECT COUNT(*)::int FROM xf_users u WHERE t.id::text=ANY(u.tasks_completed)) AS claims,
    (SELECT COUNT(*)::int FROM xf_task_submissions s WHERE s.task_id=t.id AND s.status='pending' AND s.image IS NOT NULL) AS proofs
    FROM xf_tasks t ORDER BY t.sort_order ASC,t.id ASC`);
  res.json({tasks:r.rows.map(t=>({...t,reward:Number(t.reward)}))});
}));
router.post('/tasks',wrap(async(req,res)=>{
  const t=await validateTask(req.body||{});
  const r=await query(`INSERT INTO xf_tasks(${TASK_COLS},sort_order) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,COALESCE((SELECT MAX(sort_order)+1 FROM xf_tasks),1)) RETURNING id`,taskArgs(t));
  await audit(req.user.id,'Task created',t.title);res.json({ok:true,id:r.rows[0].id});
}));
// reorder must be declared before the /:id routes
router.post('/tasks/reorder',wrap(async(req,res)=>{
  const ids=(Array.isArray(req.body?.ids)?req.body.ids:[]).map(x=>parseInt(x,10)).filter(Boolean);
  if(!ids.length)throw new HttpError(400,'No task order was provided.');
  await tx(async q=>{
    const ex=(await q('SELECT id FROM xf_tasks ORDER BY sort_order ASC,id ASC')).rows.map(r=>Number(r.id));
    const u=[...new Set(ids)],ordered=u.concat(ex.filter(x=>!u.includes(x)));
    for(let i=0;i<ordered.length;i++)await q('UPDATE xf_tasks SET sort_order=$1 WHERE id=$2',[i+1,ordered[i]]);
  });
  res.json({ok:true});
}));
router.put('/tasks/:id',wrap(async(req,res)=>{
  const id=parseInt(req.params.id,10);if(!id)throw new HttpError(404,'Task not found.');
  const t=await validateTask(req.body||{});
  const r=await query(`UPDATE xf_tasks SET title=$2,description=$3,reward=$4,link=$5,verify_type=$6,chat_id=$7,timer_seconds=$8,active=$9,max_completions=$10,category=$11,task_type=$12 WHERE id=$1 RETURNING id`,[id,...taskArgs(t)]);
  if(!r.rowCount)throw new HttpError(404,'Task not found.');
  await audit(req.user.id,'Task edited',t.title);res.json({ok:true});
}));
router.post('/tasks/:id/toggle',wrap(async(req,res)=>{
  const r=await query('UPDATE xf_tasks SET active=NOT active WHERE id=$1 RETURNING active,title',[req.params.id]);
  if(!r.rowCount)throw new HttpError(404,'Task not found.');
  await audit(req.user.id,r.rows[0].active?'Task resumed':'Task paused',r.rows[0].title);res.json({ok:true,active:r.rows[0].active});
}));
router.delete('/tasks/:id',wrap(async(req,res)=>{
  const id=String(req.params.id);
  if(!/^\d+$/.test(id))throw new HttpError(400,'Invalid task ID.');
  const r=await tx(async q=>{
    const found=await q('SELECT title FROM xf_tasks WHERE id=$1 FOR UPDATE',[id]);
    if(!found.rowCount)throw new HttpError(404,'Task not found.');
    await q('DELETE FROM xf_task_submissions WHERE task_id=$1',[id]);
    await q('UPDATE xf_users SET tasks_completed=array_remove(tasks_completed,$1)',[id]);
    await q('DELETE FROM xf_tasks WHERE id=$1',[id]);
    return found.rows[0];
  });
  await audit(req.user.id,'Task deleted',r.title);res.json({ok:true,deleted:true,id});
}));

// ---------- Screenshot proofs ----------
router.get('/proofs',wrap(async(req,res)=>{
  const st=['pending','approved','rejected'].includes(req.query.status)?req.query.status:'pending';
  const [r,c]=await Promise.all([
    query(`SELECT s.id,s.status,s.note,s.created_at,s.reviewed_at,s.user_id,u.first_name,u.username,t.title AS task_title,t.reward
      FROM xf_task_submissions s JOIN xf_users u ON u.id=s.user_id JOIN xf_tasks t ON t.id=s.task_id
      WHERE s.status=$1 AND s.image IS NOT NULL ORDER BY s.id ${st==='pending'?'ASC':'DESC'} LIMIT 100`,[st]),
    query("SELECT status,COUNT(*)::int AS n FROM xf_task_submissions WHERE image IS NOT NULL GROUP BY status")]);
  const counts={pending:0,approved:0,rejected:0};c.rows.forEach(x=>counts[x.status]=x.n);
  res.json({proofs:r.rows.map(p=>({...p,reward:Number(p.reward)})),counts});
}));
router.get('/proofs/:id/image',wrap(async(req,res)=>{
  const r=await query('SELECT image,mime FROM xf_task_submissions WHERE id=$1 AND image IS NOT NULL',[parseInt(req.params.id,10)||0]);
  if(!r.rowCount)throw new HttpError(404,'Screenshot not found.');
  res.json({image:`data:${r.rows[0].mime||'image/jpeg'};base64,${r.rows[0].image.toString('base64')}`});
}));
router.post('/proofs/:id/review',wrap(async(req,res)=>{
  const action=req.body.action,note=clean(req.body.note,250),id=parseInt(req.params.id,10);
  if(!id||!['approve','reject'].includes(action))throw new HttpError(400,'Invalid action.');
  await taskSvc.reviewScreenshot(id,req.user.id,action,note);
  await audit(req.user.id,action==='approve'?'Screenshot approved':'Screenshot rejected','#'+id+(note?' ('+note+')':''));
  res.json({ok:true});
}));

// ---------- Geodnatech provider ----------
const geoRequest=async(path,method='GET',body)=>{
  const token=await setting('geodnatech_api_token','');
  if(!token)throw new HttpError(400,'Geodnatech API token is not configured in Admin Settings.');
  const response=await fetch('https://geodnatech.com/api/'+path+'/',{method,headers:{Authorization:'Token '+token,'Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  const raw=await response.text();let data;try{data=JSON.parse(raw)}catch{data={detail:raw.slice(0,500)}};
  if(!response.ok)throw new HttpError(502,'Geodnatech API error ('+response.status+'): '+clean(data.detail||data.message||data.error||'Request failed',300));
  return data;
};
router.get('/geodnatech/balance',wrap(async(req,res)=>{
  const data=await geoRequest('user');
  const findBalance=(o)=>{if(!o||typeof o!=='object')return null;for(const [k,v] of Object.entries(o)){if(/^(balance|wallet_balance|account_balance)$/i.test(k)&&['string','number'].includes(typeof v)&&Number.isFinite(Number(v)))return Number(v);if(v&&typeof v==='object'){const n=findBalance(v);if(n!==null)return n}}return null};
  const balance=findBalance(data);if(balance===null)throw new HttpError(502,'Geodnatech response did not contain a recognizable balance field.');
  res.json({ok:true,balance,currency:String(data.currency||data.data?.currency||'NGN')});
}));

// ---------- Withdrawals ----------
router.get('/withdrawals',wrap(async(req,res)=>{
  const st=['pending','approved','rejected'].includes(req.query.status)?req.query.status:'pending';
  const [r,c]=await Promise.all([
    query('SELECT w.*,u.username,u.first_name FROM xf_withdrawals w JOIN xf_users u ON u.id=w.user_id WHERE w.status=$1 ORDER BY w.id DESC LIMIT 100',[st]),
    query('SELECT status,COUNT(*)::int n FROM xf_withdrawals GROUP BY status')]);
  const counts={pending:0,approved:0,rejected:0};c.rows.forEach(x=>counts[x.status]=x.n);
  res.json({withdrawals:r.rows.map(w=>({...w,amount:Number(w.amount),fee_amount:Number(w.fee_amount||0),payout_amount:Number(w.payout_amount||0),fee_percent:Number(w.fee_percent||0)})),counts});
}));
router.post('/withdrawals/:id/review',wrap(async(req,res)=>{
  const action=req.body.action,note=clean(req.body.note,250);
  if(!['approve','reject'].includes(action))throw new HttpError(400,'Invalid action.');
  if(action==='reject'){
    const w=await tx(async q=>{
      const r=await q("SELECT * FROM xf_withdrawals WHERE id=$1 AND status='pending' FOR UPDATE",[req.params.id]);
      if(!r.rowCount)throw new HttpError(404,'Pending request not found (it may already be reviewed).');
      const row=r.rows[0];
      await q("UPDATE xf_withdrawals SET status='rejected',admin_note=$2,reviewed_at=NOW() WHERE id=$1",[row.id,note]);
      await q('UPDATE xf_users SET balance=balance+$2 WHERE id=$1',[row.user_id,row.amount]);
      await q("INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,'Withdrawal refunded',$2,$3)",[row.user_id,note||'Withdrawal rejected',row.amount]);
      return row;
    });
    await audit(req.user.id,'Withdrawal rejected',`#${w.id} ₦${w.amount} ${w.network} ${w.phone}`);
    notifyUser(w.user_id,`❌ Your ₦${Number(w.amount).toLocaleString()} withdrawal was rejected and refunded.${note?'\n\nReason: '+note:''}`);
    return res.json({ok:true});
  }
  // Claim the request before contacting the provider. This prevents two admins paying the same request.
  const claimed=await query("UPDATE xf_withdrawals SET status='processing' WHERE id=$1 AND status='pending' RETURNING *",[req.params.id]);
  if(!claimed.rowCount)throw new HttpError(409,'This withdrawal is already being processed or reviewed.');
  const w=claimed.rows[0];
  try{
    const feePercent=Number(await setting('withdrawal_fee_percent',0));
    const feeAmount=Math.floor(Number(w.amount)*feePercent/100);
    const payoutAmount=Math.max(0,Number(w.amount)-feeAmount);
    const ids={MTN:'1',Glo:'2','9mobile':'3',Airtel:'4',...(await setting('geodnatech_network_ids',{}))};
    const networkId=ids[w.network];
    if(!networkId)throw new Error('Geodnatech network ID for '+w.network+' is not configured in Admin Settings.');
    const result=await geoRequest('topup','POST',{network:Number(networkId),amount:payoutAmount,mobile_number:w.phone,Ported_number:true,airtime_type:'VTU'});
    if(result.success===false||result.status==='failed'||result.status==='error')throw new Error(clean(result.message||result.detail||'Provider rejected the top-up.',300));
    await query("UPDATE xf_withdrawals SET status='approved',admin_note=$2,reviewed_at=NOW(),fee_percent=$3,fee_amount=$4,payout_amount=$5 WHERE id=$1 AND status='processing'",[w.id,note,feePercent,feeAmount,payoutAmount]);
    await query("INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,'Withdrawal approved',$2,0)",[w.user_id,note||'Your airtime request was sent to Geodnatech.']);
    await audit(req.user.id,'Withdrawal approved',`#${w.id} ₦${w.amount}; net ₦${payoutAmount}; ${w.network} ${w.phone}`);
    const msg=await message('withdrawal_message',{amount:'₦'+Number(w.amount).toLocaleString('en-NG'),network:w.network,phone:w.phone,net:'₦'+payoutAmount.toLocaleString('en-NG'),fee:feePercent});notifyUser(w.user_id,msg.text,msg.entities?.length?{entities:msg.entities}:{});
    res.json({ok:true,payoutAmount,feeAmount});
  }catch(e){
    await query("UPDATE xf_withdrawals SET status='pending' WHERE id=$1 AND status='processing'",[w.id]);
    throw e instanceof HttpError?e:new HttpError(502,'Geodnatech payout failed: '+clean(e.message,250)+' The request remains pending.');
  }
}));

// ---------- XmasFlex Bonanza ----------
async function contestBoard(startedAt){
  // Contest score = qualified invites + approved task completions since contest start.
  // Only users with at least 10 qualified contest-period invites are eligible for ranking/prizes.
  const r=await query(`WITH invite_counts AS (
      SELECT referred_by AS user_id,COUNT(*)::int AS invites
      FROM xf_users
      WHERE referred_by IS NOT NULL AND ref_stage >= 1
        AND entered_at IS NOT NULL AND entered_at >= $1
      GROUP BY referred_by
    ), task_counts AS (
      SELECT user_id,COUNT(*)::int AS tasks
      FROM xf_task_submissions
      WHERE status='approved' AND reviewed_at IS NOT NULL AND reviewed_at >= $1
      GROUP BY user_id
    )
    SELECT u.id,u.first_name,u.username,
      COALESCE(i.invites,0)::int AS invites,
      COALESCE(t.tasks,0)::int AS tasks,
      (COALESCE(i.invites,0)+COALESCE(t.tasks,0))::int AS points
    FROM xf_users u
    LEFT JOIN invite_counts i ON i.user_id=u.id
    LEFT JOIN task_counts t ON t.user_id=u.id
    WHERE COALESCE(i.invites,0) >= 10
    ORDER BY points DESC,invites DESC,tasks DESC,u.created_at ASC
    LIMIT 10`,[startedAt]);
  return r.rows.map((x,i)=>({rank:i+1,userId:String(x.id),name:x.first_name||(x.username?'@'+x.username:'Player'),username:x.username||'',invites:Number(x.invites),tasks:Number(x.tasks),points:Number(x.points)}));
}
router.get('/contest',wrap(async(req,res)=>{
  const active=await setting('contest_active',false),startedAt=await setting('contest_started_at',null),endedAt=await setting('contest_ended_at',null);
  const board=startedAt?await contestBoard(startedAt):[];
  res.json({active,startedAt,endedAt,board,prizes:[5000,3000,1000,200,200,200,200,200,200,200]});
}));
router.post('/contest/start',wrap(async(req,res)=>{
  const active=await setting('contest_active',false);if(active)throw new HttpError(409,'The Bonanza contest is already running.');
  const startedAt=new Date().toISOString();
  await setSetting('contest_started_at',startedAt);await setSetting('contest_ended_at',null);await setSetting('contest_active',true);
  await audit(req.user.id,'Bonanza contest started',startedAt);res.json({ok:true,startedAt});
}));
router.post('/contest/end',wrap(async(req,res)=>{
  const active=await setting('contest_active',false),startedAt=await setting('contest_started_at',null);
  if(!active||!startedAt)throw new HttpError(409,'There is no active contest to end.');
  const lock=await query("UPDATE xf_settings SET value='false'::jsonb WHERE key='contest_active' AND value='true'::jsonb RETURNING key");if(!lock.rowCount)throw new HttpError(409,'The contest has already been ended by another admin.');
  const prizes=[5000,3000,1000,200,200,200,200,200,200,200];let board;
  try{
    board=await contestBoard(startedAt);
    await tx(async q=>{
      for(let i=0;i<Math.min(board.length,prizes.length);i++){
        const w=board[i],amount=prizes[i];
        await q('UPDATE xf_users SET balance=balance+$2,total_earned=total_earned+$2 WHERE id=$1',[w.userId,amount]);
        await q("INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,'Bonanza prize',$2,$3)",[w.userId,'XmasFlex Bonanza — position '+(i+1),amount]);
      }
    });
  }catch(e){await setSetting('contest_active',true);throw e} // nothing was paid, so the contest stays live and can be ended again
  const endedAt=new Date().toISOString();await setSetting('contest_ended_at',endedAt);
  await audit(req.user.id,'Bonanza contest ended','Paid '+Math.min(board.length,10)+' winners');
  res.json({ok:true,board:board.slice(0,10).map((x,i)=>({...x,prize:prizes[i]})),endedAt});
}));

// ---------- Gift / promo codes ----------
router.get('/gift-codes',wrap(async(req,res)=>{
  const r=await query('SELECT c.*,(SELECT COUNT(*)::int FROM xf_gift_claims g WHERE g.code=c.code) claims FROM xf_gift_codes c ORDER BY c.created_at DESC LIMIT 200');
  res.json({codes:r.rows.map(c=>({...c,reward:Number(c.reward)}))});
}));
router.post('/gift-codes',wrap(async(req,res)=>{
  const code=clean(req.body.code,50).toUpperCase(),reward=Number(req.body.reward),uses=Number(req.body.uses);
  if(!/^[A-Z0-9_-]{3,50}$/.test(code)||!Number.isSafeInteger(reward)||reward<1||!Number.isInteger(uses)||uses<1)throw new HttpError(400,'Enter a valid code (3-50 letters/numbers), reward and use count.');
  try{await query('INSERT INTO xf_gift_codes(code,reward,uses_left) VALUES($1,$2,$3)',[code,reward,uses])}catch(e){if(e.code==='23505')throw new HttpError(400,'That code already exists.');throw e}
  await audit(req.user.id,'Gift code created',`${code} ₦${reward} x${uses}`);res.json({ok:true});
}));
router.post('/gift-codes/:code/toggle',wrap(async(req,res)=>{
  const r=await query('UPDATE xf_gift_codes SET active=NOT active WHERE code=$1 RETURNING active',[req.params.code]);
  if(!r.rowCount)throw new HttpError(404,'Code not found.');
  await audit(req.user.id,r.rows[0].active?'Gift code enabled':'Gift code disabled',req.params.code);res.json({ok:true,active:r.rows[0].active});
}));
router.delete('/gift-codes/:code',wrap(async(req,res)=>{
  await tx(async q=>{await q('DELETE FROM xf_gift_claims WHERE code=$1',[req.params.code]);await q('DELETE FROM xf_gift_codes WHERE code=$1',[req.params.code])});
  await audit(req.user.id,'Gift code deleted',req.params.code);res.json({ok:true});
}));

// ---------- Admins ----------
router.get('/admins',wrap(async(req,res)=>{
  const r=await query('SELECT a.id,a.created_at,u.first_name,u.username FROM xf_admins a LEFT JOIN xf_users u ON u.id=a.id ORDER BY a.created_at');
  res.json({envIds:cfg.ADMIN_IDS,admins:r.rows,you:String(req.user.id)});
}));
router.post('/admins',wrap(async(req,res)=>{
  const id=String(req.body.id||'').trim();if(!isId(id))throw new HttpError(400,'Enter a valid Telegram user ID.');
  await query('INSERT INTO xf_admins(id,added_by) VALUES($1,$2) ON CONFLICT(id) DO NOTHING',[id,req.user.id]);
  await audit(req.user.id,'Admin added','user '+id);res.json({ok:true});
}));
router.delete('/admins/:id',wrap(async(req,res)=>{
  if(cfg.ADMIN_IDS.includes(req.params.id))throw new HttpError(400,'Environment admins can only be changed in ADMIN_IDS.');
  if(String(req.user.id)===req.params.id)throw new HttpError(400,'You cannot remove your own admin access.');
  await query('DELETE FROM xf_admins WHERE id=$1',[req.params.id]);await audit(req.user.id,'Admin removed','user '+req.params.id);res.json({ok:true});
}));

// ---------- Broadcast ----------
router.post('/broadcast',wrap(async(req,res)=>{
  const text=clean(req.body.text,3500),photo_url=clean(req.body.photo_url,1000);
  if(!text)throw new HttpError(400,'Write a message first.');
  if(photo_url&&!/^https?:\/\//i.test(photo_url))throw new HttpError(400,'Photo URL must start with http:// or https://');
  const buttons=(Array.isArray(req.body.buttons)?req.body.buttons:[]).slice(0,5).map(b=>({text:clean(b.text,64),url:clean(b.url,500)}));
  if(buttons.some(b=>!b.text||!/^https?:\/\//i.test(b.url)))throw new HttpError(400,'Every button needs text and an http(s) link.');
  const running=await query("SELECT 1 FROM xf_broadcasts WHERE status='running' LIMIT 1");
  if(running.rowCount)throw new HttpError(409,'A broadcast is already sending. Wait for it to finish.');
  const id=await broadcast.start(req.user.id,{text,photo_url,buttons});
  await audit(req.user.id,'Broadcast started','#'+id);res.json({ok:true,id});
}));
router.get('/broadcasts',wrap(async(req,res)=>{
  const r=await query('SELECT id,text,photo_url,buttons,total,sent,failed,status,created_at FROM xf_broadcasts ORDER BY id DESC LIMIT 15');
  res.json({broadcasts:r.rows});
}));

// ---------- Activity log ----------
router.get('/audit',wrap(async(req,res)=>{
  const r=await query('SELECT a.id,a.action,a.detail,a.created_at,a.admin_id,u.first_name,u.username FROM xf_audit a LEFT JOIN xf_users u ON u.id=a.admin_id ORDER BY a.id DESC LIMIT 100');
  res.json({log:r.rows});
}));

module.exports=router;
