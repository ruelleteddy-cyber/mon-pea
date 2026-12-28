/* hors connexion : réseau d'abord, copie gardée sinon */
const N='flechettes-1',F=['./','style.css','jeux.js','vision.js','appli.js','reseau.json','manifest.json','icone-180.png','icone-192.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(N).then(c=>c.addAll(F)));self.skipWaiting()});
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x.startsWith('flechettes-')&&x!=N).map(x=>caches.delete(x)))).then(()=>clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!='GET'||u.origin!=location.origin)return;e.respondWith(fetch(e.request).then(r=>{if(r.ok){const c=r.clone();e.waitUntil(caches.open(N).then(k=>k.put(e.request,c)))}return r}).catch(()=>caches.match(e.request,{ignoreSearch:true}).then(r=>r||(e.request.mode=='navigate'?caches.match('./'):Response.error()))))});
