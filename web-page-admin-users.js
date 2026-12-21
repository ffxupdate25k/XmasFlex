import {A,esc,money,fail,ok,ask,when,ago,person,seg,toast} from './web-admin-ui.js';
let q='',filter='all',sort='created',openId=null;
export default{async render(el){
  let offset=0;
  async function list(more){
    if(!more)offset=0;
    const d=await A.get(`/users?q=${encodeURIComponent(q)}&filter=${filter}&sort=${sort}&offset=${offset}`);
    const html=d.users.map(u=>`<div class="card adm-user" data-open="${u.id}"><div class="adm-between"><b>${person(u)}</b><b class="adm-green">${money(u.balance)}</b></div><div class="adm-dim">ID ${u.id} · ${u.referrals} referrals · ${u.banned?'<span class="adm-badge rejected">banned</span> '+esc(u.ban_reason||'')+' · ':''}seen ${ago(u.last_seen)}</div></div>`).join('');
    const box=el.querySelector('#uList');
    if(more)box.insertAdjacentHTML('beforeend',html);else box.innerHTML=html||'<div class="card empty">No users found.</div>';
    offset+=d.users.length;
    el.querySelector('#uCount').textContent=d.total+' user'+(d.total===1?'':'s');
    el.querySelector('#uMore').classList.toggle('hidden',offset>=d.total);
    box.querySelectorAll('[data-open]').forEach(c=>c.onclick=()=>{openId=c.dataset.open;detail(openId)});
  }
  function search(){
    el.innerHTML=`<div class="card"><input class="field adm-in" id="uq" placeholder="Search name, @username or Telegram ID" value="${esc(q)}"><div class="adm-between"><select class="field adm-in adm-sel" id="uSort">${[['created','Newest'],['active','Recently active'],['balance','Highest balance'],['referrals','Most referrals']].map(([v,l])=>`<option value="${v}" ${v===sort?'selected':''}>${l}</option>`).join('')}</select><button class="btn small" id="uGo">Search</button></div>${seg([['all','All'],['banned','Banned']],filter)}<div class="adm-dim" id="uCount"></div></div><div id="uList"></div><button class="btn secondary full hidden" id="uMore">Load more</button>`;
    const run=()=>{q=el.querySelector('#uq').value.trim();list(false).catch(fail)};
    el.querySelector('#uGo').onclick=run;el.querySelector('#uq').onkeydown=e=>{if(e.key==='Enter')run()};
    el.querySelector('#uSort').onchange=e=>{sort=e.target.value;run()};
    el.querySelectorAll('[data-seg]').forEach(b=>b.onclick=()=>{filter=b.dataset.seg;search()});
    el.querySelector('#uMore').onclick=()=>list(true).catch(fail);
    list(false).catch(fail);
  }
  async function detail(id){
    const d=await A.get('/users/'+id).catch(e=>{fail(e);return null});if(!d)return;
    const u=d.user;
    el.innerHTML=`<button class="btn small secondary" id="back">← Back</button>
    <div class="card"><div class="adm-between"><b class="adm-big">${esc(u.first_name||'User')} ${esc(u.last_name||'')}</b>${u.banned?'<span class="adm-badge rejected">banned</span>':d.isAdmin?'<span class="adm-badge approved">admin</span>':''}</div>
      <div class="adm-dim">${u.username?'@'+esc(u.username)+' · ':''}ID ${u.id}</div>
      <div class="adm-kv"><span>Balance</span><b id="bal">${money(u.balance)}</b><span>Total earned</span><b>${money(u.total_earned)}</b><span>Referrals</span><b>${u.referrals}</b><span>Tasks done</span><b>${u.tasks_completed}</b><span>Referral step</span><b>${u.referred_by?(Number(u.ref_stage)>=2?'Completed':Number(u.ref_stage)===1?'Step 1 paid':'Waiting'):'—'}</b><span>Invited by</span><b>${d.inviter?esc(d.inviter.first_name||'User')+' ('+d.inviter.id+')':'—'}</b><span>Joined</span><b>${when(u.created_at)}</b><span>Last seen</span><b>${ago(u.last_seen)}</b></div></div>
    <div class="card"><b>Device and IP</b>${u.ban_reason?`<div class="adm-red">${esc(u.ban_reason)}</div>`:''}<div class="adm-dim">Last IP: ${esc(u.last_ip||'—')}</div><div class="adm-dim">Same device: ${(d.sameDevice||[]).map(x=>esc(x.first_name||'User')+' ('+x.id+')').join(', ')||'none'}</div><div class="adm-dim">Same IP (may be a shared network): ${(d.sameIp||[]).map(x=>esc(x.first_name||'User')+' ('+x.id+')').join(', ')||'none'}</div></div>
    <div class="card"><b>Adjust balance</b><input class="field adm-in" id="amt" type="number" inputmode="numeric" placeholder="Amount in ₦"><input class="field adm-in" id="note" maxlength="80" placeholder="Note shown in their history (optional)"><div class="adm-acts"><button class="btn small" id="add">＋ Add</button><button class="btn small danger" id="rem">－ Remove</button></div></div>
    <div class="card"><b>Message user</b><textarea class="field adm-in" id="msg" maxlength="1000" placeholder="Sent from the bot to this user"></textarea><button class="btn small" id="send">Send message</button></div>
    <div class="card adm-acts"><button class="btn small ${u.banned?'':'danger'}" id="ban">${u.banned?'Unban user':'Ban user'}</button>${d.isEnvAdmin?'':`<button class="btn small secondary" id="adm">${d.isAdmin?'Remove admin':'Make admin'}</button>`}</div>
    <div class="card"><b>Recent activity</b>${d.activities.length?d.activities.map(a=>`<div class="adm-row"><div class="grow"><b>${esc(a.title)}</b><div class="adm-dim">${esc(a.description||'')} · ${when(a.created_at)}</div></div><b class="${a.amount<0?'adm-red':'adm-green'}">${a.amount>0?'+':''}${money(a.amount)}</b></div>`).join(''):'<div class="empty">None</div>'}</div>
    <div class="card"><b>Withdrawals</b>${d.withdrawals.length?d.withdrawals.map(w=>`<div class="adm-row"><div class="grow"><b>${esc(w.network)} · ${money(w.amount)}</b><div class="adm-dim">${esc(w.phone)} · ${when(w.created_at)}</div></div><span class="adm-badge ${w.status}">${esc(w.status)}</span></div>`).join(''):'<div class="empty">None</div>'}</div>`;
    el.querySelector('#back').onclick=()=>{openId=null;search()};
    const adj=async sign=>{const n=Math.trunc(Number(el.querySelector('#amt').value));if(!n||n<=0)return toast('Enter an amount above 0.');
      try{const r=await A.post('/users/balance',{userId:u.id,amount:sign*n,note:el.querySelector('#note').value});el.querySelector('#bal').textContent=money(r.balance);el.querySelector('#amt').value='';ok(sign>0?'Balance added':'Balance reduced')}catch(e){fail(e)}};
    el.querySelector('#add').onclick=()=>adj(1);el.querySelector('#rem').onclick=()=>adj(-1);
    el.querySelector('#send').onclick=async()=>{try{await A.post('/users/'+u.id+'/message',{text:el.querySelector('#msg').value});el.querySelector('#msg').value='';ok('Message sent')}catch(e){fail(e)}};
    el.querySelector('#ban').onclick=async()=>{if(!(await ask(u.banned?'Unban this user?':'Ban this user? They will be blocked from the app.')))return;try{await A.post('/users/'+u.id+'/ban',{banned:!u.banned});ok(u.banned?'Unbanned':'Banned');detail(id)}catch(e){fail(e)}};
    const ab=el.querySelector('#adm');if(ab)ab.onclick=async()=>{if(!(await ask(d.isAdmin?'Remove admin access?':'Give this user full admin access?')))return;try{d.isAdmin?await A.del('/admins/'+u.id):await A.post('/admins',{id:u.id});ok('Updated');detail(id)}catch(e){fail(e)}};
  }
  if(openId)detail(openId);else search();
}};
