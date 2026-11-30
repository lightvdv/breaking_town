import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { answerCityResponse, createGame, getModifiers, playTurn, previewPublication, readerCount, templateOf } from '../src/sim';
import { cityResponseWatch } from '../src/sim/cityResponses';
import type { CityResponseDef, Content } from '../src/sim';

const only = (id: string, when: CityResponseDef['when'] = {}): Content => ({
  ...content,
  cityResponses: [{ ...content.cityResponses.find((def) => def.id === id)!, when }],
  balance: { ...content.balance, cityResponseChance: 1, turnLimit: 30 },
});

describe('City responses', () => {
  it('delivers a response to the lead and applies a choice once', () => {
    const c = only('follow-up');
    const state = createGame(c, 7);
    const issue = playTurn(state, c, { publish: [{ cardUid: state.hand[0].uid, placement: 2, distortion: 0 }] });
    expect(state.cityResponses.current).toMatchObject({ id: 'follow-up', due: 2, title: issue.publications[0].title });
    const readers = readerCount(state);
    answerCityResponse(state, c, 0);
    expect(readerCount(state)).toBe(readers + 5);
    expect(state.cityResponses.promise?.due).toBe(3);
    expect(() => answerCityResponse(state, c, 0)).toThrow();
    const second = playTurn(state, c, { publish: [] });
    expect(second.cityFollowup).toBeUndefined();
    const third = playTurn(state, c, { publish: [] });
    expect(third.cityFollowup).toContain('−8');
    expect(state.cityResponses.promise).toBeNull();
  });

  it('delivers a delayed response after an empty issue and never repeats it', () => {
    const c = only('archive');
    const state = createGame(c, 7);
    const issue = playTurn(state, c, { publish: [{ cardUid: state.hand[0].uid, placement: 2, distortion: 0 }] });
    expect(state.cityResponses.current).toBeNull();
    expect(state.cityResponses.pending).toHaveLength(1);
    playTurn(state, c, { publish: [] });
    expect(state.cityResponses.current).toMatchObject({ id: 'archive', due: 3, title: issue.publications[0].title });
    answerCityResponse(state, c, 1);
    expect(cityResponseWatch(state, c)).toBe(c.balance.cityResponseWatch);
    const until = state.cityResponses.watchUntil;
    const card = state.hand[0];
    const publication = { cardUid: card.uid, placement: 2 as const, distortion: 1 };
    const watched = previewPublication(state, c, getModifiers(state, c), publication).exposureRisk;
    const ordinary = { ...state, cityResponses: { ...state.cityResponses, watchUntil: 0 } };
    const risk = previewPublication(ordinary, c, getModifiers(ordinary, c), publication).exposureRisk;
    expect(risk).toBeGreaterThan(0);
    expect(watched).toBeCloseTo(risk * c.balance.cityResponseWatch);
    playTurn(state, c, { publish: [{ cardUid: card.uid, placement: 2, distortion: 0 }] });
    expect(state.cityResponses.pending).toHaveLength(0);
    expect(state.cityResponses.seen).toEqual(['archive']);
    state.turn = until + 1;
    expect(cityResponseWatch(state, c)).toBe(1);
  });

  it('counts a promised topic only when it runs on the front page that day', () => {
    const c = only('follow-up');
    const state = createGame(c, 7);
    const card = state.hand[0];
    state.cityResponses.promise = { due: state.turn, lost: 8, topic: templateOf(c, card.templateId).topic };
    const report = playTurn(state, c, { publish: [{ cardUid: card.uid, placement: 2, distortion: 0 }] });
    expect(report.cityFollowup).toContain('вышло на первой полосе');
    expect(state.cityResponses.promise).toBeNull();
  });
});
