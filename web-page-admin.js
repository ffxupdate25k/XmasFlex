// Admin panel shell: scrollable tab bar, one module per tab.
import {esc} from './web-admin-ui.js';
import overview from './web-page-admin-overview.js';
import payouts from './web-page-admin-payouts.js';
import users from './web-page-admin-users.js';
import tasks from './web-page-admin-tasks.js';
import proofs from './web-page-admin-proofs.js';
import codes from './web-page-admin-codes.js';
import channels from './web-page-admin-channels.js';
import broadcast from './web-page-admin-broadcast.js';
import settings from './web-page-admin-settings.js';
import admins from './web-page-admin-admins.js';
import activity from './web-page-admin-activity.js';
import contest from './web-page-admin-contest.js';
const TABS=[['overview','Overview',overview],['contest','Bonanza',contest],['payouts','Withdrawals',payouts],['users','Users',users],['tasks','Tasks',tasks],['proofs','Proofs',proofs],['codes','Gift codes',codes],['channels','Channels',channels],['broadcast','Broadcast',broadcast],['settings','Settings',settings],['admins','Admins',admins],['activity','Activity',activity]];
let last='overview',built=false;
export function openAdmin(){
  const root=document.getElementById('adminRoot');
  if(!built){
    built=true;
    root.innerHTML=`<div class="heading">Admin panel</div><div class="sub">Manage users, tasks, payouts, channels and announcements.</div><div class="adm-tabs">${TABS.map(([id,l])=>`<button data-atab="${id}">${l}</button>`).join('')}</div><div id="admPanel"></div>`;
    root.querySelector('.adm-tabs').onclick=e=>{const b=e.target.closest('[data-atab]');if(b)show(b.dataset.atab)};
    window.addEventListener('adm:goto',e=>show(e.detail));
  }
  show(last);
}
async function show(id){
  last=id;
  document.querySelectorAll('[data-atab]').forEach(b=>{const on=b.dataset.atab===id;b.classList.toggle('on',on);if(on)b.scrollIntoView({inline:'center',block:'nearest'})});
  const box=document.createElement('div'); // fresh box so a slow old tab can't overwrite a newer one
  box.innerHTML='<div class="xf-load" role="status" aria-label="Loading"><i></i><i></i><i></i></div>';
  document.getElementById('admPanel').replaceChildren(box);
  try{await TABS.find(t=>t[0]===id)[2].render(box)}catch(e){box.innerHTML=`<div class="card empty">${esc(e.message)}</div>`}
}
