/* Real Supabase transport for the original VibeDrop interface. No demo data is synced. */
'use strict';
let apiBase,apiKey,cloudSession=null,cloudProfile=null,cloudConnections=[],cloudCounts={},cloudReactions=[],cloudBusy=false,cloudRefreshing=null;
const SESSION_KEY='vibedrop-beta-session';
let recoveryToken=null;
const localAudience={private:'Only me',connections:'Connections',beta:'Public'};
const dbAudience={'Only me':'private',Connections:'connections',Public:'beta'};
const safeName=v=>String(v||'VibeDrop member').replace(/[<>&"'\x60]/g,'').slice(0,50)||'VibeDrop member';
function sessionSave(s){cloudSession=s?.access_token?{...s,expires_at:Math.floor(Date.now()/1000)+(s.expires_in||3600)}:null;try{cloudSession?sessionStorage.setItem(SESSION_KEY,JSON.stringify(cloudSession)):sessionStorage.removeItem(SESSION_KEY)}catch{}}
async function ensureSession(){if(!cloudSession)throw Error('Please sign in.');if(cloudSession.expires_at<Date.now()/1000+45){if(!cloudRefreshing)cloudRefreshing=(async()=>{try{sessionSave(await request('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:{refresh_token:cloudSession.refresh_token},auth:false}))}catch{sessionSave(null);throw Error('Session expired. Please sign in again.')}finally{cloudRefreshing=null}})();await cloudRefreshing}}
async function request(path,{method='GET',body,auth=true,headers={}}={}){
 if(auth)await ensureSession();
 const h={apikey:apiKey,...headers};if(auth)h.Authorization='Bearer '+cloudSession.access_token;if(body!==undefined&&!(body instanceof Blob)&&!(body instanceof FormData)){h['Content-Type']='application/json';body=JSON.stringify(body)}
 const r=await fetch(apiBase+path,{method,headers:h,body,cache:'no-store',referrerPolicy:'no-referrer'});let result;try{result=await r.json()}catch{result=null}if(!r.ok)throw Error(result?.message||result?.msg||result?.error_description||'Connection failed ('+r.status+')');return result
}
const table=(n,q='')=>request('/rest/v1/'+n+(q?'?'+q:''));
const mutate=(n,body,q='',method='POST')=>request('/rest/v1/'+n+(q?'?'+q:''),{method,body,headers:{Prefer:'return=minimal'}});
const rpc=(n,b={})=>request('/rest/v1/rpc/'+n,{method:'POST',body:b});
const userId=()=>cloudSession?.user?.id;
const mapOwner=u=>u===userId()?OWNER:u;
const encodePath=x=>x.split('/').map(encodeURIComponent).join('/');
const recentPost=pid=>roots().filter(x=>x.owner===pid).sort((a,b)=>new Date(b.at)-new Date(a.at))[0];
const connected=pid=>cloudConnections.some(c=>c.accepted&&[c.requester,c.recipient].includes(pid));
function cloudAuth(mode='signin',message='',email=''){
 finishSplash(); window.cloudReady=false;document.body.classList.add('cloud-loading');$('#dialog').querySelector('.dialog-header [data-action=close]').hidden=true;
 let form=mode==='forgot'?'<form class="form-stack" id="cloudRecover"><p>We’ll send a secure link to your email so you can choose a new password.</p><label class="form-field">Email<input class="field" name="email" type="email" autocomplete="email" required></label><button class="button">Send reset link</button>'+btn('Back to sign in','cloudSignin','secondary')+'</form>':mode==='reset'?'<form class="form-stack" id="cloudReset"><p>Choose a new password for your account. Use at least 8 characters.</p><label class="form-field">New password<input class="field" name="password" type="password" minlength="8" autocomplete="new-password" required></label><label class="form-field">Confirm new password<input class="field" name="confirm" type="password" minlength="8" autocomplete="new-password" required></label><button class="button">Save new password</button>'+btn('Cancel and return to sign in','cloudSignin','secondary')+'</form>':mode==='pending'?'<p class="support-banner">Your email is signed in. Ask the beta operator to approve it.</p><p>'+esc(cloudSession?.user?.email)+'</p>'+btn('Check access again','cloudRetry')+btn('Sign out','cloudLogout','ghost'):mode==='profile'?'<form id="cloudProfile" class="form-stack"><p>You belong here. Choose the name that will appear on your ring.</p><label class="form-field">Display name<input class="field" name="name" maxlength="50" required></label><button class="button">Create my ring</button></form>':'<form class="form-stack" id="cloudAuth" data-mode="'+mode+'"><div class="auth-logo"><img src="./brand-logo.webp" alt="VibeDrop" width="130" height="130"><p>Come as you feel.</p></div><label class="form-field">Email<input class="field" name="email" type="email" autocomplete="email" required></label><label class="form-field">Password<input class="field" name="password" type="password" minlength="8" autocomplete="'+(mode==='signup'?'new-password':'current-password')+'" required></label>'+(mode==='signup'?'<label class="check-line"><input type="checkbox" name="adult" required> I am 18 or older and understand this is a closed beta.</label>':'')+'<button class="button">'+(mode==='signup'?'Request a beta account':'Sign in')+'</button>'+btn(mode==='signup'?'Already registered? Sign in':'Request a beta account',mode==='signup'?'cloudSignin':'cloudSignup','secondary')+(mode==='signin'?btn('Forgot password?','cloudForgot','ghost'):'')+'<p class="muted">Your emotional space is private by default. Access requires verified email and beta approval.</p></form>';
 openDialog(mode==='forgot'?'Reset your password':mode==='reset'?'Choose a new password':mode==='profile'?'Make this space yours':mode==='pending'?'You’re on the list.':'Welcome to VibeDrop',(message?'<p class="support-banner" role="status">'+esc(message)+'</p>':'')+form,'cloudauth');
 if(email){const input=$('#dialogBody input[name=email]');if(input)input.value=email}
 $('#dialog').addEventListener('cancel',preventAuthClose);
}
function preventAuthClose(e){if(!window.cloudReady)e.preventDefault()}
async function cloudBoot(){
 if(!cloudSession){cloudAuth();return}
 try{cloudSession.user=await request('/auth/v1/user');if(!await rpc('beta_status')){cloudAuth('pending');return}let p=await table('profiles','id=eq.'+userId()+'&select=*');if(!p.length){cloudAuth('profile');return}
 cloudProfile=p[0];window.cloudUserId=userId();window.cloudDisplayName=safeName(cloudProfile.display_name);
 state=seed();state.moments=[];state.ringPosts=[];state.ringRelays=[];state.messages={};state.reactions={};state.experiences={};state.notes=[];state.settings.privateDefault=true;state.visibility='Only me';state.intensity=0;state.thought='';state.need='';
 try{let local=JSON.parse(localStorage.getItem(KEY+':'+userId()));if(local){state.notes=Array.isArray(local.notes)?local.notes:[];state.settings={...state.settings,...local.settings,privateDefault:true}}}catch{}
 await cloudSync();window.cloudReady=true;finishSplash();$('#dialog').removeEventListener('cancel',preventAuthClose);$('#dialog').querySelector('.dialog-header [data-action=close]').hidden=false;closeDialog();document.body.classList.remove('cloud-loading');document.querySelectorAll('.profile strong').forEach(el=>el.textContent=window.cloudDisplayName);document.querySelectorAll('.avatar.self').forEach(el=>el.textContent=window.cloudDisplayName[0].toUpperCase());route=pageNames[location.hash.slice(1)]?location.hash.slice(1):'home';render();startLive();
 }catch(e){cloudAuth('signin',e.message)}
}
async function cloudSync(){
 let [ps,ms,rs,cs,rx,counts,chat,fs,bs]=await Promise.all([table('profiles','select=*&limit=100'),table('moments','select=*&order=created_at.desc&limit=500'),table('carries','select=*&order=created_at.desc&limit=1000'),table('connections','select=*'),table('resonances','select=*&order=created_at.desc&limit=500'),rpc('resonance_counts'),table('messages','select=*&order=created_at.desc&limit=500'),table('fusion_invites','select=*&order=created_at.desc&limit=100'),table('blocks','select=blocked')]);
 if(!cloudSession)return;
 const missing=[...new Set(cs.flatMap(c=>[c.requester,c.recipient]))].filter(pid=>pid!==userId()&&!ps.some(p=>p.id===pid));
 if(missing.length)ps.push(...await table('profiles','id=in.('+missing.join(',')+')&select=*'));
 cloudProfile=ps.find(p=>p.id===userId())||cloudProfile;cloudConnections=cs;cloudReactions=rx;cloudCounts=Object.fromEntries(counts.map(x=>[x.moment_id,Number(x.received)]));
 const posts=ms.map(x=>({id:x.id,owner:mapOwner(x.owner),mood:x.mood,intensity:x.intensity,text:x.body,at:x.created_at,visibility:localAudience[x.audience]||'Only me',need:x.need||'',allowRelay:x.allow_carry,rank:x.rank_opt_in,media:x.media_path?{kind:x.media_kind,name:sharedTypes[x.media_kind]?.label||'Attachment',path:x.media_path}:null}));
 state.ringPosts=posts.filter(x=>x.owner===OWNER);samplePosts.splice(0,samplePosts.length,...posts.filter(x=>x.owner!==OWNER));
 people.splice(0,people.length,...ps.filter(p=>p.id!==userId()).map(p=>{let root=posts.find(x=>x.owner===p.id),n=safeName(p.display_name);return {id:p.id,name:n,initial:n[0].toUpperCase(),mood:root?.mood||'peaceful',intensity:root?.intensity||0,resonance:Math.min(100,posts.filter(x=>x.owner===p.id).reduce((a,b)=>a+(cloudCounts[b.id]||0)*3,0)),quote:root?.text||'Their ring is quiet for now.',need:root?.need||'No response needed',time:root?date(root.at):'New connection',discoverable:p.discoverable}}));
 state.ringRelays=rs.map(x=>({id:x.id,rootId:x.root_id,parentId:x.parent_id||x.root_id,holder:mapOwner(x.holder),at:x.created_at}));
 state.moments=state.ringPosts.slice().reverse();let last=state.ringPosts[0];Object.assign(state,{mood:last?.mood||'peaceful',intensity:last?.intensity||0,thought:last?.text||'',visibility:last?.visibility||'Only me',need:last?.need||'',resonance:Math.min(100,state.ringPosts.reduce((n,x)=>n+(cloudCounts[x.id]||0)*3,0))});
 state.blocked=bs.map(b=>b.blocked);state.reactions={};state.experiences={};for(let r of rx){let root=posts.find(p=>p.id===r.moment_id);if(root&&r.sender===userId()){state.reactions[root.owner]??={};if(root.id===recentPost(root.owner)?.id)state.reactions[root.owner][r.kind]=true;if(r.note){state.experiences[root.owner]??=[];state.experiences[root.owner].push({text:r.note,visibility:'Private experience'})}}}
 state.messages={};for(let x of chat.slice().reverse()){let pid=x.sender===userId()?x.recipient:x.sender;state.messages[pid]??=[];state.messages[pid].push({id:x.id,text:x.body,mine:x.sender===userId(),at:x.created_at,mediaPath:x.media_path,mediaKind:x.media_kind})}
 state.fusions=fs.map(x=>({id:x.id,person:x.sender===userId()?x.recipient:x.sender,text:x.body,at:x.created_at,accepted:x.accepted,incoming:x.recipient===userId()}));
}
async function refreshCloud(){await cloudSync();render()}
// Ask for explicit, in-context permission before making a profile discoverable.
function updatePublicConsent(){
 const select=$('#visibility')||$('#postAudience');if(!select)return;
 const existing=$('#publicConsent');const show=select.value==='Public'&&!cloudProfile?.discoverable;
 if(!show){existing?.remove();return}
 if(existing)return;
 const field=select.closest('.form-field')||select.parentElement;
 field.insertAdjacentHTML('afterend','<div id="publicConsent" class="support-banner"><strong>Make your ring discoverable</strong><p>Approved beta members will be able to find your ring and see your Public moments, including earlier Public drops. Only me moments stay private.</p><label class="check-line"><input type="checkbox" id="allowDiscoverable" required><span>Yes, make my ring discoverable and share this moment publicly.</span></label></div>');
}
async function ensurePublicConsent(audience){
 if(audience!=='beta'||cloudProfile?.discoverable)return;
 if(!$('#allowDiscoverable')?.checked)throw Error('Confirm discoverability or choose another audience.');
 await mutate('profiles',{discoverable:true},'id=eq.'+userId(),'PATCH');
 cloudProfile={...cloudProfile,discoverable:true};updatePublicConsent();
}
const originalDrop=drop;drop=function(){originalDrop();updatePublicConsent()};
const originalPostPrivacy=postPrivacy;postPrivacy=function(...args){originalPostPrivacy(...args);updatePublicConsent()};
async function cloudTask(el,fn){if(cloudBusy)return;cloudBusy=true;if(el)el.disabled=true;try{await fn()}catch(e){const form=$('#dropForm')||$('#postPrivacyForm');if(form&&$('#dialog').open){form.querySelector('.media-upload-status')?.remove();let msg=form.querySelector('.cloud-form-error');if(!msg){msg=document.createElement('p');msg.className='support-banner cloud-form-error';msg.setAttribute('role','alert');form.append(msg)}msg.textContent=e.message||'Could not connect. Try again.';msg.scrollIntoView({block:'nearest'})}else toast(e.message||'Could not connect. Try again.')}finally{cloudBusy=false;if(el)el.disabled=false}}
async function cloudLogout(){stopLive();chatDrafts={};chatAttachment=null;chatOpen=false;try{await request('/auth/v1/logout',{method:'POST'})}catch{}sessionSave(null);window.cloudReady=false;cloudProfile=null;window.cloudUserId=null;people.length=0;samplePosts.length=0;state=seed();state.notes=[];state.messages={};state.moments=[];state.ringPosts=[];state.ringRelays=[];$('#main').innerHTML='';$('#rightbar').innerHTML='';cloudAuth()}
const MEDIA_LIMIT=15*1024*1024,MEDIA_CHUNK=6*1024*1024;
const mediaFormats={'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm','audio/mpeg':'mp3','audio/mp4':'m4a','audio/webm':'webm','audio/ogg':'ogg','audio/wav':'wav','audio/aac':'aac'};
const mediaAliases={'audio/mp3':'audio/mpeg','audio/x-m4a':'audio/mp4','audio/m4a':'audio/mp4','audio/x-wav':'audio/wav','audio/wave':'audio/wav','audio/x-aac':'audio/aac','image/jpg':'image/jpeg','application/ogg':'audio/ogg'};
function mediaFormat(file,kind,chat=false){
 if(!file?.size)throw Error('Choose a non-empty media file.');
 if(file.size>MEDIA_LIMIT)throw Error('This file is larger than 15 MB. Trim or compress it, then try again.');
 let mime=(file.type||'').split(';')[0].toLowerCase();mime=mediaAliases[mime]||mime;
 const ext=file.name?.split('.').pop()?.toLowerCase();
 if(!mime||mime==='application/octet-stream'||mime==='binary/octet-stream')mime=({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',mp4:kind==='music'||kind==='audio'?'audio/mp4':'video/mp4',m4a:'audio/mp4',mp3:'audio/mpeg',wav:'audio/wav',ogg:'audio/ogg',aac:'audio/aac',webm:kind==='music'||kind==='audio'?'audio/webm':'video/webm'})[ext];
 const type=mime?.startsWith('image/')?'photo':mime?.startsWith('video/')?'video':'audio';
 if(!mediaFormats[mime]||(!chat&&mime==='audio/aac')||(kind&&type!==(kind==='music'?'audio':kind)))throw Error('Choose a supported JPG, PNG, WebP, MP4, WebM, MP3, M4A, OGG or WAV file.');
 return {mime,ext:mediaFormats[mime],kind:type};
}
validAttachment=function(file){try{mediaFormat(file,attachmentKind);return true}catch{return false}};
function uploadStatus(form,text,pct){
 if(!form?.isConnected)return;let el=form.querySelector('.media-upload-status');
 if(!el){el=document.createElement('div');el.className='media-upload-status';el.setAttribute('role','status');el.innerHTML='<span></span><progress max="100"></progress>';const target=form.querySelector('#attachmentPreview')||form.querySelector('.chat-input-row');if(target)target.insertAdjacentElement('afterend',el);else form.append(el)}
 el.querySelector('span').textContent=text;let bar=el.querySelector('progress');if(pct==null)bar.removeAttribute('value');else bar.value=pct;
}
function mediaXHR(url,method,headers,body,onProgress){
 return new Promise((resolve,reject)=>{const x=new XMLHttpRequest();x.open(method,url);x.timeout=180000;for(const [k,v] of Object.entries(headers))x.setRequestHeader(k,v);
 if(onProgress)x.upload.onprogress=e=>{if(e.lengthComputable)onProgress(e.loaded,e.total)};
 x.onload=()=>{if(x.status>=200&&x.status<300){resolve(x);return}let r;try{r=JSON.parse(x.responseText)}catch{}const e=Error(r?.message||r?.error||'Upload rejected ('+x.status+').');e.status=x.status;reject(e)};
 x.onerror=x.ontimeout=x.onabort=()=>{const e=Error('The connection was interrupted during upload. Check your internet and try again.');e.network=true;reject(e)};
 x.send(body??null);
 });
}
async function uploadMedia(bucket,path,file,format,form){
 const progress=(text,pct)=>uploadStatus(form,text,pct);progress('Preparing your media…');
 let data;try{data=new Blob([await file.arrayBuffer()],{type:format.mime})}catch{form?.querySelector('.media-upload-status')?.remove();throw Error('Your phone could not read that file. Save it to Downloads or Gallery, then choose it again.')}
 if(data.size!==file.size){form?.querySelector('.media-upload-status')?.remove();throw Error('The selected file changed. Choose it again.')}
 const headers=async()=>{await ensureSession();return {apikey:apiKey,Authorization:'Bearer '+cloudSession.access_token,'x-upsert':'false'}};
 const standard=async()=>{const fd=new FormData();fd.append('cacheControl','3600');fd.append('',data,'attachment.'+format.ext);await mediaXHR(apiBase+'/storage/v1/object/'+bucket+'/'+encodePath(path),'POST',await headers(),fd,(n,total)=>progress('Uploading your media… '+Math.min(99,Math.round(n/total*100))+'%',Math.min(99,n/total*100)))};
 try{
 progress('Uploading your media…',0);
 if(data.size<=MEDIA_CHUNK)await standard();
 else{
 const endpoint=apiBase.replace(/\.supabase\.co$/,'.storage.supabase.co')+'/storage/v1/upload/resumable';
 const metadata=Object.entries({bucketName:bucket,objectName:path,contentType:format.mime,cacheControl:'3600'}).map(([k,v])=>k+' '+btoa(v)).join(',');
 let creation;try{creation=await mediaXHR(endpoint,'POST',{...await headers(),'Tus-Resumable':'1.0.0','Upload-Length':String(data.size),'Upload-Metadata':metadata},null)}catch(e){if(!e.network&&![404,405,501].includes(e.status))throw e;progress('Switching upload connection…',0);await standard()}
 if(creation){let location=creation.getResponseHeader('Location');if(!location)throw Error('Storage did not return an upload link. Try again.');const link=new URL(location,endpoint);if(link.origin!==new URL(endpoint).origin&&link.origin!==new URL(apiBase).origin)throw Error('Invalid upload link.');
 let offset=0,failures=0;while(offset<data.size){let chunk=data.slice(offset,Math.min(data.size,offset+MEDIA_CHUNK));let base=offset;try{const res=await mediaXHR(link.href,'PATCH',{...await headers(),'Tus-Resumable':'1.0.0','Upload-Offset':String(offset),'Content-Type':'application/offset+octet-stream'},chunk,n=>progress('Uploading your media… '+Math.min(99,Math.round((base+n)/data.size*100))+'%',Math.min(99,(base+n)/data.size*100)));const off=res.getResponseHeader('Upload-Offset');offset=off==null?base+chunk.size:Number(off);if(!Number.isFinite(offset)||offset<=base||offset>data.size)throw Error('Invalid upload progress.');failures=0}
 catch(e){if(++failures>2||(!e.network&&![409,423,429,500,502,503,504].includes(e.status)))throw e;progress('Reconnecting to finish your upload…');await new Promise(r=>setTimeout(r,1000*failures));const res=await mediaXHR(link.href,'HEAD',{...await headers(),'Tus-Resumable':'1.0.0'},null);const off=res.getResponseHeader('Upload-Offset');if(off==null||!Number.isFinite(Number(off))||Number(off)<0||Number(off)>data.size)throw Error('Unable to resume upload. Try again.');offset=Number(off)}}
 }
 }
 progress('Media uploaded. Saving…',100);
 }catch(e){form?.querySelector('.media-upload-status')?.remove();throw e}
}
async function uploadFile(file,mid,kind){const format=mediaFormat(file,kind);const path=userId()+'/'+mid+'/moment.'+format.ext;await uploadMedia('ring-media',path,file,format,$('#dropForm'));return path}
async function removeMedia(path){if(path)await request('/storage/v1/object/ring-media',{method:'DELETE',body:{prefixes:[path]}})}
hydrateMedia=async function(){for(const el of $$('.ring-media[data-media-id]')){let p=rootBy(el.dataset.mediaId);if(!p?.media?.path||el.dataset.loaded)continue;el.dataset.loaded='yes';try{let r=await request('/storage/v1/object/sign/ring-media/'+encodePath(p.media.path),{method:'POST',body:{expiresIn:600}});if(!el.isConnected)continue;el.innerHTML=mediaElement(p.media.kind,apiBase+'/storage/v1'+r.signedURL,p.media.name);if(el.dataset.autoplay==='1')playMomentMedia(el.querySelector('video,audio'))}catch{if(el.isConnected)el.textContent='Media unavailable. Reopen this moment to retry.'}}};
removePost=async function(mid){let p=rootBy(mid);if(!p||p.owner!==OWNER)throw Error('Only your original moments can be removed.');await mutate('moments',undefined,'id=eq.'+mid,'DELETE');await removeMedia(p.media?.path);await cloudSync()};
async function realResonate(pid,kind,note=''){let p=recentPost(pid);if(!p)throw Error('There is no shared moment to resonate with yet.');let old=cloudReactions.find(x=>x.sender===userId()&&x.moment_id===p.id);if(old){if(old.kind===kind&&!note){await mutate('resonances',undefined,'moment_id=eq.'+p.id+'&sender=eq.'+userId(),'DELETE');feedback=null;await cloudSync();return}await mutate('resonances',undefined,'moment_id=eq.'+p.id+'&sender=eq.'+userId(),'DELETE')}await mutate('resonances',{moment_id:p.id,kind,note});feedback={person:pid,action:kind};await cloudSync()}
award=function(pid,kind){cloudTask(null,async()=>{await realResonate(pid,kind);render();personDialog(person(pid),true)})};
resFor=p=>Math.min(100,p.resonance+roots().filter(x=>x.owner===p.id).reduce((n,x)=>n+activeRelays(x.id).length*5,0));
ownring=function(pulse=false){const received=cloudReactions.filter(r=>rootBy(r.moment_id)?.owner===OWNER);openDialog('Your living ring','<div style="'+moodStyle(state.mood)+'">'+ring(state.mood,state.intensity,ownRes(),{pulse,nodes:ringNodes(OWNER),context:'own'})+ringLegend()+metrics(state.intensity,ownRes())+'</div>'+ringShelf(OWNER,'own')+heading('Received resonance','Little moments of warmth from your circle.')+(received.length?received.map(r=>'<div class="note-card"><strong>'+esc(person(r.sender)?.name||'VibeDrop member')+' · '+esc(actions.find(a=>a.id===r.kind)?.title||r.kind)+'</strong>'+(r.note?'<p>'+esc(r.note)+'</p>':'')+'</div>').join(''):'<div class="card empty">When someone resonates with your ring, their warmth will appear here.</div>'),'ownring')};
const originalPersonDialog=personDialog;personDialog=function(p,pulse=false){if(!p)return;originalPersonDialog(p,pulse);const body=$('#dialogBody'),c=cloudConnections.find(x=>[x.requester,x.recipient].includes(p.id));if(!c)body.insertAdjacentHTML('beforeend',btn('Request connection','cloudConnect','secondary','data-id="'+p.id+'"'));else if(!c.accepted&&c.recipient===userId())body.insertAdjacentHTML('beforeend',btn('Accept connection','cloudAccept','secondary','data-id="'+c.requester+'"'));else if(!c.accepted)body.insertAdjacentHTML('beforeend','<p class="muted">Connection request pending.</p>');else body.insertAdjacentHTML('beforeend','<p class="muted">Connected · private messaging enabled.</p>')};
settings=function(){openDialog('Privacy & settings','<div class="form-stack"><div class="support-banner">Connected beta. Moments are private by default. Sanctuary is stored only on this device, not encrypted.</div><div class="settings-row"><div><strong>Discoverable ring</strong><small>Let approved beta members find your profile and Public moments.</small></div><input class="toggle" id="cloudDiscoverable" type="checkbox" '+(cloudProfile.discoverable?'checked':'')+'></div><div class="settings-row"><div><strong>Private by default</strong><small>Every new drop starts with Only me.</small></div><input class="toggle" type="checkbox" checked disabled></div><div class="settings-row"><div><strong>Reduce motion</strong><small>Pause pulsing and orbital animation.</small></div><input class="toggle" id="reduce" type="checkbox" '+(state.settings.reduce?'checked':'')+'></div><div><h3>Blocked contacts</h3>'+(state.blocked.length?state.blocked.map(pid=>'<div class="settings-row"><span>Blocked member</span>'+btn('Unblock','unblock','ghost','data-id="'+pid+'"')+'</div>').join(''):'<p class="muted">None blocked.</p>')+'</div>'+btn(icon('install')+' Install VibeDrop','install','secondary')+btn('Sign out','cloudLogout','ghost')+'</div>','settings')};
safety=function(p){if(!p)return;openDialog('Your boundaries','<div class="stack"><p class="muted">Blocking prevents both accounts from seeing each other’s moments and messages.</p>'+btn('Block '+esc(p.name),'block','danger','data-id="'+p.id+'"')+btn('Report shared moment','report','ghost','data-id="'+p.id+'"')+btn('Back to ring','person','secondary','data-id="'+p.id+'"')+'</div>','safety')};
// Connection request inbox: incoming requests and sent requests both come from Supabase.
const pendingConnections=()=>cloudConnections.filter(c=>!c.accepted&&person(c.requester===userId()?c.recipient:c.requester)&&!state.blocked.includes(c.requester===userId()?c.recipient:c.requester));
const incomingConnections=()=>pendingConnections().filter(c=>c.recipient===userId());
function requestContents(full=false){
 const incoming=incomingConnections(),sent=pendingConnections().filter(c=>c.requester===userId());
 if(!full&&!incoming.length)return '';
 const row=(c,received)=>{const pid=received?c.requester:c.recipient,p=person(pid);
 return '<article class="note-card request-card"><div class="row">'+avatar(p)+'<div><strong>'+esc(p.name)+'</strong><p class="muted">'+(received?'Wants to connect with you.':'Waiting for their response.')+'</p></div></div><div class="request-actions">'+(received?btn('Accept','cloudAccept','', 'data-id="'+esc(pid)+'"'): '')+btn(received?'Decline':'Cancel request',received?'cloudDecline':'cloudCancelRequest','ghost','data-id="'+esc(pid)+'"')+'</div></article>'};
 return '<section class="form-stack request-section" aria-label="Connection requests">'+heading('Connection requests'+(incoming.length?' · '+incoming.length+' new':''),'You decide who enters your circle.',btn('Refresh','cloudRefreshRequests','ghost'))+(incoming.length?incoming.map(c=>row(c,true)).join(''):'<p class="muted">No incoming requests right now.</p>')+(full&&sent.length?'<h3>Sent requests</h3>'+sent.map(c=>row(c,false)).join(''):'')+'</section>'
}
function withRequests(html,full=false){const pos=html.indexOf('</p></div>',html.indexOf('class="page-intro"'));const end=html.indexOf('</div>',pos+10)+6;return html.slice(0,end)+'<div id="requestInbox">'+requestContents(full)+'</div>'+html.slice(end)}
function syncRequestUI(){const inbox=$('#requestInbox');if(inbox){const html=requestContents(route==='messages');if(inbox.innerHTML!==html)inbox.innerHTML=html}const count=incomingConnections().length;for(const a of document.querySelectorAll('.nav-button[href="#messages"]')){a.querySelector('.request-badge')?.remove();if(count){const badge=document.createElement('span');badge.className='request-badge';badge.textContent=String(count);badge.setAttribute('aria-label',count+' incoming connection requests');a.append(badge)}}}
const originalNav=nav;nav=function(){originalNav();syncRequestUI()};
const baseHome=screens.home,baseDiscovery=screens.discover;screens.home=()=>withRequests(baseHome());screens.discover=()=>withRequests(baseDiscovery());
const originalMessaging=messaging;messaging=function(){let list=visiblePeople(),active=list.find(x=>x.id===selectedPerson)||list[0];if(!active)return intro('Connections','Meaningful conversations, at your own pace.')+'<div class="card empty">No conversations yet. Discover a ring and request a connection.</div>';let html=originalMessaging().replace('Demo conversation; messages aren’t sent to real people.','Private messages require mutual connection consent.').replaceAll('Demo contact','VibeDrop member').replace('Sample conversation',connected(active.id)?'Connected':'Connection required').replace('Save mock message','Send message');if(!connected(active.id)){let c=cloudConnections.find(x=>[x.requester,x.recipient].includes(active.id));html=html.replace(/<form class="chat-compose"[\s\S]*?<\/form>/,c?.recipient===userId()?btn('Accept connection','cloudAccept','secondary','data-id="'+c.requester+'"'):c?'<p class="muted">Connection request pending.</p>':btn('Request connection','cloudConnect','secondary','data-id="'+active.id+'"'))}return html};screens.messages=()=>withRequests(messaging(),true);
const originalFusion=fusion;fusion=function(){let html=originalFusion().replace('Local simulation','Mutual consent').replace('In a real app, both people must agree before rings connect. This demo saves a pending invitation only.','Both people must agree before rings connect. Send an invitation to an accepted connection.').replace('No demo connections available.','Your shared moments will find a home here.');let list=state.fusions;let index=html.indexOf('<div class="stack">',html.indexOf('Shared invitations'));if(index>=0)html=html.slice(0,index)+'<div class="stack">'+(list.length?list.map(f=>'<article class="note-card"><div class="row spread"><strong>You & '+esc(person(f.person)?.name||'Connection')+'</strong><span class="pill">'+(f.accepted?'Accepted':f.incoming?'Received':'Pending')+'</span></div><p>'+esc(f.text)+'</p><small>'+date(f.at)+'</small>'+(f.incoming&&!f.accepted?btn('Accept fusion','cloudFusionAccept','secondary','data-id="'+f.id+'"'):'')+btn('Remove invitation','cancelFusion','ghost','data-id="'+f.id+'"')+'</article>').join(''):'<div class="card empty">Your shared moments will find a home here.</div>')+'</div>';return html};screens.fusion=fusion;
document.addEventListener('submit',e=>{
 const f=e.target,which=f.id;if(!['cloudAuth','cloudRecover','cloudReset','cloudProfile','dropForm','postPrivacyForm','experienceForm','messageForm','cloudReport'].includes(which))return;e.preventDefault();e.stopImmediatePropagation();
 cloudTask(e.submitter,async()=>{
 if(which==='cloudRecover'){const email=new FormData(f).get('email').trim();const redirect=location.origin+location.pathname;await request('/auth/v1/recover?redirect_to='+encodeURIComponent(redirect),{method:'POST',body:{email},auth:false});cloudAuth('signin','If the account is eligible, a password reset link has been sent. Check your inbox and spam folder.',email);return}
 if(which==='cloudReset'){const fd=new FormData(f),password=fd.get('password');if(password!==fd.get('confirm'))throw Error('Passwords must match.');if(!recoveryToken){cloudAuth('forgot','This reset link is no longer active. Request a new one.');return}const headers={Authorization:'Bearer '+recoveryToken};try{await request('/auth/v1/user',{method:'PUT',body:{password},auth:false,headers})}catch(err){toast(err.message);return}try{await request('/auth/v1/logout?scope=global',{method:'POST',auth:false,headers})}catch{}recoveryToken=null;sessionSave(null);cloudAuth('signin','Password changed. Sign in with your new password.');return}
 if(which==='cloudAuth'){let fd=new FormData(f),mode=f.dataset.mode,body={email:fd.get('email'),password:fd.get('password')};if(mode==='signup'){let redirect=location.origin+location.pathname;let data=await request('/auth/v1/signup?redirect_to='+encodeURIComponent(redirect),{method:'POST',body,auth:false});if(!data.access_token){cloudAuth('signin','Check your email, verify your account, then sign in.');return}sessionSave(data)}else sessionSave(await request('/auth/v1/token?grant_type=password',{method:'POST',body,auth:false}));await cloudBoot();return}
 if(which==='cloudProfile'){await mutate('profiles',{display_name:new FormData(f).get('name').trim()});await cloudBoot();return}
 if(!window.cloudReady)throw Error('Sign in first.');
 if(which==='dropForm'){if(cameraStream||activeRecorder)throw Error('Stop or cancel capture before posting.');let mid=id(),file=recordedFile||$('#ringFile')?.files[0],audience=dbAudience[$('#visibility').value]||'private',allow=audience==='beta'&&$('#allowRelay').checked,rank=allow&&$('#rankPost').checked;let path=null;await ensurePublicConsent(audience);if(file)path=await uploadFile(file,mid,attachmentKind);try{await mutate('moments',{id:mid,mood:draft.mood,intensity:+$('#intensity').value,body:$('#dropText').value.trim(),need:$('#need').value,audience,allow_carry:allow,rank_opt_in:rank,media_path:path,media_kind:path?attachmentKind:null})}catch(err){if(path)try{await removeMedia(path)}catch{}throw err}await cloudSync();closeDialog();navigate('home');toast('A piece of your day is now on your ring.');return}
 if(which==='postPrivacyForm'){let p=rootBy(f.dataset.id),audience=dbAudience[$('#postAudience').value]||'private',allow=audience==='beta'&&$('#postAllow').checked;if(!p||p.owner!==OWNER)return;await ensurePublicConsent(audience);await mutate('moments',{audience,allow_carry:allow,rank_opt_in:allow&&$('#postRank').checked},'id=eq.'+p.id,'PATCH');await refreshCloud();returnContext(f.dataset.context);toast('Boundaries saved.');return}
 if(which==='experienceForm'){let pid=f.dataset.person,note=$('#experienceText').value.trim();if(note.length>500)throw Error('Keep this experience under 500 characters.');await realResonate(pid,'experience',note);render();personDialog(person(pid),true);toast('Your experience was shared privately.');return}
 if(which==='messageForm'){try{await sendChat(f)}catch(err){chatError(err.message||'Could not send. Try again.')}return}
 if(which==='cloudReport'){let reason=new FormData(f).get('reason');await mutate('reports',{moment_id:f.dataset.id,reason});closeDialog();toast('Report received.');return}
 })
},true);
const handled=new Set(['cloudSignup','cloudSignin','cloudForgot','cloudRetry','cloudLogout','cloudConnect','cloudAccept','cloudDecline','cloudCancelRequest','cloudRefreshRequests','cloudFusionAccept','react','confirmCarry','previewCarry','removeRelay','deleteRingPost','deleteMoment','ownReaction','resetOwn','block','unblock','report','createFusion','cancelFusion','deleteAll','export','openMessage','openFusion']);
document.addEventListener('click',e=>{let b=e.target.closest('[data-action]');if(!b)return;if(b.dataset.action==='close'&&!window.cloudReady){e.preventDefault();e.stopImmediatePropagation();return}if(!handled.has(b.dataset.action))return;const a=b.dataset.action,k=b.dataset.id;if(!a.startsWith('cloud')&&!window.cloudReady)return;e.preventDefault();e.stopImmediatePropagation();cloudTask(b,async()=>{
 if(a==='cloudSignup'){cloudAuth('signup');return}if(a==='cloudForgot'){cloudAuth('forgot','',$('#cloudAuth input[name=email]')?.value||'');return}if(a==='cloudSignin'){recoveryToken=null;cloudAuth();return}if(a==='cloudRetry'){await cloudBoot();return}if(a==='cloudLogout'){await cloudLogout();return}
 if(a==='cloudConnect'){await mutate('connections',{recipient:k});await refreshCloud();if($('#dialog').open)personDialog(person(k));toast('Connection request sent.');return}
 if(a==='cloudAccept'){await rpc('accept_connection',{from_user:k});await refreshCloud();if($('#dialog').open)personDialog(person(k));toast('Connection accepted. Your circle has grown.');return}
 if(a==='cloudDecline'||a==='cloudCancelRequest'){const received=a==='cloudDecline';await mutate('connections',undefined,'requester=eq.'+(received?k:userId())+'&recipient=eq.'+(received?userId():k)+'&accepted=eq.false','DELETE');await refreshCloud();toast(received?'Request declined.':'Request cancelled.');return}
 if(a==='cloudRefreshRequests'){await refreshCloud();toast('Connection requests refreshed.');return}
 if(a==='react'){let p=person(b.dataset.person);if(!p)return;if(k==='experience'){shareExperience(p);return}if(k==='presence'){presence(p);return}await realResonate(p.id,k);render();personDialog(person(p.id),true);toast(feedback?'A little warmth, sent gently.':'Resonance removed.');return}
 if(a==='confirmCarry'){let entry=entryBy(k);if(!entry)return;await rpc('carry_moment',{root:entry.root.id,via:entry.parentId?entry.id:null});await refreshCloud();openDialog('A little piece of connection','<div class="connection-receipt"><div class="receipt-heart">♡</div><h3>It stayed with you.</h3><p>'+esc(actorName(entry.root.owner))+'’s original moment is now on your ring, with their credit.</p></div>'+btn(icon('home')+' See my ring','showMyRing')+btn('View its journey','reachDetail','secondary','data-id="'+entry.root.id+'" data-context="home"'),'receipt');toast('Original credit preserved.');return}
 if(a==='removeRelay'){await mutate('carries',undefined,'id=eq.'+k,'DELETE');await refreshCloud();returnContext(b.dataset.context||'home');return}
 if(a==='deleteRingPost'||a==='deleteMoment'){if(!confirm('Delete this moment and all its carries?'))return;await removePost(k);render();if(a==='deleteRingPost')returnContext(b.dataset.context||'home');toast('Moment deleted.');return}
 if(a==='block'){if(!confirm('Block this member?'))return;await mutate('blocks',{blocked:k});await cloudSync();closeDialog();render();toast('Member blocked.');return}
 if(a==='unblock'){await mutate('blocks',undefined,'blocked=eq.'+k,'DELETE');await refreshCloud();settings();return}
 if(a==='report'){let p=recentPost(k);if(!p)throw Error('No visible moment to report.');openDialog('Report a moment','<form class="form-stack" id="cloudReport" data-id="'+p.id+'"><label class="form-field">Reason<textarea name="reason" class="field" maxlength="500" required></textarea></label><button class="button">Send report</button></form>','report');return}
 if(a==='createFusion'){let pid=$('#fusionPerson')?.value,txt=$('#fusionText')?.value.trim();if(!pid||!txt)throw Error('Add a shared thought first.');if(!connected(pid))throw Error('Request or accept a connection first.');await mutate('fusion_invites',{recipient:pid,body:txt});await refreshCloud();toast('Fusion invitation sent.');return}
 if(a==='cloudFusionAccept'){await mutate('fusion_invites',{accepted:true},'id=eq.'+k,'PATCH');await refreshCloud();toast('A shared moment accepted.');return}
 if(a==='cancelFusion'){await mutate('fusion_invites',undefined,'id=eq.'+k,'DELETE');await refreshCloud();return}
 if(a==='openMessage'||a==='openFusion'){if(a==='openMessage'){chatOpen=true;chatAttachment=null;}selectedPerson=k;closeDialog();navigate(a==='openMessage'?'messages':'fusion');return}
 if(a==='export'||a==='deleteAll'){toast('Cloud account data is not cleared by local controls.');return}
 })
},true);
document.addEventListener('change',e=>{if(['visibility','postAudience'].includes(e.target.id))updatePublicConsent();if(e.target.id==='cloudDiscoverable'){e.stopImmediatePropagation();cloudTask(e.target,async()=>{await mutate('profiles',{discoverable:e.target.checked},'id=eq.'+userId(),'PATCH');await refreshCloud();settings();toast('Discovery preference saved.')})}},true);
async function startCloud(){
 const callback=new URLSearchParams(location.hash.slice(1));
 const isCallback=callback.has('access_token')||callback.has('error')||callback.has('error_code');
 if(isCallback)history.replaceState(null,'',location.pathname+location.search);
 try{const cfg=await import('./config.mjs');apiBase=cfg.URL;apiKey=cfg.KEY;
 if(isCallback&&callback.has('error')){sessionSave(null);cloudAuth('forgot','This email link could not be used. Request a fresh password reset link.');return}
 if(isCallback&&callback.get('type')==='recovery'){
 sessionSave(null);const token=callback.get('access_token');if(!token){cloudAuth('forgot','This reset link is incomplete. Request a new one.');return}
 try{const user=await request('/auth/v1/user',{auth:false,headers:{Authorization:'Bearer '+token}});if(!user?.id)throw Error('Invalid session');recoveryToken=token;cloudAuth('reset')}catch{cloudAuth('forgot','This reset link is invalid or expired. Request a new one.')}return;
 }
 try{cloudSession=JSON.parse(sessionStorage.getItem(SESSION_KEY))}catch{}await cloudBoot()
 }catch(e){cloudAuth('signin','Cannot load backend configuration. Refresh to retry.')}
}
// Fallback and background catch-up, even when a websocket is unavailable.
function pollCloud(){if(window.cloudReady&&!document.hidden){startLive();scheduleLive('all')}}
setInterval(pollCloud,15000);
window.addEventListener('focus',pollCloud);
