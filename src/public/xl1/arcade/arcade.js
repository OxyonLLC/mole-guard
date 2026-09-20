(function(){
  'use strict'
  const $=id=>document.getElementById(id)
  const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
  const short=value=>{const s=String(value||'');return s.length>14?`${s.slice(0,7)}…${s.slice(-5)}`:s}
  let authReady
  function loadAuth(){if(window.WinLEWAuth)return Promise.resolve(window.WinLEWAuth);if(authReady)return authReady;authReady=new Promise((resolve,reject)=>{const script=document.createElement('script');script.src='/assets/wallet-auth.js';script.onload=()=>resolve(window.WinLEWAuth);script.onerror=reject;document.head.appendChild(script)});return authReady}
  async function json(path){const auth=await loadAuth();const response=await auth.hubApiFetch(path,{headers:{accept:'application/json'}});if(!response.ok)throw new Error(`HTTP ${response.status}`);return response.json()}
  function renderConfig(d){$('rate').textContent=d.rewardPerPoint;$('cap').textContent=d.dailyCap;$('distributor').textContent=short(d.distributor);$('distributor').title=d.distributor;$('mode-tag').textContent=d.mode;if(!d.enabled)$('mode-callout').innerHTML='<strong>Rewards paused</strong><span>Games remain playable; new rewards are not being reserved.</span>';else if(!d.simulated)$('mode-callout').innerHTML='<strong>Live mode</strong><span>Validated rewards enter the payout queue.</span>'}
  function renderActivity(d){renderConfig(d);const values=[`${d.distributedTodayXl1||'0'} XL1`,`${d.distributedLifetimeXl1||'0'} XL1`,d.rewardCount||0,d.uniqueRewardedWallets||0];document.querySelectorAll('#public-stats strong').forEach((el,i)=>el.textContent=values[i]);const rows=d.recent||[];$('recent-rewards').innerHTML=rows.length?rows.map(r=>`<div class="proof-item"><div class="body"><strong>${esc(r.game)}</strong> · +${esc(r.actualXl1)} XL1<div class="src">${esc(r.status)} · ${esc(new Date(r.createdAt).toLocaleString())}</div></div>${r.transactionHash?`<a class="verify" href="https://explore.xyo.network/xl1/sequence/transaction/${encodeURIComponent(r.transactionHash)}" target="_blank" rel="noopener">Verify →</a>`:''}</div>`).join(''):'<div class="proof-item"><div class="body">No simulated reward activity yet.</div></div>'}
  // The legacy modular catalog says Grub Drop is planned, but the current game
  // catalog and implementation are live. Keep it playable here while making
  // the distinct reward-validator status explicit.
  const grubHeading=[...document.querySelectorAll('.game-card h3')].find(node=>node.textContent.trim()==='Grub Drop')
  if(grubHeading){const old=grubHeading.closest('.game-card');const link=document.createElement('a');link.className='game-card';link.href='/xl1/arcade/play/?game=grubdrop';link.innerHTML=old.innerHTML;link.querySelector('.pill').className='pill live';link.querySelector('.pill').textContent='Live';link.querySelector('p').textContent='Playable now · XL1 rewards disabled pending validator approval.';link.querySelector('strong').textContent='Play →';old.replaceWith(link)}
  json('/api/xl1-arcade/config').then(renderConfig).catch(()=>{})
  json('/api/xl1-arcade/activity').then(renderActivity).catch(()=>{$('recent-rewards').innerHTML='<div class="proof-item"><div class="body">Reward telemetry is temporarily unavailable. Games remain playable.</div></div>'})
})()
