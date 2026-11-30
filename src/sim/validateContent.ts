import { lotsNeeded } from './map';
import type { BuildingType, Content, TownGoal } from './types';

/** Returns a list of problems in the content files; empty when everything is consistent. */
export function validateContent(c: Content): string[] {
  const errors: string[] = [];
  const channelIds = new Set(c.channels.map((x) => x.id));
  const upgradeIds = new Set(c.upgrades.map((x) => x.id));
  const buildingTypes = new Set(c.buildings.map((x) => x.type));

  const unique = (kind: string, ids: string[]) => {
    const seen = new Set<string>();
    for (const id of ids) {
      if (seen.has(id)) errors.push(`duplicate ${kind} id: ${id}`);
      seen.add(id);
    }
  };
  unique('group', c.groups.map((x) => x.id));
  unique('channel', c.channels.map((x) => x.id));
  unique('upgrade', c.upgrades.map((x) => x.id));
  unique('card', c.cards.map((x) => x.id));

  const shares = c.groups.reduce((s, g) => s + g.share, 0);
  if (Math.abs(shares - 1) > 0.01) errors.push(`group shares sum to ${shares}, expected 1`);
  if (!c.channels.some((ch) => ch.requires === null)) errors.push('no starting channel');
  const lots = c.balance.mapBlocks * c.balance.mapBlocks;
  if (lotsNeeded(c) > lots) errors.push(`buildings need ${lotsNeeded(c)} lots, the map has ${lots}`);
  for (const b of c.buildings) if (b.size !== 1 && b.size !== 2) errors.push(`building ${b.type}: size must be 1 or 2`);
  if (c.balance.smallPerLot < 1 || c.balance.smallPerLot > 4) errors.push('smallPerLot must be 1..4');
  const stages = c.balance.cityStates.map((s) => s.min);
  if (!stages.length || stages[stages.length - 1] !== 0 || stages.some((m, i) => i > 0 && m >= stages[i - 1])) errors.push('cityStates: min must go down to 0');
  if (!stages.includes(c.balance.winCityIndex)) errors.push('winCityIndex must be a cityStates bound');

  const formKeys = ['one', 'oneAcc', 'oneDat', 'oneIns', 'many', 'manyGen', 'manyDat', 'manyIns'];
  for (const g of c.groups) {
    for (const k of formKeys) if (!(g.forms as unknown as Record<string, string> | undefined)?.[k]) errors.push(`group ${g.id}: missing word form ${k}`);
    for (const ch of Object.keys(g.channels)) if (!channelIds.has(ch)) errors.push(`group ${g.id}: unknown channel ${ch}`);
    for (const j of g.jobs) if (!buildingTypes.has(j)) errors.push(`group ${g.id}: unknown job building ${j}`);
  }
  const checkReq = (owner: string, req: { channel?: string; upgrade?: string } | null) => {
    if (req?.channel && !channelIds.has(req.channel)) errors.push(`${owner}: unknown required channel ${req.channel}`);
    if (req?.upgrade && !upgradeIds.has(req.upgrade)) errors.push(`${owner}: unknown required upgrade ${req.upgrade}`);
  };
  for (const ch of c.channels) checkReq(`channel ${ch.id}`, ch.requires);
  for (const u of c.upgrades) {
    checkReq(`upgrade ${u.id}`, u.requires);
    if (u.effects.channel && !channelIds.has(u.effects.channel)) errors.push(`upgrade ${u.id}: unknown channel`);
    for (const g of Object.keys(u.effects.groupReach ?? {})) if (!c.groups.some((x) => x.id === g)) errors.push(`upgrade ${u.id}: unknown group ${g}`);
    // A series is a chain: each next upgrade requires the previous one.
    const series = u.series ? c.upgrades.filter((x) => x.series === u.series) : [];
    const i = series.indexOf(u);
    if (i > 0 && u.requires?.upgrade !== series[i - 1].id) errors.push(`upgrade ${u.id}: must require ${series[i - 1].id} (series ${u.series})`);
  }

  for (const t of c.cards) {
    // Soothing headlines belong to bad true stories, two of them with an effect slot each.
    if (t.softTitles && (t.softTitles.length !== 2 || t.softEffects?.length !== 2 || t.baseTruth !== 0 || t.conflict)) {
      errors.push(`card ${t.id}: softTitles need two titles and two softEffects on a true non-conflict story`);
    }
    if (t.tiers && !(t.tiers[0] >= 0 && t.tiers[0] <= t.tiers[1] && t.tiers[1] <= 3)) errors.push(`card ${t.id}: tiers must be 0 ≤ min ≤ max ≤ 3`);
    for (let level = 0; level < 3; level++) {
      const possible = level >= t.baseTruth;
      if (possible !== (t.titles[level] !== null)) {
        errors.push(`card ${t.id}: title for truth level ${level} should be ${possible ? 'set' : 'null'}`);
      }
      const variants = t.titleVariants?.[level];
      if (t.titleVariants && possible !== (variants !== null && variants !== undefined)) errors.push(`card ${t.id}: title variants for truth level ${level} should be ${possible ? 'set' : 'null'}`);
      const e = t.effects[level];
      if (!possible && e !== null) errors.push(`card ${t.id}: effect for impossible truth level ${level}`);
      if (e && ['quitJob', 'avoid'].includes(e.type) && !e.building) {
        errors.push(`card ${t.id}: effect ${e.type} needs a building`);
      }
      if (e?.building && !buildingTypes.has(e.building)) errors.push(`card ${t.id}: unknown building ${e.building}`);
    }
    if (t.source === 'event' && t.baseTruth !== 0) errors.push(`card ${t.id}: events must be true`);
    if (t.source === 'fact' && t.baseTruth !== 0) errors.push(`card ${t.id}: facts must be true`);
    if (t.source === 'fact' && t.cityEffect) errors.push(`card ${t.id}: facts do not change the city (use an event)`);
    if (!['event', 'fact', 'rumor', 'investigation', 'offer'].includes(t.source)) errors.push(`card ${t.id}: unknown source ${t.source}`);
    if (t.scope === 'global' && (t.witness || t.cityEffect)) errors.push(`card ${t.id}: global news cannot have witnesses or city effects`);
    if (t.scope && t.scope !== 'local' && t.scope !== 'global') errors.push(`card ${t.id}: unknown scope ${t.scope}`);
    for (const g of t.audience ?? []) if (!c.groups.some((x) => x.id === g)) errors.push(`card ${t.id}: unknown audience ${g}`);
    const stigma = t.effects.some((e) => e?.type === 'stigma');
    if (t.source === 'investigation' && !t.person && (!t.target || !c.groups.some((g) => g.id === t.target))) {
      errors.push(`card ${t.id}: investigation needs a valid target group`);
    }
    if (stigma && !t.target) errors.push(`card ${t.id}: stigma effect needs a target group`);
    if (t.source === 'rumor' && t.baseTruth === 0) errors.push(`card ${t.id}: rumors cannot be fully true`);
    // Reporters bring only truth or half-truth; outright lies are the player's doing.
    if (t.baseTruth > 1) errors.push(`card ${t.id}: reporters never bring outright lies (baseTruth must be 0 or 1)`);
    // Conflict stories between two groups (CONCEPT.md §5.5).
    const placeholders = [...t.titles, t.calmTitle].some((x) => x && /\{[ab]\.\w+\}/.test(x));
    if (t.conflict) {
      if (!t.calmTitle) errors.push(`card ${t.id}: conflict story needs a calmTitle`);
      if (t.conflict !== 'any') {
        const [a, z] = t.conflict;
        if (a === z || !c.groups.some((g) => g.id === a) || !c.groups.some((g) => g.id === z)) errors.push(`card ${t.id}: conflict needs two different known groups`);
      }
      if (t.source === 'event' && (!t.place || !buildingTypes.has(t.place))) errors.push(`card ${t.id}: incident needs a known place building`);
      if (t.source === 'investigation' || t.scope === 'global') errors.push(`card ${t.id}: conflict stories are local events, facts or rumors`);
    } else if (placeholders || t.calmTitle) errors.push(`card ${t.id}: group placeholders and calmTitle only in conflict stories`);
    for (const text of [...t.titles, t.calmTitle]) {
      for (const m of (text ?? '').matchAll(/\{([ab])\.(\w+)\}/g)) if (!formKeys.includes(m[2])) errors.push(`card ${t.id}: unknown word form ${m[2]}`);
    }
  }
  unique('reporter', c.reporters.map((x) => x.id));
  const topics = new Set(c.cards.map((t) => t.topic));
  for (const r of c.reporters) {
    const s = r.skills;
    if (s.luck <= 0 || s.luck > 1) errors.push(`reporter ${r.id}: luck must be in (0, 1]`);
    if (s.nose < 0 || s.nose > 3) errors.push(`reporter ${r.id}: nose must be 0..3`);
    if (!['local', 'global', 'any'].includes(s.scope)) errors.push(`reporter ${r.id}: unknown scope ${s.scope}`);
    for (const t of s.topics) if (!topics.has(t)) errors.push(`reporter ${r.id}: unknown topic ${t}`);
  }
  const b = c.balance;
  for (const id of b.startReporters) if (!c.reporters.some((r) => r.id === id)) errors.push(`unknown start reporter ${id}`);
  if (b.startReporters.length < 1) errors.push('at least one start reporter is needed');
  if (b.startReporters.length > b.maxReporters) errors.push('more start reporters than maxReporters');
  if (b.maxReporters > c.reporters.length) errors.push('maxReporters exceeds the number of reporters');
  if (b.agencyMaxOffer < 1) errors.push('agencyMaxOffer must be ≥ 1');
  for (const r of c.reporters) if (!(r.weight >= 0)) errors.push(`reporter ${r.id}: weight must be ≥ 0`);
  // Seats in the newsroom (CONCEPT.md §3.3): the start's seats hold the start reporters, every other seat has its share.
  if (b.startSeats < b.startReporters.length || b.startSeats > b.maxReporters) errors.push('startSeats must hold the start reporters and fit maxReporters');
  if (b.seatThresholds.length < b.maxReporters - b.startSeats) errors.push('seatThresholds: a share for every seat above startSeats');
  if (b.seatThresholds.some((x, i) => !(x > 0 && x < 1) || (i > 0 && x <= b.seatThresholds[i - 1]))) errors.push('seatThresholds: ascending shares between 0 and 1');
  if (b.maxSensations < 1) errors.push('maxSensations must be at least 1');
  if (b.minFinds < 1) errors.push('minFinds must be at least 1');
  if (!c.cards.some((t) => t.scope === 'global')) errors.push('no global news');
  // Enough stories of each kind that the no-repeat rule can hold (CONCEPT.md §3.3).
  for (const scope of ['local', 'global'] as const) {
    for (const kind of ['true', 'rumor'] as const) {
      const n = c.cards.filter(
        (t) => !t.arc && !t.response && (t.scope ?? 'local') === scope && (kind === 'rumor' ? t.source === 'rumor' : t.source === 'fact' || t.source === 'event'),
      ).length;
      if (n < 8) errors.push(`only ${n} ${scope} ${kind} stories, need at least 8`);
    }
  }
  // Story arcs (CONCEPT.md §3.1а): each stage and ending is a template of that arc.
  unique('arc', c.arcs.map((x) => x.id));
  for (const a of c.arcs) {
    if (a.requires && !buildingTypes.has(a.requires)) errors.push(`arc ${a.id}: unknown building ${a.requires}`);
    if (a.stages.length !== 3) errors.push(`arc ${a.id}: needs three stages`);
    const parts: [string, unknown][] = [...a.stages.map((id, i): [string, unknown] => [id, i + 1]), [a.bad, 'bad'], [a.good, 'good']];
    for (const [id, stage] of parts) {
      const t = c.cards.find((x) => x.id === id);
      if (!t) errors.push(`arc ${a.id}: unknown template ${id}`);
      else if (t.arc !== a.id || t.arcStage !== stage) errors.push(`card ${id}: must be arc ${a.id} stage ${stage}`);
      else if (t.conflict || t.scope === 'global' || t.source === 'investigation') errors.push(`card ${id}: arc stages are local events, facts or rumors`);
    }
  }
  // Difficulty levels (CONCEPT.md §4.6): the three levels, overriding only known balance numbers.
  for (const id of ['easy', 'normal', 'hard']) if (!c.difficulties.some((d) => d.id === id)) errors.push(`missing difficulty ${id}`);
  for (const d of c.difficulties) {
    for (const [k, v] of Object.entries({ ...d.balance, ...d.modes.destroy })) if (typeof (c.balance as unknown as Record<string, unknown>)[k] !== typeof v) errors.push(`difficulty ${d.id}: bad balance key ${k}`);
  }
  // Game lengths (CONCEPT.md §4.6а): the full and the short game, patching only known balance numbers.
  for (const id of ['full', 'short']) if (!c.lengths.some((x) => x.id === id)) errors.push(`missing length ${id}`);
  for (const l of c.lengths) {
    for (const [k, v] of Object.entries({ ...l.balance, ...l.balanceMul })) {
      const base = (c.balance as unknown as Record<string, unknown>)[k];
      if (typeof base !== typeof v && !(l.balanceMul && k in l.balanceMul && typeof base === 'number')) errors.push(`length ${l.id}: bad balance key ${k}`);
    }
    for (const r of l.balance?.startReporters ?? []) if (!c.reporters.some((x) => x.id === r)) errors.push(`length ${l.id}: unknown reporter ${r}`);
  }
  // Named residents and their letters (CONCEPT.md §2.2а).
  unique('person', c.people.map((x) => x.id));
  for (const p of c.people) {
    if (!c.groups.some((g) => g.id === p.group)) errors.push(`person ${p.id}: unknown group ${p.group}`);
    if (p.job && !c.groups.find((g) => g.id === p.group)?.jobs.includes(p.job)) errors.push(`person ${p.id}: ${p.group} do not work at ${p.job}`);
  }
  for (const kind of ['scared', 'happy', 'doubted', 'outraged', 'lostJob', 'left', 'protest', 'anonymous'] as const) {
    if (!c.letters[kind]?.length) errors.push(`letters: no ${kind} texts`);
  }
  // Offers with a catch (CONCEPT.md §3.5а).
  unique('offer', c.offers.map((x) => x.id));
  for (const o of c.offers) {
    if (!['silence', 'subsidy', 'kompromat', 'poach'].includes(o.kind)) errors.push(`offer ${o.id}: unknown kind ${o.kind}`);
    if (o.requires && !buildingTypes.has(o.requires)) errors.push(`offer ${o.id}: unknown building ${o.requires}`);
    if (o.kind === 'silence' && (!o.requires || !(o.amount! > 0) || !(o.days! > 0))) errors.push(`offer ${o.id}: silence needs a building, amount and days`);
    if (o.kind === 'subsidy' && (!o.topic || !(o.amount! > 0) || !(o.days! > 0))) errors.push(`offer ${o.id}: subsidy needs a topic, amount and days`);
    if (o.kind === 'kompromat' && !c.cards.some((t) => t.id === o.template && t.source === 'offer')) errors.push(`offer ${o.id}: kompromat needs an offer card template`);
  }
  unique('city response', c.cityResponses.map((x) => x.id));
  for (const response of c.cityResponses) {
    const { when, choices, delay } = response;
    if (when.building && !buildingTypes.has(when.building)) errors.push(`city response ${response.id}: unknown building`);
    if (delay !== undefined && delay !== 1 && delay !== 2) errors.push(`city response ${response.id}: delay must be one or two days`);
    if (choices.length !== 2 || choices.some(({ label, effects }) => !label || !Object.values(effects).some((value) => value !== 0))) {
      errors.push(`city response ${response.id}: needs two choices with effects`);
    }
    for (const { effects } of choices) {
      if (effects.stain && !when.building) errors.push(`city response ${response.id}: stain needs a building`);
      if (effects.loyalty && !when.reporter) errors.push(`city response ${response.id}: loyalty needs a reporter`);
    }
  }
  for (const t of c.cards) if (t.arc && !c.arcs.some((a) => a.id === t.arc)) errors.push(`card ${t.id}: unknown arc ${t.arc}`);
  for (const g of c.groups) {
    if (!c.cards.some((t) => t.source === 'investigation' && t.target === g.id)) errors.push(`no investigation story about ${g.id}`);
  }
  // The town's defenders (CONCEPT.md §5.7): named residents, known kinds of noise, dirt to beat them with.
  for (const d of c.defenders) {
    if (!c.people.some((p) => p.id === d.id)) errors.push(`defender ${d.id}: not a named resident`);
    for (const k of d.against) if (!['lie', 'fear', 'hunt', 'stigma', 'conflict'].includes(k)) errors.push(`defender ${d.id}: unknown noise ${k}`);
    for (const g of Object.keys(d.effect.groupChurn ?? {})) if (!c.groups.some((x) => x.id === g)) errors.push(`defender ${d.id}: unknown group ${g}`);
    for (const t of Object.keys(d.effect.stainTypeMul ?? {})) if (!buildingTypes.has(t as BuildingType)) errors.push(`defender ${d.id}: unknown building ${t}`);
  }
  if (c.defenders.length && !c.cards.some((t) => t.source === 'investigation' && t.person)) errors.push('no investigation story about a defender');
  if (b.resistanceThresholds.some((t, i) => t <= (b.resistanceThresholds[i - 1] ?? 0) || t >= 100)) errors.push('resistanceThresholds must rise below 100');
  for (const key of Object.keys(b.tensionStart)) {
    const [x, y] = key.split('|');
    const ix = c.groups.findIndex((g) => g.id === x);
    const iy = c.groups.findIndex((g) => g.id === y);
    if (ix < 0 || iy < 0 || ix >= iy) errors.push(`tensionStart: bad pair key ${key} (two groups in content order)`);
  }
  // The collection (CONCEPT.md §3.5б): every draft card has a rarity, its tags make sets.
  const tags = new Set(c.synergies.map((x) => x.tag));
  unique('synergy', c.synergies.map((x) => x.tag));
  for (const u of c.upgrades) {
    if (!['common', 'rare', 'legendary'].includes(u.rarity ?? '')) errors.push(`upgrade ${u.id}: rarity must be common, rare or legendary`);
    for (const t of u.tags ?? []) if (!tags.has(t)) errors.push(`upgrade ${u.id}: unknown tag ${t}`);
    if (u.starter && u.rarity !== 'common') errors.push(`upgrade ${u.id}: a starter card must be common`);
  }
  for (const syn of c.synergies) {
    if (c.upgrades.filter((u) => u.tags?.includes(syn.tag)).length < syn.count) errors.push(`synergy ${syn.tag}: fewer cards than it needs`);
    // Every set can be gathered from the starter collection (CONCEPT.md §3.5б).
    if (c.upgrades.filter((u) => u.starter && u.tags?.includes(syn.tag)).length < syn.count) errors.push(`synergy ${syn.tag}: the starter collection cannot gather it`);
  }
  for (const u of c.upgrades) {
    if (u.ability && !(u.ability.cooldown >= 1)) errors.push(`upgrade ${u.id}: an ability needs a cooldown ≥ 1`);
    if (u.cash && !c.cash.some((x) => x.id === u.cash)) errors.push(`upgrade ${u.id}: unknown cash move ${u.cash}`);
  }
  for (const x of c.cash) if (!x.base && !c.upgrades.some((u) => u.cash === x.id)) errors.push(`cash ${x.id}: no card opens it`);
  for (const mode of ['destroy'] as const) {
    const deck = c.upgrades.filter((u) => !u.mode || u.mode === mode);
    if (deck.length < c.balance.shopOfferSize * 2) errors.push(`the ${mode} deck needs at least ${c.balance.shopOfferSize * 2} cards`);
  }
  // Campaign towns (CONCEPT.md §9): group shares add up, known groups and buildings, the map fits.
  for (const t of c.towns) {
    if (t.look && !c.townGen.archetypes.some((a) => a.id === t.look)) errors.push(`town ${t.id}: unknown look ${t.look}`);
    if (t.groups) {
      const sum = c.groups.reduce((s, g) => s + (t.groups![g.id] ?? g.share), 0);
      if (Math.abs(sum - 1) > 0.001) errors.push(`town ${t.id}: group shares sum to ${sum}`);
      for (const id of Object.keys(t.groups)) if (!c.groups.some((g) => g.id === id)) errors.push(`town ${t.id}: unknown group ${id}`);
    }
    for (const type of Object.keys(t.buildings ?? {})) if (!c.buildings.some((b) => b.type === type)) errors.push(`town ${t.id}: unknown building ${type}`);
    for (const key of [...Object.keys(t.balance ?? {}), ...Object.keys(t.balanceMul ?? {}), ...Object.values(t.modes ?? {}).flatMap((m) => Object.keys(m?.balance ?? {}))]) if (!(key in c.balance)) errors.push(`town ${t.id}: unknown balance key ${key}`);
    for (const goal of Object.values(t.goals ?? {})) errors.push(...goalErrors(c, `town ${t.id}`, goal!));
  }
  // The town generator (CONCEPT.md §9.5): shares add up, known keys, known goals.
  for (const a of c.townGen.archetypes) {
    const sum = Object.values(a.groups ?? {}).reduce<number>((x, y) => x + (y ?? 0), 0);
    if (a.groups && Math.abs(sum - 1) > 0.001) errors.push(`archetype ${a.id}: group shares sum to ${sum}`);
  }
  for (const g of c.townGen.goals) errors.push(...goalErrors(c, `town generator goal ${g.id}`, g.goal));
  const genParts = { size: c.townGen.sizes, way: c.townGen.archetypes, rule: c.townGen.rules, goal: c.townGen.goals };
  for (const [part, list] of Object.entries(genParts) as [keyof typeof genParts, { id: string }[]][]) {
    if (!list.some((x) => x.id === c.townGen.defaults[part])) errors.push(`town generator: unknown default ${part}`);
    for (const id of Object.keys(c.townCalibration[part])) if (!list.some((x) => x.id === id)) errors.push(`town calibration: unknown ${part} ${id}`);
  }
  for (const x of [...c.townGen.archetypes, ...c.townGen.rules]) {
    for (const key of [...Object.keys(x.balance ?? {}), ...Object.keys(x.balanceMul ?? {})]) if (!(key in c.balance)) errors.push(`town generator: unknown balance key ${key}`);
    for (const type of Object.keys(x.buildings ?? {})) if (!c.buildings.some((b) => b.type === type)) errors.push(`town generator: unknown building ${type}`);
  }
  // Tasks and twists (CONCEPT.md §4.8, §4.9).
  for (const mode of ['destroy'] as const) {
    if (c.tasks.filter((t) => !t.twist && (!t.mode || t.mode === mode)).length < c.balance.taskCount + 2) errors.push(`too few tasks for ${mode}`);
    if (!c.twists.some((t) => !t.mode || t.mode === mode)) errors.push(`no twist for ${mode}`);
  }
  for (const t of c.tasks) {
    const ch = t.check;
    if (ch.type === 'closed' && !c.buildings.some((x) => x.type === ch.building)) errors.push(`task ${t.id}: unknown building ${ch.building}`);
    if (ch.type === 'left' && !c.groups.some((g) => g.id === ch.group)) errors.push(`task ${t.id}: unknown group ${ch.group}`);
  }
  for (const t of c.twists) {
    if (t.kind === 'audit' && !c.tasks.some((x) => x.id === t.task && x.twist)) errors.push(`twist ${t.id}: needs a twist task`);
    if (t.kind === 'election' && t.candidates?.length !== 2) errors.push(`twist ${t.id}: needs two candidates`);
  }
  return errors;
}

/** A town goal must name a stage bound, a building type or a group the content has (CONCEPT.md §9.2). */
export function goalErrors(c: Content, where: string, g: TownGoal): string[] {
  const out: string[] = [];
  if (g.type === 'stage' && !c.balance.cityStates.some((x) => x.min === g.index)) out.push(`${where}: goal stage ${g.index} is not a cityStates bound`);
  if (g.type === 'close' && !c.buildings.some((b) => b.type === g.building)) out.push(`${where}: goal building ${g.building} unknown`);
  if (g.type === 'drive' && (!c.groups.some((x) => x.id === g.group) || !(g.share > 0 && g.share < 1))) out.push(`${where}: bad drive goal`);
  if (g.type === 'clashes' && !(g.days >= 1)) out.push(`${where}: bad clashes goal`);
  return out;
}
