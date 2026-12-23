// Only encrypted snapshots travel to the separate revision store.
function financeStore(session,privateDER,publicDER){
 const api='https://utro-ecovelle-sync.orazbaev-zafar.chatgpt.site/api/ledger';
 const text=new TextEncoder(),decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 function encode(buf){
   const bytes=new Uint8Array(buf);let s='';
   for(let i=0;i<bytes.length;i+=16384)s+=String.fromCharCode(...bytes.subarray(i,i+16384));
   return btoa(s);
 }
 const subtle=crypto.subtle,params={name:'RSA-OAEP',hash:'SHA-256'};
 const privateKey=subtle.importKey('pkcs8',decode(privateDER),params,false,['unwrapKey']);
 const publicKey=subtle.importKey('spki',decode(publicDER),params,false,['wrapKey']);
 const algorithm=(revision,iv)=>({name:'AES-GCM',iv,additionalData:text.encode('utro-ledger-v1:'+revision)});
 async function seal(raw){
   const {revision}=JSON.parse(raw);
   const iv=crypto.getRandomValues(new Uint8Array(12));
   const key=await subtle.generateKey({name:'AES-GCM',length:256},true,['encrypt']);
   const compressed=new Blob([raw]).stream().pipeThrough(new CompressionStream('gzip'));
   const ct=await subtle.encrypt(algorithm(revision,iv),key,await new Response(compressed).arrayBuffer());
   return {revision,iv:encode(iv),ct:encode(ct),wrapped:encode(await subtle.wrapKey('raw',key,await publicKey,'RSA-OAEP'))};
 }
 async function unseal(record){
   const {revision,iv,ct,wrapped}=record;
   const key=await subtle.unwrapKey('raw',decode(wrapped),await privateKey,'RSA-OAEP',{name:'AES-GCM'},false,['decrypt']);
   const zipped=await subtle.decrypt(algorithm(revision,decode(iv)),key,decode(ct));
   const doc=await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).json();
   if(doc.revision!==revision)throw Error('revision');
   return JSON.stringify(doc,null,2);
 }
 async function request(method='GET',record){
   const headers={'X-Utro-Session':session};
   if(record){headers['Content-Type']='application/json';headers['If-Match']='"'+(record.revision-1)+'"'}
   const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),18000);
   try{
     const res=await fetch(api,{method,headers,cache:'no-store',credentials:'same-origin',redirect:'error',referrerPolicy:'no-referrer',body:record?JSON.stringify(record):undefined,signal:ctrl.signal});
     if(!res.ok)throw Error('sync-'+res.status);
     return await res.json();
   }finally{clearTimeout(timer)}
 }
 return {cloud:true,getFile:async()=>new Blob([await unseal(await request())]),createWritable:async()=>{
    let sealed=null;
    return {write:async raw=>{sealed=await seal(raw)},abort:async()=>{sealed=null},close:async()=>{
      if(!sealed||(await request('PUT',sealed)).revision!==sealed.revision)throw Error('conflict');
    }};
 }};
}
