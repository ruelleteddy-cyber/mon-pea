/* Version téléphone : remplace les services de Claude. Les données publiques viennent de data.json,
   les données personnelles (achats, espèces, progression) restent dans ce téléphone. */
(()=>{const K='pea-perso',perso=p=>/^orders\/|^app\/(plan|cours)$/.test(p),lis=()=>{try{return JSON.parse(localStorage.getItem(K))||{}}catch{return{}}};let pub={},pret=false;const abo=[];
const doc=p=>{const v=(perso(p)?lis():pub)[p];return{id:p.split('/')[1],exists:v!==undefined,data:()=>structuredClone(v)}},
col=c=>({docs:Object.keys(c=='orders'?lis():pub).filter(k=>k.startsWith(c+'/')).map(doc)}),
dire=f=>abo.filter(f).forEach(a=>a.cb(a.p?doc(a.p):col(a.c))),
ecrit=f=>{const o=lis();f(o);localStorage.setItem(K,JSON.stringify(o));dire(a=>a.p?perso(a.p):a.c=='orders')},
charge=async()=>{try{const r=await fetch('data.json',{cache:'no-cache'});if(!r.ok)throw 0;const t=await r.text();if(pret&&t===charge.t)return;charge.t=t;pub=JSON.parse(t);pret=true;dire(a=>!(a.p?perso(a.p):a.c=='orders'))}catch{if(!pret)abo.forEach(a=>a.err?.())}};
const abonne=a=>{abo.push(a);if(pret||(a.p?perso(a.p):a.c=='orders'))queueMicrotask(()=>a.cb(a.p?doc(a.p):col(a.c)));return()=>abo.splice(abo.indexOf(a),1)};
const db={doc:p=>({onSnapshot:(cb,err)=>abonne({p,cb,err}),set:async v=>ecrit(o=>o[p]=v),delete:async()=>ecrit(o=>delete o[p])}),collection:c=>({onSnapshot:(cb,err)=>abonne({c,cb,err})})};
window.claude={use:async n=>n=='db'?db:null};charge();document.addEventListener('visibilitychange',()=>{if(!document.hidden)charge()});
navigator.storage?.persist?.();if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
addEventListener('DOMContentLoaded',()=>{if(matchMedia('(display-mode:standalone)').matches||navigator.standalone||innerWidth>860)return;const d=document.createElement('div'),ios=/iPhone|iPad/.test(navigator.userAgent);d.id='poser';d.innerHTML='<b>Installe l\'appli</b><p></p>';d.children[1].textContent=ios?"Touche Partager, puis «\u00a0Sur l'écran d'accueil\u00a0», puis «\u00a0Ajouter\u00a0».":"Ouvre le menu du navigateur, puis «\u00a0Installer l'application\u00a0» ou «\u00a0Ajouter à l'écran d'accueil\u00a0».";document.querySelector('main').prepend(d)})})();
