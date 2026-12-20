// Admin task manager (ported from NexBit). Tasks are reordered with Move Up / Move Down, each move saved
// immediately. The phase (Telegram / Telegram Bot / External Link) is never picked by hand: the server derives
// it from the link, so it is shown read-only. Verification: timer, auto (channel check), screenshot, referral.
import {A,esc,money,fail,ok,ask,toast} from './web-admin-ui.js';
const CAT={telegram:'📡 Telegram',telegram_bot:'🤖 Telegram Bot',external:'🔗 External Link'};
const VERIFY={timer:'⏱ Timer',auto:'🤖 Auto-verify',screenshot:'📸 Screenshot',referral:'👥 Referral'};
export default{async render(el){
  async function showList(){
    const {tasks}=await A.get('/tasks');
    el.innerHTML=`<button class="btn full" id="new">＋ New task</button>
      <div class="adm-dim center" style="margin:10px 0">Use <b>Move Up</b> / <b>Move Down</b>; every tap saves the order users see. The phase is set automatically from each task's link.</div>
      ${tasks.length?tasks.map((t,i)=>{
        const lim=Number(t.max_completions||0),how=t.verify_type==='auto'?esc(t.chat_id):t.verify_type==='timer'?t.timer_seconds+'s countdown':'';
        return `<div class="card adm-task ${t.active?'':'off'}">
          <div class="adm-between"><div class="adm-clip" style="max-width:62%">${i+1}. ${esc(t.title)}</div><b class="adm-green">+${money(t.reward)}</b></div>
          ${t.description?`<div class="adm-dim">${esc(t.description)}</div>`:''}
          <div class="adm-chips"><span class="adm-badge">${esc(CAT[t.category]||CAT.external)}</span> <span class="adm-badge">${esc(VERIFY[t.verify_type]||t.verify_type)}</span> <span class="adm-badge ${t.active?'approved':'pending'}">${t.active?'Active':'Paused'}</span>${t.proofs?` <span class="adm-badge pending">${t.proofs} to review</span>`:''}</div>
          <div class="adm-dim" style="margin-top:6px">${how?how+' · ':''}${lim?`${t.claims}/${lim} users completed`:`${t.claims} completed · unlimited users`}</div>
          <div class="adm-acts">
            <button class="btn small secondary" data-move="up" data-i="${i}" ${i===0?'disabled':''}>↑ Move Up</button>
            <button class="btn small secondary" data-move="down" data-i="${i}" ${i===tasks.length-1?'disabled':''}>↓ Move Down</button>
            <button class="btn small secondary" data-edit="${t.id}">Edit</button>
            <button class="btn small secondary" data-tog="${t.id}">${t.active?'Pause':'Resume'}</button>
            <button class="btn small danger" data-del="${t.id}">Delete</button></div></div>`}).join(''):'<div class="card empty">No tasks yet.<br>Create your first task.</div>'}`;
    el.querySelector('#new').onclick=()=>showForm(null);
    el.querySelectorAll('[data-move]').forEach(b=>b.onclick=async()=>{
      const from=Number(b.dataset.i),to=b.dataset.move==='up'?from-1:from+1;if(to<0||to>=tasks.length)return;
      const ids=tasks.map(t=>t.id);[ids[from],ids[to]]=[ids[to],ids[from]];
      el.querySelectorAll('[data-move]').forEach(x=>x.disabled=true);
      try{await A.post('/tasks/reorder',{ids})}catch(e){fail(e)}
      showList();
    });
    el.querySelectorAll('[data-edit]').forEach(b=>b.onclick=()=>showForm(tasks.find(t=>String(t.id)===b.dataset.edit)));
    el.querySelectorAll('[data-tog]').forEach(b=>b.onclick=async()=>{try{const r=await A.post('/tasks/'+b.dataset.tog+'/toggle');toast(r.active?'Task is live':'Task paused');showList()}catch(e){fail(e)}});
    el.querySelectorAll('[data-del]').forEach(b=>b.onclick=async()=>{if(!(await ask('Delete this task permanently? Its progress records and screenshots are removed too.')))return;try{await A.del('/tasks/'+b.dataset.del);ok('Deleted');showList()}catch(e){fail(e)}});
  }
  function showForm(t){
    const v=t||{title:'',description:'',reward:'',link:'',verify_type:'timer',chat_id:'',timer_seconds:10,max_completions:0,active:true};
    el.innerHTML=`<div class="card"><b>${t?'Edit task':'New task'}</b>
      <label class="adm-lab" for="f-title">Title</label><input class="field adm-in" id="f-title" maxlength="120" value="${esc(v.title)}">
      <label class="adm-lab" for="f-desc">Description (optional)</label><textarea class="field adm-in" id="f-desc" maxlength="500" style="min-height:70px">${esc(v.description)}</textarea>
      <label class="adm-lab" for="f-reward">Reward (₦, whole number)</label><input class="field adm-in" id="f-reward" type="number" inputmode="numeric" min="0" step="1" value="${esc(v.reward)}">
      <label class="adm-lab" for="f-limit">Maximum users who can complete this task</label><input class="field adm-in" id="f-limit" type="number" inputmode="numeric" min="0" step="1" value="${esc(v.max_completions??0)}">
      <div class="adm-dim"><b>0 = unlimited.</b> When the limit is reached, the task is removed automatically.</div>
      <label class="adm-lab" for="f-type">How is it verified?</label>
      <select class="field adm-in" id="f-type">
        <option value="timer">Timer: user opens a link, then waits out a countdown</option>
        <option value="screenshot">Screenshot: user uploads proof, you approve it</option>
        <option value="auto">Auto: bot checks channel/group membership</option>
        <option value="referral">Referral: user must have invited a friend</option></select>
      <div class="adm-between" style="margin-top:10px"><span class="adm-dim">Phase (set automatically from the link)</span><b id="f-cat">-</b></div>
      <div id="box-auto"><label class="adm-lab" for="f-chat">Channel or group to check</label><input class="field adm-in" id="f-chat" placeholder="@yourchannel" value="${esc(v.chat_id)}"><div class="adm-note">The bot must be an admin there, otherwise it can't check membership.</div></div>
      <div id="box-link"><label class="adm-lab" for="f-link"><span id="lbl-link">Link users open</span></label><input class="field adm-in" id="f-link" placeholder="@username or https://…" value="${esc(v.link)}"></div>
      <div id="box-timer"><label class="adm-lab" for="f-secs">Countdown (seconds)</label><input class="field adm-in" id="f-secs" type="number" inputmode="numeric" min="3" max="86400" value="${esc(v.timer_seconds||10)}"><div class="adm-note">The reward is credited automatically once this many seconds pass after the user taps Start.</div></div>
      <div id="box-shot" hidden><div class="adm-note">Users open the link, then upload a screenshot. It appears in the <b>Proofs</b> tab. The reward is paid only when you approve it, and rejected users can upload again.</div></div>
      <div class="adm-between" style="margin-top:12px"><span>Task is active</span><label class="adm-switch"><input type="checkbox" id="f-active" ${v.active?'checked':''}><i></i></label></div>
      <div class="adm-acts"><button class="btn small" id="save">Save task</button><button class="btn small secondary" id="cancel">Cancel</button></div></div>`;
    const $=s=>el.querySelector(s),type=$('#f-type');type.value=v.verify_type;
    const preview=()=>{
      if(type.value==='auto')return CAT.telegram;
      let u=$('#f-link').value.trim();if(/^@?[A-Za-z0-9_]{5,32}$/.test(u))u='https://t.me/'+u.replace(/^@/,'');
      const m=u.match(/^https?:\/\/(?:www\.)?(?:t|telegram)\.me\/([^/?#]+)/i);
      if(!m)return u?CAT.external:'-';
      return /^(joinchat|\+)/i.test(m[1])?CAT.telegram:/bot$/i.test(m[1])?CAT.telegram_bot:CAT.telegram;
    };
    const sync=()=>{const k=type.value;$('#box-auto').hidden=k!=='auto';$('#box-link').hidden=k==='referral';$('#box-timer').hidden=k!=='timer';$('#box-shot').hidden=k!=='screenshot';$('#lbl-link').textContent=k==='auto'?'Link users open (optional)':'Link users open';$('#f-cat').textContent=preview()};
    type.onchange=sync;$('#f-link').addEventListener('input',sync);sync();
    $('#cancel').onclick=showList;
    const save=$('#save');
    save.onclick=async()=>{
      const body={title:$('#f-title').value,description:$('#f-desc').value,reward:Number($('#f-reward').value),max_completions:Math.max(0,Math.floor(Number($('#f-limit').value||0))),verify_type:type.value,chat_id:$('#f-chat').value,link:$('#f-link').value,timer_seconds:$('#f-secs').value,active:$('#f-active').checked};
      save.disabled=true;
      try{t?await A.put('/tasks/'+t.id,body):await A.post('/tasks',body);ok(t?'Task updated':'Task created');await showList()}catch(e){save.disabled=false;fail(e)}
    };
  }
  await showList();
}};
