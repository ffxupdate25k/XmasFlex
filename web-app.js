import {api,money,esc,toast} from './web-api.js';
import {openAdmin} from './web-page-admin.js';
import {createTasks} from './web-tasks.js';
const tg=window.Telegram?.WebApp;if(tg){tg.ready();tg.expand();tg.setHeaderColor?.('#f8f7fc');}
let state={user:null,withdrawalsEnabled:true,selectedNetwork:'MTN',selectedAmount:300,tasks:[],admin:false,channels:[],gated:false,notif:{enabled:false,botStarted:false,botLink:''},referral:null};
const $=id=>document.getElementById(id);
function applyTheme(theme){document.documentElement.dataset.theme=theme;try{localStorage.setItem('xf-theme',theme)}catch{}const dark=theme==='dark';$('themeHint').textContent=dark?'Dark mode enabled':'Light mode enabled';$('themeSw').classList.toggle('on',dark);$('themeRow').setAttribute('aria-checked',dark?'true':'false')}
function toggleTheme(){applyTheme(document.documentElement.dataset.theme==='dark'?'light':'dark')}

/* ---------- loading screen photo ---------- */
function showChannelLogo(src){const el=$('channelLogo');if(el&&/^data:image\/(jpeg|png|webp);base64,/i.test(src||''))el.innerHTML=`<img src="${src}" alt="">`}
function showLoaderPhoto(src){showChannelLogo(src);const core=$('loaderCore');if(!core||!src||!/^data:image\/(jpeg|png|webp);base64,/i.test(src))return;core.textContent='';const im=document.createElement('img');im.src=src;im.alt='';im.style.cssText='width:100%;height:100%;object-fit:cover;border-radius:inherit';core.appendChild(im)}
try{showLoaderPhoto(localStorage.getItem('xf-loader-photo')||'')}catch{} // last photo is shown immediately, before the server answers

/* ---------- navigation ---------- */
function nav(page){
  if(state.gated&&page!=='channels')return;                 // must join the required channels first
  if(page==='admin'&&!state.admin)return;
  if(page==='admin'&&state.admin)openAdmin();if(page==='bonanza')loadBonanza();
  document.querySelectorAll('.page').forEach(x=>x.classList.toggle('active',x.id===page));
  document.querySelectorAll('[data-go]').forEach(x=>x.classList.toggle('active',x.dataset.go===page));
}
function setGated(on){state.gated=on;$('bottomNav').hidden=on}

/* ---------- renderers ---------- */
function activity(items){return items.length?items.slice(0,3).map(a=>{const d=a.created_at?new Date(a.created_at):null;const when=d&&!Number.isNaN(d.getTime())?d.toLocaleString([], {month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';const title=String(a.title||'Reward');const symbol=/withdraw/i.test(title)?'↗':/referral/i.test(title)?'♧':/task/i.test(title)?'✦':/gift/i.test(title)?'♔':'☎';return `<div class="item activity-item"><div class="itemicon">${symbol}</div><div class="grow"><b>${esc(title)}${a.description&&/reward/i.test(title)?` (${esc(a.description)})`:''}</b><div class="muted">${esc(when)}</div></div><b class="reward">${Number(a.amount)>=0?'+':''}${money(a.amount)}</b></div>`}).join(''):'<div class="empty">No recent activity yet.</div>'}
function withdrawals(items){return items.length?items.map(w=>{const dt=new Date(w.created_at);const status=String(w.status||'pending');const label=status==='approved'?'Transaction Successful':status==='rejected'?'Transaction Rejected':status==='processing'?'Transaction Processing':'Withdrawal Pending';return `<details class="receipt"><summary><span class="receipt-mark">${status==='approved'?'✓':status==='rejected'?'×':'◷'}</span><span class="grow"><b>${esc(label)}</b><small>${esc(w.network)} · ${esc(w.phone)} · ${dt.toLocaleString()}</small></span><strong>${money(w.amount)}</strong></summary><div class="receipt-success"><button class="receipt-close" type="button" aria-label="Close receipt">×</button><b>${esc(label)}</b><p>${status==='approved'?`${money(w.amount)} withdrawal was processed for ${esc(w.phone)}.`:status==='rejected'?'Your request was declined and the amount was refunded.':'Your request has been received and is awaiting admin review.'}</p></div><div class="receipt-details"><div><span>Transaction reference</span><b>XF-${String(w.id).padStart(8,'0')}</b></div><div><span>Beneficiary network</span><b>${esc(w.network)}</b></div><div><span>Beneficiary phone</span><b>${esc(w.phone)}</b></div><div><span>Requested amount</span><b>${money(w.amount)}</b></div><div><span>Processing fee (${Number(w.fee_percent||0)}%)</span><b>${status==='approved'?money(w.fee_amount||0):'Pending approval'}</b></div><div><span>Final airtime sent</span><b>${status==='approved'?money(w.payout_amount||0):'Pending approval'}</b></div><div><span>Transaction date</span><b>${dt.toLocaleString()}</b></div><div><span>Status</span><b class="receipt-status ${esc(status)}">${esc(status.toUpperCase())}</b></div>${w.admin_note?`<div><span>Admin note</span><b>${esc(w.admin_note)}</b></div>`:''}</div></details>`}).join(''):'<div class="empty">No withdrawal requests yet.</div>'}

// Explains the reward the admin configured (one step or two steps).
function referralTexts(r,bonus){
  if(r&&r.mode==='two'){
    return {
      short:`${money(r.step1)} + ${money(r.step2)} per friend`,
      notice:`✧ &nbsp; Earn <b>${money(r.step1)}</b> when a friend opens your link, joins all the required channels and enters the app, then <b>${money(r.step2)}</b> more when they complete <b>${r.tasksRequired}</b> task${r.tasksRequired===1?'':'s'}. Paid straight to your balance.`,
      steps:[['1','Share your link'],['2','Friend joins all channels'],['3','You get '+money(r.step1)],['4','Friend does '+r.tasksRequired+' task'+(r.tasksRequired===1?'':'s')+': +'+money(r.step2)]],
      card:`Share your link. You earn ${money(r.step1)} when a friend joins, and ${money(r.step2)} more when they finish ${r.tasksRequired} task${r.tasksRequired===1?'':'s'}.`
    };
  }
  const b=r?r.oneStep:bonus;
  return {
    short:`${money(b)} per friend`,
    notice:`✧ &nbsp; Earn <b>${money(b)}</b> for every friend who opens your link, joins all the required channels and enters the app. Paid once, straight to your balance.`,
    steps:[['1','Share your link'],['2','Friend joins all channels'],['3','You get '+money(b)]],
    card:`Share your link. ${money(b)} lands in your balance the moment a friend joins all channels and enters the app.`
  };
}
function referralList(list,r){
  if(!list.length)return '<div class="empty">Your referral activity will appear here.</div>';
  const need=r&&r.mode==='two'?r.tasksRequired:0;
  return list.map(x=>{
    let badge,hint;
    if(x.stage>=2){badge='Completed';hint=r&&r.mode==='two'?'Both rewards paid':'Reward paid'}
    else if(x.stage===1){badge='Step 1 paid';hint=`${Math.min(x.done,need)}/${need} tasks done`}
    else{badge='Waiting';hint='Needs to join all channels and enter the app'}
    return `<div class="item ref-row"><div class="itemicon">♧</div><div class="grow"><b>${esc(x.name)}</b><small class="muted">${esc(hint)}</small></div><span class="pill">${badge}</span></div>`;
  }).join('');
}
function drawNotif(){
  const on=!!(state.notif.enabled);
  $('notifSw').classList.toggle('on',on);$('notifRow').setAttribute('aria-checked',on?'true':'false');
  $('notifHint').textContent=on?'On: payouts, referral rewards and approvals':'Off: tap to turn on (you will be asked to start the bot)';
}

async function refresh(){
  const d=await api('/me');state.user=d.user;state.admin=Boolean(d.isAdmin);const u=d.user;
  const loaderPhoto=d.settings.loading_profile_photo||'';try{loaderPhoto?localStorage.setItem('xf-loader-photo',loaderPhoto):localStorage.removeItem('xf-loader-photo')}catch{}showLoaderPhoto(loaderPhoto);state.referral=d.settings.referral;state.notif=d.notifications;state.withdrawalsEnabled=d.settings.withdrawalsEnabled!==false;
  const rt=referralTexts(d.settings.referral,d.settings.referralBonus);
  loadHomeBonanza();
  state.bal={main:u.mainBalance,task:u.taskBalance};state.open={main:d.settings.mainWithdrawals,task:d.settings.taskWithdrawals};paintBalance();$('earned').textContent=money(u.totalEarned);
  $('refsCount').textContent=u.invited;$('inviteCount').textContent=u.invited;
  $('qualifiedCount').textContent=u.referrals;$('inviteQualified').textContent=u.referrals;
  $('earnedSmall').textContent=money(u.totalEarned);$('walletEarned').textContent=money(u.totalEarned);
  $('refEarned').textContent=money(u.referralEarned);
  $('profileCode').textContent=u.referralCode||'—';$('refCode').textContent=u.referralCode||'—';
  $('profileBonus').textContent=rt.short;$('homeBonus').textContent=rt.short;$('homeInviteText').textContent=rt.card;
  $('refNotice').innerHTML=rt.notice;
  $('refSteps').style.gridTemplateColumns=`repeat(${rt.steps.length>3?2:3},1fr)`;
  $('refSteps').innerHTML=rt.steps.map(([n,t])=>`<div><b>${n}</b><span>${esc(t)}</span></div>`).join('');
  $('refList').innerHTML=referralList(d.referralsList||[],d.settings.referral);
  $('profileJoined').textContent=u.joinedAt?new Date(u.joinedAt).toLocaleDateString():'—';
  $('profileInviter').textContent=u.invitedBy||'—';
  $('welcomeName').textContent=u.username||u.firstName||'friend';
  const initial=(u.firstName||u.username||'U').charAt(0).toUpperCase();[ $('homeAvatar'),$('profileAvatar') ].forEach(el=>{el.textContent=initial;if(u.photoUrl&&/^https:\/\//i.test(u.photoUrl)){el.innerHTML=`<img src="${esc(u.photoUrl)}" alt="Profile picture" referrerpolicy="no-referrer">`;el.classList.add('has-photo')}else{el.classList.remove('has-photo')}});
  $('welcomeText').textContent=d.settings.welcome||'Small tasks. Real airtime. Stay connected.';
  $('brandName').textContent=d.settings.appName||'Xmas Flex';state.channels=d.settings.requiredChannels||[];
  $('withdrawBalance').textContent=money(u.balance);$('minimumWithdrawalText').textContent=money(d.settings.minimumWithdrawal||300);$('withdrawalClosed').classList.toggle('hidden',d.settings.withdrawalsEnabled!==false);$('walletForm').classList.toggle('hidden',d.settings.withdrawalsEnabled===false);const cooldown=Number(d.settings.withdrawalCooldownMinutes||0);$('withdrawCooldownHint').classList.toggle('hidden',cooldown<=0);$('withdrawCooldownHint').textContent=cooldown>0?`Withdrawal cooldown: one request every ${cooldown} minute${cooldown===1?'':'s'}.`:'';
  $('profileName').textContent=[u.firstName,u.lastName].filter(Boolean).join(' ')||'User';$('profileId').textContent='Telegram ID: '+u.id;
  $('refLink').value=u.referralLink||'Referral link unavailable. Ask the admin to set the bot up.';
  const pend=money(d.stats.pending),red=money(d.stats.redeemed);
  $('homePending').textContent=pend;$('homeRedeemed').textContent=red;$('wPending').textContent=pend;$('wReview').textContent=pend;$('wReserved').textContent=pend;$('wRedeemed').textContent=red;$('wRedeemed2').textContent=red;
  $('recent').innerHTML=activity(d.activities);$('withdrawHistory').innerHTML=withdrawals(d.withdrawals);
  $('profileAdminBtn').classList.toggle('hidden',!d.isAdmin);
  drawNotif();
}
function paintBalance(){const s=state.side||'main',b=state.bal||{main:0,task:0},o=state.open||{};
  $('balLabel').textContent=s==='main'?'Main balance · referrals & contests':'Task balance · task rewards';$('balance').textContent=money(b[s]);
  if(!state.wallet||o[state.wallet]===false)state.wallet=o.main===false&&o.task!==false?'task':'main';
  $('pickMain').textContent=o.main===false?'Closed':money(b.main);$('pickTask').textContent=o.task===false?'Closed':money(b.task);
  document.querySelectorAll('[data-wallet]').forEach(x=>{x.disabled=o[x.dataset.wallet]===false;x.classList.toggle('selected',x.dataset.wallet===state.wallet)});
  $('withdrawBtn').disabled=o[state.wallet]===false;
  document.querySelectorAll('.bal-dots button').forEach((x,i)=>x.classList.toggle('on',(i===1)===(s==='task')))}
function spinBalance(dir){const c=$('balCard');if(c.classList.contains('spin')||c.classList.contains('spin-back'))return;const cls=dir>0?'spin':'spin-back';c.classList.add(cls);
  setTimeout(()=>{state.side=state.side==='task'?'main':'task';paintBalance()},350);setTimeout(()=>c.classList.remove(cls),720)}
{let x=null;const c=$('balCard');c.addEventListener('pointerdown',e=>{x=e.clientX});c.addEventListener('pointerup',e=>{if(x!==null&&Math.abs(e.clientX-x)>40)spinBalance(x-e.clientX);x=null});
  document.querySelectorAll('.bal-dots button').forEach((b,i)=>b.onclick=()=>{if((i===1)!==(state.side==='task'))spinBalance(1)});
  document.querySelectorAll('[data-wallet]').forEach(b=>b.onclick=()=>{state.wallet=b.dataset.wallet;paintBalance()})}
function renderNetworks(){ $('networks').innerHTML=['MTN','Airtel','Glo','9mobile'].map(n=>`<button class="network ${state.selectedNetwork===n?'selected':''}" data-net="${n}"><img src="web-logo-${n.toLowerCase()}.png" alt="${n}"><span>${n}</span></button>`).join('');document.querySelectorAll('[data-net]').forEach(b=>b.onclick=()=>{state.selectedNetwork=b.dataset.net;renderNetworks()});}
function renderAmounts(){ $('amounts').innerHTML=[300,500,1000,2000,5000].map(n=>`<button class="amount ${state.selectedAmount===n?'selected':''}" data-amount="${n}">₦${n.toLocaleString()}</button>`).join('');document.querySelectorAll('[data-amount]').forEach(b=>b.onclick=()=>{state.selectedAmount=Number(b.dataset.amount);renderAmounts()});}
function renderChannels(list){$('channelList').innerHTML=list.map((c,i)=>{const link=c.inviteLink||(c.username?'https://t.me/'+String(c.username).replace(/^@/,''):'');return `<div class="item channel-item"><div class="itemicon">${c.joined?'✓':'➤'}</div><div class="grow"><b>${esc(c.title||'Channel')}</b><div class="muted">${c.username?esc('@'+String(c.username).replace(/^@/,''))+'<br>':''}${c.joined?'<span class=\"channel-verified\">✓ Verified — joined</span>':'Not joined yet'}</div></div>${!c.joined&&link?`<button class="btn small secondary" data-join="${esc(link)}">Join</button>`:!c.joined?'<span class="pill">Ask admin for link</span>':'<span class="pill">Verified</span>'}</div>`}).join('')||'<div class="empty">No channels configured.</div>';document.querySelectorAll('[data-join]').forEach(b=>b.onclick=()=>openTg(b.dataset.join))}

/* ---------- Telegram helpers ---------- */
function openTg(url){try{if(tg?.openTelegramLink)tg.openTelegramLink(url);else window.open(url,'_blank','noopener')}catch{window.open(url,'_blank','noopener')}}
async function copyText(text){
  try{await navigator.clipboard.writeText(text);return true}catch{}
  try{const t=document.createElement('textarea');t.value=text;t.style.cssText='position:fixed;left:-9999px;opacity:0';document.body.appendChild(t);t.select();t.setSelectionRange(0,text.length);const ok=document.execCommand('copy');t.remove();return ok}catch{return false}
}

/* ---------- Telegram alerts (Profile) ---------- */
let notifPoll=null;
function startPollingNotif(){
  clearInterval(notifPoll);let n=0;
  notifPoll=setInterval(async()=>{
    n++;
    try{const s=await api('/notifications');state.notif=s;drawNotif();if(s.enabled){clearInterval(notifPoll);toast('Notifications enabled ✅')}}catch{}
    if(n>40)clearInterval(notifPoll);
  },3000);
}
function askStartBot(link){
  const m=document.createElement('div');m.className='xt-modal';
  m.innerHTML=`<div class="xt-sheet"><b>Start the bot first</b><div class="muted">To receive notifications, open the bot and tap <b>Start</b>. Notifications turn on as soon as the bot starts. The app keeps working either way.</div><div class="xt-pair"><button class="btn secondary" id="nbNo">Not now</button><button class="btn" id="nbGo">Start the bot</button></div></div>`;
  document.body.appendChild(m);
  m.querySelector('#nbNo').onclick=()=>m.remove();
  m.querySelector('#nbGo').onclick=()=>{m.remove();openTg(link);startPollingNotif()};
}
async function toggleNotifications(){
  const want=!state.notif.enabled;
  try{
    const r=await api('/notifications','POST',{enabled:want});
    if(r.needBot){askStartBot(r.botLink);return}
    state.notif.enabled=r.enabled;drawNotif();
    toast(r.enabled?'Notifications turned on.':'Notifications turned off.');
  }catch(e){toast(e.message)}
}
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.user)api('/notifications').then(s=>{state.notif=s;drawNotif()}).catch(()=>{})});

async function loadHomeBonanza(){try{const d=await api('/contest');$('hbStatus').textContent=d.active?'● Live':'Xmas edition';$('hbRank').textContent=d.me?.rank?'Your rank #'+d.me.rank:'Your rank —'}catch{}}
async function loadBonanza(){
 try{
  const d=await api('/contest'),board=d.board||[],prizes=[5000,3000,1000,200,200,200,200,200,200,200];
  const player=x=>`<div class="contest-avatar">${esc((x?.name||'U').replace(/^@/,'').slice(0,1).toUpperCase())}</div>`;
  const podium=`<section class="contest-podium">
    <div class="podium-slot slot-second">${player(board[1])}<span class="medal">🥈</span><b>2ND PLACE</b><strong>₦3,000</strong><small>${board[1]?esc(board[1].name):'Awaiting winner'}</small><em>${board[1]?Number(board[1].points).toLocaleString()+' pts':'—'}</em></div>
    <div class="podium-slot slot-first">${player(board[0])}<span class="medal">👑</span><b>GRAND CHAMPION</b><strong>₦5,000</strong><small>${board[0]?esc(board[0].name):'Awaiting winner'}</small><em>${board[0]?Number(board[0].points).toLocaleString()+' pts':'—'}</em></div>
    <div class="podium-slot slot-third">${player(board[2])}<span class="medal">🥉</span><b>3RD PLACE</b><strong>₦1,000</strong><small>${board[2]?esc(board[2].name):'Awaiting winner'}</small><em>${board[2]?Number(board[2].points).toLocaleString()+' pts':'—'}</em></div>
  </section>`;
  const rows=board.map((x,i)=>`<div class="contest-table-row ${x.you?'is-you':''}"><span class="contest-rank">${i+1}</span><div class="contest-user">${player(x)}<span><b>${esc(x.name)}${x.you?' <i>YOU</i>':''}</b><small>${Number(x.invites||0)} invites · ${Number(x.tasks||0)} tasks</small></span></div><b class="contest-points">${Number(x.points).toLocaleString()} pts</b><strong class="contest-reward">${money(prizes[i])}</strong></div>`).join('');
  const me=d.me||board.find(x=>x.you)||{name:state.user?.firstName||'You',rank:null,points:0};
  $('bonanzaContent').innerHTML=`<div class="bonanza-hero snow-scene"><div class="snow" aria-hidden="true">❄</div><small>🎄 FESTIVE SEASON CONTEST 🎄</small><h2>XmasFlex Bonanza</h2><div class="prize-total">₦10,400</div><b>TOTAL PRIZE GIVE OUT</b><p>${d.active?'The contest is LIVE! Get at least 10 qualified invites to enter. Invites and approved tasks both earn points.':d.endedAt?'Contest ended — congratulations to our winners!':'Contest has not started yet. Get ready!'}</p><span class="contest-state ${d.active?'live':''}">${d.active?'● LIVE CONTEST':d.endedAt?'CONTEST ENDED':'COMING SOON'}</span></div>
  <div class="contest-toolbar"><span>🏆 TOP 3 CHAMPIONS</span><span>${d.active?'● LIVE':'XMAS EDITION'}</span></div>${me&&!me.eligible?`<div class="contest-eligibility">🎯 You have <b>${Number(me.invites||0)}/10</b> qualified invites. Invite ${Math.max(0,10-Number(me.invites||0))} more to enter the leaderboard. Your task progress: ${Number(me.tasks||0)} tasks.</div>`:''}${podium}
  <section class="contest-table-card"><header><div><b>🏅 Leaderboard</b><small>Rankings update as you complete eligible tasks</small></div><span>EST. REWARD</span></header>
  <div class="contest-table-head"><span>RANK</span><span>PLAYER</span><span>POINTS</span><span>PRIZE</span></div>
  ${rows||'<div class="empty contest-empty">Leaderboard progress will appear here once the admin starts the contest.</div>'}
  </section>
  <div class="bonanza-card"><h3>🎁 More winners</h3><p>Positions 4–10 each receive ₦200.</p><div class="prize-grid">${[4,5,6,7,8,9,10].map(n=>`<span>${n}th place · ₦200</span>`).join('')}</div></div>
  <div class="contest-bottom-dock">${player(me||{name:state.user?.firstName||'U'})}<div><b>${me.rank?'Your rank #'+me.rank:'Your rank —'}</b><small>${Number(me.points||0).toLocaleString()} pts · ${Number(me.invites||0)} invites</small></div><button class="btn" data-go="invite">Invite Friends</button></div>`;
 }catch(e){$('bonanzaContent').innerHTML='<div class="empty">'+esc(e.message)+'</div>'}
}
/* ---------- wiring ---------- */
const tasksUI=createTasks({refresh:()=>refresh()});
const loadTasks=()=>tasksUI.load();
document.addEventListener('click',e=>{
  const wt=e.target.closest('[data-wallet-tab]');
  if(wt){document.querySelectorAll('[data-wallet-tab]').forEach(x=>x.classList.toggle('selected',x===wt));$('walletForm').classList.toggle('hidden',wt.dataset.walletTab!=='payouts'||!state.withdrawalsEnabled);$('withdrawHistory').classList.toggle('hidden',wt.dataset.walletTab==='earnings');}
  const b=e.target.closest('[data-go]');if(b)nav(b.dataset.go);
  const closeReceipt=e.target.closest('.receipt-close');if(closeReceipt){const r=closeReceipt.closest('.receipt');r?.removeAttribute('open');return;}
});
$('theme').onclick=toggleTheme;$('themeRow').onclick=toggleTheme;
$('notifRow').onclick=toggleNotifications;
$('withdrawBtn').onclick=async()=>{try{await api('/withdraw','POST',{wallet:state.wallet,network:state.selectedNetwork,amount:Number($('customAmount').value||state.selectedAmount),phone:$('phone').value});toast('Withdrawal request submitted for admin review.');$('phone').value='';$('customAmount').value='';await refresh()}catch(e){toast(e.message)}};

// Reaching the dashboard: the server re-checks the required channels and, the first time, pays the inviter.
async function enterApp(){
  const v=await api('/enter','POST',{});
  if(!v.ok){renderChannels(v.channels);setGated(true);nav('channels');return false}
  setGated(false);return true;
}
$('verifyChannels').onclick=async()=>{
  const btn=$('verifyChannels');btn.disabled=true;
  try{
    const v=await api('/enter','POST',{});
    if(v.ok){setGated(false);toast('Verified! Welcome to '+($('brandName').textContent||'the app'));nav('home');refresh().catch(()=>{});loadTasks().catch(()=>{})}
    else{renderChannels(v.channels);toast('Join all required channels first')}
  }catch(e){toast(e.message)}
  btn.disabled=false;
};
$('giftBtn').onclick=async()=>{try{const d=await api('/gift/claim','POST',{code:$('giftCode').value});toast('Gift claimed: '+money(d.reward));$('giftCode').value='';await refresh()}catch(e){toast(e.message)}};
function refUrl(){const v=$('refLink').value;return /^https?:\/\//.test(v)?v:''}
$('copyRef').onclick=async()=>{const url=refUrl();if(!url)return toast('Your invite link is not ready yet.');toast(await copyText(url)?'Invite link copied':'Could not copy link. Press and hold the link to copy it.')};
$('shareRef').onclick=()=>{
  const url=refUrl();if(!url)return toast('Your invite link is not ready yet.');
  const text='Join Xmas Flex and earn free airtime! 🎄';
  if(tg?.openTelegramLink)openTg('https://t.me/share/url?url='+encodeURIComponent(url)+'&text='+encodeURIComponent(text));
  else if(navigator.share)navigator.share({title:'Join Xmas Flex',text,url}).catch(()=>{});
  else $('copyRef').click();
};
$('walletGetAirtime').onclick=()=>{document.querySelector('[data-wallet-tab="payouts"]').click();$('walletForm').scrollIntoView({behavior:'smooth'})};
$('logoutBtn').onclick=()=>{if(tg?.close)tg.close();else location.reload()};
// Recheck the gate periodically so an admin removing a required channel releases already-gated users.
setInterval(async()=>{if(!state.gated)return;try{const v=await api('/enter','POST',{});if(v.ok){setGated(false);toast('Channel requirements updated. Welcome back!');nav('home');refresh().catch(()=>{});loadTasks().catch(()=>{})}else renderChannels(v.channels||[])}catch{}},12000);

(async()=>{try{try{applyTheme(localStorage.getItem('xf-theme')||'light')}catch{applyTheme('light')}
  if(!tg?.initData)throw Error('Open this Mini App from your Telegram bot.');
  await refresh();await loadTasks();
  $('loading').remove();$('app').hidden=false;$('bottomNav').hidden=false;
  renderNetworks();renderAmounts();$('walletForm').classList.add('hidden');$('withdrawHistory').classList.add('hidden');
  if(await enterApp()){await refresh();nav('home')}
}catch(e){$('loading').innerHTML='<div class="loader-mark">XF</div><b class="loading-title">Could not open dashboard</b><p>'+esc(e.message)+'</p><button class="btn" id="retryLoad">Try again</button><small>Check your bot token, database connection and Mini App setup.</small>';document.getElementById('retryLoad').onclick=()=>location.reload()}})();
