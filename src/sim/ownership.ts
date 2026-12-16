import type { BuildingType, CardInstance, Content, GroupId } from './types';
import { createRng, pick } from './rng';

export type Focus = { kind: 'city' } | { kind: 'hunt'; lot: number }
  | { kind: 'conflict'; against: GroupId; readers: GroupId };

export interface Lot {
  type: BuildingType;
  name: string;
  value: number;
  income: number;
}

const rates: Record<BuildingType, [number, number]> = {
  home: [320, 22], factory: [1450, 135], shop: [540, 42], entertainment: [610, 52],
  hospital: [920, 68], cityHall: [1250, 85], police: [850, 58], factCheckers: [680, 48],
};

export function properties(c: Content): Lot[] {
  return c.buildings.flatMap(b => Array.from({ length: b.count }, (_, i) => {
    const [value, income] = rates[b.type];
    const suffix = b.names?.[i] ?? (b.count > 1 ? '#' + (i + 1) : '');
    return { type: b.type, name: [b.name, suffix].join(' ').trim(), value, income };
  }));
}

export interface Town {
  day: number;
  cash: number;
  decline: number;
  trust: number;
  resistance: number;
  owned: number[];
  damage: number[];
  focus: Focus;
  story?: CardInstance;
  last?: { story: CardInstance; spin: number; sales: number; rent: number; decline: number; blocked?: number; boycott?: number; negative?: boolean };
}

export function newTown(lots: Lot[]): Town {
  return {
    day: 1, cash: 350, decline: 0, trust: 75, resistance: 0, owned: [], damage: lots.map(() => 0),
    focus: { kind: 'city' },
  };
}

export function price(town: Town, lots: Lot[], id: number): number {
  return Math.round(lots[id].value * (1 - town.decline * 0.007) * (1 - town.damage[id] / 100));
}

export function income(town: Town, lots: Lot[]): number {
  return town.owned.reduce((sum, id) => sum + lots[id].income, 0);
}

export function buy(town: Town, lots: Lot[], id: number): boolean {
  if (!Number.isInteger(id) || !lots[id] || town.owned.includes(id)) return false;
  const cost = price(town, lots, id);
  if (cost > town.cash) return false;
  town.cash -= cost;
  town.owned.push(id);
  return true;
}

export function search(town: Town, lots: Lot[], c: Content): void {
  if (town.story || town.owned.length === lots.length) return;
  const focus = town.focus;
  if (focus.kind === 'conflict' && focus.against === focus.readers) return;
  const pool = c.cards.filter(card => {
    if (!card.titles[0] || !card.titles[2] || card.id.startsWith('arc_')) return false;
    if (focus.kind === 'conflict') return card.conflict === 'any';
    if (card.conflict || card.scope === 'global' || !['event', 'fact'].includes(card.source)) return false;
    return focus.kind === 'city' || card.requires === lots[focus.lot].type;
  });
  const fresh = pool.filter(card => card.id !== town.last?.story.templateId);
  const template = pick(createRng(town.day * 7919), fresh.length ? fresh : pool);
  town.story = {
    uid: town.day, createdTurn: town.day, templateId: template.id, tier: 1,
    baseTruth: 0, scope: 'local', reporterId: '',
    conflict: focus.kind === 'conflict' ? [focus.against, focus.readers] : undefined,
    building: focus.kind === 'hunt' ? focus.lot : undefined,
  };
}

export function forecast(town: Town, lots: Lot[], c: Content, spin: number) {
  const template = c.cards.find(card => card.id === town.story?.templateId)!;
  const interest = town.focus.kind === 'conflict' ? 30 : town.focus.kind === 'hunt' ? 15 : 0;
  const effect = template.effects[0]?.type;
  const negative = spin > 0 || town.focus.kind !== 'city' || (!!effect && effect !== 'moodUp');
  // An issue faces the resistance built by previous issues.
  const opposition = negative ? town.resistance : 0;
  const demand = Math.round(35 + town.trust + template.engagement * 50 + interest + spin * 20);
  const boycott = opposition >= 50 ? Math.round(demand * 0.25) : 0;
  const copies = demand - boycott;
  const pressure = (town.focus.kind === 'conflict' ? 4 : 1) + spin * 3;
  const unopposed = Math.min(100 - town.decline, pressure);
  const decline = Math.min(unopposed, Math.round(pressure * (1 - opposition / 100)));
  const blocked = unopposed - decline;
  const discount = town.focus.kind === 'hunt'
    ? Math.min(50 - town.damage[town.focus.lot], Math.round((spin ? 25 : 10) * (1 - opposition / 100))) : 0;
  const resistance = Math.max(0, Math.min(80, town.resistance + (negative ? (spin ? 20 : 10) : -25)));
  const trust = Math.min(100, Math.max(10, town.trust + (spin ? -12 : 7)));
  return { sales: copies * 2, rent: income(town, lots), decline, trust, copies,
    discount, resistance, blocked, boycott, negative };
}

export function printIssue(town: Town, lots: Lot[], c: Content, spin: 0 | 2): void {
  if (!town.story || town.owned.length === lots.length) return;
  const { sales, rent, decline, trust, discount, resistance, blocked, boycott, negative } = forecast(town, lots, c, spin);
  town.last = { story: town.story, spin, sales, rent, decline, blocked, boycott, negative };
  town.trust = trust;
  town.resistance = resistance;
  town.decline += decline;
  town.cash += sales + rent;
  if (town.focus.kind === 'hunt') town.damage[town.focus.lot] += discount;
  town.day++;
  delete town.story;
}
