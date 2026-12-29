/* VibeCoins: all balances, rewards, inventory and shared spaces are server-owned. */
'use strict';
let economyUser=null,economyWallet=null,economyData=null,economyTab='wallet',economyBusy=false,economyLoading=null;
const vcDrafts=new Map();let vcPickingUntil=0;
const vcDraft=id=>{if(!vcDrafts.has(id))vcDrafts.set(id,{body:'',file:null,request:null,path:null,format:null});return vcDrafts.get(id)};
const vcPlusActive=()=>!!(economyWallet?.plus_until&&Date.parse(economyWallet.plus_until)>Date.now());
const vcStyle=kind=>{const style=economyWallet?.[kind+'_style']||'classic';return ['celestial','moonrise','cosmic'].includes(style)&&!vcPlusActive()?'classic':style};
const vc=n=>Number(n||0).toLocaleString()+' VC';
const economyButton=()=>'<button class="vc-pill" data-action="vcOpen" aria-label="Open VibeCoins wallet"><span aria-hidden="true">✦</span> <strong id="vcBalance">'+(economyWallet?vc(economyWallet.balance):'VibeCoins')+'</strong><i id="vcSignal" '+(!economyData?.universes?.some(u=>u.status==='pending'&&u.inviter!==userId())?'hidden':'')+' aria-label="New universe invitation"></i></button>';
function resetEconomy(){vcDrafts.clear();vcPickingUntil=0;economyUser=null;economyWallet=null;economyData=null;economyLoading=null;economyBusy=false;economyTab='wallet'}
function updateEconomyBadge(){const el=$('#vcBalance');if(el)el.textContent=economyWallet?vc(economyWallet.balance):'VibeCoins';const d=$('#vcSignal');if(d)d.hidden=!economyData?.universes?.some(u=>u.status==='pending'&&u.inviter!==userId())}
async function syncEconomy(full=false){
 const uid=userId();if(!uid)return;
 if(economyUser!==uid){resetEconomy();economyUser=uid}
 if(economyLoading){await economyLoading;if(!full)return}
 economyLoading=(async()=>{try{
  if(!economyWallet)await rpc('vibe_action',{p_action:'init',p_payload:{}});
  const [wallets,universes]=await Promise.all([table('vibe_wallets','select=*'),table('vibe_universes','select=*&order=created_at.desc')]);
  if(uid!==userId())return;
  economyWallet=wallets[0]||null;
  economyData={...economyData,universes};
  if(full||dialogMode==='vibeEconomy'){
   const [items,inventory,ledger,gifts,memories,contributions]=await Promise.all([
    table('vibe_market_items','select=*&order=price.asc'),table('vibe_inventory','select=*'),table('vibe_coin_ledger','select=*&order=created_at.desc&limit=40'),table('vibe_gifts','select=*&order=created_at.desc&limit=80'),table('vibe_universe_memories','select=*&order=created_at.desc&limit=200'),table('vibe_universe_contributions','select=*&order=created_at.desc&limit=100')]);
   if(uid!==userId())return;
   economyData={universes,items,inventory,ledger,gifts,memories,contributions};
  }
  updateEconomyBadge();
  if(dialogMode==='vibeEconomy'&&!economyBusy&&Date.now()>vcPickingUntil&&!document.activeElement?.matches('input,textarea,select')&&!$('#vcGiftFriend')?.value&&!$('#vcGiftNote')?.value&&!$('#vcInviteFriend')?.value)drawEconomy();
 }catch(e){if(full)throw e}finally{economyLoading=null}})();
 return economyLoading;
}
const vcFriends=()=>visiblePeople().filter(p=>connected(p.id));
const vcOptions=()=>'<option value="">Choose a connection</option>'+vcFriends().map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
const vcName=id=>id===userId()?'You':esc(person(id)?.name||'Connection');
const vcItem=id=>economyData?.items?.find(i=>i.id===id);
function vcBtn(label,action,id='',extra='',cls='secondary'){return '<button type="button" class="button '+cls+'" data-action="'+action+'" data-id="'+esc(id)+'" '+extra+'>'+label+'</button>'}
function vcWallet(){
 const d=economyData||{},ledger=d.ledger||[],day=new Date().toISOString().slice(0,10),claimed=ledger.some(x=>x.event_key==='checkin:'+day);
 return '<section class="vc-hero"><span class="vc-coin" aria-hidden="true">✦</span><small>Available balance</small><strong>'+vc(economyWallet?.balance)+'</strong><p>Little acts of connection, lasting memories.</p><small>Earned coins only · '+(vcPlusActive()?'VibePlus active':'VibePlus available')+'</small>'+vcBtn(claimed?'Checked in today ✓':'Claim daily check-in · +10 VC','vcCheck','',claimed?'disabled':'','primary')+'</section><section class="vc-section"><h3>Earn at your own pace</h3><div class="vc-reward"><span>Daily check-in</span><b>+10</b></div><div class="vc-reward"><span>First drop each UTC day · any privacy setting</span><b>+15</b></div><div class="vc-reward"><span>Resonance received from a connection · 3/day max</span><b>+5</b></div><div class="vc-reward"><span>Both friends add a Shared Universe memory · once per UTC week</span><b>+25 each</b></div><div class="vc-reward"><span>Four check-ins in one UTC week</span><b>+50</b></div><p class="muted">No streak penalties. Your feelings and social resonance are never changed by coins.</p></section><section class="vc-section"><h3>Gifts from your circle</h3>'+((d.gifts||[]).length?(d.gifts||[]).map(g=>'<article class="vc-history"><span class="vc-gift-symbol">'+esc(vcItem(g.item_id)?.symbol||'♡')+'</span><div><strong>'+esc(vcItem(g.item_id)?.title||'Gift')+'</strong><small>'+ (g.sender===userId()?'Sent to '+vcName(g.recipient):'From '+vcName(g.sender))+' · '+esc(date(g.created_at))+'</small>'+(g.message?'<p>'+esc(g.message)+'</p>':'')+'</div></article>').join(''):'<p class="muted">A little warmth will find its way here.</p>')+'</section><section class="vc-section"><h3>Recent transactions</h3>'+ (ledger.length?ledger.map(l=>'<div class="vc-history"><div><strong>'+esc(l.reason)+'</strong><small>'+esc(date(l.created_at)+' · '+time(l.created_at))+'</small></div><b class="'+(l.amount>0?'vc-plus':'vc-minus')+'">'+(l.amount>0?'+':'')+l.amount+' VC</b></div>').join(''):'<p class="muted">No transactions yet.</p>')+'</section><p class="vc-fine">VibeCoins are virtual rewards only. No cash value, withdrawal, trading or real-money purchase.</p>';
}
function vcMarket(){
 const d=economyData||{},owned=new Set((d.inventory||[]).map(i=>i.item_id));
 return '<p class="vc-fine">Make your space feel more like you, or send a little warmth to someone else.</p>'+['ring','sanctuary','fusion','gift'].map(kind=>'<section class="vc-section"><h3>'+({ring:'Ring styles',sanctuary:'Sanctuary',fusion:'Fusion effects',gift:'Emotional gifts'}[kind])+'</h3>'+ (kind!=='gift'&&vcStyle(kind)!=='classic'?vcBtn('Restore original appearance','vcClassic',kind):'')+(kind==='gift'?'<label for="vcGiftFriend">Send to</label><select class="field" id="vcGiftFriend">'+vcOptions()+'</select><label for="vcGiftNote">Optional note</label><input class="field" id="vcGiftNote" maxlength="160" placeholder="Thinking of you…">':'')+'<div class="vc-market-grid">'+(d.items||[]).filter(i=>i.kind===kind).map(i=>{const active=vcStyle(kind)===i.id,has=owned.has(i.id);return '<article class="vc-item"><div class="vc-art vc-art-'+esc(i.id)+'"><span>'+esc(i.symbol)+'</span></div><strong>'+esc(i.title)+'</strong><p>'+esc(i.description)+'</p>'+vcBtn(active?'Equipped ✓':has?'Equip':(kind==='gift'?'Send · ':'Unlock · ')+vc(i.price),kind==='gift'?'vcGift':has?'vcEquip':'vcBuy',i.id,active?'disabled':'')+'</article>'}).join('')+'</div></section>').join('');
}
function vcUniverse(){
 const d=economyData||{},rows=d.universes||[];
 return '<div class="vc-universe-intro"><span aria-hidden="true">✦ · ☾ · ✦</span><h3>A little universe for two.</h3><p>Create a private space with someone you trust. Give it memories and grow it together, at your own pace.</p></div><section class="vc-section"><label for="vcInviteFriend">Invite a connection</label><select class="field" id="vcInviteFriend">'+vcOptions()+'</select>'+vcBtn('Invite to a Shared Universe','vcInvite')+'<p class="vc-fine">Both people must accept. No coins are required to join or write memories.</p></section>'+ (rows.length?rows.map(u=>{
 const other=u.member_a===userId()?u.member_b:u.member_a,total=u.total_coins,stage=total>=700?'Constellation':total>=350?'Galaxy':total>=150?'Starlight':'Little universe',target=total>=350?700:total>=150?350:150,active=u.status==='active';
 return '<article class="vc-universe-card"><div class="vc-space vc-stage-'+(total>=700?3:total>=350?2:total>=150?1:0)+'"><div class="vc-two-rings"><span>♡</span><span>✦</span></div><strong>'+vcName(other)+' & you</strong><small>'+esc(stage)+' · '+esc(u.status)+'</small></div>'+ (u.status==='pending'?(u.inviter===userId()?'<p>Waiting for '+vcName(other)+' to accept.</p>'+vcBtn('Cancel invite','vcLeave',u.id):'<p>'+vcName(other)+' invited you into a private universe.</p><div class="vc-actions">'+vcBtn('Accept','vcAccept',u.id,'','primary')+vcBtn('Decline','vcDecline',u.id)+'</div>'):'')+(active?'<div class="vc-progress"><div><b>'+vc(total)+'</b><span>'+vc(target)+' goal</span></div><progress value="'+total+'" max="'+target+'" aria-label="Shared universe unlock progress"></progress></div><p class="vc-fine">Unlock Starlight at 150, Galaxy at 350 and Constellation at 700 VC. Contributions spend your own coins permanently.</p>'+(total<700?'<div class="vc-actions">'+[10,25,50,100].filter(n=>n<=700-total).concat(700-total<10?[700-total]:[]).map(n=>vcBtn('+'+n+' VC','vcContribute',u.id,'data-amount="'+n+'"')).join('')+'</div>':'<p>✦ Your constellation is complete.</p>')+vcMemoryEditor(u.id):'')+(active||u.status==='archived'?'<div class="vc-memories">'+(d.memories||[]).filter(m=>m.universe_id===u.id).map(m=>vcMemoryCard(m)).join('')+'</div>':'')+(active?vcBtn('Leave universe','vcLeave',u.id,'','ghost'):'')+'</article>'
 }).join(''):'<p class="vc-fine">Your universes will appear here.</p>');
}
function drawEconomy(){openDialog('VibeCoins','<div class="vc-tabs" aria-label="VibeCoins sections">'+[['wallet','Wallet'],['market','Market'],['universe','Universe'],['plus','Plus']].map(([k,t])=>'<button type="button" data-action="vcTab" data-id="'+k+'" aria-pressed="'+(k===economyTab)+'" class="'+(k===economyTab?'selected':'')+'">'+t+'</button>').join('')+'</div><div id="vcStatus" role="status" aria-live="polite"></div>'+(!economyData?.items?'<p class="vc-loading" role="status"><span class="vd-spinner" aria-hidden="true"></span> Loading your wallet…</p>':economyTab==='wallet'?vcWallet():economyTab==='market'?vcMarket():economyTab==='plus'?vcPlus():vcUniverse())+'<button class="link-button" data-action="vcRefresh">Refresh wallet</button>','vibeEconomy')}
async function openEconomy(tab='wallet'){economyTab=tab;drawEconomy();if(economyData?.items&&$('#vcStatus'))$('#vcStatus').innerHTML='<span class="vd-spinner" aria-hidden="true"></span> Refreshing…';try{await syncEconomy(true);if(dialogMode==='vibeEconomy')drawEconomy()}catch(e){if($('#vcStatus'))$('#vcStatus').textContent=e.message}}
const vcRequest=()=>crypto.randomUUID();
function vcPlus(){
 const active=vcPlusActive(),ends=economyWallet?.plus_until;
 return '<section class="vc-hero vc-plus-hero"><span class="vc-coin" aria-hidden="true">✧</span><small>VibePlus</small><strong>150 VC</strong><p>30 days of extra ways to make your space your own.</p>'+(active?'<span class="pill">Active until '+esc(date(ends))+'</span>':vcBtn('Activate for 30 days','vcSubscribe','','','primary'))+'<small>Earned coins only. No money, no automatic renewal.</small></section><section class="vc-section"><h3>Included appearances</h3><div class="vc-market-grid">'+[['ring','celestial','Celestial Halo','✧'],['sanctuary','moonrise','Moonrise','☾'],['fusion','cosmic','Cosmic Fusion','∞']].map(([kind,style,title,symbol])=>'<article class="vc-item"><div class="vc-art vc-art-'+style+'"><span>'+symbol+'</span></div><strong>'+title+'</strong>'+vcBtn(vcStyle(kind)===style?'Equipped ✓':active?'Equip':'Activate Plus to equip','vcEquipPlus',kind,!active||vcStyle(kind)===style?'disabled':'')+'</article>').join('')+'</div><p class="vc-fine">Your messages, privacy, media and Shared Universes remain free. Subscription styles revert to the original appearance when your 30 days end.</p></section>';
}
function vcMemoryEditor(uid){
 const draft=vcDraft(uid);
 return '<div class="vc-section vc-editor" id="vc-editor-'+esc(uid)+'"><h3>Our memories</h3><p class="vc-fine">When you both add a memory in the same UTC week, each earns +25 VC (once a week).</p><textarea class="field vc-memory" id="mem-'+esc(uid)+'" data-universe="'+esc(uid)+'" maxlength="500" rows="2" placeholder="A little moment worth keeping…" aria-label="Write a shared memory">'+esc(draft.body)+'</textarea><div class="vc-attach-row">'+vcBtn('▧ Photo','vcPick',uid,'data-kind="photo"')+vcBtn('♫ Music / audio','vcPick',uid,'data-kind="audio"')+vcBtn('▶ Video','vcPick',uid,'data-kind="video"')+'</div><input type="file" id="vc-file-'+esc(uid)+'" class="vc-file-input" data-universe="'+esc(uid)+'" aria-label="Select memory attachment" hidden><div id="vc-attachment-'+esc(uid)+'">'+vcAttachment(uid)+'</div><small class="vc-fine">Up to 15 MB · only you and your accepted connection can view shared memories. Share files you own or have permission to share.</small>'+vcBtn('Save memory','vcMemory',uid,'','primary')+'</div>';
}
function vcAttachment(uid){const d=vcDraft(uid);return d.file?'<div class="vc-attachment"><span><b>'+esc(d.file.name||'Attachment')+'</b><small>'+esc((d.file.size/1048576).toFixed(1))+' MB · '+esc(d.format?.kind||'media')+'</small></span>'+vcBtn('Remove','vcClearFile',uid,'','ghost')+'</div>':''}
function vcMemoryCard(m){const kind=m.media_kind;return '<article class="vc-history"><div><strong>'+vcName(m.author)+'</strong><small>'+esc(date(m.created_at)+' · '+time(m.created_at))+'</small>'+(m.body?'<p>'+esc(m.body)+'</p>':'')+(m.media_path?'<button class="vc-memory-media" data-action="vcMedia" data-id="'+esc(m.id)+'"><span aria-hidden="true">'+({photo:'▧',audio:'♫',video:'▶'}[kind]||'✦')+'</span><span><b>'+({photo:'Photo',audio:'Music / audio',video:'Video'}[kind]||'Attachment')+'</b><small>Tap to open</small></span><span aria-hidden="true">›</span></button>':'')+(m.author===userId()?'<button class="link-button vc-remove-memory" data-action="vcRemoveMemory" data-id="'+esc(m.id)+'">Remove my memory</button>':'')+'</div></article>'}
async function vcDeleteMedia(path){if(path)await request('/storage/v1/object/universe-media',{method:'DELETE',body:{prefixes:[path]}})}
document.addEventListener('input',e=>{if(e.target.matches('.vc-memory[data-universe]'))vcDraft(e.target.dataset.universe).body=e.target.value},true);
document.addEventListener('change',e=>{
 const el=e.target;if(!el.matches('.vc-file-input'))return;vcPickingUntil=0;
 const uid=el.dataset.universe,file=el.files?.[0];if(!file)return;
 try{const format=mediaFormat(file,el.dataset.kind,true);const d=vcDraft(uid);if(d.path)vcDeleteMedia(d.path).catch(()=>{});Object.assign(d,{file,format,request:null,path:null});$('#vc-attachment-'+uid).innerHTML=vcAttachment(uid)}catch(err){toast(err.message)}
 el.value='';
},true);
async function vcOpenMedia(m){if(!m?.media_path)return;const uid=userId();
 openDialog('Shared memory','<div id="vcMediaView" class="vc-media-view"><p class="vc-loading" role="status"><span class="vd-spinner" aria-hidden="true"></span> Opening your memory…</p></div>'+vcBtn('Back to universe','vcUniverse'),'vcMedia');
 try{const r=await request('/storage/v1/object/sign/universe-media/'+encodePath(m.media_path),{method:'POST',body:{expiresIn:600}});if(userId()!==uid||dialogMode!=='vcMedia')return;const el=$('#vcMediaView');if(el){el.innerHTML=mediaElement(m.media_kind==='audio'?'music':m.media_kind,apiBase+'/storage/v1'+r.signedURL,'Shared universe photo');el.querySelector('video,audio')?.addEventListener('error',()=>toast('This media format may not play on your phone. Try an MP4 or MP3 file.'),{once:true});if(m.media_kind!=='photo')playMomentMedia(el.querySelector('video,audio'))}}
 catch(err){const el=$('#vcMediaView');if(el)el.textContent=err.message||'Could not open this memory. Try again.'}
}

document.addEventListener('click',async e=>{
 const b=e.target.closest('[data-action]'),a=b?.dataset.action;if(!a?.startsWith('vc'))return;e.preventDefault();e.stopImmediatePropagation();if(!window.cloudReady||economyBusy)return;const id=b.dataset.id;
 if(a==='vcOpen'){await openEconomy();return}
 if(a==='vcUniverse'){await openEconomy('universe');return}
 if(a==='vcTab'){economyTab=id;drawEconomy();return}
 if(a==='vcRefresh'){setWorking(b,true);try{await openEconomy(economyTab)}finally{setWorking(b,false)}return}
 if(a==='vcPick'){const f=$('#vc-file-'+id);if(f){vcPickingUntil=Date.now()+60000;f.dataset.kind=b.dataset.kind;f.accept=({photo:'image/jpeg,image/png,image/webp',audio:'audio/*,.mp3,.m4a,.wav,.ogg,.aac',video:'video/mp4,video/webm'})[b.dataset.kind];f.click()}return}
 if(a==='vcClearFile'){const d=vcDraft(id);if(d.path)vcDeleteMedia(d.path).catch(()=>{});Object.assign(d,{file:null,format:null,request:null,path:null});$('#vc-attachment-'+id).innerHTML='';return}
 if(a==='vcMedia'){await vcOpenMedia(economyData?.memories?.find(m=>m.id===id));return}
 let action,payload={},item=vcItem(id),memoryDraft=null,removedMedia=null;
 if(a==='vcCheck')action='checkin';
 if(a==='vcSubscribe'){if(vcPlusActive()||!confirm('Spend 150 earned VibeCoins for 30 days of VibePlus? No automatic renewal.'))return;action='subscribe';payload={request:vcRequest()}}
 if(a==='vcEquipPlus'){action='equip_plus';payload={kind:id}}
 if(a==='vcBuy'){if(!item||!confirm('Unlock '+item.title+' for '+vc(item.price)+'?'))return;action='buy';payload={item:id}}
 if(a==='vcEquip'){action='equip';payload={item:id}}
 if(a==='vcClassic'){action='classic';payload={kind:id}}
 if(a==='vcGift'){const recipient=$('#vcGiftFriend')?.value,message=$('#vcGiftNote')?.value||'';if(!recipient){toast('Choose a friend first.');return}if(!item||!confirm('Send '+item.title+' for '+vc(item.price)+'?'))return;action='gift';payload={item:id,recipient,message,request:vcRequest()}}
 if(a==='vcInvite'){const recipient=$('#vcInviteFriend')?.value;if(!recipient){toast('Choose a connection first.');return}action='invite';payload={recipient}}
 if(a==='vcAccept'||a==='vcDecline'){action='respond';payload={universe:id,status:a==='vcAccept'?'active':'declined'}}
 if(a==='vcContribute'){const amount=Number(b.dataset.amount);if(!confirm('Spend '+vc(amount)+' to grow this Shared Universe? Contributions are permanent.'))return;action='contribute';payload={universe:id,amount,request:vcRequest()}}
 if(a==='vcMemory'){memoryDraft=vcDraft(id);const body=memoryDraft.body.trim();if(!body&&!memoryDraft.file){toast('Write a memory or add music, a photo or video.');return}memoryDraft.request??=vcRequest();action='memory';payload={universe:id,body,request:memoryDraft.request}}
 if(a==='vcRemoveMemory'){const m=economyData?.memories?.find(m=>m.id===id);if(!m||m.author!==userId()||!confirm('Remove your memory from this shared space?'))return;action='remove_memory';payload={universe:m.universe_id,request:id};removedMedia=m.media_path}
 if(a==='vcLeave'){if(!confirm('Close this shared space? Coins already contributed are not refunded.'))return;action='leave';payload={universe:id}}
 if(!action)return;
 economyBusy=true;setWorking(b,true);const uid=userId();try{
  if(memoryDraft?.file){const p=uid+'/'+id+'/'+memoryDraft.request+'/attachment.'+memoryDraft.format.ext;
   if(!memoryDraft.path){try{await uploadMedia('universe-media',p,memoryDraft.file,memoryDraft.format,$('#vc-editor-'+id));memoryDraft.path=p}catch(uploadError){try{await request('/storage/v1/object/sign/universe-media/'+encodePath(p),{method:'POST',body:{expiresIn:60}});memoryDraft.path=p}catch{throw uploadError}}}
   if(userId()!==uid)throw Error('Your session changed. Sign in again.');
   payload.media_path=memoryDraft.path;payload.media_kind=memoryDraft.format.kind;
  }
  await rpc('vibe_action',{p_action:action,p_payload:payload});
  if(memoryDraft)vcDrafts.delete(id);
  if(removedMedia)try{await vcDeleteMedia(removedMedia)}catch{}
  try{await syncEconomy(true)}catch{scheduleLive('economy');toast('Saved. Syncing your updates…');return}
  if(dialogMode==='vibeEconomy'){drawEconomy();$('#vcStatus').textContent='Done. Your changes are saved.'}
  if(['buy','equip','classic','equip_plus','subscribe'].includes(action)){render();updateEconomyBadge()}
  toast(action==='memory'?'A memory saved in your shared universe.':action==='subscribe'?'Welcome to VibePlus.':'Saved to your VibeCoins wallet.');
 }catch(err){$('#vc-editor-'+id)?.querySelector('.media-upload-status')?.remove();if($('#vcStatus'))$('#vcStatus').textContent=err.message;toast(err.message)}finally{economyBusy=false;setWorking(b,false)}
},true);
const economySanctuary=screens.sanctuary;screens.sanctuary=()=>'<div class="vc-sanctuary-'+esc(vcStyle('sanctuary'))+'">'+economySanctuary()+'</div>';
const economyFusion=screens.fusion;screens.fusion=()=>'<div class="vc-fusion-'+esc(vcStyle('fusion'))+'">'+economyFusion()+'</div>';
