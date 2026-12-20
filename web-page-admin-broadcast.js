import {A,esc,fail,ok,ask,when,toast,alive} from './web-admin-ui.js';
const row=()=>`<div class="adm-two adm-bbtn"><input class="field adm-in bt" maxlength="64" placeholder="Button text"><input class="field adm-in bu" maxlength="500" placeholder="https://…"></div>`;
export default{async render(el){
  let timer=null;
  async function draw(keep){
    const {broadcasts}=await A.get('/broadcasts');
    const running=broadcasts.some(b=>b.status==='running');
    const draft=keep?{t:el.querySelector('#bt')?.value||'',p:el.querySelector('#bp')?.value||''}:{t:'',p:''};
    if(keep&&el.querySelector('#bt')){ // only refresh the history list, keep the composer as typed
      el.querySelector('#hist').innerHTML=hist(broadcasts);
    }else{
      el.innerHTML=`<div class="card"><b>Broadcast to all users</b><p class="adm-dim">Sent by the bot to every active (non-banned) user.</p>
        <textarea class="field adm-in" id="bt" maxlength="3500" placeholder="Write your announcement…">${esc(draft.t)}</textarea>
        <input class="field adm-in" id="bp" type="url" placeholder="Photo URL (optional)" value="${esc(draft.p)}">
        <div class="adm-dim">Inline buttons (optional, up to 5)</div><div id="btns">${row()}</div><button class="btn small secondary" id="addb">＋ Add button</button>
        <div class="adm-gap"></div><button class="btn full" id="go">Send broadcast</button></div>
        <div class="card"><div class="adm-between"><b>Recent broadcasts</b><button class="btn small secondary" id="rf">Refresh</button></div><div id="hist">${hist(broadcasts)}</div></div>`;
      el.querySelector('#addb').onclick=()=>{const n=el.querySelectorAll('.adm-bbtn').length;if(n>=5)return toast('Up to 5 buttons.');el.querySelector('#btns').insertAdjacentHTML('beforeend',row())};
      el.querySelector('#rf').onclick=()=>draw(true).catch(fail);
      el.querySelector('#go').onclick=async()=>{
        const text=el.querySelector('#bt').value.trim();if(!text)return toast('Write a message first.');
        const buttons=[...el.querySelectorAll('.adm-bbtn')].map(r=>({text:r.querySelector('.bt').value.trim(),url:r.querySelector('.bu').value.trim()})).filter(b=>b.text||b.url);
        if(!(await ask('Send this to all users now?')))return;
        try{await A.post('/broadcast',{text,photo_url:el.querySelector('#bp').value,buttons});ok('Broadcast started');draw()}catch(e){fail(e)}};
    }
    clearTimeout(timer);
    if(running)timer=setTimeout(()=>{if(alive(el))draw(true).catch(()=>{})},3500);
  }
  const hist=list=>list.length?list.map(b=>`<div class="adm-row"><div class="grow"><div class="adm-clip">${esc(b.text)}</div><div class="adm-dim">${b.photo_url?'🖼 ':''}${Array.isArray(b.buttons)&&b.buttons.length?'🔗 ':''}${when(b.created_at)}${b.failed?' · '+b.failed+' failed':''}</div></div><div class="adm-right"><b>${b.sent}/${b.total}</b><br><span class="adm-badge ${b.status==='done'?'approved':b.status==='error'?'rejected':'pending'}">${b.status==='running'?'Sending…':b.status==='done'?'Done':'Error'}</span></div></div>`).join(''):'<div class="empty">No broadcasts yet.</div>';
  await draw();
}};
