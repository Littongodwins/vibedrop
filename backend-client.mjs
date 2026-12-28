// Supabase JS v2 adapter; accepts a configured client with a public publishable key.
// Never pass a privileged service_role or secret key from a browser.
export function createVibeBackend(client) {
  if (!client?.auth || !client?.from || !client?.storage) throw new Error('Backend client not configured');
  const take = async (request) => { const {data,error}=await request; if(error)throw new Error(error.message);return data };
  const user = async () => {const data=await take(client.auth.getUser());if(!data?.user)throw new Error('Sign in required');return data.user};
  const list = (table)=>client.from(table).select('*');
  return Object.freeze({
    async signIn(email,password){return take(client.auth.signInWithPassword({email,password}))},
    async signOut(){return take(client.auth.signOut())},
    async currentUser(){return user()},
    async getProfile(){const u=await user();return take(list('profiles').eq('id',u.id).maybeSingle())},
    async createProfile(display_name){return take(client.from('profiles').insert({display_name}).select().single())},
    async updateProfile(changes){const u=await user();return take(client.from('profiles').update(changes).eq('id',u.id).select().single())},
    async myMoments(){const u=await user();return take(list('moments').eq('owner',u.id).order('created_at',{ascending:false}).limit(100))},
    async discover(){return take(list('profiles').eq('discoverable',true).limit(100))},
    async ring(owner){return take(list('moments').eq('owner',owner).order('created_at',{ascending:false}).limit(50))},
    async post({mood,intensity,body='',audience='private',allow_carry=false,rank_opt_in=false,file,media_kind}){
      const u=await user();const id=crypto.randomUUID();
      let media_path=null;
      if(file){
        const permitted=['photo','audio','video','music'];
        if(!permitted.includes(media_kind)||!file.size||file.size>15*1024*1024)throw new Error('Choose a supported file up to 15 MB.');
        const ext=({'image/jpeg':'jpg','image/png':'png','image/webp':'webp','video/mp4':'mp4','video/webm':'webm','audio/mpeg':'mp3','audio/mp4':'m4a','audio/webm':'webm','audio/ogg':'ogg','audio/wav':'wav'})[file.type.split(';')[0]];
        if(!ext)throw new Error('Unsupported media type.');
        const type=file.type.split(';')[0];
        if(!(media_kind==='photo'?type.startsWith('image/'):media_kind==='video'?type.startsWith('video/'):type.startsWith('audio/')))throw new Error('Media type does not match the selected kind.');
        media_path=u.id+'/'+id+'/moment.'+ext;
        await take(client.storage.from('ring-media').upload(media_path,file,{contentType:type,upsert:false}));
      }
      try{return await take(client.from('moments').insert({id,mood,intensity,body,audience,allow_carry:audience==='beta'&&allow_carry,rank_opt_in:audience==='beta'&&allow_carry&&rank_opt_in,media_path,media_kind:file?media_kind:null}).select().single())}
      catch(err){if(media_path)await client.storage.from('ring-media').remove([media_path]);throw err}
    },
    async mediaURL(path){if(!path)throw new Error('Missing media');return (await take(client.storage.from('ring-media').createSignedUrl(path,60))).signedUrl},
    async setBoundaries(id,{audience,allow_carry,rank_opt_in}){return take(client.from('moments').update({audience,allow_carry:audience==='beta'&&allow_carry,rank_opt_in:audience==='beta'&&allow_carry&&rank_opt_in}).eq('id',id).select().single())},
    async deleteMoment(id){const u=await user();const row=await take(list('moments').eq('id',id).eq('owner',u.id).single());await take(client.from('moments').delete().eq('id',id).eq('owner',u.id));if(row.media_path)await take(client.storage.from('ring-media').remove([row.media_path]))},
    async resonate(moment_id,kind,note=''){return take(client.from('resonances').insert({moment_id,kind,note}))},
    async incomingResonances(moment_id){return take(list('resonances').eq('moment_id',moment_id))},
    async undoResonance(moment_id){const u=await user();return take(client.from('resonances').delete().eq('moment_id',moment_id).eq('sender',u.id))},
    async carry(root,via=null){return take(client.rpc('carry_moment',{root,via}))},
    async carries(root_id){return take(list('carries').eq('root_id',root_id).order('created_at'))},
    async ringCarries(holder){return take(list('carries').eq('holder',holder).order('created_at',{ascending:false}))},
    async removeCarry(id){return take(client.from('carries').delete().eq('id',id))},
    async reach(){return take(list('reach_board').order('visible_carries',{ascending:false}).limit(100))},
    async requestConnection(recipient){return take(client.from('connections').insert({recipient}))},
    async connections(){return take(list('connections'))},
    async acceptConnection(from_user){return take(client.rpc('accept_connection',{from_user}))},
    async messages(other){const u=await user();return take(list('messages').or('and(sender.eq.'+u.id+',recipient.eq.'+other+'),and(sender.eq.'+other+',recipient.eq.'+u.id+')').order('created_at',{ascending:false}).limit(100))},
    async sendMessage(recipient,body){return take(client.from('messages').insert({recipient,body}))},
    async block(blocked){return take(client.from('blocks').insert({blocked}))},
    async unblock(blocked){return take(client.from('blocks').delete().eq('blocked',blocked))},
    async report(moment_id,reason){return take(client.from('reports').insert({moment_id,reason}))},
  });
}
