/* Default: public recovery only. Explicit opt-in adds public application code,
   never authenticated API responses, room histories, keys or attachment bytes. */
const PUBLIC_CACHE='noise-public-recovery-v1',SHELL_CACHE='noise-optin-shell-v1';
const PUBLIC_ASSETS=['/offline','/static/icons/icon-192.png','/static/icons/icon-512.png'];
self.addEventListener('install',event=>event.waitUntil(caches.open(PUBLIC_CACHE).then(cache=>cache.addAll(PUBLIC_ASSETS)).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('noise-public-recovery-')&&key!==PUBLIC_CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('message',event=>{
 if(!['ENABLE_OFFLINE_SHELL','DISABLE_OFFLINE_SHELL'].includes(event.data?.type))return;
 event.waitUntil((async()=>{
  try{
   if(event.data.type==='DISABLE_OFFLINE_SHELL')await caches.delete(SHELL_CACHE);
   else{
    const response=await fetch('/static/build/offline-assets.json',{cache:'no-cache'});if(!response.ok)throw new Error('Application assets are unavailable.');const assets=await response.json();
    if(!Array.isArray(assets)||assets.length>300||assets.some(path=>typeof path!=='string'||!/^\/static\/build\/[A-Za-z0-9_.-]+\.(js|css|woff2)$/.test(path)))throw new Error('The offline asset list is invalid.');
    const cache=await caches.open(SHELL_CACHE);await cache.addAll(assets);const shell=await fetch('/app',{credentials:'omit',cache:'no-cache'});if(!shell.ok)throw new Error('The offline shell is unavailable.');await cache.put('/app',shell);
   }
   event.ports[0]?.postMessage({ok:true});
  }catch{if(event.data.type==='ENABLE_OFFLINE_SHELL')await caches.delete(SHELL_CACHE);event.ports[0]?.postMessage({ok:false,error:'Offline preparation failed. Check connection and available storage.'});}
 })());
});
self.addEventListener('fetch',event=>{
 const url=new URL(event.request.url);if(url.origin!==self.location.origin||event.request.method!=='GET')return;
 if(PUBLIC_ASSETS.includes(url.pathname)){event.respondWith(caches.open(PUBLIC_CACHE).then(async cache=>(await cache.match(url.pathname))||fetch(event.request)));return;}
 const asset=/^\/static\/build\/[A-Za-z0-9_.-]+\.(js|css|woff2)$/.test(url.pathname);
 const navigation=event.request.mode==='navigate'&&!/^\/(api|files|static)(\/|$)/.test(url.pathname);
 if(asset||navigation)event.respondWith((async()=>{
  const enabled=await caches.has(SHELL_CACHE),cache=enabled?await caches.open(SHELL_CACHE):null;
  try{const response=await fetch(event.request);if(cache&&response.ok&&asset)await cache.put(url.pathname,response.clone());return response;}
  catch{if(cache){const saved=await cache.match(asset?url.pathname:'/app');if(saved)return saved;}if(navigation)return(await caches.match('/offline'))||Response.error();return Response.error();}
 })());
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const target=windows.find(client=>new URL(client.url).origin===self.location.origin);if(target){await target.focus();return target.navigate('/app');}return self.clients.openWindow('/app');})());
});
