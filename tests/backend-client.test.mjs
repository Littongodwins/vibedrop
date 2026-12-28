import test from 'node:test';
import assert from 'node:assert/strict';
import {createVibeBackend} from '../backend-client.mjs';
function mock({uid='tester',err=null}={}){
 const calls=[];
 const response={data:{id:'moment'},error:err};
 const q={then(resolve,reject){return Promise.resolve(response).then(resolve,reject)}};
 for(const fn of ['select','insert','update','eq','order','limit','single','maybeSingle','delete','or'])q[fn]=(...args)=>{calls.push([fn,...args]);return q};
 const client={auth:{getUser:async()=>({data:{user:uid?{id:uid}:null},error:null})},from:(table)=>{calls.push(['from',table]);return q},rpc:(name,args)=>{calls.push(['rpc',name,args]);return Promise.resolve(response)},storage:{from:()=>({upload:async(...args)=>{calls.push(['upload',...args]);return {data:{},error:null}},remove:async(...args)=>{calls.push(['remove',...args]);return {data:{},error:null}},createSignedUrl:async(...args)=>{calls.push(['signed',...args]);return {data:{signedUrl:'mock:temporary'},error:null}}})}};
 return {api:createVibeBackend(client),calls};
}
test('private defaults suppress sharing and ranking',async()=>{const {api,calls}=mock();await api.post({mood:'peaceful',intensity:23,allow_carry:true,rank_opt_in:true});const row=calls.find(x=>x[0]==='insert')[1];assert.equal(row.audience,'private');assert.equal(row.intensity,23);assert.equal(row.allow_carry,false);assert.equal(row.rank_opt_in,false)});
test('resonance sends event, never intensity',async()=>{const {api,calls}=mock();await api.resonate('root','here','hello');assert.deepEqual(calls.find(x=>x[0]==='insert')[1],{moment_id:'root',kind:'here',note:'hello'})});
test('carry delegates lineage to server RPC',async()=>{const {api,calls}=mock();await api.carry('root','parent');assert.deepEqual(calls[0],['rpc','carry_moment',{root:'root',via:'parent'}])});
test('post needs auth',async()=>{const {api,calls}=mock({uid:null});await assert.rejects(api.post({mood:'happy',intensity:20}),/Sign in/);assert.equal(calls.length,0)});
test('private media URL is short-lived',async()=>{const {api,calls}=mock();assert.equal(await api.mediaURL('a/b'), 'mock:temporary');assert.deepEqual(calls[0],['signed','a/b',60])});
test('unsupported or oversized files rejected before upload',async()=>{const {api,calls}=mock();await assert.rejects(api.post({file:{size:16*1024*1024,type:'video/mp4'},media_kind:'video'}),/15 MB/);assert.equal(calls.length,0)});
test('upload is removed if post insert fails',async()=>{const {api,calls}=mock({err:{message:'denied'}});await assert.rejects(api.post({file:{size:100,type:'image/jpeg'},media_kind:'photo',mood:'happy',intensity:30}),/denied/);assert.equal(calls.find(x=>x[0]==='upload')[1],calls.find(x=>x[0]==='remove')[1][0])});
