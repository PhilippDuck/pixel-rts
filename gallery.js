// Kartensammlung und Deckbau (#gallery): Reiter Sammlung/Mein Deck, Filter nach Kategorie, Seltenheit und Besitz,
// einfacher Modus (Prioritäten) und erweiterter Modus (Exemplare). Gültige Änderungen sofort in career.deckSettings,
// ungültige Zwischenstände in career.deckDraft. `G` liefert die Live-Werte aus game.js.
import { CARDS, CARD_START, CARD_UNLOCKS, MULT, TYPES } from './game-data.js';
import { isOrderCard } from './card-art.js';
import { deckStats, resolveDeck, DECK_SLOTS, DECK_TEMPLATES, templateSettings, addDeck, renameDeck, deleteDeck, selectDeck } from './deck.js';
export function createGallery(G) {
  let galTab = 'troops', galRarity = 'all', galOwned = 'all', galView = 'collection', deckDraft = null;
  const galPrefs = {collection:{tab:'troops',rarity:'all',owned:'all'},deck:{tab:'troops',rarity:'all',owned:'all'}};
  const PRIORITIES = { preferred: 'Bevorzugt', normal: 'Normal', rare: 'Selten', off: 'Deaktiviert' };
  const cloneDeckSettings = s => ({mode:s.mode||'simple',priorities:{...s.priorities},counts:{...s.counts}});
  const copySettings = () => cloneDeckSettings(G.career.deckDraft || G.career.deckSettings);
  const deckStage = () => G.career.wins + 1;
  // Breitbild (v371): Sammlung links, Deck rechts dauerhaft daneben; Shop als Knopf oben. Handy: Shop als Knopf, Reiter als Leiste unten.
  const WIDE_GAL = matchMedia('(min-width:1024px) and (min-height:600px)'), wide = () => WIDE_GAL.matches;
  let shopOpen = false;
  const prioritySelect = (id, settings) => {
    const p=settings.priorities[id]||'normal';
    return `<select data-deck-priority="${id}" data-priority="${p}" aria-label="Priorität für ${CARDS[id].name}">${Object.entries(PRIORITIES).map(([v,label])=>`<option value="${v}"${p===v?' selected':''}>${label}</option>`).join('')}</select>`;
  };
  // Jede gültige Änderung ist sofort aktiv. Ungültige Zwischenstände werden separat
  // gespeichert, damit man auch bei Mindest-/Maximalgröße mehrere Karten tauschen kann.
  function applyDeckDraft() {
    const stats=deckStats(resolveDeck(G.career.deck,deckDraft,deckStage()),deckStage());
    if(stats.errors.length)G.career.deckDraft=cloneDeckSettings(deckDraft);
    else {G.career.deckSettings=cloneDeckSettings(deckDraft);delete G.career.deckDraft;}
    G.saveCareer();G.renderRushTitle();G.renderReward();renderGallery();
  }
  function switchGallery(view,id=null) {
    galPrefs[galView]={tab:galTab,rarity:galRarity,owned:galOwned};
    const focus=wide()&&view==='deck'?id:null;if(wide())view='collection';
    galView=view;const pref=galPrefs[view];
    galTab=id?(isOrderCard(CARDS[id])?'orders':'troops'):pref.tab;
    galRarity=id?'all':pref.rarity;galOwned=pref.owned;
    deckDraft=view==='deck'||wide()?copySettings():null;
    G.$('gallery').hidden=false;G.$('galGrid').scrollTop=0;
    if((view==='deck'||wide())&&G.career.deckDraft&&!deckStats(resolveDeck(G.career.deck,deckDraft,deckStage()),deckStage()).errors.length)applyDeckDraft();
    else renderGallery();
    if(id)G.$('galGrid').querySelector(`[data-deck-id="${id}"]`)?.scrollIntoView({block:'nearest'});
    if(focus){const r=G.$('deckSide').querySelector(`[data-side-id="${focus}"]`);if(r){r.scrollIntoView({block:'nearest'});r.classList.add('flash');setTimeout(()=>r.classList.remove('flash'),900);}}
  }
  function openDeck(id=null){switchGallery('deck',id);}
  function openCollection(){switchGallery('collection');}
  function renderGallery() {
    const editing=galView==='deck',w=wide()&&!!deckDraft,deckOn=editing||w,settings=deckOn?deckDraft:G.career.deckSettings;
    G.$('gallery').dataset.view=galView;G.$('gallery').classList.toggle('galWide',w);G.$('gallery').classList.toggle('shopOpen',shopOpen);
    G.$('deckControls').hidden=!deckOn;G.$('galOwned').hidden=editing;
    if(deckOn){const ds=G.career.decks;G.$('deckSlot').innerHTML=ds.map((d,i)=>`<option value="${i}"${i===G.career.deckActive?' selected':''}>${d.name}</option>`).join('');G.$('deckNew').disabled=ds.length>=DECK_SLOTS;G.$('deckDelete').disabled=ds.length<=1;}
    G.$('galRarity').value=galRarity;G.$('galOwned').value=galOwned;
    for(const b of document.querySelectorAll('#galView button'))b.setAttribute('aria-selected',b.dataset.view===galView);
    for(const b of document.querySelectorAll('#deckMode button'))b.setAttribute('aria-selected',b.dataset.mode===settings.mode);
    for(const b of document.querySelectorAll('#galTabs button'))b.setAttribute('aria-selected',b.dataset.tab===galTab);
    const ids=[...CARD_START,...CARD_UNLOCKS],have=id=>!!G.career.deck[id],ownedCount=ids.filter(have).length;
    const deck=resolveDeck(G.career.deck,settings,deckStage()),stats=deckStats(deck,deckStage());
    G.$('galCount').textContent=`Stufe ${deckStage()} · ${ownedCount} von ${ids.length} entdeckt`;
    G.$('galCollectionTab').textContent=`${ownedCount}/${ids.length}`;
    G.$('galDeckTab').textContent=`${editing?stats.total:G.activeDeckSize()}/${stats.max}`;
    G.$('deckCapacity').textContent=`${stats.total} / ${stats.max} Karten`;
    G.$('deckUnitCount').textContent=`${stats.troops} Einheiten · ${stats.total-stats.troops} übrige · ${stats.gear}/3 Einsätze`;
    G.$('deckMeterFill').style.width=Math.min(100,stats.total/stats.max*100)+'%';
    G.$('deckMeterFill').classList.toggle('invalid',!!stats.errors.length);
    G.$('deckStatus').textContent=stats.errors.length?`${stats.errors.join(' · ')}. Letztes gültiges Deck bleibt aktiv.`:settings.mode==='manual'?'✓ Automatisch gespeichert · Exemplare direkt wählen':'✓ Automatisch gespeichert · Priorität je Karte wählen';
    G.$('deckStatus').classList.toggle('invalid',!!stats.errors.length);
    G.$('deckRevert').hidden=!stats.errors.length;
    G.$('deckHints').innerHTML=deckOn?deckHints(deck):'';
    G.$('deckReset').hidden=settings.mode==='simple'&&!Object.values(settings.priorities||{}).some(p=>p!=='normal');
    const category=id=>isOrderCard(CARDS[id])?'orders':'troops';
    for(const [tab,el] of [['troops','galTroopCount'],['orders','galOrderCount']]){
      const list=ids.filter(id=>category(id)===tab);
      G.$(el).textContent=editing?list.reduce((n,id)=>n+(deck[id]||0),0):list.filter(have).length+'/'+list.length;
    }
    const all=ids.filter(id=>category(id)===galTab&&(galRarity==='all'||CARDS[id].rarity===galRarity));
    const recent=new Set(G.career.recentCards);
    const visible=all.filter(id=>editing?have(id):galOwned==='all'||(galOwned==='owned'&&have(id))||(galOwned==='locked'&&!have(id))||(galOwned==='new'&&have(id)&&recent.has(id)));
    G.$('galReward').innerHTML=editing?'':G.rewardHtml(false);
    const coins=G.career.coins||0,sb=G.$('galShopBtn');sb.hidden=editing;sb.innerHTML=`<span>Booster-Shop</span><b>${coins.toLocaleString('de-DE')} Sold</b>`;sb.setAttribute('aria-expanded',String(shopOpen));
    const grid=G.$('galGrid'),scroll=grid.scrollTop;
    grid.classList.toggle('deckEditing',editing);
    grid.innerHTML=visible.map(id=>{
      const owned=G.career.deck[id]||0,count=deck[id]||0,c=CARDS[id];
      const tile=G.cardTile(id,'',!owned,owned,false,owned&&recent.has(id));
      if(!owned)return tile;
      if(c.stance)return `<div class="deckItem stanceItem" data-deck-id="${id}">${tile}<small class="deckNote">${['gather','assault'].includes(c.stance)?'Auftrag':'Haltung'} · immer verfügbar</small></div>`;
      if(w&&!editing){const cap=Math.min(owned,G.cardCap(id)),full=settings.mode==='manual'?count>=cap:count>0;
        return `<div class="deckItem ${count?'inDeck':''}" data-deck-id="${id}" draggable="true">${tile}<button class="deckAdd" data-deck-add="${id}" ${full?'disabled':''} aria-label="${c.name} ins Deck"><span>${count?'✓ '+count+' im Deck':'Nicht im Deck'}</span><b aria-hidden="true">${full?'✓':'+'}</b></button></div>`;}
      const control=!editing?`<button class="deckEditOne" data-deck-open="${id}" aria-label="${c.name} im Deck bearbeiten"><span>${count?'×'+count+' im Deck':'Nicht im Deck'}</span><span aria-hidden="true">›</span></button>`:
        settings.mode==='manual'?`<div class="deckStepper"><button data-deck-step="-1" data-id="${id}" aria-label="${c.name} entfernen" ${count===0?'disabled':''}>−</button><b>${count}<small> / ${owned}</small></b><button data-deck-step="1" data-id="${id}" aria-label="${c.name} hinzufügen" ${count>=Math.min(owned,G.cardCap(id))?'disabled':''}>+</button></div>`:
        `<div class="deckPriority"><span class="deckNote">${count} im Deck</span>${prioritySelect(id,settings)}</div>`;
      return `<div class="deckItem ${editing&&!count?'inactiveCard':''}" data-deck-id="${id}">${tile}${control}</div>`;
    }).join('')||'<div class="galEmpty">Keine Karten für diese Auswahl.</div>';
    grid.scrollTop=scroll;
    renderDeckSide(w,settings,deck);
  }
  // Deck-Analyse (v372): Gattungen zählen und je Grundbedrohung prüfen, ob mindestens eine Karte klar dagegen hilft (MULT ≥ 1.5).
  const THREATS=[['tank','Panzer'],['soldier','Infanterie'],['plane','Flieger'],['destroyer','Schiffe']];
  function deckHints(deck){
    const types=[],doms={ground:0,air:0,sea:0};
    for(const [id,n] of Object.entries(deck)){if(!n)continue;const c=CARDS[id];if(!c)continue;
      for(const [ty] of c.units||[]){types.push(ty);doms[TYPES[ty]?.dom||'ground']+=n;}
      if(c.build&&MULT[c.build]){types.push(c.build);doms.ground+=n;}}
    const counters=THREATS.map(([th,name])=>[name,types.filter(ty=>(MULT[ty]?.[th]||0)>=1.5)]);
    const chips=[`<span class="dh">Boden ${doms.ground}</span>`,`<span class="dh">Luft ${doms.air}</span>`,`<span class="dh">See ${doms.sea}</span>`];
    const gaps=counters.filter(([,l])=>!l.length).map(([n])=>n);
    for(const n of gaps)chips.push(`<span class="dh warn" data-tip="Keine Karte im Deck ist klar stark gegen ${n}.">kein Konter gegen ${n}</span>`);
    if(!doms.sea)chips.push(`<span class="dh warn" data-tip="Bohrinseln und Küstentürme erobern nur Schiffe.">keine Schiffe für Bohrinseln</span>`);
    if(!doms.air)chips.push(`<span class="dh warn" data-tip="Ohne Flieger fehlt schnelle Aufklärung und Hilfe gegen Panzer aus der Luft.">keine Flieger</span>`);
    if(!gaps.length&&doms.sea&&doms.air)chips.push('<span class="dh ok">✓ Konter gegen alle Grundtypen</span>');
    return chips.join('');
  }
  // Breitbild: Deck-Leiste rechts mit allen Karten im Deck (Einfach: Priorität als Schalter, Erweitert: Exemplare −/+)
  const SIDE_PRIO=[['preferred','Bevorzugt'],['normal','Normal'],['rare','Selten'],['off','Aus']];
  function renderDeckSide(w,settings,deck){
    const el=G.$('deckSide');if(!w){el.innerHTML='';return;}
    const ids=[...CARD_START,...CARD_UNLOCKS].filter(id=>G.career.deck[id]&&!CARDS[id].stance);
    const inDeck=settings.mode==='manual'?ids.filter(id=>(deck[id]||0)>0):ids.filter(id=>(deck[id]||0)>0||((settings.priorities[id]||'normal')!=='off'&&(settings.priorities[id]||'normal')!=='normal'));
    const row=id=>{const c=CARDS[id],n=deck[id]||0,p=settings.priorities[id]||'normal',cap=Math.min(G.career.deck[id],G.cardCap(id));
      const ctl=settings.mode==='manual'?`<span class="sideStep"><button data-deck-step="-1" data-id="${id}" aria-label="${c.name} entfernen" ${n===0?'disabled':''}>−</button><b>${n}</b><button data-deck-step="1" data-id="${id}" aria-label="${c.name} hinzufügen" ${n>=cap?'disabled':''}>+</button></span>`:
        `<span class="sidePrio" role="radiogroup" aria-label="Priorität für ${c.name}">${SIDE_PRIO.map(([v,l])=>`<button role="radio" data-side-prio="${v}" data-id="${id}" aria-checked="${p===v}">${l}</button>`).join('')}</span>`;
      return `<div class="sideRow${n?'':' sideOff'}" data-side-id="${id}"><img src="${G.cardImg(c)}" alt=""><span class="sideName"><b>${c.name}</b><small>${n?n+' im Deck':'nicht im Deck'}</small></span>${ctl}</div>`;};
    const troops=inDeck.filter(id=>!isOrderCard(CARDS[id])),orders=inDeck.filter(id=>isOrderCard(CARDS[id]));
    el.innerHTML=`<b class="sideHead">Truppen</b>${troops.map(row).join('')||'<small class="sideEmpty">Noch keine Truppen im Deck</small>'}<b class="sideHead">Befehle und Einsätze</b>${orders.map(row).join('')||'<small class="sideEmpty">Keine</small>'}<small class="sideHint">Karten mit „+“ oder per Ziehen aus der Sammlung hinzufügen</small>`;
  }
  // „+“ an einer Sammlungskarte bzw. Ablegen auf der Deck-Leiste: Erweitert ein Exemplar mehr, Einfach Priorität so, dass sie ins Deck kommt
  function addToDeck(id){
    if(!deckDraft||!G.career.deck[id]||CARDS[id].stance)return;
    if(deckDraft.mode==='manual'){const n=deckDraft.counts[id]||0;deckDraft.counts[id]=Math.min(G.career.deck[id],G.cardCap(id),n+1);}
    else{const p=deckDraft.priorities[id]||'normal';deckDraft.priorities[id]=p==='off'||p==='rare'?'normal':'preferred';}
    G.uiSfx?.('select');applyDeckDraft();
    const r=G.$('deckSide').querySelector(`[data-side-id="${id}"]`);if(r){r.scrollIntoView({block:'nearest'});r.classList.add('flash');setTimeout(()=>r.classList.remove('flash'),900);}
  }
  G.$('deckSide').addEventListener('click',e=>{
    const p=e.target.closest('[data-side-prio]');if(p&&deckDraft){deckDraft.priorities[p.dataset.id]=p.dataset.sidePrio;G.uiSfx?.('select');applyDeckDraft();return;}
    const b=e.target.closest('[data-deck-step]');if(!b||!deckDraft||b.disabled)return;
    const id=b.dataset.id,n=deckDraft.counts[id]||0;deckDraft.counts[id]=Math.max(0,Math.min(G.career.deck[id],G.cardCap(id),n+Number(b.dataset.deckStep)));applyDeckDraft();
  });
  G.$('galGrid').addEventListener('dragstart',e=>{const it=e.target.closest?.('[data-deck-id][draggable]');if(!it)return;e.dataTransfer.setData('text/plain',it.dataset.deckId);e.dataTransfer.effectAllowed='copy';G.$('deckPane').classList.add('dropReady');});
  G.$('galGrid').addEventListener('dragend',()=>G.$('deckPane').classList.remove('dropReady','dropOver'));
  G.$('deckPane').addEventListener('dragover',e=>{if(!G.$('deckPane').classList.contains('dropReady'))return;e.preventDefault();e.dataTransfer.dropEffect='copy';G.$('deckPane').classList.add('dropOver');});
  G.$('deckPane').addEventListener('dragleave',e=>{if(!G.$('deckPane').contains(e.relatedTarget))G.$('deckPane').classList.remove('dropOver');});
  G.$('deckPane').addEventListener('drop',e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');G.$('deckPane').classList.remove('dropReady','dropOver');if(id)addToDeck(id);});
  G.$('galShopBtn').addEventListener('click',()=>{shopOpen=!shopOpen;G.uiSfx?.('select');renderGallery();});
  WIDE_GAL.addEventListener('change',()=>{if(!G.$('gallery').hidden)switchGallery(galView);});
  G.$('tDeck').addEventListener('click',()=>openCollection());
  G.$('galView').addEventListener('click',e=>{const b=e.target.closest('[data-view]');if(b&&b.dataset.view!==galView)switchGallery(b.dataset.view);});
  G.$('deckMode').addEventListener('click',e=>{
    const b=e.target.closest('[data-mode]');if(!b||!deckDraft||b.dataset.mode===deckDraft.mode)return;
    if(b.dataset.mode==='simple'&&manualDiffers()){G.$('deckModeWarn').hidden=false;G.$('deckModeKeep').focus();return;} // Hinweis: eigene Exemplar-Auswahl fällt weg (v365)
    setDeckMode(b.dataset.mode);
  });
  function setDeckMode(mode){if(mode==='manual')deckDraft.counts=resolveDeck(G.career.deck,deckDraft,deckStage());deckDraft.mode=mode;applyDeckDraft();}
  // Weicht die erweiterte Auswahl von dem ab, was der einfache Modus zusammenstellen würde?
  function manualDiffers(){const st=deckStage(),a=resolveDeck(G.career.deck,deckDraft,st),b=resolveDeck(G.career.deck,{...deckDraft,mode:'simple'},st);return [...new Set([...Object.keys(a),...Object.keys(b)])].some(id=>(a[id]||0)!==(b[id]||0));}
  G.$('deckModeKeep').addEventListener('click',()=>{G.$('deckModeWarn').hidden=true;});
  G.$('deckModeGo').addEventListener('click',()=>{G.$('deckModeWarn').hidden=true;if(deckDraft)setDeckMode('simple');});
  G.$('deckReset').addEventListener('click',()=>{deckDraft={mode:'simple',priorities:{},counts:{}};applyDeckDraft();});
  G.$('deckRevert').addEventListener('click',()=>{deckDraft=cloneDeckSettings(G.career.deckSettings);applyDeckDraft();});
  G.$('galGrid').addEventListener('click',e=>{
    const add=e.target.closest('[data-deck-add]');if(add){if(!add.disabled)addToDeck(add.dataset.deckAdd);return;}
    const open=e.target.closest('[data-deck-open]');if(open){openDeck(open.dataset.deckOpen);return;}
    const b=e.target.closest('[data-deck-step]');if(!b||!deckDraft||b.disabled)return;
    const id=b.dataset.id,count=deckDraft.counts[id]||0;
    deckDraft.counts[id]=Math.max(0,Math.min(G.career.deck[id],G.cardCap(id),count+Number(b.dataset.deckStep)));applyDeckDraft();
  });
  G.$('galGrid').addEventListener('change',e=>{const b=e.target;if(b.dataset.deckPriority&&deckDraft){deckDraft.priorities[b.dataset.deckPriority]=b.value;applyDeckDraft();}});
  G.$('galRarity').addEventListener('change',e=>{galRarity=e.target.value;G.$('galGrid').scrollTop=0;renderGallery();});
  G.$('galOwned').addEventListener('change',e=>{galOwned=e.target.value;G.$('galGrid').scrollTop=0;renderGallery();});
  G.$('galTabs').addEventListener('click',e=>{const b=e.target.closest('[data-tab]');if(b){galTab=b.dataset.tab;G.$('galGrid').scrollTop=0;renderGallery();}});
  // ---------- Mehrere Decks (v366): wählen, neu (Kopie/Vorlage), umbenennen, löschen ----------
  let slotDlg=null;
  function openSlotDlg(kind){
    const d=G.career.decks[G.career.deckActive],dlg=G.$('deckSlotDlg');slotDlg=kind;
    G.$('deckSlotT').textContent=kind==='new'?'Neues Deck':kind==='rename'?'Deck umbenennen':'Deck löschen?';
    G.$('deckSlotP').textContent=kind==='new'?`Gib dem Deck einen Namen, z. B. „Luftwaffe“. Höchstens ${DECK_SLOTS} Decks.`:kind==='delete'?`„${d.name}“ wird gelöscht. Deine Karten bleiben in der Sammlung.`:'';
    G.$('deckSlotP').hidden=kind==='rename';
    const name=G.$('deckSlotName');name.hidden=kind==='delete';name.value=kind==='rename'?d.name:'';name.placeholder=kind==='new'?'Deck '+(G.career.decks.length+1):'';
    const tpl=G.$('deckSlotTpl');tpl.hidden=kind!=='new';tpl.innerHTML=Object.entries(DECK_TEMPLATES).map(([k,v])=>`<option value="${k}">${v}</option>`).join('');
    const ok=G.$('deckSlotOk');ok.textContent=kind==='new'?'Anlegen':kind==='rename'?'Speichern':'Löschen';ok.className=kind==='delete'?'danger':'primary';
    dlg.hidden=false;(kind==='delete'?G.$('deckSlotCancel'):name).focus();
  }
  function slotDone(){G.$('deckSlotDlg').hidden=true;slotDlg=null;deckDraft=G.$('gallery').hidden?null:copySettings();G.saveCareer();G.renderRushTitle();renderGallery();}
  G.$('deckSlot').addEventListener('change',e=>{if(selectDeck(G.career,+e.target.value)){G.uiSfx?.('select');slotDone();}});
  G.$('deckNew').addEventListener('click',()=>openSlotDlg('new'));
  G.$('deckRename').addEventListener('click',()=>openSlotDlg('rename'));
  G.$('deckDelete').addEventListener('click',()=>openSlotDlg('delete'));
  G.$('deckSlotCancel').addEventListener('click',()=>{G.$('deckSlotDlg').hidden=true;slotDlg=null;});
  G.$('deckSlotOk').addEventListener('click',()=>{
    const c=G.career,name=G.$('deckSlotName').value;
    if(slotDlg==='new')addDeck(c,name,templateSettings(c.deck,G.$('deckSlotTpl').value,deckDraft||c.deckSettings,deckStage()));
    else if(slotDlg==='rename')renameDeck(c,c.deckActive,name);
    else if(slotDlg==='delete')deleteDeck(c,c.deckActive);
    slotDone();
  });
  G.$('deckSlotName').addEventListener('keydown',e=>{if(e.key==='Enter')G.$('deckSlotOk').click();if(e.key==='Escape')G.$('deckSlotCancel').click();});
  G.$('bGalClose').addEventListener('click',()=>{G.$('deckSlotDlg').hidden=true;G.$('deckModeWarn').hidden=true;G.$('gallery').hidden=true;deckDraft=null;shopOpen=false;G.renderRushTitle();});
  // laufende Kurzzeit-Befehle mit Restzeit in echten Sekunden (bei der aktuellen Spielgeschwindigkeit), dazu ein laufender Aufklärungsflug

  return { openDeck, openCollection, renderGallery, deckStage };
}
