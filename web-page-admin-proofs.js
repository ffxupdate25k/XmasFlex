// Screenshot proofs waiting for review (task verification type "screenshot").
import {A,esc,money,fail,ok,ask,when,seg,person} from './web-admin-ui.js';
const SHOW=(src)=>{const m=document.createElement('div');m.className='xt-modal';m.innerHTML=`<div class="xt-sheet"><img alt="Screenshot" src="${src}"><button class="btn secondary full">Close</button></div>`;m.onclick=e=>{if(e.target===m||e.target.closest('button'))m.remove()};document.body.appendChild(m)};
export default{async render(el){
  let st='pending';
  async function draw(){
    const {proofs,counts}=await A.get('/proofs?status='+st);
    el.innerHTML=seg([['pending',`Pending (${counts.pending})`],['approved',`Approved (${counts.approved})`],['rejected',`Rejected (${counts.rejected})`]],st)+
      (proofs.length?proofs.map(p=>`<div class="card">
        <div class="adm-between"><b class="adm-clip" style="max-width:60%">${esc(p.task_title)}</b><b class="adm-green">+${money(p.reward)}</b></div>
        <div class="adm-dim">${person(p)} · ID ${p.user_id}</div><div class="adm-dim">${when(p.created_at)}${p.note?' · Reason: '+esc(p.note):''}</div>
        ${st==='pending'?`<input class="field adm-in" data-note="${p.id}" maxlength="200" placeholder="Rejection reason (optional)">`:''}
        <div class="adm-acts"><button class="btn small secondary" data-view="${p.id}">View screenshot</button>${st==='pending'?`<button class="btn small" data-ok="${p.id}">Approve</button><button class="btn small danger" data-no="${p.id}">Reject</button>`:''}</div></div>`).join(''):`<div class="card empty">${st==='pending'?'Nothing to review right now.':'Nothing here yet.'}</div>`);
    el.querySelectorAll('[data-seg]').forEach(b=>b.onclick=()=>{st=b.dataset.seg;draw()});
    el.querySelectorAll('[data-view]').forEach(b=>b.onclick=async()=>{b.disabled=true;try{SHOW((await A.get('/proofs/'+b.dataset.view+'/image')).image)}catch(e){fail(e)}b.disabled=false});
    const review=async(b,action,id)=>{
      if(action==='reject'&&!(await ask('Reject this screenshot?')))return;
      b.disabled=true;const note=(el.querySelector(`[data-note="${id}"]`)||{}).value||'';
      try{await A.post('/proofs/'+id+'/review',{action,note});ok(action==='approve'?'Approved, reward paid':'Rejected');draw()}catch(e){b.disabled=false;fail(e);if(/not found|no longer/i.test(e.message))draw()}
    };
    el.querySelectorAll('[data-ok]').forEach(b=>b.onclick=()=>review(b,'approve',b.dataset.ok));
    el.querySelectorAll('[data-no]').forEach(b=>b.onclick=()=>review(b,'reject',b.dataset.no));
  }
  await draw();
}};
