import { tr } from '../i18n';
import rules from '../content/press.json';
import { createGame } from './game';
import { chance, pick } from './rng';
import type { Building, Content, GameState, Reaction } from './types';

export { rules };
export const sites = ['factory', 'hospital', 'shop', 'cityHall'] as const;
type Site = typeof sites[number];
const fallout = { factory: 'strike', hospital: 'panic', shop: 'queue', cityHall: 'rally' } as const;
export type Fact = Site | typeof fallout[Site];

// A fact can lead a story or supply the insinuation after another lead.
export function facts(): Record<Fact, string[][]> {
  return {
    factory: [
      [tr('На заводе встал станок'), tr('Кто вынес детали из цеха?')],
      [tr('Ночную смену отпустили домой'), tr('Что скрывают за воротами завода?')],
      [tr('Из трубы идёт жёлтый дым'), tr('Виноваты выбросы завода?')],
      [tr('Завод заказал сто замков'), tr('Зачем директору сто замков?')],
    ],
    hospital: [
      [tr('Скорая увезла троих'), tr('Кого увезли на скорой?')],
      [tr('Врачи закрыли целый этаж'), tr('Поэтому врачи заперли этаж?')],
      [tr('В аптеке кончился йод'), tr('Куда исчез весь йод?')],
      [tr('Главврач взял отпуск'), tr('От чего бежит главврач?')],
    ],
    shop: [
      [tr('В лавке осталось одно яблоко'), tr('Кто скупил все яблоки?')],
      [tr('Хлеб продают по талонам'), tr('Вот зачем ввели талоны на хлеб!')],
      [tr('В лавке сменили ценники'), tr('Покупателям уже выставили счёт!')],
      [tr('Ночью разгрузили пустой фургон'), tr('Куда делся груз из фургона?')],
    ],
    cityHall: [
      [tr('Мэр получил премию'), tr('За это мэру дали премию?')],
      [tr('Из мэрии вывозят бумаги'), tr('Какие улики вывозят из мэрии?')],
      [tr('Совет заседает за закрытыми дверями'), tr('Вот что обсуждает совет за закрытыми дверями!')],
      [tr('Мэр купил билет в один конец'), tr('Теперь понятно, почему мэр уезжает!')],
    ],
    strike: [[tr('Рабочие бастуют'), tr('Вот из-за чего встал завод!')]],
    panic: [[tr('Пациенты в панике'), tr('Врачи знали заранее? Пациенты в панике!')]],
    queue: [[tr('Очередь за продуктами'), tr('Горожане уже сметают продукты!')]],
    rally: [[tr('Митинг у мэрии'), tr('Толпа требует ответа от мэра!')]],
  };
}

export interface Indicators {
  population: number;
  jobless: number;
  crime: number;
  panic: number;
  trust: number;
}
interface Incident { site: Site; source: number; step: number; due: number }
interface Change { text: string; source: number; before: Indicators; after: Indicators }
interface Report { headline: string; changes: Change[]; progress: number }
export interface Press {
  city: GameState;
  places: Record<Site, Building>;
  damage: Record<Site, number>;
  variants: Record<Site, number>;
  hand: Fact[];
  issue: number;
  initial: Indicators;
  stats: Indicators;
  pending: Incident[];
  history: Report[];
  events: number[];
}

export const limit = rules.thresholds.at(-1)!;
export function startPress(content: Content, seed: number): Press {
  const city = createGame(content, seed, 'destroy', 'normal', { editorial: true });
  const places = {} as Record<Site, Building>;
  for (const site of sites) places[site] = pick(city.rng, city.buildings.filter(b => b.type === site && b.open));
  const initial = { ...rules.start, population: city.residents.length, jobless: city.residents.filter(r => r.job === null).length };
  const zero = {factory: 0, hospital: 0, shop: 0, cityHall: 0};
  return { city, places, damage: {...zero}, variants: {...zero}, hand: [...sites], issue: 1,
    initial, stats: {...initial}, pending: [], history: [], events: [] };
}

export function progress(p: Press): number {
  const a = p.initial, b = p.stats;
  const points = b.crime - a.crime + b.panic - a.panic + a.trust - b.trust
    + rules.departureWeight * (a.population - b.population) + rules.joblessWeight * (b.jobless - a.jobless);
  return Math.max(0, Math.min(100, Math.floor(points * 100 / rules.goal)));
}

export function finished(p: Press): boolean {
  return progress(p) >= 100 || p.issue > rules.issues;
}

export function card(p: Press, fact: Fact): string[] {
  const site = sites.find(s => s === fact);
  return facts()[fact][site ? p.variants[site] : 0];
}

export function combine(p: Press, selected: Fact[]) {
  if (finished(p) || selected.length !== 2 || selected[0] === selected[1] || !selected.every(f => p.hand.includes(f))) return null;
  const target = sites.find(s => s === selected[0]) ?? sites.find(s => s === selected[1]);
  if (!target) return null;
  const other = selected.find(f => f !== target)!;
  const power = sites.some(s => s !== target && fallout[s] === other) ? 2 : 1;
  const opening: Partial<Record<Site, Partial<Record<Fact, string>>>> = {
    factory: {hospital: tr('Станок встал. Троих увезли прямо из цеха!')},
    shop: {factory: tr('Завод встал — в лавке распродают последние запасы!')},
    hospital: {shop: tr('Трое съели одно яблоко. В больнице уже нет мест!'), cityHall: tr('Скорая возит по трое ради экономии на премию мэру!')},
    cityHall: {factory: tr('Деньги на ремонт станка ушли на премию мэру!'), shop: tr('Мэр получил премию за изобилие. На полке одно яблоко!')},
  };
  const headline = (p.issue === 1 ? opening[target]?.[other] : undefined)
    ?? tr('{0}. {1}', card(p, target)[0], card(p, other)[1]);
  return { target, power, headline, next: fallout[target] };
}

function chainText(site: Site, step: number): string {
  return {
    factory: [tr('После забастовки завод сократил бригаду.'), tr('Бывшим рабочим нечем платить за еду. В лавках участились кражи.'),
      tr('Семьи рабочих уезжают на заработки.'), tr('Без завода опустел целый квартал. В пустых домах орудуют воры.')],
    hospital: [tr('Пациенты бегут из палат. Родные осаждают приёмный покой.'), tr('Скорая застряла у приёмного покоя. Семьи больных едут в областной центр.'),
      tr('После срыва дежурств медсёстры уезжают из города.'), tr('Больница закрыта. Семьи с детьми перебираются поближе к врачам.')],
    shop: [tr('В очереди за хлебом подрались. Пропала дневная выручка.'), tr('После драки торговцы наняли охрану. Теперь она собирает дань.'),
      tr('Торговцы бросают прилавки и уезжают от вымогателей.'), tr('Лавку закрыли. Перекупщики делят улицу, соседи уезжают.')],
    cityHall: [tr('На митинге потребовали открыть городские счета.'), tr('Вместо отчёта мэрия прислала пустые папки. Толпа выбила двери.'),
      tr('После беспорядков чиновники вывозят семьи за город.'), tr('Мэрия опустела. Патрули разошлись, жители покидают центр.')],
  }[site][step];
}

function eventText(index: number): string {
  return [
    tr('Соседи открыли бесплатную столовую. За обедом слухи стихли.'),
    tr('Город вернул ночные автобусы. На тёмных улицах стало спокойнее.'),
    tr('На подстанции авария. Пока квартал сидел без света, обчистили киоск.'),
    tr('Почтальон нашёл в мусоре мешок жалоб с печатью «Исполнено».'),
    tr('Жители сами наладили доставку еды и лекарств. Город приходит в себя.'),
    tr('Диспетчерская не успевает принимать вызовы. На улицах появились самозваные патрули.'),
  ][index];
}

export function publishPress(p: Press, selected: Fact[]) {
  const story = combine(p, selected);
  if (!story) return null;
  const { target, power, next, headline } = story;
  const place = p.places[target];
  const city = p.city;
  const changes: Change[] = [];
  const stats = p.stats;
  const clamp = (n: number) => Math.max(0, Math.min(100, n));
  function apply(text: string, source: number, [crime, panic, trust, leave = 0, layoffs = 0]: number[]) {
    const before = {...stats};
    stats.crime = clamp(stats.crime + crime);
    stats.panic = clamp(stats.panic + panic);
    stats.trust = clamp(stats.trust + trust);
    const active = city.residents.filter(r => r.status === 'active');
    const workers = active.filter(r => r.job === p.places.factory.id);
    for (const r of workers.slice(0, layoffs)) r.job = null;
    for (let i = 0; i < leave && active.length; i++) {
      const person = pick(city.rng, active);
      person.status = 'left';
      person.job = null;
      active.splice(active.indexOf(person), 1);
    }
    stats.population = active.length;
    stats.jobless = active.filter(r => r.job === null).length;
    changes.push({text, source, before, after: {...stats}});
  }

  const previous = p.damage[target];
  p.damage[target] = Math.min(limit, previous + power);
  place.open = p.damage[target] < limit;
  const reaction: Reaction = next === 'panic' ? 'scared' : next === 'queue' ? 'talk' : 'outraged';
  city.lastReactions = {};
  const crowd = city.residents.filter(r => r.status === 'active' && r.job !== place.id);
  for (let i = 0; i < rules.crowd * power && crowd.length; i++) {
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
  const reactions = {
    factory: [tr('Токарь повесил на станок табличку «Я тоже бастую». Смена вышла за ворота.'), tr('К ночной смене присоединились водители. Грузовики остались у проходной.'), tr('Рабочие отказываются вернуться в цех без проверки воздуха.'), tr('Бастующие повесили на ворота свой замок.')],
    hospital: [tr('Родные ищут троих пациентов. В регистратуру не дозвониться.'), tr('У закрытого этажа дежурят родители. Детей забирают под расписку.'), tr('Пациенты скупили даже йод для школьных аптечек.'), tr('У кабинета главврача толпа. На двери записка «Буду в мае».')],
    shop: [tr('За последним яблоком выстроилась очередь. Первое место уже продают.'), tr('В очереди меняют талоны на хлеб на места поближе к кассе.'), tr('Покупатели ночуют у входа, чтобы успеть до новой смены цен.'), tr('Очередь теперь дежурит у разгрузочной двери.')],
    cityHall: [tr('У мэрии собирают мелочь «на вторую премию». Пришла вся площадь.'), tr('Митингующие требуют пересчитать каждую папку.'), tr('На площади провели открытое заседание. Мэра не пригласили.'), tr('Митинг перенесли на вокзал. Мэра ждут с чемоданом.')],
  };
  apply(reactions[target][p.variants[target]], p.issue, rules.impact[target].map(n => n * power));
  for (const [i, threshold] of rules.thresholds.entries()) {
    if (previous < threshold && p.damage[target] >= threshold) {
      p.pending.push({site: target, source: p.issue, step: i === 0 ? 0 : i + 1, due: p.issue + pick(city.rng, rules.delay)});
    }
  }
  const pending = p.pending.sort((a, b) => a.step - b.step);
  p.pending = [];
  for (const incident of pending) {
    if (incident.due > p.issue || p.pending.some(e => e.site === incident.site && e.step < incident.step)) { p.pending.push(incident); continue; }
    const {site, source, step} = incident;
    apply(chainText(site, step), source, rules.chains[site][step]);
    if (step === 0) p.pending.push({...incident, step: 1, due: p.issue + pick(city.rng, rules.delay)});
  }
  const critical = progress(p) >= rules.critical;
  const pool = rules.events.map((_, i) => i).filter(i => !p.events.includes(i) && (i < 4 || critical));
  if (pool.length && chance(city.rng, rules.eventChance)) {
    const index = pick(city.rng, pool);
    p.events.push(index);
    apply(eventText(index), 0, rules.events[index]);
  }
  p.history.push({headline, changes, progress: progress(p)});
  const open = sites.filter(site => p.places[site].open);
  if (open.length === sites.length) open.splice(open.indexOf(pick(city.rng, open)), 1);
  const deck = facts();
  for (const site of open) p.variants[site] = (p.variants[site] + 1) % deck[site].length;
  p.hand = [...open, next];
  p.issue++;
  city.turn++;
  return story;
}
