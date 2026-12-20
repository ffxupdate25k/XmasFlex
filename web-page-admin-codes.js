import {A,esc,money,fail,ok,ask,when,toast} from './web-admin-ui.js';
const rand=()=>'XMAS'+Math.random().toString(36).slice(2,7).toUpperCase();
export default{async render(el){
  async function draw(){
    const {codes}=await A.get('/gift-codes');
    el.innerHTML=`<div class="card"><b>Create gift code</b>
      <div class="adm-two"><input class="field adm-in" id="gc" maxlength="50" placeholder="CODE"><button class="btn small secondary" id="gen">Generate</button></div>
      <div class="adm-two"><input class="field adm-in" id="gr" type="number" inputmode="numeric" placeholder="Reward ₦"><input class="field adm-in" id="gu" type="number" inputmode="numeric" placeholder="Total uses"></div>
      <button class="btn small" id="mk">Create code</button></div>
    ${codes.length?codes.map(c=>`<div class="card adm-task ${c.active&&c.uses_left>0?'':'off'}"><div class="adm-between"><b class="adm-mono">${esc(c.code)}</b><label class="adm-switch"><input type="checkbox" data-tog="${esc(c.code)}" ${c.active?'checked':''}><i></i></label></div>
      <div class="adm-dim">${money(c.reward)} each · ${c.uses_left} left · ${c.claims} redeemed · ${when(c.created_at)}${c.uses_left<=0?' · <b>used up</b>':''}</div>
      <div class="adm-acts"><button class="btn small secondary" data-copy="${esc(c.code)}">Copy</button><button class="btn small danger" data-del="${esc(c.code)}">Delete</button></div></div>`).join(''):'<div class="card empty">No gift codes yet.</div>'}`;
    el.querySelector('#gen').onclick=()=>{el.querySelector('#gc').value=rand()};
    el.querySelector('#mk').onclick=async()=>{try{await A.post('/gift-codes',{code:el.querySelector('#gc').value,reward:Number(el.querySelector('#gr').value),uses:Number(el.querySelector('#gu').value)});ok('Code created');draw()}catch(e){fail(e)}};
    el.querySelectorAll('[data-tog]').forEach(b=>b.onchange=async()=>{try{const r=await A.post('/gift-codes/'+encodeURIComponent(b.dataset.tog)+'/toggle');toast(r.active?'Code enabled':'Code disabled');draw()}catch(e){fail(e);draw()}});
    el.querySelectorAll('[data-copy]').forEach(b=>b.onclick=()=>navigator.clipboard.writeText(b.dataset.copy).then(()=>toast('Copied')).catch(()=>{}));
    el.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{if(!(await ask('Delete this code and its redemption history?')))return;try{await A.del('/gift-codes/'+encodeURIComponent(b.dataset.del));ok('Deleted');draw()}catch(e){fail(e)}});
  }
  await draw();
}};
