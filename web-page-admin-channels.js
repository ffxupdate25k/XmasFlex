import {A,esc,fail,ok,ask} from './web-admin-ui.js';
export default{async render(el){
  async function draw(){
    const {channels}=await A.get('/channels');
    el.innerHTML=`<div class="card"><b>Required channels</b><p class="adm-dim">Users must join every channel. Add the bot as an administrator so Telegram can verify membership. Enter a numeric channel ID or public username; Telegram can automatically fetch the channel name. Private channels also need an invite link.</p>
      <label class="adm-lab">Channel ID (optional if username is provided)</label><input class="field adm-in" id="chId" placeholder="-1001234567890" inputmode="numeric">
      <label class="adm-lab">Channel username</label><input class="field adm-in" id="chUser" placeholder="@yourchannel">
      <label class="adm-lab">Display name</label><input class="field adm-in" id="chTitle" placeholder="e.g. Xmas Flex Updates">
      <label class="adm-lab">Invite link (needed for private channels)</label><input class="field adm-in" id="chInvite" placeholder="https://t.me/+inviteCode">
      <button class="btn full" id="add">Add required channel</button></div>
    ${channels.length?channels.map(c=>`<div class="card"><div class="adm-between"><div><b>${esc(c.title)}</b><div class="adm-dim">${c.username?'@'+esc(c.username):esc(c.id||'Private channel')}</div></div><button class="btn small danger" data-rm="${esc(c.key||c.id||c.username)}">Remove</button></div>
      <div class="adm-chips">${!c.found?'<span class="adm-badge rejected">Not found by bot</span>':c.botAdmin?'<span class="adm-badge approved">Bot is admin ✓</span>':'<span class="adm-badge pending">Bot is not admin ⚠</span>'}</div>
      ${c.found&&!c.botAdmin?'<div class="adm-note">Make the bot an admin here or member verification may fail.</div>':''}</div>`).join(''):'<div class="card empty">No required channels. Users can enter freely.</div>'}`;
    el.querySelector('#add').onclick=async()=>{try{await A.post('/channels',{id:el.querySelector('#chId').value,username:el.querySelector('#chUser').value,title:el.querySelector('#chTitle').value,inviteLink:el.querySelector('#chInvite').value});ok('Channel added');await draw()}catch(e){fail(e)}};
    el.querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{if(!(await ask('Remove this required channel? Users will no longer need to join it.')))return;b.disabled=true;try{await A.del('/channels/'+encodeURIComponent(b.dataset.rm));ok('Channel removed');await draw()}catch(e){b.disabled=false;fail(e);if(/not found/i.test(e.message))draw().catch(()=>{})}});
  }
  await draw();
}};
