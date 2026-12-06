import { tr } from '../i18n';
import { buildingDefOf, groupOf } from '../sim/lookup';
import { defenderOf, personOf } from '../sim/resistance';
import type { BuildingType, Content, DefenderState } from '../sim/types';

/** Texts of the town's resistance and its defenders (CONCEPT.md §5.7). */

export function personName(c: Content, id: string): string {
  return personOf(c, id)?.name ?? id;
}

/** «Копать под Рустама», «компромат на Ирину Сергеевну». */
export function personAcc(c: Content, id: string): string {
  return personOf(c, id)?.nameAcc ?? personName(c, id);
}

/** What a standing defender does to the paper now, in numbers. */
export function defenderEffectLine(c: Content, d: DefenderState): string {
  const e = defenderOf(c, d.id).effect;
  const k = d.level * c.balance.defenderPowerMul;
  const pct = (v: number) => Math.round(Math.abs(v) * k * 100);
  const out: string[] = [];
  if (e.checkerMul) out.push(tr('фактчекеры проверяют чаще: +{0}%', pct(e.checkerMul)));
  if (e.scaryImpactMul) out.push(tr('страшные новости слабее: −{0}%', pct(e.scaryImpactMul)));
  if (e.wordOfMouthMul) out.push(tr('сарафанное радио слабее: −{0}%', pct(e.wordOfMouthMul)));
  if (e.lateExposureMul) out.push(tr('старая ложь всплывает чаще: +{0}%', pct(e.lateExposureMul)));
  if (e.crimeCoolMul) out.push(tr('криминальный жар остывает быстрее: +{0}%', pct(e.crimeCoolMul)));
  for (const [g, v] of Object.entries(e.groupChurn ?? {})) out.push(tr('читатели-{0} уходят: +{1}% в день', groupOf(c, g).name.toLowerCase(), pct(v ?? 0)));
  for (const [t, v] of Object.entries(e.stainTypeMul ?? {})) out.push(tr('травля «{0}» слабее: −{1}%', buildingDefOf(c, t as BuildingType).name.toLowerCase(), pct(v ?? 0)));
  return out.join(' · ');
}
