const express=require('express'),router=express.Router();const {query,tx,setting}=require('./srv-db');const {HttpError}=require('./srv-errors');
const cfg=require('./srv-config');function refLink(id){if(cfg.BOT_USERNAME)return `https://t.me/${cfg.BOT_USERNAME}${cfg.MINIAPP_SHORTNAME?'/'+cfg.MINIAPP_SHORTNAME:''}?startapp=ref_${id}`;return ''}
const NETWORKS=['MTN','Airtel','Glo','9mobile'],AMOUNTS=[300,500,1000,2000,5000];
router.get('/me',async(req,res,next)=>{try{const u=req.user;const [acts,ws,bonus,welcome,channels,appName]=await Promise.all([query('SELECT title,description,amount,created_at FROM xf_activity WHERE user_id=$1 ORDER BY id DESC LIMIT 20',[u.id]),query('SELECT id,network,phone,amount,status,admin_note,created_at FROM xf_withdrawals WHERE user_id=$1 ORDER BY id DESC LIMIT 20',[u.id]),setting('referral_bonus',50),setting('welcome_text',''),setting('required_channels',[]),setting('app_name','Xmas Flex')]);res.json({user:{id:String(u.id),firstName:u.first_name,lastName:u.last_name,username:u.username,balance:Number(u.balance),totalEarned:Number(u.total_earned),referrals:u.referrals,tasksCompleted:u.tasks_completed.length,referralLink:refLink(u.id),referralCode:String(u.id).slice(-8).toUpperCase(),joinedAt:u.created_at},settings:{referralBonus:bonus,welcome,requiredChannels:channels,appName},activities:acts.rows,withdrawals:ws.rows,isAdmin:req.isAdmin});}catch(e){next(e)}});
router.post('/withdraw',async(req,res,next)=>{try{const {network,amount,phone}=req.body;const n=Number(amount),p=String(phone||'').replace(/\D/g,'');if(!NETWORKS.includes(network))throw new HttpError(400,'Choose a valid network.');if(!AMOUNTS.includes(n))throw new HttpError(400,'Choose a valid amount.');if(!/^0\d{10}$/.test(p))throw new HttpError(400,'Enter a valid 11-digit Nigerian phone number.');if(!(await setting('withdrawals_enabled',true)))throw new HttpError(403,'Withdrawals are temporarily disabled.');if(Number(req.user.balance)<n)throw new HttpError(400,'Insufficient balance.');const min=Number(await setting('minimum_tasks',0));if(req.user.tasks_completed.length<min)throw new HttpError(400,`Complete ${min} tasks before withdrawing.`);const limit=Number(await setting('daily_withdrawal_limit',5000));const daily=await query("SELECT COALESCE(SUM(amount),0)::bigint total FROM xf_withdrawals WHERE user_id=$1 AND created_at::date=CURRENT_DATE AND status<>'rejected'",[req.user.id]);if(Number(daily.rows[0].total)+n>limit)throw new HttpError(400,'Daily withdrawal limit reached.');const w=await tx(async q=>{const up=await q('UPDATE xf_users SET balance=balance-$2 WHERE id=$1 AND balance>=$2',[req.user.id,n]);if(!up.rowCount)throw new HttpError(400,'Insufficient balance.');const ins=await q('INSERT INTO xf_withdrawals(user_id,network,phone,amount) VALUES($1,$2,$3,$4) RETURNING *',[req.user.id,network,p,n]);await q("INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,'Withdrawal requested',$2,$3)",[req.user.id,`${network} · ${p}`,-n]);return ins;});res.json({ok:true,withdrawal:w.rows[0]});}catch(e){next(e)}});
router.post('/gift/claim',async(req,res,next)=>{try{const code=String(req.body.code||'').trim().toUpperCase();const g=await query('SELECT * FROM xf_gift_codes WHERE code=$1 AND active=true AND uses_left>0',[code]);if(!g.rowCount)throw new HttpError(400,'Gift code invalid or expired.');try{await tx(async q=>{const dec=await q('UPDATE xf_gift_codes SET uses_left=uses_left-1 WHERE code=$1 AND active=true AND uses_left>0',[code]);if(!dec.rowCount)throw new HttpError(400,'Gift code invalid or expired.');await q('INSERT INTO xf_gift_claims(code,user_id) VALUES($1,$2)',[code,req.user.id]);await q('UPDATE xf_users SET balance=balance+$2,total_earned=total_earned+$2 WHERE id=$1',[req.user.id,g.rows[0].reward]);await q("INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,'Gift code reward',$2,$3)",[req.user.id,code,g.rows[0].reward]);})}catch(e){if(e.code==='23505')throw new HttpError(400,'You already used this gift code.');throw e}res.json({ok:true,reward:Number(g.rows[0].reward)});}catch(e){next(e)}});
router.post('/verify-channels',async(req,res,next)=>{try{const channels=await setting('required_channels',[]);if(!Array.isArray(channels)||!channels.length)return res.json({ok:true,channels:[]});const token=cfg.BOT_TOKEN;const results=[];for(const raw of channels){const ch=String(raw||'').trim();const username=ch.replace(/^https?:\/\/(www\.)?t\.me\//i,'').replace(/^@/,'').replace(/[?#].*$/,'').replace(/\/$/,'');if(!username)continue;const response=await fetch(`https://api.telegram.org/bot${token}/getChatMember?chat_id=${encodeURIComponent('@'+username)}&user_id=${encodeURIComponent(req.user.id)}`);const data=await response.json();const member=data.ok?data.result:null;const joined=!!member&&(['creator','administrator','member'].includes(member.status)||(member.status==='restricted'&&member.is_member));results.push({channel:ch,joined});}res.json({ok:results.every(x=>x.joined),channels:results});}catch(e){next(e)}});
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
  res.json({referrals:Number(req.user.referrals)||0,tasks:r.rows.map(t=>({id:t.id,title:t.title,description:t.description,reward:Number(t.reward),link:t.link||'',verify_type:t.verify_type,timer_seconds:t.timer_seconds,category:t.category||'external',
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
