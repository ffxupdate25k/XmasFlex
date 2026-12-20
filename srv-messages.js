const {setting}=require('./srv-db');
const defaults={
 start_message:'🎄 Welcome to Xmas Flex! Earn airtime by completing tasks and inviting friends.',
 referral_message:'🎉 {friend} joined with your link. {reward} was added to your balance.',
 withdrawal_message:'✅ Your {amount} {network} airtime request was sent to {phone}. Net airtime: {net} after {fee}% fee. Reference: {reference}.',
 task_approved_message:'✅ Your task “{task}” was approved. {reward} was added to your balance.'
};
async function message(key,vars={},fallback){
 let configured;try{configured=await setting(key,null)}catch{}
 let text=String(configured||defaults[key]||fallback||'');
 if(!text.trim())text=defaults[key]||fallback||'';
 text=text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}|\{\s*([a-zA-Z0-9_]+)\s*\}/g,(whole,a,b)=>{const k=a||b;return Object.prototype.hasOwnProperty.call(vars,k)?String(vars[k]??''):whole});
 const entities=[];
 // Custom emoji syntax: <emoji id="TELEGRAM_CUSTOM_EMOJI_ID">fallback</emoji>
 const re=/<emoji\s+id=["'](\d+)["']>([\s\S]*?)<\/emoji>/g;
 let plain='',last=0,m;
 while((m=re.exec(text))){
   plain+=text.slice(last,m.index);
   const offset=plain.length;
   plain+=m[2];
   entities.push({type:'custom_emoji',offset,length:m[2].length,custom_emoji_id:m[1]});
   last=re.lastIndex;
 }
 plain+=text.slice(last);
 return {text:plain,entities};
}
module.exports={message};
