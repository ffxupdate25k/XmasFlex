const express=require('express'),router=express.Router();const {query,tx,setting}=require('./srv-db');const {HttpError}=require('./srv-errors');
const cfg=require('./srv-config');const {call}=require('./srv-telegram');function refLink(id){return cfg.BOT_USERNAME?`https://t.me/${cfg.BOT_USERNAME}?start=${id}`:''}
const NETWORKS=['MTN','Airtel','Glo','9mobile'];
const referral=require('./srv-referral');
const botLink=()=>cfg.BOT_USERNAME?`https://t.me/${cfg.BOT_USERNAME}?start=notify`:'';
const notifState=u=>({enabled:!!(u.notify_on&&u.bot_started),botStarted:!!u.bot_started,botLink:botLink()});
router.get('/me',async(req,res,next)=>{try{
  const u=req.user;
  const [acts,ws,bonus,welcome,channels,appName,minimumWithdrawal,withdrawalsEnabled,cooldown,loadingPhoto,rc,inv,invited,wsum,earned,inviter]=await Promise.all([
    query('SELECT title,description,amount,created_at FROM xf_activity WHERE user_id=$1 ORDER BY id DESC LIMIT 20',[u.id]),
    query('SELECT id,network,phone,amount,status,admin_note,fee_percent,fee_amount,payout_amount,created_at FROM xf_withdrawals WHERE user_id=$1 ORDER BY id DESC LIMIT 20',[u.id]),
    setting('referral_bonus',50),setting('welcome_text',''),setting('required_channels',[]),setting('app_name','Xmas Flex'),setting('minimum_withdrawal',300),setting('withdrawals_enabled',true),setting('withdrawal_cooldown_minutes',0),setting('loading_profile_photo',''),
    referral.getConfig(query),
    query('SELECT first_name,username,ref_stage,created_at,cardinality(tasks_completed)::int AS done FROM xf_users WHERE referred_by=$1 ORDER BY created_at DESC LIMIT 30',[u.id]),
    query('SELECT COUNT(*)::int n FROM xf_users WHERE referred_by=$1',[u.id]),
    query("SELECT status,COALESCE(SUM(amount),0)::bigint total FROM xf_withdrawals WHERE user_id=$1 GROUP BY status",[u.id]),
    query("SELECT COALESCE(SUM(amount),0)::bigint total FROM xf_activity WHERE user_id=$1 AND title LIKE 'Referral%' AND amount>0",[u.id]),
    u.referred_by?query('SELECT first_name,username FROM xf_users WHERE id=$1',[u.referred_by]):{rows:[]}
  ]);
  const wt=s=>Number((wsum.rows.find(x=>x.status===s)||{}).total||0);
  res.json({
    user:{id:String(u.id),firstName:u.first_name,lastName:u.last_name,username:u.username,photoUrl:u.photo_url||'',balance:Number(u.balance),taskBalance:Number(u.task_balance||0),mainBalance:Number(u.balance)-Number(u.task_balance||0),totalEarned:Number(u.total_earned),referrals:u.referrals,invited:invited.rows[0].n,referralEarned:Number(earned.rows[0].total),tasksCompleted:u.tasks_completed.length,referralLink:refLink(u.id),referralCode:String(u.id).slice(-8).toUpperCase(),joinedAt:u.created_at,invitedBy:inviter.rows[0]?(inviter.rows[0].first_name||(inviter.rows[0].username?'@'+inviter.rows[0].username:'A friend')):''},
    settings:{withdrawalAmounts:await setting('withdrawal_amounts',[300,500,1000,2000,5000]),taskWithdrawals:!!(await setting('task_withdrawals_enabled',true)),mainWithdrawals:!!(await setting('main_withdrawals_enabled',true)),referralBonus:bonus,welcome,requiredChannels:channels,appName,referral:rc,minimumWithdrawal:Number(minimumWithdrawal||300),withdrawalsEnabled:!!withdrawalsEnabled,withdrawalCooldownMinutes:Number(cooldown||0),loading_profile_photo:loadingPhoto},
    stats:{pending:wt('pending'),redeemed:wt('approved')},
    notifications:notifState(u),
    referralsList:inv.rows.map(r=>({name:r.first_name||(r.username?'@'+r.username:'Friend'),stage:Number(r.ref_stage),done:r.done,at:r.created_at})),
    activities:acts.rows,withdrawals:ws.rows,isAdmin:req.isAdmin});
}catch(e){next(e)}});
router.post('/withdraw',async(req,res,next)=>{try{const {network,amount,phone}=req.body;const wallet=req.body.wallet==='task'?'task':'main';const n=Number(amount),p=String(phone||'').replace(/\D/g,'');if(!NETWORKS.includes(network))throw new HttpError(400,'Choose a valid network.');const minimumWithdrawal=Number(await setting('minimum_withdrawal',300));if(!Number.isSafeInteger(n)||n<minimumWithdrawal)throw new HttpError(400,`Minimum withdrawal is ₦${minimumWithdrawal.toLocaleString('en-NG')}.`);if(!/^0\d{10}$/.test(p))throw new HttpError(400,'Enter a valid 11-digit Nigerian phone number.');if(!(await setting('withdrawals_enabled',true)))throw new HttpError(403,'Withdrawals are temporarily disabled.');if(!(await setting(wallet+'_withdrawals_enabled',true)))throw new HttpError(403,(wallet==='task'?'Task':'Main')+' balance withdrawals are currently closed.');const min=Number(await setting('minimum_tasks',0));if(req.user.tasks_completed.length<min)throw new HttpError(400,`Complete ${min} tasks before withdrawing.`);const limit=Number(await setting('daily_withdrawal_limit',5000));const w=await tx(async q=>{await q('SELECT id FROM xf_users WHERE id=$1 FOR UPDATE',[req.user.id]);const cooldown=Number(await setting('withdrawal_cooldown_minutes',0));if(cooldown>0){const last=await q("SELECT created_at FROM xf_withdrawals WHERE user_id=$1 ORDER BY created_at DESC LIMIT 1",[req.user.id]);if(last.rowCount){const remaining=cooldown*60000-(Date.now()-new Date(last.rows[0].created_at).getTime());if(remaining>0){const mins=Math.ceil(remaining/60000);throw new HttpError(429,`Withdrawal cooldown active. Try again in ${mins} minute${mins===1?'':'s'}.`);}}}const daily=await q("SELECT COALESCE(SUM(amount),0)::bigint total FROM xf_withdrawals WHERE user_id=$1 AND created_at::date=CURRENT_DATE AND status<>'rejected'",[req.user.id]);if(Number(daily.rows[0].total)+n>limit)throw new HttpError(400,'Daily withdrawal limit reached.');const col=wallet==='task'?'task_balance':'(balance-task_balance)';const up=await q(`UPDATE xf_users SET balance=balance-$2${wallet==='task'?',task_balance=task_balance-$2':''} WHERE id=$1 AND ${col}>=$2`,[req.user.id,n]);if(!up.rowCount)throw new HttpError(400,'Insufficient balance.');const ins=await q('INSERT INTO xf_withdrawals(user_id,network,phone,amount,wallet) VALUES($1,$2,$3,$4,$5) RETURNING *',[req.user.id,network,p,n,wallet]);await q("INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,'Withdrawal requested',$2,$3)",[req.user.id,`${network} · ${p}`,-n]);return ins;});res.json({ok:true,withdrawal:w.rows[0]});}catch(e){next(e)}});
router.post('/gift/claim',async(req,res,next)=>{try{const code=String(req.body.code||'').trim().toUpperCase();const g=await query('SELECT * FROM xf_gift_codes WHERE code=$1 AND active=true AND uses_left>0',[code]);if(!g.rowCount)throw new HttpError(400,'Gift code invalid or expired.');try{await tx(async q=>{const dec=await q('UPDATE xf_gift_codes SET uses_left=uses_left-1 WHERE code=$1 AND active=true AND uses_left>0',[code]);if(!dec.rowCount)throw new HttpError(400,'Gift code invalid or expired.');await q('INSERT INTO xf_gift_claims(code,user_id) VALUES($1,$2)',[code,req.user.id]);await q('UPDATE xf_users SET balance=balance+$2,total_earned=total_earned+$2 WHERE id=$1',[req.user.id,g.rows[0].reward]);await q("INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,'Gift code reward',$2,$3)",[req.user.id,code,g.rows[0].reward]);})}catch(e){if(e.code==='23505')throw new HttpError(400,'You already used this gift code.');throw e}res.json({ok:true,reward:Number(g.rows[0].reward)});}catch(e){next(e)}});
// ---------- Dashboard entry: required-channel check + referral reward ----------
// Checks the required channels on the server. When the user is in all of them (or none are required) they have
// "accessed the dashboard", which is the moment a referral reward is paid (see srv-referral.js).
async function checkChannels(userId){
  const channels=await setting('required_channels',[]);
  if(!Array.isArray(channels)||!channels.length)return{ok:true,channels:[]};
  const results=[];
  for(const item of channels){
    const c=typeof item==='string'?{username:item.replace(/^@/,''),title:item.replace(/^@/,'')}:item||{};
    const chatId=c.id|| (c.username?'@'+String(c.username).replace(/^@/,''):'');
    if(!chatId)continue;
    let joined=false,gone=false;
    try{const m=await call('getChatMember',{chat_id:chatId,user_id:Number(userId)});joined=['creator','administrator','member'].includes(m.status)||(m.status==='restricted'&&!!m.is_member)}
    catch(e){console.error('Channel check failed for '+chatId+':',e.message);gone=/chat not found|channel_private|bot was kicked|bot is not a member of the (channel|supergroup) chat|peer_id_invalid/i.test(e.message||'')}
    if(gone)continue; // the channel was deleted or the bot was removed: nobody can join it, so it must not block users (the admin list shows it as 'Not found by bot')
    results.push({id:String(c.id||''),username:String(c.username||''),title:String(c.title||c.name||c.username||'Channel'),inviteLink:String(c.inviteLink||''),joined});
  }
  return{ok:results.every(x=>x.joined),channels:results};
}
const enter=async(req,res,next)=>{try{
  const gate=await checkChannels(req.user.id);
  if(!gate.ok)return res.json({ok:false,channels:gate.channels});
  const rewarded=await referral.onEnter(req.user.id);
  res.json({ok:true,channels:gate.channels,referralRewarded:rewarded});
}catch(e){next(e)}};
router.post('/enter',enter);
router.post('/verify-channels',enter);

// Public Bonanza leaderboard: progress is counted only after the admin starts the contest.
router.get('/contest',async(req,res,next)=>{try{
  const active=await setting('contest_active',false),startedAt=await setting('contest_started_at',null),endedAt=await setting('contest_ended_at',null);
  let board=[],me=null;
  if(startedAt){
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
      ORDER BY points DESC,invites DESC,tasks DESC,u.created_at ASC`,[startedAt]);
    const ranked=r.rows.map((x,i)=>({rank:i+1,userId:String(x.id),name:x.first_name||(x.username?'@'+x.username:'Player'),username:x.username||'',invites:Number(x.invites),tasks:Number(x.tasks),points:Number(x.points),you:String(x.id)===String(req.user.id)}));
    board=ranked.slice(0,10);
    const eligible=ranked.find(x=>x.you);
    if(eligible) me=eligible;
    else {
      const own=await query(`SELECT u.id,u.first_name,u.username,
        (SELECT COUNT(*)::int FROM xf_users f WHERE f.referred_by=u.id AND f.ref_stage>=1 AND f.entered_at IS NOT NULL AND f.entered_at >= $2) AS invites,
        (SELECT COUNT(*)::int FROM xf_task_submissions ts WHERE ts.user_id=u.id AND ts.status='approved' AND ts.reviewed_at IS NOT NULL AND ts.reviewed_at >= $2) AS tasks
        FROM xf_users u WHERE u.id=$1`,[req.user.id,startedAt]);
      const x=own.rows[0]||{};
      me={rank:null,name:x.first_name||(x.username?'@'+x.username:'You'),username:x.username||'',invites:Number(x.invites||0),tasks:Number(x.tasks||0),points:Number(x.invites||0)+Number(x.tasks||0),you:true,eligible:Number(x.invites||0)>=10};
    }
  }
  res.json({active,startedAt,endedAt,board,me,minimumInvites:10,scoring:'1 point per qualified invite and 1 point per approved task completion',prizes:[5000,3000,1000,200,200,200,200,200,200,200]});
}catch(e){next(e)}});

// ---------- Telegram alerts switch ----------
// Turning ON needs the bot to have been started (Telegram only lets a bot message people who pressed Start).
// If it hasn't, we answer needBot and the app sends the user to the bot; /start notify then switches alerts on.
router.get('/notifications',(req,res)=>res.json(notifState(req.user)));
router.post('/notifications',async(req,res,next)=>{try{
  const want=!!(req.body||{}).enabled;
  if(!want){await query('UPDATE xf_users SET notify_on=FALSE WHERE id=$1',[req.user.id]);return res.json({ok:true,enabled:false,botStarted:!!req.user.bot_started})}
  if(!req.user.bot_started){
    if(!botLink())throw new HttpError(503,'Notifications are not available right now. Please try again later.');
    return res.json({ok:true,enabled:false,needBot:true,botLink:botLink()});
  }
  await query('UPDATE xf_users SET notify_on=TRUE WHERE id=$1',[req.user.id]);
  res.json({ok:true,enabled:true,botStarted:true});
}catch(e){next(e)}});
// ---------- Tasks (timer / auto / screenshot / referral) ----------
const tasks=require('./srv-tasks');
router.get('/tasks',async(req,res,next)=>{try{
  const r=await query(`SELECT t.id,t.title,t.description,t.reward,t.link,t.verify_type,t.timer_seconds,t.max_completions,t.category,
      s.status AS raw_status,s.note AS review_note,
      GREATEST(0,t.timer_seconds-EXTRACT(EPOCH FROM (NOW()-s.created_at)))::int AS remaining_seconds
    FROM xf_tasks t LEFT JOIN LATERAL (
      SELECT status,note,created_at FROM xf_task_submissions WHERE task_id=t.id AND user_id=$1
      ORDER BY (status='approved') DESC,(status='pending') DESC,id DESC LIMIT 1) s ON true
    WHERE t.active ORDER BY t.sort_order,t.id`,[req.user.id]);
  const done=new Set(req.user.tasks_completed||[]);
  res.json({referrals:Number(req.user.referrals)||0,tasks:r.rows.map(t=>({id:Number(t.id),title:t.title,description:t.description,reward:Number(t.reward),link:t.link||'',verify_type:t.verify_type,timer_seconds:t.timer_seconds,category:t.category||'external',
    status:done.has(String(t.id))||t.raw_status==='approved'?'done':t.raw_status==='pending'?'pending':t.raw_status==='rejected'?'rejected':'todo',
    note:t.raw_status==='rejected'?(t.review_note||''):'',remaining_seconds:t.raw_status==='pending'&&t.verify_type==='timer'?t.remaining_seconds:null}))});
}catch(e){next(e)}});
async function getTask(idParam,...types){
  const id=parseInt(idParam,10);if(!id)throw new HttpError(404,'Task not found.');
  const r=await query('SELECT * FROM xf_tasks WHERE id=$1 AND active',[id]);
  if(!r.rowCount)throw new HttpError(404,'Task not found.');
  if(!types.includes(r.rows[0].verify_type))throw new HttpError(400,'This task is checked a different way. Reload the page.');
  return r.rows[0];
}
// Timer task, step 1: starts the server-side clock (idempotent, reopening never restarts it).
router.post('/tasks/:id/start',async(req,res,next)=>{try{
  const task=await getTask(req.params.id,'timer');
  const startedAt=await tasks.startTimer(task,req.user.id);
  res.json({remaining_seconds:Math.max(0,task.timer_seconds-Math.floor((Date.now()-new Date(startedAt).getTime())/1000))});
}catch(e){next(e)}});
// Claim: timer (after the countdown), auto (channel/group membership) or referral.
router.post('/tasks/:id/claim',async(req,res,next)=>{try{
  const task=await getTask(req.params.id,'timer','auto','referral');
  let out;
  if(task.verify_type==='auto'){
    if(!(await tasks.isMember(task.chat_id,req.user.id)))throw new HttpError(400,"We couldn't find you there yet. Join first, then tap Verify again.");
    out=await tasks.completeDirect(task,req.user.id);
  }else if(task.verify_type==='referral'){
    out=await tasks.completeDirect(task,req.user.id,async()=>{
      const u=await query('SELECT referrals FROM xf_users WHERE id=$1',[req.user.id]);
      if(Number(u.rows[0].referrals)<1)throw new HttpError(400,'Invite a friend before claiming.');
    });
  }else out=await tasks.completeTimer(task,req.user.id);
  res.json({ok:true,reward:out.reward,balance:out.balance});
}catch(e){next(e)}});

module.exports=router;
