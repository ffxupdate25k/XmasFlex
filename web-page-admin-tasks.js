import {A,esc,money,fail,ok,ask,toast} from './web-admin-ui.js';
export default{async render(el){
  let editing=null;
  async function draw(){
    const {tasks}=await A.get('/tasks');
    const t=editing?tasks.find(x=>x.id==editing):null;
    el.innerHTML=`<div class="card"><b>${t?'Edit task':'New task'}</b>
      <input class="field adm-in" id="tt" maxlength="100" placeholder="Task title" value="${esc(t?.title||'')}">
      <input class="field adm-in" id="td" maxlength="300" placeholder="Description" value="${esc(t?.description||'')}">
      <div class="adm-two"><input class="field adm-in" id="tr" type="number" inputmode="numeric" placeholder="Reward ₦" value="${t?t.reward:''}"><select class="field adm-in" id="tk"><option value="once" ${t?.task_type!=='referral'?'selected':''}>One-time</option><option value="referral" ${t?.task_type==='referral'?'selected':''}>Referral</option></select></div>
      <input class="field adm-in" id="tl" placeholder="Task link (optional, https://…)" value="${esc(t?.link||'')}">
      <div class="adm-acts"><button class="btn small" id="save">${t?'Save changes':'Create task'}</button>${t?'<button class="btn small secondary" id="cancel">Cancel</button>':''}</div></div>
    <div class="adm-dim center">${tasks.length} task${tasks.length===1?'':'s'}</div>
    ${tasks.map(x=>`<div class="card adm-task ${x.active?'':'off'}"><div class="adm-between"><b>${esc(x.title)}</b><label class="adm-switch"><input type="checkbox" data-tog="${x.id}" ${x.active?'checked':''}><i></i></label></div>
      ${x.description?`<div class="adm-dim">${esc(x.description)}</div>`:''}
      <div class="adm-dim">${money(x.reward)} · ${x.task_type==='referral'?'Referral':'One-time'} · ${x.claims} claim${x.claims===1?'':'s'}${x.link?' · has link':''}</div>
      <div class="adm-acts"><button class="btn small secondary" data-edit="${x.id}">Edit</button><button class="btn small danger" data-del="${x.id}">Delete</button></div></div>`).join('')}`;
    el.querySelector('#save').onclick=async()=>{try{await A.post('/tasks',{id:t?.id,title:el.querySelector('#tt').value,description:el.querySelector('#td').value,reward:Number(el.querySelector('#tr').value),type:el.querySelector('#tk').value,link:el.querySelector('#tl').value,active:t?t.active:true});ok(t?'Task updated':'Task created');editing=null;draw()}catch(e){fail(e)}};
    const c=el.querySelector('#cancel');if(c)c.onclick=()=>{editing=null;draw()};
    el.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>{editing=b.dataset.edit;draw();el.scrollIntoView()});
    el.querySelectorAll('[data-tog]').forEach(b=>b.onchange=async()=>{try{const r=await A.post('/tasks/'+b.dataset.tog+'/toggle');toast(r.active?'Task is live':'Task paused');draw()}catch(e){fail(e);draw()}});
    el.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{if(!(await ask('Delete this task permanently?')))return;try{await A.del('/tasks/'+b.dataset.del);ok('Deleted');draw()}catch(e){fail(e)}});
  }
  await draw();
}};
