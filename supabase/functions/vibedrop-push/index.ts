import webpush from "npm:web-push@3.6.7";
const url=Deno.env.get("SUPABASE_URL")!;
const key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
async function rpc(name:string,body:Record<string,unknown>={}){
 const r=await fetch(url+"/rest/v1/rpc/"+name,{method:"POST",headers:{apikey:key,Authorization:"Bearer "+key,"Content-Type":"application/json"},body:JSON.stringify(body)});
 if(!r.ok)throw new Error("Worker database call failed: "+r.status);
 const raw=await r.text();return raw?JSON.parse(raw):null;
}
const response=(data:unknown,status=200)=>new Response(JSON.stringify(data),{status,headers:{"Content-Type":"application/json","Cache-Control":"no-store"}});
function trustedEndpoint(s:string){
 try{const u=new URL(s);return u.protocol==="https:"&&!u.username&&!u.password&&!u.port&&["fcm.googleapis.com","updates.push.services.mozilla.com","web.push.apple.com"].includes(u.hostname)}catch{return false}
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return response({error:"Method not allowed"},405);
 const token=req.headers.get("x-vibedrop-dispatch")||"";
 if(!/^[a-f0-9]{64}$/.test(token))return response({error:"Unauthorized"},401);
 try{
  if(!await rpc("push_worker_authorize",{nonce:token}))return response({error:"Unauthorized"},401);
  let keys=await rpc("push_worker_keys");
  if(!keys.vibedrop_vapid_public||!keys.vibedrop_vapid_private){
   const vapid=webpush.generateVAPIDKeys();
   await rpc("push_worker_initialize",{pub:vapid.publicKey,priv:vapid.privateKey});
   keys=await rpc("push_worker_keys");
  }
  webpush.setVapidDetails("https://littongodwins.github.io/vibedrop/",keys.vibedrop_vapid_public,keys.vibedrop_vapid_private);
  const jobs=await rpc("push_worker_claim")||[];
  let sent=0,failed=0;
  // Small sequential waves prevent burst traffic on the free plan.
  for(let i=0;i<jobs.length;i+=5){
   await Promise.all(jobs.slice(i,i+5).map(async(j:any)=>{
    let outcome="retry";
    try{
     if(!trustedEndpoint(j.endpoint)){outcome="invalid";return;}
     // Never place message bodies, names, moods or media in lock-screen notifications.
     await webpush.sendNotification({endpoint:j.endpoint,keys:{p256dh:j.p256dh,auth:j.auth}},JSON.stringify({id:j.notification_id,kind:j.kind}),{TTL:86400,urgency:j.kind==="message"?"high":"normal",timeout:10000});
     outcome="sent";sent++;
    }catch(e:any){failed++;if(e?.statusCode===404||e?.statusCode===410)outcome="expired";else if(e?.statusCode===400||e?.statusCode===413)outcome="invalid";}
    finally{await rpc("push_worker_finish",{job:j.job_id,outcome}).catch(()=>{});}
   }));
  }
  return response({claimed:jobs.length,sent,failed});
 }catch{return response({error:"Push worker unavailable"},503)}
});
