import {defense} from './defense.js';
import {conquest} from './conquest.js';

// Neue Missionen werden hier registriert. Reine Daten im Spielstand, Regeln nur zur Laufzeit.
const registry=Object.freeze({conquest,defense});
export function missionRules(id='conquest') {
  const rules=Object.hasOwn(registry,id)?registry[id]:null;
  if(!rules)throw Error('Unbekannte Mission: '+id);
  return rules;
}
export function restoreMission(saved) {
  // Spielstände vor v291 besitzen kein Missionsfeld.
  const rules=missionRules(saved?.id??'conquest');
  if(saved?.version!=null&&saved.version!==rules.version)throw Error('Nicht unterstützte Missionsversion: '+saved.version);
  return rules.restore(saved);
}
