// User-facing task list (ported from NexBit): tasks are grouped into phases the user works
// through in order (Telegram → Telegram Bot → External Link). Four verification styles:
//   timer       tap "Start & Verify", the link opens, the reward is claimed automatically when the countdown ends
//   auto        join the channel/group, tap "Verify", the bot checks membership
//   screenshot  open the link, upload a screenshot, an admin approves it  (reward arrives after review)
//   referral    claim once you have invited a friend
import {api,esc,money,toast} from './web-api.js';
const tg=window.Telegram?.WebApp;
const PHASES=[{id:'telegram',label:'Telegram'},{id:'telegram_bot',label:'Telegram Bot'},{id:'external',label:'External Link'}];
const phaseLabel=id=>(PHASES.find(p=>p.id===id)||PHASES[2]).label;
const haptic=t=>{try{tg?.HapticFeedback?.notificationOccurred(t)}catch{}};
const tap=()=>{try{tg?.HapticFeedback?.impactOccurred('light')}catch{}};
const timers=new Map();
const stopTimer=id=>{const t=timers.get(id);if(t){clearInterval(t);timers.delete(id)}};

function openLink(raw){
  let u=String(raw||'').trim();if(!u)return false;
  if(/^@?[A-Za-z0-9_]{5,32}$/.test(u))u='https://t.me/'+u.replace(/^@/,'');
  if(/^(t|telegram)\.me\//i.test(u))u='https://'+u;
  if(!/^https?:\/\//i.test(u))return false;
  try{
    if(/^https?:\/\/(www\.)?(t|telegram)\.me\//i.test(u)&&tg?.openTelegramLink)tg.openTelegramLink(u);
    else if(tg?.openLink)tg.openLink(u);
    else window.open(u,'_blank','noopener');
    return true;
  }catch{
    try{window.open(u,'_blank','noopener');return true}catch{return false}
  }
}

// Shrinks a screenshot in the browser (max 1280px, JPEG) so phone photos upload quickly.
function compress(file){
  return new Promise((resolve,reject)=>{
    const url=URL.createObjectURL(file),img=new Image();
    img.onload=()=>{
      URL.revokeObjectURL(url);
      const k=Math.min(1,1280/Math.max(img.width,img.height)),c=document.createElement('canvas');
      c.width=Math.max(1,Math.round(img.width*k));c.height=Math.max(1,Math.round(img.height*k));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      let q=0.8,out=c.toDataURL('image/jpeg',q);
      while(out.length>2.6e6&&q>0.3){q-=0.15;out=c.toDataURL('image/jpeg',q)}
      resolve(out);
    };
    img.onerror=()=>{URL.revokeObjectURL(url);reject(new Error('Could not read that image. Try a different screenshot.'))};
    img.src=url;
  });
}

function actions(t){
  if(t.status==='pending'){
    if(t.verify_type==='timer')return `<span class="xt-badge wait" id="cd-${t.id}">Claiming in ${t.remaining_seconds}s…</span>`;
    return `<span class="xt-badge wait">In review ⏳</span>`;
  }
  const open=t.link?`<button class="btn small secondary" data-act="open" data-id="${t.id}">Open link ↗</button>`:'';
  let main;
  if(t.verify_type==='auto')main=`<button class="btn small" data-act="verify" data-id="${t.id}">Verify</button>`;
  else if(t.verify_type==='timer')main=`<button class="btn small" data-act="start" data-id="${t.id}">Start &amp; Verify</button>`;
  else if(t.verify_type==='screenshot')main=`<button class="btn small" data-act="shot" data-id="${t.id}">${t.status==='rejected'?'Upload again':'Upload screenshot'}</button>`;
  else main=`<button class="btn small" data-act="verify" data-id="${t.id}">Claim</button>`;
  return `<div class="xt-pair">${open}${main}</div>`;
}
const hint=t=>t.verify_type==='screenshot'?'Open the link, complete the task, then upload a screenshot as proof.'
  :t.verify_type==='timer'?`Stay on the task for ${t.timer_seconds}s after you start.`
  :t.verify_type==='auto'?'Join first, then tap Verify.':'Invite at least one friend to unlock this reward.';
const row=t=>`<div class="item xt-task"><div class="itemicon"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m13 2-9 12h7l-1 8 10-13h-7z"/></svg></div><div class="grow"><div class="xt-head"><b>${esc(t.title)}</b>${t.reward>0?`<span class="reward">+${money(t.reward)}</span>`:''}</div>
  ${t.description?`<div class="muted">${esc(t.description)}</div>`:''}<div class="xt-hint">${esc(hint(t))}</div>
  ${t.status==='rejected'?`<div class="xt-reject">Your last screenshot was rejected${t.note?': '+esc(t.note):'.'} Please upload a new one.</div>`:''}
  <div class="acts">${actions(t)}</div></div></div>`;

export function createTasks({refresh}){
  const listEl=()=>document.getElementById('taskList'),tabsEl=()=>document.getElementById('phaseTabs'),bannerEl=()=>document.getElementById('phaseBanner');
  let tasks=[],active=null,bound=false;
  const byPhase=id=>tasks.filter(t=>t.category===id);
  const hasOpen=id=>byPhase(id).some(t=>t.status!=='done');
  const cleared=id=>{const l=byPhase(id);return l.length>0&&l.every(t=>t.status==='done')};
  const pick=()=>{const o=PHASES.find(p=>hasOpen(p.id));if(o)return o.id;const a=[...PHASES].reverse().find(p=>byPhase(p.id).length);return a?a.id:PHASES[0].id};

  async function load(){
    tasks.forEach(t=>stopTimer(t.id));
    const d=await api('/tasks');tasks=d.tasks;
    if(!active||!PHASES.some(p=>p.id===active))active=pick();
    draw();bind();
  }
  function draw(){
    const list=listEl(),tabs=tabsEl();
    if(!tasks.length){tabs.innerHTML='';list.innerHTML='<div class="empty">No active tasks right now.<br>Check back soon.</div>';return}
    if(tasks.every(t=>t.status==='done')){tabs.innerHTML='';list.innerHTML='<div class="empty xt-alldone"><div class="xt-big">🎉</div><b>You\'ve completed all tasks!</b><p class="muted">Nice work, you\'re all caught up. New tasks will show up here.</p></div>';return}
    tabs.innerHTML=PHASES.map(p=>{const l=byPhase(p.id),c=l.length?` (${l.filter(t=>t.status==='done').length}/${l.length})`:'';return `<button class="${p.id===active?'on':''}" data-phase="${p.id}">${esc(p.label)}${c}</button>`}).join('');
    const rows=byPhase(active).filter(t=>t.status!=='done');   // finished tasks disappear
    list.innerHTML=rows.length?rows.map(row).join(''):`<div class="empty">No ${esc(phaseLabel(active))} tasks right now.<br>Check back soon.</div>`;
    rows.filter(t=>t.status==='pending'&&t.verify_type==='timer').forEach(countdown);
  }
  function advance(){
    if(!cleared(active))return;
    const i=PHASES.findIndex(p=>p.id===active),next=PHASES.slice(i+1).find(p=>hasOpen(p.id));
    if(!next)return;
    bannerEl().innerHTML=`<div class="notice">🎉 ${esc(phaseLabel(active))} tasks complete! Moving to the next phase…</div>`;
    haptic('success');
    setTimeout(()=>{bannerEl().innerHTML='';active=next.id;draw()},1400);
  }
  async function reward(r){haptic('success');toast(`Task complete! You earned ${money(r.reward)}.`);await refresh();await load();advance()}
  function countdown(t){
    stopTimer(t.id);let left=t.remaining_seconds;
    timers.set(t.id,setInterval(async()=>{
      left-=1;const b=document.getElementById('cd-'+t.id);
      if(left>0){if(b)b.textContent=`Claiming in ${left}s…`;return}
      stopTimer(t.id);if(b)b.textContent='Claiming…';
      try{await reward(await api('/tasks/'+t.id+'/claim','POST',{}))}
      catch(e){toast(e.message);await load()}
    },1000));
  }
  function pickScreenshot(task){
    const inp=document.createElement('input');inp.type='file';inp.accept='image/*';inp.style.cssText='position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(inp);
    inp.onchange=async()=>{
      const f=inp.files&&inp.files[0];inp.remove();if(!f)return;
      try{
        const data=await compress(f);
        const m=document.createElement('div');m.className='xt-modal';
        m.innerHTML=`<div class="xt-sheet"><b>Submit this screenshot?</b><img alt="Screenshot preview" src="${data}"><div class="xt-pair"><button class="btn secondary" id="xtNo">Cancel</button><button class="btn" id="xtYes">Submit</button></div></div>`;
        document.body.appendChild(m);
        m.querySelector('#xtNo').onclick=()=>m.remove();
        m.querySelector('#xtYes').onclick=async e=>{
          e.target.disabled=true;e.target.textContent='Uploading…';
          try{await api('/proof/'+task.id,'POST',{image:data});m.remove();haptic('success');toast('Screenshot sent. You will be notified after review.');await load()}
          catch(err){e.target.disabled=false;e.target.textContent='Submit';toast(err.message)}
        };
      }catch(err){toast(err.message)}
    };
    inp.click();
    setTimeout(()=>{if(!(inp.files&&inp.files.length))inp.remove()},120000);
  }
  function bind(){
    if(bound)return;bound=true;
    tabsEl().addEventListener('click',e=>{const b=e.target.closest('[data-phase]');if(!b||b.dataset.phase===active)return;tap();active=b.dataset.phase;draw()});
    listEl().addEventListener('click',async e=>{
      const btn=e.target.closest('button[data-act]');if(!btn)return;
      const task=tasks.find(x=>String(x.id)===String(btn.dataset.id));if(!task)return;tap();
      try{
        if(btn.dataset.act==='open'){if(!openLink(task.link))toast('Unable to open this link.');return}
        if(btn.dataset.act==='shot')return pickScreenshot(task);
        if(btn.dataset.act==='verify'){btn.disabled=true;return await reward(await api('/tasks/'+task.id+'/claim','POST',{}))}
        if(btn.dataset.act==='start'){
          btn.disabled=true;if(task.link&&!openLink(task.link))toast('Unable to open this link. Copy it from the task and try again.');
          const r=await api('/tasks/'+task.id+'/start','POST',{});
          task.status='pending';task.remaining_seconds=r.remaining_seconds;draw();
        }
      }catch(err){btn.disabled=false;toast(err.message);if(/no longer available|completion limit/i.test(err.message))load().catch(()=>{})}
    });
  }
  return{load};
}
