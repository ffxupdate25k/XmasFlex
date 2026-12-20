// Telegram bot webhook.
//   /start                 marks the bot as started for this user (needed before alerts can be delivered)
//   /start notify          the "Start the bot" button on Profile → Telegram alerts: also switches alerts ON
//   /start <id>            invite link t.me/<bot>?start=<inviter id> (also /start ref_<id>): saves the inviter right away as a PENDING
//                          referral; it is paid when the friend opens the Mini App and joins the required channels
//   my_chat_member         the user blocked / unblocked the bot
const express=require('express'),router=express.Router();const cfg=require('./srv-config');const {call}=require('./srv-telegram');const {query,setting}=require('./srv-db');const {message}=require('./srv-messages');

async function onStart(m){
  const from=m.from||{},id=String(from.id||m.chat.id),payload=(m.text.split(/\s+/)[1]||'').trim();
  const notify=payload==='notify',rm=/^(?:ref_)?(\d{1,15})$/.exec(payload),ref=rm&&rm[1]!==id?rm[1]:null;
  await query(`INSERT INTO xf_users(id,first_name,last_name,username,bot_started,notify_on,pending_ref,referred_by) VALUES($1,$2,$3,$4,TRUE,TRUE,$5::bigint,(SELECT id FROM xf_users WHERE id=$5::bigint))
    ON CONFLICT(id) DO UPDATE SET bot_started=TRUE,notify_on=CASE WHEN $6::boolean THEN TRUE ELSE xf_users.notify_on END,
    referred_by=CASE WHEN $5::bigint IS NOT NULL AND xf_users.entered_at IS NULL AND xf_users.referred_by IS NULL AND EXISTS(SELECT 1 FROM xf_users r WHERE r.id=$5::bigint AND r.referred_by IS DISTINCT FROM $1::bigint) THEN $5::bigint ELSE xf_users.referred_by END,
    pending_ref=CASE WHEN $5::bigint IS NOT NULL AND xf_users.entered_at IS NULL AND xf_users.referred_by IS NULL THEN $5::bigint ELSE xf_users.pending_ref END`,
    [id,from.first_name||'',from.last_name||'',from.username||'',ref,notify]);
  const keyboard=cfg.PUBLIC_URL?{inline_keyboard:[[{text:'Open Xmas Flex',web_app:{url:cfg.PUBLIC_URL}}]]}:undefined;
  const balance=Number((await query('SELECT balance FROM xf_users WHERE id=$1',[id])).rows[0]?.balance||0);const vars={first_name:from.first_name||'there',last_name:from.last_name||'',username:from.username?'@'+from.username:'',user_id:id,app_name:await setting('app_name','Xmas Flex'),referral_link:cfg.BOT_USERNAME?`https://t.me/${cfg.BOT_USERNAME}?start=${id}`:'',balance:'₦'+balance.toLocaleString('en-NG'),name:from.first_name||'there'};const msg=notify?{text:'🔔 Notifications are on! You will get alerts here for referral rewards, task approvals and payouts.\n\nYou can switch them off any time in Profile → Telegram alerts.'}:await message('start_message',vars);
  await call('sendMessage',{chat_id:m.chat.id,...msg,reply_markup:keyboard});
}

router.post('/webhook',express.json(),async(req,res)=>{try{
  if(cfg.WEBHOOK_SECRET&&req.headers['x-telegram-bot-api-secret-token']!==cfg.WEBHOOK_SECRET)return res.sendStatus(403);
  const m=req.body?.message,mc=req.body?.my_chat_member;
  if(m?.text&&m.chat?.type==='private'&&/^\/start(@\w+)?(\s|$)/.test(m.text))await onStart(m);
  else if(mc&&mc.chat?.type==='private'){
    const status=mc.new_chat_member?.status;
    if(status==='kicked'||status==='left')await query('UPDATE xf_users SET bot_started=FALSE WHERE id=$1',[mc.from.id]);
    else if(status==='member')await query('UPDATE xf_users SET bot_started=TRUE WHERE id=$1',[mc.from.id]);
  }
  res.sendStatus(200);
}catch(e){console.error('Webhook:',e.message);res.sendStatus(200);}});
module.exports=router;
