const cfg=require('./srv-config');
async function call(method,payload={}){if(!cfg.BOT_TOKEN)throw Error('BOT_TOKEN missing');const r=await fetch(`https://api.telegram.org/bot${cfg.BOT_TOKEN}/${method}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(payload)});const d=await r.json();if(!d.ok)throw Error(d.description||'Telegram API error');return d.result;}
async function setup(){if(!cfg.PUBLIC_URL||!cfg.BOT_TOKEN)return;await call('setChatMenuButton',{menu_button:{type:'web_app',text:'Open Xmas Flex',web_app:{url:cfg.PUBLIC_URL}}});await call('setWebhook',{url:cfg.PUBLIC_URL+'/telegram/webhook',secret_token:cfg.WEBHOOK_SECRET});}
module.exports={call,setup};
