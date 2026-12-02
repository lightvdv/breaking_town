import { chance, pick } from './rng';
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
}

export function newDesk(): EditorialDesk {
  return {
    phase: 'assign', offers: [], points: { facts: 0, tabloid: 0, investigation: 0 },
    levels: { facts: 0, tabloid: 0, investigation: 0 }, jobs: [], events: [],
    byline: {}, filler: false, lead: null,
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
  if (!desk || desk.offers) return;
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

export function authorFor(state: GameState, beat: Beat): string {
  return state.desk!.levels[beat] ? specialists[beat] : 'petrova';
}

export function duration(state: GameState, beat: Beat): number {
  return beat === 'investigation' ? Math.max(1, 3 - state.desk!.levels[beat]) : 1;
}

export function assign(state: GameState, beat: Beat): void {
  const desk = state.desk!;
  const author = authorFor(state, beat);
  if (state.outcome || desk.phase !== 'assign' || desk.offers.length || desk.jobs.some(j => j.author === author)) return;
  desk.jobs.push({ beat, author, started: state.turn, due: state.turn + duration(state, beat) - 1 });
}

function material(state: GameState, tpl: CardTemplate, author: string): CardInstance {
  return { uid: state.nextUid++, createdTurn: state.turn, templateId: tpl.id, baseTruth: tpl.baseTruth,
    soft: !!tpl.softTitles, scope: tpl.scope ?? 'local', tier: 1, reporterId: author };
}

export function prepareIssue(state: GameState, c: Content): void {
  const desk = state.desk!;
  if (state.outcome || desk.offers.length || desk.phase !== 'assign') return;
  const ready: CardInstance[] = [];
  desk.byline = {};
  for (const job of desk.jobs.filter(j => j.due <= state.turn)) {
    const level = Math.min(2, desk.levels[job.beat]);
    if (!chance(state.rng, [0.76, 0.9, 1][level])) continue;
    const source = job.beat === 'facts' ? 'fact' : job.beat === 'tabloid' ? 'rumor' : 'investigation';
    const pool = c.cards.filter(t => t.source === source && !t.person && !t.conflict && !t.arc && !t.response &&
      (!t.requires || state.buildings.some(b => b.open && b.type === t.requires)));
    const event = job.beat === 'facts' && desk.events.shift();
    if (!event && !pool.length) continue;
    const card = event || material(state, pick(state.rng, pool), job.author);
    card.reporterId = job.author;
    card.tier = job.beat === 'investigation' || level === 2 ? 2 : 1;
    ready.push(card);
    desk.byline[card.uid] = job.beat;
  }
  desk.jobs = desk.jobs.filter(j => j.due > state.turn);
  desk.filler = ready.length === 0;
  if (desk.filler) {
    const briefs = c.cards.filter(t => t.source === 'fact' && !t.requires && !t.arc && !t.response && !t.conflict);
    ready.push(material(state, pick(state.rng, briefs), 'petrova'));
    ready[0].tier = 0;
  }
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
