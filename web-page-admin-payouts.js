import {A,esc,money,fail,ok,ask,when,person,copy,seg} from './web-admin-ui.js';
let filter='pending';
export default{async render(el){
  async function draw(){
    const d=await A.get('/withdrawals?status='+filter);
    el.innerHTML=`${seg([['pending','Pending ('+d.counts.pending+')'],['approved','Approved ('+d.counts.approved+')'],['rejected','Rejected ('+d.counts.rejected+')']],filter)}
    ${d.withdrawals.length?d.withdrawals.map(w=>`<div class="card adm-wd">
      <div class="adm-between"><b class="adm-big">${money(w.amount)}</b><span class="adm-badge ${w.status}">${esc(w.status)}</span></div>
      <div class="adm-line"><span>${esc(w.network)}</span><b>${esc(w.phone)}</b><button class="btn small secondary" data-copy="${esc(w.phone)}">Copy</button></div>
      <div class="adm-dim">${person(w)} · ID ${w.user_id} · ${when(w.created_at)}</div>
      <div class="adm-note">Requested: ${money(w.amount)} · Fee (${Number(w.fee_percent||0)}%): ${money(w.fee_amount||0)} · Net payout: <b>${money(w.payout_amount??w.amount)}</b></div>
      ${w.admin_note?`<div class="adm-note">Note: ${esc(w.admin_note)}</div>`:''}
      ${w.status==='pending'?`<input class="field adm-in" data-note="${w.id}" maxlength="200" placeholder="Note to user (optional)"><div class="adm-acts"><button class="btn small" data-act="approve" data-id="${w.id}">✓ Approve</button><button class="btn small danger" data-act="reject" data-id="${w.id}">✕ Reject &amp; refund</button></div>`:''}
    </div>`).join(''):`<div class="card empty">No ${filter} withdrawals.</div>`}
    ${filter==='pending'&&d.withdrawals.length?'<p class="adm-dim center">Approval submits the net amount to the configured payout provider (once API integration is configured).</p>':''}`;
    el.querySelectorAll('[data-seg]').forEach(b=>b.onclick=()=>{filter=b.dataset.seg;draw().catch(fail)});
    el.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>copy(b.dataset.copy));
    el.querySelectorAll('[data-act]').forEach(b=>b.onclick=async()=>{
      const approve=b.dataset.act==='approve';
      if(!(await ask(approve?'Approve this request? Make sure the airtime has been sent.':'Reject this request and refund the user?')))return;
      b.disabled=true;
      try{await A.post('/withdrawals/'+b.dataset.id+'/review',{action:b.dataset.act,note:el.querySelector(`[data-note="${b.dataset.id}"]`).value});ok(approve?'Approved':'Rejected & refunded');draw()}
      catch(e){b.disabled=false;fail(e);if(/not found/i.test(e.message))draw()}
    });
  }
  await draw();
}};
