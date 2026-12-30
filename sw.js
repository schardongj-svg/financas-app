const V='fin-v101',F=['./','index.html','app.js','calc.js','inbox.js','assistant.js','smart.js','report.js','db.js','config.js','vendor/supabase.js','tokens.css','style.css','manifest.json','icon.svg','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>e.waitUntil(caches.open(V).then(c=>c.addAll(F))));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==V&&x.startsWith(V.split('-')[0]+'-')).map(x=>caches.delete(x))))));
// rede primeiro (dados/cotação e atualizações); cache só como fallback offline
self.addEventListener('fetch',e=>{if(e.request.method==='GET'&&new URL(e.request.url).origin===location.origin)e.respondWith(fetch(e.request.url,{cache:'no-cache'}).catch(()=>caches.match(e.request)))});
