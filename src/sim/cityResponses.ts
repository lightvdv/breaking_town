import { tr } from '../i18n';
import { buildingName, clamp, groupOf, templateOf } from './lookup';
import type { PublishedNews } from './news';
import { addReaders, openSeats, removeReaders } from './readers';
import { chance, createRng, pick, type RngState } from './rng';
import { reporterOf } from './reporters';
import { staffOf } from './staff';
import type {
  CardInstance, CityResponse, CityResponseChoice, CityResponseDef, Content,
  GameState, PublicationReport, Topic,
} from './types';

/** The lead story is the highest placement, with belief breaking ties. */
export function leadStory<T extends PublicationReport>(stories: readonly T[]): T | undefined {
  return stories.reduce<T | undefined>((best, story) =>
    !best || story.placement > best.placement || (story.placement === best.placement && story.believed > best.believed)
      ? story : best, undefined);
}

export function cityResponseOf(c: Content, id: string): CityResponseDef {
  const def = c.cityResponses.find((response) => response.id === id);
  if (!def) throw new Error(`Unknown city response: ${id}`);
  return def;
}

export function cityResponseText(state: GameState, c: Content, response: CityResponse, text: string): string {
  return text.replace(/\{(story|place|reporter|groups)\}/g, (_, key: string) => {
    if (key === 'place' && response.building !== undefined) return buildingName(state, c, response.building);
    if (key === 'reporter' && response.reporterId) return reporterOf(c, response.reporterId).name;
    if (key === 'groups' && response.groups?.length) return response.groups.map((id) => groupOf(c, id).name).join(' / ');
    return response.title;
  });
}

export function cityResponseWatch(state: GameState, c: Content): number {
  return state.turn <= state.cityResponses.watchUntil ? c.balance.cityResponseWatch : 1;
}

/** Schedule an answer to today's lead, then deliver at most one response on the new day. */
export function advanceCityResponses(
  state: GameState, c: Content, rng: RngState, lead?: { card: CardInstance; news: PublishedNews },
): void {
  const responses = state.cityResponses;
  responses.current = null;
  if (state.outcome || state.turn < c.balance.cityResponseStartTurn || c.balance.cityResponseChance === 0) return;
  if (lead && lead.news.report.reached > 0 && chance(rng, c.balance.cityResponseChance)) {
    const { card, news } = lead;
    const story = news.report;
    const topic = templateOf(c, card.templateId).topic;
    const pool = c.cityResponses.filter((def) => {
      const conditions = def.when;
      return !responses.seen.includes(def.id)
        && !responses.pending.some((response) => response.id === def.id)
        && (conditions.truth === undefined || story.truth === conditions.truth)
        && (!conditions.untrue || story.truth > 0)
        && (!conditions.mood || story.mood === conditions.mood)
        && (!conditions.topic || topic === conditions.topic)
        && (!conditions.belief || (conditions.belief === 'believed' ? story.believed > story.doubted : story.doubted > 0 && story.doubted >= story.believed))
        && (!conditions.exposed || story.exposed)
        && (!conditions.group || !!(card.conflict || story.stigma))
        && (!conditions.reporter || !!card.reporterId && state.reporters.includes(card.reporterId))
        && (!conditions.building || (story.building !== undefined && state.buildings[story.building]?.type === conditions.building));
    });
    if (pool.length) {
      const def = pick(rng, pool);
      responses.pending.push({
        id: def.id,
        title: story.title,
        topic,
        building: story.building,
        reporterId: card.reporterId,
        groups: card.conflict ?? (story.stigma ? [story.stigma.target] : undefined),
        due: state.turn + (def.delay ?? 0),
      });
    }
  }
  // An older scheduled response takes precedence over a response to yesterday's issue.
  const due = responses.pending.filter((response) => response.due <= state.turn);
  responses.pending = responses.pending.filter((response) => response.due > state.turn);
  responses.current = due[0] ?? null;
  if (responses.current) responses.seen.push(responses.current.id);
}

/** Answers are final. Declining to choose by press time lets the response expire. */
export function answerCityResponse(state: GameState, c: Content, choice: 0 | 1): void {
  const responses = state.cityResponses;
  const response = responses.current;
  if (state.outcome || !response) throw new Error('No city response today');
  const effects = cityResponseOf(c, response.id).choices[choice].effects;
  const rng = createRng(state.rng.s ^ 0x7be12d3a);
  changeReaders(state, c, rng, effects.readers ?? 0);
  if (effects.trust) {
    for (const resident of state.residents) {
      if (resident.status === 'active') resident.trust = clamp(resident.trust + effects.trust, 0, 100);
    }
  }
  if (effects.loyalty && response.reporterId && state.reporters.includes(response.reporterId)) {
    const staff = staffOf(state, c, response.reporterId);
    staff.loyalty = clamp(staff.loyalty + effects.loyalty);
  }
  if (effects.stain && response.building !== undefined) {
    const building = response.building;
    state.stains[building] = clamp((state.stains[building] ?? 0) + effects.stain);
  }
  if (effects.watchDays) responses.watchUntil = Math.max(responses.watchUntil, state.turn + effects.watchDays - 1);
  if (effects.followupLost) responses.promise = { topic: response.topic, due: state.turn + 1, lost: effects.followupLost };
  responses.current = null;
}

function changeReaders(state: GameState, c: Content, rng: RngState, amount: number): void {
  if (amount > 0) {
    addReaders(state, c, rng, amount);
    openSeats(state, c);
  } else if (amount < 0) removeReaders(state, rng, -amount);
}

export function settleCityResponsePromise(
  state: GameState, rng: RngState, frontTopics: ReadonlySet<Topic>,
): string | null {
  const promise = state.cityResponses.promise;
  if (!promise || promise.due > state.turn) return null;
  state.cityResponses.promise = null;
  if (frontTopics.has(promise.topic)) return tr('Обещанное продолжение вышло на первой полосе.');
  const lost = removeReaders(state, rng, promise.lost);
  return tr('Продолжение не вышло на первой полосе. Читатели: −{0}.', lost);
}

export function cityResponseEffects(c: Content, choice: CityResponseChoice): string[] {
  const { readers, trust, loyalty, stain, watchDays, followupLost } = choice.effects;
  const signed = (n: number) => n < 0 ? `−${-n}` : `+${n}`;
  return [
    readers ? tr('Читатели: {0}', signed(readers)) : '',
    trust ? tr('Репутация: {0} п.п.', signed(trust)) : '',
    loyalty ? tr('Лояльность автора: {0} п.п.', signed(Math.round(loyalty * 100))) : '',
    stain ? tr('Пятно на здании: {0} п.п.', signed(Math.round(stain * 100))) : '',
    watchDays ? tr('Риск разоблачения ×{0} на {1} дн.', c.balance.cityResponseWatch, watchDays) : '',
    followupLost ? tr('Завтра нужна та же тема на первой полосе. Иначе читатели: −{0}.', followupLost) : '',
  ].filter(Boolean);
}
