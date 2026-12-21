// Takes a referral bonus back when the invited user leaves a required channel, and returns it when they rejoin.
// xf_users (invited user): ref_paid = bonus paid for them, ref_left = amount currently taken back,
// ref_channels = channels they are known to have been in (a channel added later is never counted as "left").
const {query,tx,setting,setSetting}=require('./srv-db');const {call}=require('./srv-telegram');const {notifyUser}=require('./srv-notify');
const key=(c)=>typeof c==='string'?'@'+c.replace(/^@/,''):String(c?.id||(c?.username?'@'+String(c.username).replace(/^@/,''):''));
async function status(chat_id,userId){ // true = member, false = not a member, null = unknown (never deduct on unknown)
  try{const m=await call('getChatMember',{chat_id,user_id:Number(userId)});return ['creator','administrator','member'].includes(m.status)||(m.status==='restricted'&&!!m.is_member)}catch(e){console.error('Referral check '+chat_id+':',e.message);return null}}
async function check(userId){
  const list=await setting('required_channels',[]);const keys=(Array.isArray(list)?list:[]).map(key).filter(Boolean);
  if(!keys.length)return;
  const found={};for(const k of keys)found[k]=await status(k,userId);
  const event=await tx(async q=>{
    const u=(await q('SELECT id,first_name,referred_by,ref_stage,ref_paid,ref_left,ref_channels FROM xf_users WHERE id=$1 FOR UPDATE',[userId])).rows[0];
    if(!u||!u.referred_by||Number(u.ref_stage)<1)return null;
    const known=new Set(u.ref_channels||[]);
    const left=keys.some(k=>known.has(k)&&found[k]===false);
    keys.forEach(k=>{if(found[k])known.add(k)});
    await q('UPDATE xf_users SET ref_channels=$2::jsonb WHERE id=$1',[u.id,JSON.stringify([...known])]);
    let amount=0,title='';
    if(left&&!Number(u.ref_left)&&Number(u.ref_paid)>0){amount=-Number(u.ref_paid);title='Referral bonus removed'}
    else if(Number(u.ref_left)>0&&keys.every(k=>found[k])){amount=Number(u.ref_left);title='Referral bonus returned'}
    if(!amount)return null;
    await q('UPDATE xf_users SET balance=balance+$2 WHERE id=$1',[u.referred_by,amount]); // may go below zero
    await q('UPDATE xf_users SET ref_left=$2 WHERE id=$1',[u.id,amount<0?-amount:0]);
    const who=u.first_name||'Your referral',text=amount<0?who+' left a required channel':who+' rejoined';
    await q('INSERT INTO xf_activity(user_id,title,description,amount) VALUES($1,$2,$3,$4)',[u.referred_by,title,text,amount]);
    return{id:String(u.referred_by),text:text+'. ₦'+Math.abs(amount).toLocaleString('en-NG')+(amount<0?' was removed from your balance.':' was returned to your balance.')};
  });
  if(event)notifyUser(event.id,event.text);
}
let running=false;
async function sweep(){
  if(running)return;running=true;let checked=0;
  try{const r=await query('SELECT id FROM xf_users WHERE referred_by IS NOT NULL AND ref_stage>=1 ORDER BY id');
    for(const u of r.rows){try{await check(String(u.id));checked++}catch(e){console.error('Referral check failed:',e.message)}await new Promise(s=>setTimeout(s,100))}
    await setSetting('referral_check_last',{at:new Date().toISOString(),checked});
  }finally{running=false}
}
async function summary(){const r=(await query('SELECT COUNT(*)::int n,COALESCE(SUM(ref_left),0) total FROM xf_users WHERE ref_left>0')).rows[0];
  return{running,left:r.n,deducted:Number(r.total),last:await setting('referral_check_last',null)}}
function start(){const run=()=>sweep().catch(e=>console.error(e.message));run();setInterval(run,60*60*1000)}
module.exports={check,sweep,summary,start};
