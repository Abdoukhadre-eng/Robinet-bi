(function(){
// ⬇️ Lien /exec du déploiement Apps Script (serveur des données)
const API="https://script.google.com/macros/s/AKfycbzc6Ty60ay2xuU2SbDZRZlCr3WtkaWiudUjpe2mUyykZs9XIBIUvT2Woa66CrToTHz4/exec";

const $=s=>document.querySelector(s);
const MONTANT=2000,DEBUT='2026-11',GROUPE='Robinet Bi',JOUR_LIMITE=10;
const MODES={wave:{l:'Wave',c:'w',hex:'#1aa3e0'},om:{l:'Orange Money',c:'o',hex:'#f26b00'},cash:{l:'Cash',c:'c',hex:'#14975a'}};
const nf=new Intl.NumberFormat('fr-FR'),N=n=>nf.format(Math.round(n||0)),F=n=>N(n)+' FCFA';
const MOISL=['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
const pad=n=>String(n).padStart(2,'0');
const now=new Date(),CUR=now.getFullYear()+'-'+pad(now.getMonth()+1);
const today=()=>{const d=new Date();return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
const mLab=k=>{const [y,m]=k.split('-');return MOISL[+m-1]+' '+y};
const addM=(k,n)=>{let [y,m]=k.split('-').map(Number);m+=n;y+=Math.floor((m-1)/12);m=((m-1)%12+12)%12+1;return y+'-'+pad(m)};
const fd=s=>{const m=String(s||'').match(/^(\d{4})-(\d{2})-(\d{2})/);return m?`${m[3]}/${m[2]}/${m[1]}`:''};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ini=n=>String(n||'?').split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0]).join('').toUpperCase();
const limite=k=>JOUR_LIMITE+' '+mLab(k);
const depasse=k=>today()>k+'-'+pad(JOUR_LIMITE);
const heure=t=>{const d=new Date(t);return `${pad(d.getDate())}/${pad(d.getMonth()+1)} à ${pad(d.getHours())}:${pad(d.getMinutes())}`};

// ---------- mémoire du téléphone ----------
const LS={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(_){return d}},
  set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(_){}},del(k){try{localStorage.removeItem(k)}catch(_){}}};
let TOKEN=LS.get('rb_tok','');
let FILE=LS.get('rb_file',[]);           // paiements enregistrés hors connexion, pas encore envoyés
const cache=LS.get('rb_data',null);       // derniers chiffres reçus du serveur

const S={mois:CUR<DEBUT?DEBUT:CUR,membres:[],pay:{},dep:[],write:!!TOKEN,loaded:false,maj:0,enLigne:true};
let pending=null,recu=null,fiche=null,envoi=false;

function toast(t){const e=$('#toast');e.textContent=t;e.hidden=false;clearTimeout(toast.t);toast.t=setTimeout(()=>e.hidden=true,3200)}
function status(t){$('#status').textContent=t||'';$('#status').hidden=!t}

// ---------- échanges avec le serveur ----------
class Reseau extends Error{}
async function gs(fn,...args){
  if(!navigator.onLine)throw new Reseau('hors ligne');
  const ctl=new AbortController(),t=setTimeout(()=>ctl.abort(),25000);
  let r;
  try{r=await fetch(API,{method:'POST',body:JSON.stringify({fn,args}),redirect:'follow',signal:ctl.signal})}
  catch(e){throw new Reseau(e&&e.message||'réseau')}
  finally{clearTimeout(t)}
  let j;try{j=await r.json()}catch(_){throw new Reseau('réponse illisible')}
  if(!j.ok)throw new Error(j.error||'Erreur');
  return j.data;
}
function appliquer(d,depuisCache){if(!d)return;
  S.membres=d.membres||[];S.pay=d.pay||{};S.dep=d.dep||[];S.loaded=true;
  if(!depuisCache){S.maj=Date.now();S.enLigne=true;LS.set('rb_data',{d,t:S.maj});nettoyerFile()}
  render()}
function sortir(){TOKEN='';LS.del('rb_tok');S.write=false;S.membres.forEach(m=>m.tel='');
  if(S.loaded)LS.set('rb_data',{d:{membres:S.membres,pay:S.pay,dep:S.dep},t:S.maj});render()}
const api=(fn,...a)=>()=>gs(fn,TOKEN,...a).then(d=>appliquer(d));
async function save(fn,ok){
  try{await fn();if(ok)toast(ok);return true}
  catch(e){
    if(e instanceof Reseau){status('Pas de connexion : cette action a besoin d\'Internet. Réessayez quand le réseau revient.');horsLigne()}
    else if(/SESSION/.test(e.message)){sortir();status('Session expirée : reconnectez-vous comme trésorier.')}
    else status('Enregistrement impossible ('+e.message+').');
    return false}}

// ---------- paiements (serveur + file d'attente) ----------
const cle=(mid,k)=>mid+'__'+k;
const enFile=(mid,k)=>FILE.find(x=>x.mid===mid&&x.k===k);
function P(mid,k){const p=S.pay[cle(mid,k)];if(p)return p;const f=enFile(mid,k);
  return f?{membre:mid,mois:k,montant:MONTANT,mode:f.mode,date:f.date,recu:f.recu,attente:true}:null}
function tousPaiements(){const o=Object.values(S.pay);FILE.forEach(f=>{if(!S.pay[cle(f.mid,f.k)])o.push({montant:MONTANT})});return o}
function nettoyerFile(){const n=FILE.length;FILE=FILE.filter(f=>!S.pay[cle(f.mid,f.k)]);if(FILE.length!==n)LS.set('rb_file',FILE)}
const numero=m=>pad(S.membres.indexOf(m)+1);
function retard(m){let n=0;for(let k=DEBUT;k<=CUR;k=addM(k,1))if(!P(m.id,k))n++;return n}

async function envoyerFile(){
  if(envoi||!FILE.length||!navigator.onLine)return;
  if(!TOKEN){barre();return}
  envoi=true;barre();
  try{
    while(FILE.length){const f=FILE[0];
      try{appliquer(await gs('payer',TOKEN,f.mid,f.k,f.mode,f.date))}
      catch(e){
        if(e instanceof Reseau){horsLigne();break}
        if(/SESSION/.test(e.message)){sortir();status(`Reconnectez-vous comme trésorier pour envoyer ${FILE.length} paiement${FILE.length>1?'s':''} en attente.`);break}
        if(!/déjà payé|introuvable/.test(e.message)){status('Envoi impossible : '+e.message);break}
      }
      FILE=FILE.filter(x=>x!==f);LS.set('rb_file',FILE);
      if(!FILE.length)toast('✅ Paiements en attente envoyés')}
  }finally{envoi=false;barre();render()}
}

// ---------- état de la connexion ----------
function horsLigne(){S.enLigne=false;barre()}
function barre(){const b=$('#net');let t='',cls='';
  if(!S.enLigne||!navigator.onLine){t=`📴 Hors connexion${S.maj?' · données du '+heure(S.maj):''}`;cls='off'}
  if(FILE.length){t+=(t?' · ':'')+(envoi?'⏫ Envoi en cours…':`⏳ ${FILE.length} paiement${FILE.length>1?'s':''} en attente d'envoi`);cls=cls||'wait'}
  b.textContent=t;b.className='net '+cls;b.hidden=!t}
let essais=0;
async function charger(){
  try{const d=await gs('getData',TOKEN);essais=0;appliquer(d);
    if(/connexion|Chargement/.test($('#status').textContent))status('');barre();envoyerFile()}
  catch(e){
    if(e instanceof Reseau){horsLigne();essais++;
      if(!S.loaded)status('Chargement impossible : pas de connexion. Nouvel essai automatique…');
      clearTimeout(charger.t);charger.t=setTimeout(charger,Math.min(30000,4000*essais))}
    else status('Chargement impossible : '+e.message)}}

// ---------- suivi par membre ----------
function moisSuivi(){let fin=CUR<DEBUT?DEBUT:CUR;tousMois().forEach(k=>{if(k>fin)fin=k});const o=[];for(let k=DEBUT;k<=fin;k=addM(k,1))o.push(k);return o}
function tousMois(){return Object.values(S.pay).map(p=>p.mois).concat(FILE.map(f=>f.k))}
function bilan(m){const ms=moisSuivi();let verse=0,payes=0,dus=0;
  ms.forEach(k=>{const p=P(m.id,k);if(p){verse+=+p.montant||0;payes++}if(k<=CUR)dus++});
  const ret=retard(m);return {ms,verse,payes,dus,ret,avance:Math.max(0,payes-(dus-ret))}}
function renderSuivi(){const M=S.membres;
  if(!S.loaded){$('#suivi').innerHTML='<div class="empty">Chargement…</div>';return}
  if(!M.length){$('#suivi').innerHTML='<div class="empty">Ajoutez des membres pour voir leur suivi.</div>';return}
  $('#suivi').innerHTML=M.map(m=>{const b=bilan(m);
    const dots=b.ms.map(k=>{const p=P(m.id,k),md=p&&(MODES[p.mode]||MODES.cash);return `<span class="dot ${p?md.c:(k<=CUR?'due':'fut')}" title="${esc(mLab(k)+' : '+(p?'payé ('+md.l+')':k<=CUR?'non payé':'à venir'))}"></span>`}).join('');
    return `<div class="srow" role="button" tabindex="0" data-f="${esc(m.id)}"><div class="who"><span class="av">${esc(ini(m.nom))}</span><div style="min-width:0"><b>${esc(m.nom)}</b><small${b.ret?' class="late"':''}>${b.ret?`${b.ret} mois non payé${b.ret>1?'s':''} · ${N(b.ret*MONTANT)} F`:'À jour'+(b.avance?` · ${b.avance} mois d'avance`:'')}</small></div></div>
      <div class="dots">${dots}</div><div class="stot">${N(b.verse)} F<small style="color:${b.ret?'var(--bad)':'var(--muted)'}">${b.payes}/${b.dus} mois</small></div></div>`}).join('')+
    `<div class="lab" style="text-transform:none;letter-spacing:0;font-weight:500;padding:8px 6px 0">Un rond par mois depuis novembre 2026 : bleu Wave, orange Orange Money, vert Cash, rouge pointillé non payé. Date limite : le ${JOUR_LIMITE} de chaque mois.</div>`;
  document.querySelectorAll('#suivi [data-f]').forEach(r=>{r.onclick=()=>openFiche(r.dataset.f);r.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openFiche(r.dataset.f)}}});
}
function openFiche(mid){fiche=mid;renderFiche();$('#ovFiche').hidden=false;$('#fClose').focus()}
function renderFiche(){if(!fiche)return;const m=S.membres.find(x=>x.id===fiche);if(!m){$('#ovFiche').hidden=true;fiche=null;return}
  const b=bilan(m);$('#fAv').textContent=ini(m.nom);$('#fT').textContent=m.nom;
  $('#fSub').textContent=(m.tel?m.tel+' · ':'')+'membre depuis novembre 2026';
  $('#fStats').innerHTML=`<div class="ok"><span class="lab">Total versé</span><b>${N(b.verse)} F</b></div><div><span class="lab">Mois payés</span><b>${b.payes} / ${b.dus}</b></div><div class="${b.ret?'bad':'ok'}"><span class="lab">Doit</span><b>${N(b.ret*MONTANT)} F</b></div>`;
  const ms=b.ms.slice();const nxt=addM(ms[ms.length-1],1);if(nxt<=addM(CUR,11))ms.push(nxt);
  $('#fMois').innerHTML=ms.slice().reverse().map(k=>{const p=P(m.id,k);
    if(p){const md=MODES[p.mode]||MODES.cash;return `<div class="fm"><div class="g"><b>${mLab(k)}</b><small>Payé le ${fd(p.date)} · N° ${esc(p.recu||'')}</small></div><span class="chip ${md.c}">${md.l}</span>${p.attente?'<span class="chip wait">⏳ À envoyer</span>':'<span class="chip ok">✓ 2 000 F</span>'}<button class="btn" type="button" data-fr="${k}">Reçu</button></div>`}
    const st=k<=CUR?'<span class="chip due">Non payé</span>':'<span class="chip" style="background:var(--panel2);color:var(--muted)">À venir</span>';
    return `<div class="fm"><div class="g"><b>${mLab(k)}</b><small>${k<=CUR?'2 000 F à payer':'paiement en avance possible'} · limite le ${fd(k+'-'+pad(JOUR_LIMITE))}</small></div>${S.write?`<div class="pay">${Object.keys(MODES).map(x=>`<button class="pm ${MODES[x].c}" type="button" data-fp="${k}" data-mode="${x}">${MODES[x].l}</button>`).join('')}</div>`:st}</div>`}).join('');
  document.querySelectorAll('#fMois [data-fr]').forEach(x=>x.onclick=()=>{$('#ovFiche').hidden=true;showRecu(fiche,x.dataset.fr)});
  document.querySelectorAll('#fMois [data-fp]').forEach(x=>x.onclick=()=>{$('#ovFiche').hidden=true;askPay(fiche,x.dataset.mode,x.dataset.fp)});
}
function releve(m){const b=bilan(m);
  return [`💧 *${GROUPE}* — relevé de ${m.nom}`,'',...b.ms.filter(k=>k<=CUR||P(m.id,k)).map(k=>{const p=P(m.id,k);return p?`✅ ${mLab(k)} : payé (${(MODES[p.mode]||MODES.cash).l}, le ${fd(p.date)})`:`❌ ${mLab(k)} : non payé (limite : ${limite(k)})`}),'',`💰 Total versé : ${F(b.verse)}`,b.ret?`⏳ Reste à payer : ${F(b.ret*MONTANT)} (${b.ret} mois)`:'👏 À jour, merci !','',`⏰ Rappel : la cotisation se paie avant le ${JOUR_LIMITE} de chaque mois.`].join('\n')}
$('#fClose').onclick=()=>{$('#ovFiche').hidden=true;fiche=null};
$('#fTxt').onclick=()=>{const m=S.membres.find(x=>x.id===fiche);if(m)copier(releve(m),'Relevé copié : collez-le sur WhatsApp')};

// ---------- affichage principal ----------
function render(){
  const k=S.mois,M=S.membres;
  $('#mLab').textContent=mLab(k);
  $('#limTag').textContent='Date limite : '+limite(k);
  $('#prev').disabled=k<=DEBUT;$('#next').disabled=k>=addM(CUR,11);
  const enc=tousPaiements().reduce((s,p)=>s+(+p.montant||0),0);
  const dep=S.dep.reduce((s,d)=>s+(+d.montant||0),0);
  $('#kCaisse').textContent=F(enc-dep);
  $('#kCaisseS').textContent=dep?`${N(enc)} reçus − ${N(dep)} dépensés`:'total reçu depuis novembre 2026';
  const ok=M.filter(m=>P(m.id,k)).length;
  $('#kPaye').textContent=M.length?`${ok} / ${M.length}`:'—';
  $('#kBar').style.width=M.length?(100*ok/M.length)+'%':'0';
  $('#kPayeS').textContent=mLab(k);
  $('#kReste').textContent=F((M.length-ok)*MONTANT);
  $('#kResteS').textContent=M.length-ok?`${M.length-ok} membre${M.length-ok>1?'s':''} à relancer`:(M.length?'tout le monde a payé':'aucun membre');
  $('#listHelp').textContent=S.write?'Touchez Wave, Orange Money ou Cash':'Consultation seule';
  $('#modeTag').textContent=S.write?'✏️ Vous pouvez modifier':'👁 Consultation seule';
  if(!S.loaded)$('#list').innerHTML='<div class="empty">Chargement…</div>';
  else if(!M.length)$('#list').innerHTML=`<div class="empty">Aucun membre pour l'instant.${S.write?'<br>Ouvrez « Membres du groupe » ci-dessous et ajoutez les membres.':''}</div>`;
  else $('#list').innerHTML=M.map(m=>{const p=P(m.id,k),r=retard(m);
    const sous=p?`Payé le ${fd(p.date)}`:(r>1&&k===CUR?`<span class="late">${r} mois en retard · ${N(r*MONTANT)} F</span>`:(k>CUR?'Paiement en avance possible':(depasse(k)?`<span class="late">Date limite dépassée (${fd(k+'-'+pad(JOUR_LIMITE))})</span>`:`Pas encore payé · limite le ${fd(k+'-'+pad(JOUR_LIMITE))}`)));
    let droite;
    if(p){const md=MODES[p.mode]||MODES.cash;
      droite=`<div class="done"><span class="chip ${md.c}">${md.l}</span>${p.attente?'<span class="chip wait">⏳ À envoyer</span>':'<span class="chip ok">✓ 2 000 F</span>'}<button class="btn" type="button" data-recu="${esc(m.id)}">Reçu</button>${S.write?`<button class="btn link" type="button" data-annul="${esc(m.id)}">Annuler</button>`:''}</div>`}
    else droite=S.write?`<div class="pay">${Object.keys(MODES).map(x=>`<button class="pm ${MODES[x].c}" type="button" data-m="${esc(m.id)}" data-mode="${x}">${MODES[x].l}</button>`).join('')}</div>`:'<span class="chip due">Pas encore payé</span>';
    return `<div class="mem${p?' paid':''}"><div class="who" data-ff="${esc(m.id)}" style="cursor:pointer" title="Voir le suivi de ${esc(m.nom)}"><span class="av">${esc(ini(m.nom))}</span><div style="min-width:0"><b>${esc(m.nom)}</b><small${!p&&r>1&&k===CUR?' class="late"':''}>${sous}</small></div></div>${droite}</div>`}).join('');
  document.querySelectorAll('#list [data-ff]').forEach(b=>b.onclick=()=>openFiche(b.dataset.ff));
  document.querySelectorAll('#list [data-mode]').forEach(b=>b.onclick=()=>askPay(b.dataset.m,b.dataset.mode));
  document.querySelectorAll('#list [data-recu]').forEach(b=>b.onclick=()=>showRecu(b.dataset.recu,k));
  document.querySelectorAll('#list [data-annul]').forEach(b=>b.onclick=()=>{
    if(!b.classList.contains('sure')){b.classList.add('sure');b.textContent='Confirmer l\'annulation';setTimeout(()=>{if(b.isConnected){b.classList.remove('sure');b.textContent='Annuler'}},4000);return}
    const mid=b.dataset.annul;
    if(enFile(mid,k)&&!S.pay[cle(mid,k)]){FILE=FILE.filter(f=>!(f.mid===mid&&f.k===k));LS.set('rb_file',FILE);barre();render();toast('Paiement en attente annulé');return}
    save(api('annulerPaiement',mid,k),'Paiement annulé')});
  renderSuivi();if(!$('#ovFiche').hidden)renderFiche();majBtn();
  $('#memCount').textContent=M.length?M.length+' membres':'';
  $('#fMem').hidden=$('#fDep').hidden=!S.write;
  $('#memList').innerHTML=M.length?M.map(m=>{const r=retard(m);return `<div class="line"><span class="av">${esc(ini(m.nom))}</span><div class="g"><b>${esc(m.nom)}</b><small>${m.tel?esc(m.tel)+' · ':''}${r?`${r} mois non payé${r>1?'s':''}`:'à jour'}</small></div>${S.write?`<button class="btn link" type="button" data-del="${esc(m.id)}">Retirer</button>`:''}</div>`}).join(''):'<div class="empty">Aucun membre.</div>';
  document.querySelectorAll('#memList [data-del]').forEach(b=>b.onclick=()=>{
    if(!b.classList.contains('sure')){b.classList.add('sure');b.textContent='Confirmer';setTimeout(()=>{if(b.isConnected){b.classList.remove('sure');b.textContent='Retirer'}},4000);return}
    save(api('retirerMembre',b.dataset.del),'Membre retiré')});
  $('#depTot').textContent=dep?F(dep):'';
  const D=S.dep.slice().sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  $('#depList').innerHTML=D.length?D.map(d=>`<div class="line"><div class="g"><b>${esc(d.motif)}</b><small>${fd(d.date)}</small></div><span class="num">${N(d.montant)} F</span>${S.write?`<button class="btn link" type="button" data-dd="${esc(d.id)}">Supprimer</button>`:''}</div>`).join(''):'<div class="empty">Aucune dépense. Chaque dépense est retirée de la caisse.</div>';
  document.querySelectorAll('#depList [data-dd]').forEach(b=>b.onclick=()=>{
    if(!b.classList.contains('sure')){b.classList.add('sure');b.textContent='Confirmer';return}
    save(api('supprimerDepense',b.dataset.dd),'Dépense supprimée')});
  barre();
}

// ---------- paiement : 1 toucher + confirmation ----------
function askPay(mid,mode,km){const m=S.membres.find(x=>x.id===mid);if(!m)return;const kk=km||S.mois;pending={mid,mode,k:kk};
  $('#cSub').textContent='Cotisation de '+mLab(kk);$('#cT').textContent=m.nom;
  const md=MODES[mode];$('#cMode').innerHTML=`Payé par <span class="chip ${md.c}">${md.l}</span> aujourd'hui (${fd(today())})`+
    (navigator.onLine&&S.enLigne?'':'<div class="lab" style="text-transform:none;letter-spacing:0;font-weight:600;margin-top:8px;color:var(--warn)">📴 Hors connexion : le paiement sera gardé sur ce téléphone et envoyé dès le retour du réseau.</div>');
  $('#ovPay').hidden=false;$('#cYes').focus()}
function mettreEnFile(mid,mode,k){const m=S.membres.find(x=>x.id===mid);
  FILE.push({mid,k,mode,date:today(),recu:'RB-'+k.replace('-','')+'-'+numero(m),t:Date.now()});LS.set('rb_file',FILE);horsLigne();render()}
$('#cNo').onclick=()=>{$('#ovPay').hidden=true;pending=null};
$('#cYes').onclick=async()=>{if(!pending)return;const {mid,mode,k}=pending;pending=null;$('#ovPay').hidden=true;
  const m=S.membres.find(x=>x.id===mid);
  if(!navigator.onLine){mettreEnFile(mid,mode,k);toast(`${m.nom} : enregistré hors connexion, envoi automatique plus tard`);showRecu(mid,k);return}
  try{appliquer(await gs('payer',TOKEN,mid,k,mode,today()));toast(`${m.nom} : 2 000 F reçus par ${MODES[mode].l}`);showRecu(mid,k)}
  catch(e){
    if(e instanceof Reseau){mettreEnFile(mid,mode,k);toast(`${m.nom} : enregistré hors connexion, envoi automatique plus tard`);showRecu(mid,k)}
    else if(/SESSION/.test(e.message)){sortir();status('Session expirée : reconnectez-vous comme trésorier.')}
    else status('Enregistrement impossible ('+e.message+').')}};

// ---------- reçu ----------
function rrect(c,x,y,w,h,r){c.beginPath();c.moveTo(x+r,y);c.arcTo(x+w,y,x+w,y+h,r);c.arcTo(x+w,y+h,x,y+h,r);c.arcTo(x,y+h,x,y,r);c.arcTo(x,y,x+w,y,r);c.closePath()}
async function dessiner(m,p,k){
  try{await document.fonts.ready}catch(_){}
  const cv=$('#cv'),c=cv.getContext('2d'),W=720,H=1040,md=MODES[p.mode]||MODES.cash;
  c.fillStyle='#eaf7f6';c.fillRect(0,0,W,H);
  c.fillStyle='#ffffff';rrect(c,30,30,W-60,H-60,26);c.fill();
  const g=c.createLinearGradient(30,30,W-30,230);g.addColorStop(0,'#0b5563');g.addColorStop(1,'#11949c');
  c.save();rrect(c,30,30,W-60,220,26);c.clip();c.fillStyle=g;c.fillRect(30,30,W-60,220);
  c.fillStyle='rgba(255,198,61,.45)';for(let x=30;x<W-30;x+=24){c.beginPath();c.arc(x+12,250,12,Math.PI,0);c.fill()}c.restore();
  c.fillStyle='#ffc63d';c.beginPath();c.moveTo(84,72);c.bezierCurveTo(70,92,60,108,60,122);c.arc(84,122,24,Math.PI,0,true);c.bezierCurveTo(108,108,98,92,84,72);c.fill();
  c.fillStyle='#ffffff';c.font='800 52px "Bricolage Grotesque", sans-serif';c.fillText(GROUPE,124,140);
  c.fillStyle='#cdf1f0';c.font='700 20px "Public Sans", sans-serif';c.fillText('REÇU DE COTISATION',62,196);
  c.textAlign='right';c.font='600 20px "IBM Plex Mono", monospace';c.fillText('N° '+(p.recu||'RB-'+k.replace('-','')+'-'+numero(m)),W-62,196);c.textAlign='left';
  const lignes=[['Reçu de',m.nom],['Cotisation du mois de',mLab(k)],['Mode de paiement',md.l],['Date du paiement',fd(p.date)]];
  let y=320;lignes.forEach(([a,b])=>{c.fillStyle='#62868e';c.font='700 17px "Public Sans", sans-serif';c.fillText(a.toUpperCase(),70,y);
    c.fillStyle=a==='Mode de paiement'?md.hex:'#0d2b33';c.font='600 30px "Public Sans", sans-serif';c.fillText(b,70,y+40);
    c.strokeStyle='#cbe5e2';c.lineWidth=2;c.setLineDash([6,6]);c.beginPath();c.moveTo(70,y+64);c.lineTo(W-70,y+64);c.stroke();c.setLineDash([]);y+=104});
  c.fillStyle='#dff3f1';rrect(c,70,y+4,W-140,120,18);c.fill();
  c.fillStyle='#62868e';c.font='700 17px "Public Sans", sans-serif';c.fillText('MONTANT REÇU',96,y+46);
  c.fillStyle='#0b5563';c.font='600 46px "IBM Plex Mono", monospace';c.fillText('2 000 FCFA',96,y+100);
  c.save();c.translate(W-170,y+64);c.rotate(-0.2);c.strokeStyle='#14975a';c.lineWidth=5;rrect(c,-92,-36,184,72,14);c.stroke();
  c.fillStyle='#14975a';c.font='800 40px "Bricolage Grotesque", sans-serif';c.textAlign='center';c.fillText('PAYÉ',0,14);c.restore();c.textAlign='left';
  c.fillStyle='#35565e';c.font='500 17px "Public Sans", sans-serif';
  c.fillText('Merci pour votre cotisation au groupe '+GROUPE+'.',70,y+172);
  c.fillText('Prochaine cotisation : avant le '+limite(addM(k,1))+'.',70,y+200);
  c.fillStyle='#62868e';c.font='500 14px "Public Sans", sans-serif';c.fillText('Conçu et développé par Abdoukhadre Boye',70,H-58);
  return cv;
}
function texteRecu(m,p,k){const md=MODES[p.mode]||MODES.cash;
  return [`🧾 *REÇU DE COTISATION — ${GROUPE}*`,`N° ${p.recu||''}`,'',`👤 ${m.nom}`,`📅 Mois : ${mLab(k)}`,`💰 Montant : 2 000 FCFA`,`💳 Paiement : ${md.l}`,`🗓️ Payé le : ${fd(p.date)}`,'','✅ PAYÉ — merci !',`⏰ Prochaine cotisation : avant le ${limite(addM(k,1))}`].join('\n')}
async function showRecu(mid,k){const m=S.membres.find(x=>x.id===mid),p=P(mid,k);if(!m||!p)return;
  recu={m,p,k};const cv=await dessiner(m,p,k);$('#rImg').src=cv.toDataURL('image/png');$('#rDl').hidden=false;$('#ovRecu').hidden=false;$('#rClose').focus()}
$('#rClose').onclick=()=>{$('#ovRecu').hidden=true;recu=null};
$('#rTxt').onclick=()=>{if(!recu)return;copier(texteRecu(recu.m,recu.p,recu.k),'Texte du reçu copié : collez-le sur WhatsApp')};
$('#rDl').onclick=()=>{if(!recu)return;const {m,k}=recu;const a=document.createElement('a');
  a.href=$('#cv').toDataURL('image/png');a.download=`recu-robinet-bi-${k}-${(m.nom||'membre').normalize('NFD').replace(/[̀-ͯ]/g,'').replace(/[^A-Za-z0-9]+/g,'-').toLowerCase()}.png`;
  document.body.appendChild(a);a.click();a.remove();toast('Reçu téléchargé (sinon : appui long sur l\'image)')};
[$('#ovPay'),$('#ovRecu'),$('#ovFiche'),$('#ovLog')].forEach(o=>o.onclick=e=>{if(e.target===o){o.hidden=true;pending=null}});
document.addEventListener('keydown',e=>{if(e.key==='Escape'){['#ovPay','#ovRecu','#ovFiche','#ovLog'].forEach(s=>$(s).hidden=true);pending=null}});

function copier(t,ok){const fb=()=>{const a=document.createElement('textarea');a.value=t;a.style.cssText='position:fixed;opacity:0';document.body.appendChild(a);a.select();let r=false;try{r=document.execCommand('copy')}catch(_){}a.remove();toast(r?ok:'Copie impossible ici')};
  try{navigator.clipboard.writeText(t).then(()=>toast(ok),fb)}catch(_){fb()}}

// ---------- navigation et formulaires ----------
$('#prev').onclick=()=>{S.mois=addM(S.mois,-1);render()};
$('#next').onclick=()=>{S.mois=addM(S.mois,1);render()};
$('#recap').onclick=()=>{const k=S.mois,M=S.membres,ok=M.filter(m=>P(m.id,k)),ko=M.filter(m=>!P(m.id,k));
  const enc=tousPaiements().reduce((s,p)=>s+(+p.montant||0),0),dep=S.dep.reduce((s,d)=>s+(+d.montant||0),0);
  const lim=limite(k),dep2=depasse(k);
  const t=[`💧 *${GROUPE}* — cotisations de ${mLab(k)} (2 000 F)`,`⏰ Date limite de paiement : *${lim}*${dep2&&ko.length?' (dépassée)':''}`,'',`✅ Ont payé (${ok.length}/${M.length}) :`]
    .concat(ok.length?ok.map(m=>`• ${m.nom} (${(MODES[P(m.id,k).mode]||MODES.cash).l})`):['• personne pour l\'instant'],
      ['',`⏳ Pas encore payé (${ko.length}) :`],ko.length?ko.map(m=>'• '+m.nom):['• tout le monde a payé 👏'],
      ko.length?['',dep2?`⚠️ La date limite du ${lim} est passée : merci de régulariser au plus vite.`:`🙏 Merci de payer avant le ${lim}.`]:[],
      ['',`💰 Caisse : ${F(enc-dep)}`,'',`📲 Suivi : ${location.origin+location.pathname}`]).join('\n');
  copier(t,'Récap copié : collez-le dans le groupe WhatsApp')};
$('#fMem').onsubmit=e=>{e.preventDefault();const nom=$('#mNom').value.trim().replace(/\s+/g,' ');if(!nom)return;
  if(S.membres.some(m=>m.nom.toLowerCase()===nom.toLowerCase())){status(nom+' est déjà dans la liste.');return}
  const tel=$('#mTel').value.trim();
  save(api('ajouterMembre',nom,tel),nom+' ajouté').then(ok=>{if(ok){$('#mNom').value='';$('#mTel').value='';status('');$('#mNom').focus()}})};
$('#fDep').onsubmit=e=>{e.preventDefault();const motif=$('#dMotif').value.trim(),v=Math.round(+$('#dMontant').value);if(!motif||!(v>0))return;
  save(api('ajouterDepense',motif,v),'Dépense ajoutée').then(ok=>{if(ok){$('#dMotif').value='';$('#dMontant').value=''}})};

// ---------- connexion trésorier ----------
function majBtn(){$('#btnAdmin').textContent=S.write?'Se déconnecter':'Connexion trésorier'}
$('#btnAdmin').onclick=()=>{
  if(S.write){
    if(FILE.length){status(`Envoyez d'abord les ${FILE.length} paiement(s) en attente (il faut du réseau) avant de vous déconnecter.`);envoyerFile();return}
    gs('deconnexion',TOKEN).catch(()=>{});sortir();toast('Déconnecté');return}
  $('#lgMsg').hidden=true;$('#lgPin').value='';$('#ovLog').hidden=false;$('#lgPin').focus()};
$('#lgNo').onclick=()=>{$('#ovLog').hidden=true};
$('#fLog').onsubmit=async e=>{e.preventDefault();const c=$('#lgPin').value.trim();if(!c)return;const x=$('#lgMsg');
  try{TOKEN=await gs('connexion',c);LS.set('rb_tok',TOKEN);S.write=true;$('#ovLog').hidden=true;status('');render();toast('Mode trésorier activé');charger()}
  catch(err){x.textContent=err instanceof Reseau?'Pas de connexion : il faut Internet pour se connecter la première fois.':/BLOQUE/.test(err.message)?'Trop d\'essais : réessayez dans 10 minutes.':/CODE/.test(err.message)?'Code incorrect.':err.message;x.hidden=false}};

// ---------- démarrage ----------
if(cache&&cache.d){S.maj=cache.t||0;appliquer(cache.d,true)}else render();
barre();
charger();
if(TOKEN)gs('verifier',TOKEN).then(v=>{if(!v){sortir();if(FILE.length)status(`Reconnectez-vous comme trésorier pour envoyer ${FILE.length} paiement(s) en attente.`)}}).catch(()=>{});
window.addEventListener('online',()=>{essais=0;charger()});
window.addEventListener('offline',horsLigne);
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'&&$('#ovPay').hidden)charger()});
setInterval(()=>{if(document.visibilityState==='visible'&&$('#ovPay').hidden)charger()},30000);
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
})();
