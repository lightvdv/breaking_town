import { chance, pick } from './rng';
import { cashActive } from './cash';
import { huntTargets, huntTemplates, startHunt, endHunt } from './hunt';
import { scopeOf } from './reporters';
import type { CardInstance, CardTemplate, Content, GameState, TruthLevel } from './types';

export const beats = ['facts', 'tabloid', 'investigation'] as const;
export type Beat = typeof beats[number];
export const specialists: Record<Beat, string> = { facts: 'sokolov', tabloid: 'volkova', investigation: 'lebedev' };
export const thresholds = [1, 3, 5, 7];
export const schoolCards: Record<Beat, string[]> = {
  facts: ['subscription', 'experts', 'newspaper_quality_1', 'job_ads', 'tv_guide', 'sports_page', 'gate_handout', 'paid_subscription'],
  tabloid: ['photographer', 'cartoonist', 'newsboys', 'gossip_column', 'trolls', 'tabloid_king', 'sponsor', 'radio_ads'],
  investigation: ['factory_desk', 'power_desk', 'health_desk', 'night_patrol', 'epidemiologist', 'city_hall_leaks', 'proofreader', 'factchecker_friend'],
};

interface SchoolOffer {
  beat: Beat;
  level: number;
  cards: string[];
}

interface Assignment {
  beat: Beat;
  due: number;
  started: number;
  author: string;
}

interface EditorialFocus {
  hunt: number;
  dig: number;
  target: string | null;
  progress: number;
}

export interface EditorialDesk {
  phase: 'assign' | 'edit';
  offers: SchoolOffer[];
  points: Record<Beat, number>;
  levels: Record<Beat, number>;
  jobs: Assignment[];
  events: CardInstance[];
  byline: Record<number, Beat>;
  filler: boolean;
  lead: number | null;
  focus: EditorialFocus;
}

const newFocus = (): EditorialFocus => ({ hunt: 0, dig: 0, target: null, progress: 0 });

export function newDesk(): EditorialDesk {
  return {
    phase: 'assign', offers: [], points: { facts: 0, tabloid: 0, investigation: 0 },
    levels: { facts: 0, tabloid: 0, investigation: 0 }, jobs: [], events: [],
    byline: {}, filler: false, lead: null, focus: newFocus(),
  };
}

function offerCards(state: GameState, beat: Beat, level: number): void {
  const desk = state.desk!;
  const reserved = new Set([...state.upgrades, ...desk.offers.flatMap(offer => offer.cards)]);
  const pool = schoolCards[beat].filter(id => !reserved.has(id));
  if (pool.length < 2) return;
  const first = pick(state.rng, pool);
  desk.offers.push({ beat, level, cards: [first, pick(state.rng, pool.filter(id => id !== first))] });
}

export function advanceSchools(state: GameState): void {
  const desk = state.desk!;
  for (const beat of beats) {
    while (desk.levels[beat] < thresholds.length && desk.points[beat] >= thresholds[desk.levels[beat]]) {
      desk.points[beat] -= thresholds[desk.levels[beat]];
      const level = ++desk.levels[beat];
      const author = specialists[beat];
      if (!state.reporters.includes(author)) {
        state.reporters.push(author);
        state.staff[author] = { xp: 0, loyalty: 100 };
      }
      offerCards(state, beat, level);
    }
  }
}

export function restoreSchools(state: GameState): void {
  const desk = state.desk;
  if (!desk) return;
  desk.focus ??= newFocus();
  if (desk.filler && desk.phase === 'edit') {
    const lead = state.hand.find(card => card.uid === desk.lead);
    if (lead) {
      lead.tier = 1;
      desk.byline[lead.uid] = 'facts';
      desk.filler = false;
    }
  }
  if (desk.offers) return;
  desk.offers = [];
  for (const beat of beats) {
    for (let level = 1; level <= desk.levels[beat]; level++) offerCards(state, beat, level);
  }
  advanceSchools(state);
}

export function chooseUpgrade(state: GameState, id: string): void {
  const desk = state.desk!;
  const offer = desk.offers[0];
  if (state.outcome || !offer?.cards.includes(id) || state.upgrades.includes(id)) return;
  state.upgrades.push(id);
  desk.offers.shift();
}

export function huntStories(c: Content, target: GameState['buildings'][number]): CardTemplate[] {
  return huntTemplates(c, target, t => !t.conflict && (t.source === 'rumor' || t.source === 'fact'));
}

export function digStories(state: GameState, c: Content, target: string | null): CardTemplate[] {
  if (!target) return [];
  const person = state.defenders.some(d => d.id === target);
  return c.cards.filter(t => t.source === 'investigation' && (person ? t.person : t.target === target && !t.person));
}

export function editorialFocus(state: GameState, c: Content): EditorialFocus {
  const desk = state.desk!;
  const focus = desk.focus ??= newFocus();
  const place = state.hunt && state.buildings[state.hunt.building];
  if (!place?.open || !huntStories(c, place).length) focus.hunt = 0;
  if (focus.target && !digStories(state, c, focus.target).length) {
    focus.target = null;
    focus.dig = focus.progress = 0;
  }
  return focus;
}

export function setEffort(state: GameState, c: Content, action: 'hunt' | 'dig', share: number): void {
  const desk = state.desk;
  if (!desk || state.outcome || desk.phase !== 'assign' || !Number.isFinite(share)) return;
  const focus = editorialFocus(state, c);
  if (action === 'hunt' ? !state.hunt : !focus.target) return;
  const other = action === 'hunt' ? focus.dig : focus.hunt;
  focus[action] = Math.min(100 - other, Math.max(0, Math.round(share)));
}

export function selectHunt(state: GameState, c: Content, target: number | null): void {
  const desk = state.desk;
  if (!desk || state.outcome || desk.phase !== 'assign') return;
  const place = target === null ? null : huntTargets(state).find(b => b.id === target);
  if (target !== null && (!place || !huntStories(c, place).length)) return;
  const focus = editorialFocus(state, c);
  if (state.hunt?.building !== target) endHunt(state);
  if (place) {
    startHunt(state, place.id);
    setEffort(state, c, 'hunt', focus.hunt || 10);
  } else focus.hunt = 0;
}

export function selectDig(state: GameState, c: Content, target: string | null): void {
  const desk = state.desk;
  if (!desk || state.outcome || desk.phase !== 'assign') return;
  if (target !== null && !digStories(state, c, target).length) return;
  const focus = editorialFocus(state, c);
  if (focus.target === target) return;
  focus.target = target;
  focus.progress = 0;
  if (target) setEffort(state, c, 'dig', focus.dig || 10);
  else focus.dig = 0;
}

function material(state: GameState, tpl: CardTemplate, author: string): CardInstance {
  return { uid: state.nextUid++, createdTurn: state.turn, templateId: tpl.id, baseTruth: tpl.baseTruth,
    soft: !!tpl.softTitles, scope: tpl.scope ?? 'local', tier: 1, reporterId: author };
}

export function prepareIssue(state: GameState, c: Content): void {
  const desk = state.desk!;
  if (state.outcome || desk.offers.length || desk.phase !== 'assign') return;
  const ready = [...state.hand];
  desk.byline = {};
  const add = (card: CardInstance, beat: Beat) => {
    ready.push(card);
    desk.byline[card.uid] = beat;
  };
  const write = (tpl: CardTemplate, beat: Beat, building?: number) => {
    const card = material(state, tpl, 'petrova');
    card.tier = beat === 'investigation' || desk.levels[beat] >= 2 ? 2 : 1;
    card.building = building;
    add(card, beat);
    return card;
  };

  const focus = editorialFocus(state, c);
  const place = state.hunt && state.buildings[state.hunt.building];
  if (place?.open && (cashActive(state, 'paparazzi') || (focus.hunt > 0 && chance(state.rng, focus.hunt / 100)))) {
    const pool = huntStories(c, place).filter(t => !ready.some(card => card.templateId === t.id));
    if (pool.length) {
      const oldest = Math.min(...pool.map(t => state.lastSeen[t.id] ?? -Infinity));
      const tpl = pick(state.rng, pool.filter(t => (state.lastSeen[t.id] ?? -Infinity) === oldest));
      state.lastSeen[tpl.id] = state.turn;
      write(tpl, 'tabloid', place.id);
    }
  }

  function findLocalNews(): void {
    const event = desk.events.find(card => card.scope === 'local' && !ready.some(found => found.templateId === card.templateId));
    if (event) {
      event.tier = desk.levels.facts >= 2 ? 2 : 1;
      add(event, 'facts');
    }
    else {
      const pool = c.cards.filter(t => t.source === 'fact' && scopeOf(t) === 'local' && !t.person && !t.conflict &&
        !t.arc && !t.response && !ready.some(card => card.templateId === t.id) &&
        (!t.requires || state.buildings.some(b => b.open && b.type === t.requires)));
      if (pool.length) {
        const tpl = pick(state.rng, pool);
        write(tpl, 'facts', state.buildings.find(b => b.open && b.type === tpl.requires)?.id);
      }
    }
  }
  const local = 100 - focus.hunt - focus.dig;
  if (local > 0 && chance(state.rng, local / 100)) findLocalNews();

  focus.progress += focus.dig;
  if (focus.target && focus.progress >= 100) {
    const tpl = pick(state.rng, digStories(state, c, focus.target));
    const card = write(tpl, 'investigation');
    if (tpl.person) card.person = focus.target;
    focus.progress -= 100;
  }

  // Finish timed assignments carried over from saves made before editorial focus.
  for (const job of desk.jobs.filter(j => j.due <= state.turn)) {
    const level = Math.min(2, desk.levels[job.beat]);
    if (!chance(state.rng, [0.76, 0.9, 1][level])) continue;
    const source = job.beat === 'facts' ? 'fact' : job.beat === 'tabloid' ? 'rumor' : 'investigation';
    const pool = c.cards.filter(t => t.source === source && !t.person && !t.conflict && !t.arc && !t.response &&
      !ready.some(card => card.templateId === t.id) &&
      (!t.requires || state.buildings.some(b => b.open && b.type === t.requires)));
    const event = job.beat === 'facts' && desk.events.find(card => !ready.some(found => found.uid === card.uid));
    if (!event && !pool.length) continue;
    const card = event || material(state, pick(state.rng, pool), job.author);
    card.reporterId = job.author;
    card.tier = job.beat === 'investigation' || level === 2 ? 2 : 1;
    add(card, job.beat);
  }
  desk.jobs = desk.jobs.filter(j => j.due > state.turn);
  if (!ready.length) findLocalNews();
  desk.filler = false;
  state.hand = ready;
  desk.lead = ready[0].uid;
  desk.phase = 'edit';
}

export function creditIssue(desk: EditorialDesk, uid: number, truth: TruthLevel): void {
  if (!desk.filler) {
    desk.points[truth === 0 ? 'facts' : 'tabloid']++;
    if (desk.byline[uid] === 'investigation') desk.points.investigation += 2;
  }
  desk.phase = 'assign';
  desk.lead = null;
}
