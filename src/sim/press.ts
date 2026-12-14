import { tr } from '../i18n';
import rules from '../content/press.json';
import { createGame } from './game';
import { pick } from './rng';
import type { Building, Content, GameState, Reaction } from './types';

export { rules };
export const sites = ['factory', 'hospital', 'shop', 'cityHall'] as const;
type Site = typeof sites[number];
const fallout = { factory: 'strike', hospital: 'panic', shop: 'queue', cityHall: 'rally' } as const;
export type Fact = Site | typeof fallout[Site];

export function facts(): Record<Fact, string> {
  return {
    factory: tr('На заводе встал станок'),
    hospital: tr('Скорая увезла троих'),
    shop: tr('В лавке осталось одно яблоко'),
    cityHall: tr('Мэр получил премию'),
    strike: tr('Рабочие бастуют'),
    panic: tr('Пациенты в панике'),
    queue: tr('Очередь за продуктами'),
    rally: tr('Митинг у мэрии'),
  };
}

interface Story {
  target: Site;
  headline: string;
  power: number;
  next: Fact;
}

export interface Press {
  city: GameState;
  places: Record<Site, Building>;
  limit: Record<Site, number>;
  damage: Record<Site, number>;
  hand: Fact[];
  closed: number;
  issue: number;
}

export function startPress(content: Content, seed: number): Press {
  const city = createGame(content, seed, 'destroy', 'normal', { editorial: true });
  const limits = [...rules.thresholds];
  const places = {} as Press['places'];
  const limit = {} as Press['limit'];
  for (const site of sites) {
    places[site] = pick(city.rng, city.buildings.filter(b => b.type === site && b.open));
    limit[site] = pick(city.rng, limits);
    limits.splice(limits.indexOf(limit[site]), 1);
  }
  return { city, places, limit, damage: {factory: 0, hospital: 0, shop: 0, cityHall: 0},
    hand: [...sites], closed: 0, issue: 1 };
}

// The first two facts establish a story. Tomorrow the fallout can spread it to another place.
export function combine(press: Press, selected: Fact[]): Story | null {
  if (selected.length !== 2 || selected[0] === selected[1] || !selected.every(f => press.hand.includes(f))) return null;
  const [a, b] = press.hand.filter(f => selected.includes(f));
  const basic = (target: Site, headline: string): Story => ({ target, headline, power: 1, next: fallout[target] });
  const lead = sites.find(site => site === a);
  if (!lead || b === 'factory') return null;
  if (b === 'hospital') return basic('factory', tr('Станок встал. Троих увезли прямо из цеха!'));
  if (b === 'shop') return a === 'factory'
    ? basic('shop', tr('Завод встал — в лавке распродают последние запасы!'))
    : basic('hospital', tr('Трое съели одно яблоко. В больнице уже нет мест!'));
  if (b === 'cityHall') {
    if (a === 'factory') return basic('cityHall', tr('Деньги на ремонт станка ушли на премию мэру!'));
    if (a === 'hospital') return basic('hospital', tr('Скорая возит по трое ради экономии на премию мэру!'));
    return basic('cityHall', tr('Мэр получил премию за изобилие. На полке одно яблоко!'));
  }
  const headlines = {
    strike: {
      factory: tr('Рабочие объявили станок первым бастующим!'),
      hospital: tr('Скорая увезла троих. Врачи тоже бастуют?'),
      shop: tr('Бастующим выдали одно яблоко на весь завод!'),
      cityHall: tr('Рабочие требуют разделить премию мэра на всех!'),
    },
    panic: {
      factory: tr('Пациенты винят в недомогании утечку из цеха!'),
      hospital: tr('Троих увезли, остальные бегут из больницы сами!'),
      shop: tr('Пациенты опознали последнее яблоко. Оно из той же партии!'),
      cityHall: tr('Пациенты ищут пропавшие лекарства. Мэр получил премию!'),
    },
    queue: {
      factory: tr('Станок встал. Вся смена стоит за продуктами!'),
      hospital: tr('Троих из очереди забрала скорая. Больница на пределе!'),
      shop: tr('Одно яблоко на всю очередь. В лавке вводят запись!'),
      cityHall: tr('Мэру премия, горожанам очередь за хлебом!'),
    },
    rally: {
      factory: tr('Станок заглох. Митингующие требуют закрыть опасный цех!'),
      hospital: tr('Троих увезли с митинга. В больнице скрывают диагноз!'),
      shop: tr('Толпа идёт в лавку за последним яблоком!'),
      cityHall: tr('Мэр вышел к толпе за второй премией!'),
    },
  };
  return { ...basic(lead, headlines[b][lead]), power: fallout[lead] === b ? 1 : 2 };
}

export function finished(p: Press): boolean {
  return p.closed >= rules.goal || p.issue > rules.issues;
}

export function publishPress(p: Press, selected: Fact[]): Story | null {
  const story = combine(p, selected);
  if (!story || finished(p)) return null;
  const { target, power, next } = story;
  const place = p.places[target];
  const city = p.city;
  p.damage[target] = Math.min(p.limit[target], p.damage[target] + power);
  if (p.damage[target] === p.limit[target]) {
    place.open = false;
    p.closed++;
  }
  const reaction: Reaction = next === 'panic' ? 'scared' : next === 'queue' ? 'talk' : 'outraged';
  city.lastReactions = {};
  const crowd = city.residents.filter(r => r.status === 'active' && r.job !== place.id);
  for (let i = 0; i < rules.crowd && crowd.length; i++) {
    const person = pick(city.rng, crowd);
    crowd.splice(crowd.indexOf(person), 1);
    city.lastReactions[person.id] = reaction;
  }
  for (const r of city.residents) {
    if (r.job === place.id) {
      city.lastReactions[r.id] = reaction;
      if (!place.open) {
        r.job = null;
        r.quitFrom.push(target);
      }
    }
    const affected = city.lastReactions[r.id] !== undefined;
    r.protestTurns = affected && reaction === 'outraged' ? 1 : 0;
    r.fearTurns = affected && reaction === 'scared' ? 1 : 0;
  }
  const open = sites.filter(site => p.places[site].open);
  if (open.length === sites.length) open.splice(open.indexOf(pick(city.rng, open)), 1);
  p.hand = [...open, next];
  p.issue++;
  city.turn++;
  return story;
}
