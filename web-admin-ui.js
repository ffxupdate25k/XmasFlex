// Shared helpers for the admin panel modules.
import {api,esc,money,toast} from './web-api.js';
const tg=window.Telegram?.WebApp;
export {esc,money,toast};
export const A={get:p=>api('/admin'+p),post:(p,b)=>api('/admin'+p,'POST',b||{}),put:(p,b)=>api('/admin'+p,'PUT',b||{}),del:p=>api('/admin'+p,'DELETE')};
export const fail=e=>{haptic('error');toast(e?.message||'Something went wrong')};
export const haptic=t=>{try{t==='error'?tg?.HapticFeedback?.notificationOccurred('error'):tg?.HapticFeedback?.notificationOccurred('success')}catch{}};
export const ok=msg=>{haptic('success');toast(msg)};
export const ask=msg=>new Promise(r=>{if(tg?.showConfirm)tg.showConfirm(msg,r);else r(window.confirm(msg))});
export const when=d=>{const x=d?new Date(d):null;return x&&!isNaN(x)?x.toLocaleString([],{month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'—'};
export const ago=d=>{if(!d)return 'never';const s=(Date.now()-new Date(d))/1000;if(s<60)return 'just now';if(s<3600)return Math.floor(s/60)+'m ago';if(s<86400)return Math.floor(s/3600)+'h ago';return Math.floor(s/86400)+'d ago'};
export const person=u=>esc(u.first_name||'User')+(u.username?' <span class="adm-dim">@'+esc(u.username)+'</span>':'');
export const copy=async t=>{try{await navigator.clipboard.writeText(t);return ok('Copied')}catch{}try{const x=document.createElement('textarea');x.value=t;x.style.cssText='position:fixed;left:-9999px;opacity:0';document.body.appendChild(x);x.select();const good=document.execCommand('copy');x.remove();good?ok('Copied'):toast('Could not copy')}catch{toast('Could not copy')}};
export const seg=(items,cur,attr='data-seg')=>`<div class="adm-seg">${items.map(([v,l])=>`<button class="${v===cur?'on':''}" ${attr}="${v}">${l}</button>`).join('')}</div>`;
export const alive=el=>el.isConnected;
