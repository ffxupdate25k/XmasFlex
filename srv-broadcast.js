// Background broadcast sender: throttled to stay under Telegram's rate limits.
const {query}=require('./srv-db');const {call}=require('./srv-telegram');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function sendOne(chatId,b){
  const reply_markup=b.buttons.length?{inline_keyboard:b.buttons.map(x=>[{text:x.text,url:x.url}])}:undefined;
  for(let attempt=0;attempt<3;attempt++){
    try{
      if(b.photo_url)await call('sendPhoto',{chat_id:chatId,photo:b.photo_url,caption:b.text.slice(0,1024),reply_markup});
      else await call('sendMessage',{chat_id:chatId,text:b.text,reply_markup,disable_web_page_preview:true});
      return true;
    }catch(e){
      const m=/retry after (\d+)/i.exec(e.message);
      if(m){await sleep((Number(m[1])+1)*1000);continue}
      return false;
    }
  }
  return false;
}
async function run(id,b){
  try{
    const r=await query('SELECT id FROM xf_users WHERE banned=false ORDER BY id');
    await query('UPDATE xf_broadcasts SET total=$2 WHERE id=$1',[id,r.rowCount]);
    let sent=0,failed=0;
    for(const row of r.rows){
      (await sendOne(row.id,b))?sent++:failed++;
      if((sent+failed)%20===0)await query('UPDATE xf_broadcasts SET sent=$2,failed=$3 WHERE id=$1',[id,sent,failed]);
      await sleep(45);
    }
    await query("UPDATE xf_broadcasts SET sent=$2,failed=$3,status='done' WHERE id=$1",[id,sent,failed]);
  }catch(e){console.error('Broadcast failed:',e.message);await query("UPDATE xf_broadcasts SET status='error' WHERE id=$1",[id]).catch(()=>{})}
}
async function start(adminId,b){
  const r=await query('INSERT INTO xf_broadcasts(admin_id,text,photo_url,buttons) VALUES($1,$2,$3,$4) RETURNING id',[adminId,b.text,b.photo_url,JSON.stringify(b.buttons)]);
  run(r.rows[0].id,b);return r.rows[0].id;
}
module.exports={start};
