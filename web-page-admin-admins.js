import {A,esc,fail,ok,ask,when} from './web-admin-ui.js';
export default{async render(el){
  async function draw(){
    const d=await A.get('/admins');
    el.innerHTML=`<div class="card"><b>Add an admin</b><p class="adm-dim">Admins get full access to this panel. They must be a Telegram user ID.</p><div class="adm-two"><input class="field adm-in" id="aid" inputmode="numeric" placeholder="Telegram user ID"><button class="btn small" id="add">Add</button></div></div>
    <div class="card"><div class="adm-between"><b>Permanent admins</b><span class="adm-dim">from ADMIN_IDS</span></div>${d.envIds.map(id=>`<div class="adm-row"><span class="grow">ID <b>${esc(id)}</b></span>${id===d.you?'<span class="adm-badge approved">you</span>':''}</div>`).join('')||'<div class="empty">None</div>'}</div>
    <div class="card"><b>Added admins (${d.admins.length})</b>${d.admins.length?d.admins.map(a=>`<div class="adm-row"><div class="grow"><b>${esc(a.first_name||'User')}</b><div class="adm-dim">${a.username?'@'+esc(a.username)+' · ':''}ID ${a.id} · added ${when(a.created_at)}</div></div><button class="btn small danger" data-rm="${a.id}">Remove</button></div>`).join(''):'<div class="empty">No extra admins.</div>'}</div>`;
    el.querySelector('#add').onclick=async()=>{try{await A.post('/admins',{id:el.querySelector('#aid').value});ok('Admin added');draw()}catch(e){fail(e)}};
    el.querySelectorAll('[data-rm]').forEach(b=>b.onclick=async()=>{if(!(await ask('Remove this admin?')))return;try{await A.del('/admins/'+b.dataset.rm);ok('Removed');draw()}catch(e){fail(e)}});
  }
  await draw();
}};
