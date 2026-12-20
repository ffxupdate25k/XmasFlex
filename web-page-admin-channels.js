import {A,esc,fail,ok,ask} from './web-admin-ui.js';
export default{async render(el){
  async function draw(){
    const {channels}=await A.get('/channels');
    el.innerHTML=`<div class="card"><b>Required channels</b><p class="adm-dim">Users must join every channel below before using the app. Add the bot as an <b>administrator</b> in each channel so it can check membership. Public channels only.</p>
      <div class="adm-two"><input class="field adm-in" id="ch" placeholder="@channel or t.me/channel"><button class="btn small" id="add">Add</button></div></div>
    ${channels.length?channels.map(c=>`<div class="card"><div class="adm-between"><div><b>${esc(c.title)}</b><div class="adm-dim">@${esc(c.name)}</div></div><button class="btn small danger" data-rm="${esc(c.name)}">Remove</button></div>
      <div class="adm-chips">${!c.found?'<span class="adm-badge rejected">Not found</span>':c.botAdmin?'<span class="adm-badge approved">Bot is admin ✓</span>':'<span class="adm-badge pending">Bot is not admin ⚠</span>'}</div>
      ${c.found&&!c.botAdmin?'<div class="adm-note">Make the bot an admin here or members cannot be verified and users will be blocked.</div>':''}</div>`).join(''):'<div class="card empty">No required channels. Users can enter the app freely.</div>'}`;
    el.querySelector('#add').onclick=async()=>{try{await A.post('/channels',{channel:el.querySelector('#ch').value});ok('Channel added');draw()}catch(e){fail(e)}};
    el.querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{if(!(await ask('Remove @'+b.dataset.rm+' from required channels?')))return;try{await A.del('/channels/'+encodeURIComponent(b.dataset.rm));ok('Removed');draw()}catch(e){fail(e)}});
  }
  await draw();
}};
