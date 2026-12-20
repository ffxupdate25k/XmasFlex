import {A,esc,when} from './web-admin-ui.js';
export default{async render(el){
  const {log}=await A.get('/audit');
  el.innerHTML=`<div class="card"><b>Admin activity</b><p class="adm-dim">The last 100 actions taken in the admin panel.</p>${log.length?log.map(l=>`<div class="adm-row"><div class="grow"><b>${esc(l.action)}</b><div class="adm-dim">${esc(l.detail||'')}</div><div class="adm-dim">${esc(l.first_name||'Admin')}${l.username?' @'+esc(l.username):''} · ${when(l.created_at)}</div></div></div>`).join(''):'<div class="empty">Nothing logged yet.</div>'}</div>`;
}};
