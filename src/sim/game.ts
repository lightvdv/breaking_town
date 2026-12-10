import { advanceSchools, creditIssue, newDesk, serialPartFor } from './editorial';
import { tr } from '../i18n';
import { advanceCityResponses, leadStory, settleCityResponsePromise } from './cityResponses';
import { goalOf, goalProgress, updateGoal } from './goals';
import { crimeEvents, crimeResponse, heatCrime } from './crime';
import { pressHunt, settleHunt } from './hunt';
import { createRng, int, weightedPick, type RngState } from './rng';
import {
  advanceCity,
  applyCityEffect,
  computeMetrics,
  countWorkers,
  createResidents,
  tryAssignJob,
} from './city';
import { advanceArcs, pushArc } from './arcs';
import { advanceOffers, settleDeals } from './offers';
import { updateStaff } from './staff';
import { assignTasks, updateTasks } from './tasks';
import { advanceTwist, settleAudit } from './twists';
import { assignPeople, snapshotPeople, updatePeople } from './people';
import { createBuildings } from './map';
import { averageTrust, groupOf, templateOf, closedLine } from './lookup';
import { getModifiers, placementSlots, type Modifiers } from './modifiers';
import { effectiveTier, issueLevel, issueScore, maxDistortion, minDistortion, processLateExposures, publish, storyEffect, verifyNews, type PublishedNews } from './news';
import { advanceRelations, createTension, fillTitle, pairKeys, pairOf, tensionLevel } from './relations';
import { openSeats, readerCount, seedFollowers, updateReaders } from './readers';
import { advanceInvestigations, findNews, isRecent, scopeOf } from './reporters';
import { advanceShop } from './shop';
import { addNoise, advanceResistance, type Noise } from './resistance';
import type {
  CardTemplate,
  Content,
  Decision,
  GameState,
  GroupId,
  Highlight,
  Incident,
  Outcome,
  Topic,
  TurnReport,
  GameMode,
  Difficulty,
  GameLength,
} from './types';

/**
 * `c` must already be the content of this difficulty (`withDifficulty`), of the length (`withLength`) and, in the campaign, of the
 * town (`withTown`). A campaign town may start with a reporter brought from the last town, with their experience.
 */
export function createGame(
  c: Content,
  seed: number,
  mode: GameMode = 'destroy',
  difficulty: Difficulty = 'normal',
  opts: { editorial?: boolean; town?: string; reporters?: { id: string; xp: number }[]; length?: GameLength; collection?: Record<string, number> } = {},
): GameState {
  const team = opts.reporters?.length ? opts.reporters : c.balance.startReporters.map((id) => ({ id, xp: 0 }));
  const rng = createRng(seed);
  const { buildings, mapSize } = createBuildings(c, rng);
  const residents = createResidents(c, rng, buildings);
  const workers = countWorkers(residents);
  for (const r of residents) tryAssignJob(r, groupOf(c, r.group), buildings, workers);
  // Every workplace opens with someone in it: in a small town the first choices fill up and the
  // police or the fact-checkers would start the game closed. Such a place takes one worker who may
  // work there from a place with more than one; towns without a shortage stay as they were.
  for (const x of buildings) {
    if (x.jobs === 0 || (workers.get(x.id) ?? 0) > 0) continue;
    const r = residents.find((p) => groupOf(c, p.group).jobs.includes(x.type) && (p.job === null || (workers.get(p.job) ?? 0) > 1));
    if (!r) continue;
    if (r.job !== null) workers.set(r.job, workers.get(r.job)! - 1);
    r.job = x.id;
    workers.set(x.id, 1);
  }

  const state: GameState = {
    ...(opts.editorial ? { desk: newDesk() } : {}),
    version: 1,
    seed,
    rng,
    turn: 0,
    mode,
    difficulty,
    arcs: [],
    arcsDone: [],
    offer: null,
    cityResponses: { current: null, pending: [], seen: [], watchUntil: 0, promise: null },
    deals: [],
    lastOfferTurn: 0,
    people: {},
    letters: [],
    fates: [],
    staff: Object.fromEntries(team.map((x) => [x.id, { xp: x.xp, loyalty: c.balance.startLoyalty }])),
    residents,
    buildings,
    mapSize,
    hand: [],
    nextUid: 1,
    nextResidentId: residents.length,
    ownedChannels: c.channels.filter((ch) => ch.requires === null).map((ch) => ch.id),
    upgrades: [],
    reporters: team.map((x) => x.id),
    // A campaign town may bring more reporters than the start's seats: each of them keeps one.
    seats: Math.max(c.balance.startSeats, team.length),
    agencyOffer: [],
    agencyCalls: 0,
    lastFinds: [],
    investigations: [],
    topicStreak: {},
    lastSeen: {},
    reporterTopics: {},
    pendingLies: [],
    tension: createTension(c),
    reconciliation: null,
    reconcileReadyTurn: 0,
    todayIncidents: [],
    initialPopulation: residents.length,
    initialEmployed: residents.filter((r) => r.job !== null).length,
    metrics: { population: 1, employment: 1, economy: 1, mood: 0.6, order: 1, cityIndex: 100, activeResidents: residents.length },
    lastReactions: {},
    missedEvents: [],
    todayEvents: [],
    tasks: [],
    exposedTotal: 0,
    resistance: 0,
    resistanceFired: [],
    resistanceBy: {},
    defenders: [],
    defendersDone: [],
    cleanStreak: 0,
    shopOffer: [],
    shopRefreshTurn: c.balance.shopFirstTurn ?? 0,
    abilityReady: {},
    twist: null,
    hunt: null,
    crimeBoost: 0,
    clashDays: 0,
    crimeHeat: 0,
    stains: {},
    vouchers: 0,
    town: opts.town ?? null,
    length: opts.length ?? 'full',
    collection: opts.collection ?? null,
    cashReady: {},
    cashEffects: {},
    shopPicks: 0,
    shopExtras: 0,
    outcome: null,
  };
  state.metrics = computeMetrics(state, c);
  assignPeople(state, c, rng);
  seedFollowers(state, c, rng, getModifiers(state, c));
  // A town that starts with many readers starts with their seats open.
  if (!state.desk) openSeats(state, c);
  startTurn(state, c);
  return state;
}

function cardAvailable(state: GameState, tpl: CardTemplate): boolean {
  return !tpl.requires || state.buildings.some((x) => x.type === tpl.requires && x.open);
}

/** Real events happen in the city; reporters may turn them into true cards. */
function generateEvents(state: GameState, c: Content, rng: RngState): CardTemplate[] {
  const b = c.balance;
  // Conflict events (incidents) come only from tense relations (relations.ts).
  const all = c.cards.filter((t) => t.source === 'event' && !t.conflict && !t.arc && !t.response && scopeOf(t) === 'local' && cardAvailable(state, t));
  // The same thing does not happen again soon (CONCEPT.md §3.3).
  const fresh = all.filter((t) => !isRecent(state, c, t.id));
  const pool = fresh.length ? fresh : all;
  const count = b.eventsMin + int(rng, b.eventsMax - b.eventsMin + 1);
  const out: CardTemplate[] = [];
  // What happened not so long ago is less likely again (`repeatFadeDays`).
  const fade = (t: CardTemplate) => {
    const last = state.lastSeen[t.id];
    return last === undefined ? 1 : Math.min(1, Math.max(0.05, (state.turn - last) / b.repeatFadeDays));
  };
  for (let i = 0; i < count && pool.length; i++) {
    const tpl = weightedPick(
      rng,
      pool.map((x) => ({ x, weight: x.weight * fade(x) })),
    ).x;
    pool.splice(pool.indexOf(tpl), 1);
    state.lastSeen[tpl.id] = state.turn;
    if (tpl.cityEffect) applyCityEffect(state, rng, tpl.cityEffect);
    state.todayEvents.push(tpl.titles[0] ?? tpl.id);
    out.push(tpl);
  }
  // Fear makes itself come true: real crime on top (CONCEPT.md §5.6).
  out.push(...crimeEvents(state, c, rng, out));
  out.push(...crimeResponse(state, c, rng));
  return out;
}

function startTurn(state: GameState, c: Content): { notes: string[]; twist: { started: boolean; ended: boolean } } {
  state.turn++;
  // The agency's candidates take other jobs if nobody hires them the same day.
  state.agencyOffer = [];
  state.agencyCalls = 0;
  state.todayEvents = [];
  const notes = advanceCity(state, c, state.rng);
  // The mid-game twist (CONCEPT.md §4.9): before relations, so a new mayor rules from his first day.
  const twist = advanceTwist(state, c, state.rng);
  notes.push(...twist.notes);
  const relations = advanceRelations(state, c, state.rng);
  notes.push(...relations.notes);
  state.todayIncidents = relations.incidents;
  const events = generateEvents(state, c, state.rng);
  // Story arcs move on: their stages are today's events too (CONCEPT.md §3.1а).
  const arcs = advanceArcs(state, c, state.rng);
  events.push(...arcs.events);
  notes.push(...arcs.notes);
  if (!state.desk) notes.push(...advanceOffers(state, c, state.rng));
  // Incidents are today's events too: reporters may write them up as true conflict stories.
  const pairs = new Map<string, [GroupId, GroupId]>();
  for (const i of relations.incidents) {
    state.todayEvents.push(i.title);
    events.push(c.cards.find((t) => t.id === i.templateId)!);
    pairs.set(i.templateId, i.pair);
  }
  if (state.desk) {
    state.desk.events = events.map(t => ({
      uid: state.nextUid++, templateId: t.id, createdTurn: state.turn, baseTruth: t.baseTruth,
      tier: 1, scope: scopeOf(t), soft: !!t.softTitles, reporterId: 'petrova', conflict: pairs.get(t.id),
      building: state.buildings.find(b => b.open && b.type === t.requires)?.id,
    }));
  } else {
    const dug = advanceInvestigations(state, c, state.rng);
    const { cards, finds, missed } = findNews(state, c, state.rng, getModifiers(state, c), events, pairs);
    const incidentTitles = new Map(relations.incidents.map((i) => [i.templateId, i.title]));
    // A rumor stage of an arc has no true title: its mildest one is what people say.
    state.missedEvents = missed.map((t) => incidentTitles.get(t.id) ?? t.titles.find((x) => x !== null) ?? t.id);
    state.hand = [...state.hand, ...dug.cards, ...cards];
    state.lastFinds = [...dug.finds, ...finds];
  }
  // At most one sensation a day (CONCEPT.md §4.2а): the others come out as interesting stories.
  let sensations = 0;
  for (const card of state.hand) if (card.tier === 3 && ++sensations > c.balance.maxSensations) card.tier = 2;
  for (const f of state.lastFinds) if (f.cardUid !== null) f.tier = state.hand.find((x) => x.uid === f.cardUid)?.tier ?? f.tier;
  state.metrics = computeMetrics(state, c);
  // The game's tasks are given on their day (CONCEPT.md §4.8).
  assignTasks(state, c, state.rng);
  // The upgrades deck is dealt again every few days (CONCEPT.md §3.5).
  if (!state.desk) advanceShop(state, c, state.rng);
  return { notes, twist: { started: twist.started, ended: twist.ended } };
}

/**
 * The clean streak (CONCEPT.md §5.3): every issue printed without a half-truth or lie adds a day; a
 * lie breaks it, an empty issue leaves it as it is. After `cleanStreakDays` days the whole town
 * trusts the paper `cleanStreakBonus` more and the streak starts again.
 */
function advanceCleanStreak(state: GameState, c: Content, published: { truth: number }[]): { days: number; broken: boolean; bonus: number } {
  const b = c.balance;
  if (!published.length) return { days: state.cleanStreak, broken: false, bonus: 0 };
  if (published.some((n) => n.truth > 0)) {
    const broken = state.cleanStreak > 0;
    state.cleanStreak = 0;
    return { days: 0, broken, bonus: 0 };
  }
  state.cleanStreak++;
  if (state.cleanStreak < b.cleanStreakDays) return { days: state.cleanStreak, broken: false, bonus: 0 };
  const before = averageTrust(state, c);
  for (const r of state.residents) if (r.status === 'active') r.trust = Math.min(100, r.trust + b.cleanStreakBonus);
  state.cleanStreak = 0;
  return { days: b.cleanStreakDays, broken: false, bonus: averageTrust(state, c) - before };
}

export function validateDecision(state: GameState, c: Content, d: Decision, mods: Modifiers): void {
  if (state.desk && (state.desk.offers.length || state.desk.phase !== 'edit' || d.publish.length !== 1 ||
    d.publish[0].placement !== 2 || d.publish[0].cardUid !== state.desk.lead ||
    (state.desk.filler && d.publish[0].distortion !== 0))) throw new Error('Choose one prepared lead story');
  // Any number of stories, but the front page and articles have limited room (CONCEPT.md §4.2).
  const slots = placementSlots(mods);
  const names = ['brief', 'article', 'front page'];
  for (const place of [1, 2] as const) {
    if (d.publish.filter((p) => p.placement === place).length > slots[place]) {
      throw new Error(`Only ${slots[place]} ${names[place]} slot(s) this turn`);
    }
  }
  const used = new Set<number>();
  for (const p of d.publish) {
    const card = state.hand.find((x) => x.uid === p.cardUid);
    if (!card) throw new Error(`Card ${p.cardUid} is not in hand`);
    if (used.has(p.cardUid)) throw new Error(`Card ${p.cardUid} published twice`);
    used.add(p.cardUid);
    if (![0, 1, 2].includes(p.placement)) throw new Error(`Bad placement ${p.placement}`);
    if (!Number.isInteger(p.distortion) || p.distortion < minDistortion(card) || p.distortion > maxDistortion(card)) {
      throw new Error(`Bad distortion ${p.distortion} for card ${p.cardUid}`);
    }
    if (p.serialPart !== undefined && (p.distortion !== 0 || p.serialPart !== serialPartFor(state, c, card))) {
      throw new Error('Choose a valid installment for the series');
    }
  }
  // An issue carries at most one sensation, found or blown up (CONCEPT.md §4.2а).
  const sensations = d.publish.filter((p) => effectiveTier(state.hand.find((x) => x.uid === p.cardUid)!, p.distortion) === 3).length;
  if (sensations > c.balance.maxSensations) throw new Error(`Only ${c.balance.maxSensations} sensation(s) per issue`);
}

export function checkOutcome(state: GameState, c: Content): Outcome | null {
  const b = c.balance;
  // A town's main goal (CONCEPT.md §9.2): only it wins.
  const goal = goalOf(c);
  if (goal.type !== 'stage' && goalProgress(state, c).done) return { result: 'win', reason: 'goalDone' };
  if (goal.type === 'stage' && state.metrics.cityIndex < goal.index) return { result: 'win', reason: 'cityDestroyed' };
  if (averageTrust(state, c) < b.trustCollapse) return { result: 'lose', reason: 'trustCollapse' };
  if (state.turn > b.turnLimit) return { result: 'lose', reason: 'turnLimit' };
  return null;
}

/** Resolves the player's decision and advances the city to the next turn. */
export function playTurn(state: GameState, c: Content, d: Decision): TurnReport {
  if (state.outcome) throw new Error('Game is over');
  const rng = state.rng;
  const mods = getModifiers(state, c);
  validateDecision(state, c, d, mods);

  const turn = state.turn;
  const metricsBefore = state.metrics;
  const trustBefore = averageTrust(state, c);
  const readersBefore = readerCount(state);
  const readerIds = new Set(state.residents.filter((r) => r.status === 'active' && r.follows.length > 0).map((r) => r.id));
  const tensionBefore = { ...state.tension };
  const protestingBefore = new Set(state.residents.filter((r) => r.status === 'active' && r.protestTurns > 0).map((r) => r.id));
  const activeBefore = new Set(state.residents.filter((r) => r.status === 'active').map((r) => r.id));
  const openBefore = new Set(state.buildings.filter((x) => x.open).map((x) => x.id));
  const reconcileBefore = state.reconciliation;
  const peopleBefore = snapshotPeople(state);

  state.lastReactions = {};
  const lateExposures = processLateExposures(state, c, rng, mods);
  // Every part of the turn rolls its own dice (CONCEPT.md §7.3 «прогноз»): how one story is told
  // changes that story's luck only, not the readers' or tomorrow's town.
  const seedOf = () => int(rng, 0x100000000);
  const storySeed = seedOf();
  const [checkRng, staffRng, readersRng, peopleRng, dealsRng, resistRng] = Array.from({ length: 6 }, () => createRng(seedOf()));
  const daySeed = seedOf();
  const storyRng = (uid: number) => createRng((storySeed + Math.imul(uid, 0x9e3779b1)) >>> 0);

  const published: PublishedNews[] = [];
  const topicsThisTurn: Partial<Record<Topic, number>> = {};
  for (const p of d.publish) {
    const card = state.hand.find((x) => x.uid === p.cardUid)!;
    const topic = templateOf(c, card.templateId).topic;
    published.push(publish(state, c, storyRng(p.cardUid), mods, p));
    pushArc(state, c, card, p.placement, p.distortion);
    topicsThisTurn[topic] = (topicsThisTurn[topic] ?? 0) + 1;
  }
  const exposures = [...lateExposures, ...verifyNews(state, c, checkRng, mods, published)];
  // The hunt against a place (CONCEPT.md §3.6а): today's hits stain it (after the fact-check, which
  // looks at its stories as hard as the days in a row so far deserve).
  const huntTarget = state.hunt?.building ?? null;
  // Believed crime stories heat the town up (CONCEPT.md §5.6).
  heatCrime(state, c, published);
  const pressed = pressHunt(state, c, published, (n) => storyEffect(c, state.hand.find((x) => x.uid === n.pub.cardUid)!, n.pub.distortion));
  const cleanStreak = advanceCleanStreak(state, c, published);
  // Reporters grow, take our lies to heart, and may quit (CONCEPT.md §3.3б).
  const staff = state.desk ? { levelUps: [], quit: [], leaked: [], exposures: [] } : updateStaff(state, c, staffRng, mods, published);
  exposures.push(...staff.exposures);

  // Deals with a catch (CONCEPT.md §3.5а): a bad story about what we promised to keep quiet about costs us.
  const deals = settleDeals(state, c, dealsRng, d.publish);

  const stories = d.publish.map((p) => ({ tier: effectiveTier(state.hand.find((x) => x.uid === p.cardUid)!, p.distortion), placement: p.placement }));
  const issue = { score: issueScore(c, stories), level: issueLevel(c, stories) };
  const readers = updateReaders(state, c, readersRng, mods, published.length, issue.level, readerIds);
  const responseRng = createRng(daySeed ^ 0xae4b27d1);
  const frontTopics = new Set(d.publish.filter((p) => p.placement === 2)
    .map((p) => templateOf(c, state.hand.find((card) => card.uid === p.cardUid)!.templateId).topic));
  const followup = settleCityResponsePromise(state, responseRng, frontTopics);
  const readersAfter = readerCount(state);
  // Circulation opens seats in the newsroom (CONCEPT.md §3.3).
  const seatsOpened = state.desk ? 0 : openSeats(state, c);

  const streak: Partial<Record<Topic, number>> = {};
  for (const [topic, n] of Object.entries(topicsThisTurn) as [Topic, number][]) {
    // Days in a row the topic was printed (the fact-checkers' watch, CONCEPT.md §5.3).
    if (n > 0) streak[topic] = (state.topicStreak[topic] ?? 0) + 1;
  }
  state.topicStreak = streak;

  // The noise of this issue raises the town's resistance (CONCEPT.md §5.7).
  const g = c.balance.resistanceGain;
  const noise: Noise = {};
  const discredit: Record<string, number> = {};
  for (const n of published) {
    const card = state.hand.find((x) => x.uid === n.pub.cardUid)!;
    addNoise(noise, 'lie', n.truth === 2 ? g.lie : n.truth === 1 ? g.half : 0);
    if (n.report.stigma) addNoise(noise, 'stigma', g.stigma);
    if (card.conflict && n.pub.distortion > 0) addNoise(noise, 'conflict', g.heated);
    if (n.pub.placement === 2 && n.report.mood === 'scared' && n.report.believed > 0) addNoise(noise, 'fear', g.scaryFront);
    if (card.person && n.report.reached > 0) discredit[card.person] = Math.max(discredit[card.person] ?? 0, n.report.believed / n.report.reached);
  }
  addNoise(noise, 'lie', exposures.length * g.exposed);
  if (pressed?.hit) addNoise(noise, 'hunt', g.huntHit);
  const clean = published.every((n) => n.truth === 0);

  const lead = leadStory(published.map((news) => news.report));
  const leadNews = lead && published.find((news) => news.report === lead);
  const leadCard = lead && state.hand.find((card) => card.uid === lead.cardUid);
  if (state.desk && leadNews && leadCard) creditIssue(state.desk, leadNews.pub, leadNews.truth, templateOf(c, leadCard.templateId), leadCard);
  state.hand = [];

  state.exposedTotal += exposures.length;
  state.rng = createRng(daySeed);
  if (state.desk) advanceSchools(state);
  const day = startTurn(state, c);
  const notes = day.notes;
  // Tasks are settled for the day that ended; the audit ends with its task.
  updateGoal(state, c);
  const tasks = updateTasks(state, c, exposures);
  const huntWon = settleHunt(state, c);
  const auditEnded = settleAudit(state, c, tasks.done, tasks.failed);
  // The named residents: what the day did to them, and their letters to the paper (CONCEPT.md §2.2а).
  updatePeople(state, c, peopleRng, peopleBefore, published, exposures);
  const closedByUs = [...openBefore].filter((id) => !state.buildings[id].open && (state.stains[id] ?? 0) > 0).length;
  addNoise(noise, 'hunt', closedByUs * g.closed);
  const left = [...activeBefore].filter((id) => state.residents[id].status !== 'active').length;
  addNoise(noise, 'fear', left / Math.max(1, g.leftPer));
  const resistance = advanceResistance(state, c, resistRng, noise, clean, discredit);
  state.outcome = checkOutcome(state, c);
  advanceCityResponses(state, c, responseRng, leadNews && leadCard ? { news: leadNews, card: leadCard } : undefined);
  const reconciliationStarted = state.reconciliation && state.reconciliation !== reconcileBefore ? { ...state.reconciliation } : null;
  const highlights = findHighlights(state, c, {
    // Before the issue: clashes our own story set off are shown too, not only those the night brought.
    tensionBefore,
    protestingBefore,
    activeBefore,
    openBefore,
    reconciliationStarted: reconciliationStarted?.pair ?? null,
    incidents: state.todayIncidents,
  });

  return {
    turn,
    cleanStreak,
    publications: published.map((n) => n.report),
    exposures,
    deals,
    seatsOpened,
    staff: { levelUps: staff.levelUps, quit: staff.quit, leaked: staff.leaked },
    readers: { before: readersBefore, ...readers, after: readersAfter },
    issue,
    tensionBefore,
    tensionAfter: { ...state.tension },
    reconciliationStarted,
    highlights,
    trustBefore,
    trustAfter: averageTrust(state, c),
    metricsBefore,
    metricsAfter: state.metrics,
    events: [...state.todayEvents],
    notes,
    ...(followup ? { cityFollowup: followup } : {}),
    outcome: state.outcome,
    tasks,
    ...(huntTarget !== null && pressed
      ? { hunt: { building: huntTarget, hit: pressed.hit, step: state.hunt?.step ?? 0, stain: pressed.stain, won: huntWon } }
      : {}),
    ...(resistance ? { resistance } : {}),
    ...(day.twist.started || day.twist.ended || auditEnded ? { twist: { started: day.twist.started, ended: day.twist.ended || auditEnded } } : {}),
  };
}

/**
 * Bright moments of the city day for the cutscene before the issue (CONCEPT.md §7.3): incidents,
 * a pair breaking into clashes, mass protests or departures, a closed building, the mayor's
 * reconciliation. A quiet day has none.
 */
function findHighlights(
  state: GameState,
  c: Content,
  before: {
    tensionBefore: Record<string, number>;
    protestingBefore: Set<number>;
    activeBefore: Set<number>;
    openBefore: Set<number>;
    reconciliationStarted: string | null;
    incidents: Incident[];
  },
): Highlight[] {
  const b = c.balance;
  const out: Highlight[] = [];
  const hall = state.buildings.find((x) => x.type === 'cityHall')?.id ?? null;
  for (const i of before.incidents) out.push({ kind: 'fight', title: i.title, building: i.building, groups: [...i.pair] });
  for (const key of pairKeys(c)) {
    if (tensionLevel(c, state.tension[key]) === 3 && tensionLevel(c, before.tensionBefore[key] ?? 0) < 3) {
      out.push({ kind: 'clash', title: fillTitle(c, tr('Столкновения: {a.many} против {b.manyGen}'), pairOf(key)), building: hall, groups: pairOf(key) });
    }
  }
  const newProtesters = state.residents.filter((r) => r.status === 'active' && r.protestTurns > 0 && !before.protestingBefore.has(r.id)).length;
  if (newProtesters >= b.highlightProtestMin) out.push({ kind: 'protest', title: tr('На протест вышли {0} человек', newProtesters), building: hall, groups: [] });
  const left = state.residents.filter((r) => r.status === 'left' && before.activeBefore.has(r.id)).length;
  if (left >= b.highlightLeaveMin) out.push({ kind: 'exodus', title: tr('Из города уехали {0} человек', left), building: null, groups: [] });
  for (const x of state.buildings) {
    if (!x.open && before.openBefore.has(x.id)) out.push({ kind: 'closed', title: closedLine(state, c, x.id), building: x.id, groups: [] });
  }
  if (before.reconciliationStarted) {
    out.push({
      kind: 'reconcile',
      title: fillTitle(c, tr('Мэрия мирит: {a.many} и {b.many}'), pairOf(before.reconciliationStarted)),
      building: hall,
      groups: pairOf(before.reconciliationStarted),
    });
  }
  return out.slice(0, 3);
}

