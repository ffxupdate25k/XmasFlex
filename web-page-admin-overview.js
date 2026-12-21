import {A,esc,money} from './web-admin-ui.js';
async function refBox(el,start){try{const r=start?await A.post('/referral-check',{}):await A.get('/referral-check');let b=el.querySelector('#refBox');if(!b){b=document.createElement('div');b.id='refBox';b.className='card';el.appendChild(b)}
  b.innerHTML=`<b>Referrals who left</b><div class="adm-dim">${r.left} left · ₦${r.deducted.toLocaleString()} taken back · ${r.running?'checking now, tap Refresh in a moment':r.last?r.last.checked+' checked':'not checked yet'}</div><button class="btn small">${r.running?'Refresh':'Check now'}</button>`;b.querySelector('button').onclick=()=>refBox(el,!r.running)}catch(e){console.error(e)}}
export default{async render(el){
  const s=await A.get('/overview');
  const cards=[['Users',s.users],['New · 24h',s.new24],['Active · 24h',s.active24],['Banned',s.banned],['Total balances',money(s.totalBalance)],['Total earned',money(s.totalEarned)],['Referrals',s.referrals],['Active tasks',s.activeTasks],['Active codes',s.activeCodes],['Approved payouts',money(s.approved.amount)]];
  const max=Math.max(1,...s.signups.map(d=>d.n));
  el.innerHTML=`
    ${s.pending.count?`<button class="adm-alert" id="goPay"><b>${s.pending.count} withdrawal${s.pending.count>1?'s':''} waiting</b><span>${money(s.pending.amount)} to review →</span></button>`:''}
    ${s.pendingProofs?`<button class="adm-alert" id="goProof"><b>${s.pendingProofs} screenshot${s.pendingProofs>1?'s':''} waiting</b><span>Review proofs →</span></button>`:''}
    <div class="adm-stats">${cards.map(([l,v])=>`<div class="card"><b>${esc(v)}</b><small>${esc(l)}</small></div>`).join('')}</div>
    <div class="card"><b>New users · last 7 days</b><div class="adm-bars">${s.signups.map(d=>`<div><i style="height:${Math.max(4,d.n/max*100)}%"></i><span>${d.n}</span><small>${esc(d.day)}</small></div>`).join('')}</div></div>
    <div class="card"><b>Top referrers</b>${s.topReferrers.length?s.topReferrers.map((u,i)=>`<div class="adm-row"><span class="adm-rank">${i+1}</span><div class="grow"><b>${esc(u.first_name||'User')}</b><div class="adm-dim">${u.username?'@'+esc(u.username)+' · ':''}ID ${u.id}</div></div><b>${u.referrals}</b></div>`).join(''):'<div class="empty">No referrals yet.</div>'}</div>
    <button class="btn secondary full" id="rf">↻ Refresh</button>`;
  el.querySelector('#rf').onclick=()=>exports_render(el);
  await refBox(el,false);
  const gp=el.querySelector('#goProof');if(gp)gp.onclick=()=>window.dispatchEvent(new CustomEvent('adm:goto',{detail:'proofs'}));
  const g=el.querySelector('#goPay');if(g)g.onclick=()=>window.dispatchEvent(new CustomEvent('adm:goto',{detail:'payouts'}));
}};
const exports_render=el=>import('./web-page-admin-overview.js').then(m=>m.default.render(el));
