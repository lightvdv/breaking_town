import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { createGame, playTurn } from '../src/sim/game';
import { advanceSchools, chooseUpgrade, editorialFocus, prepareIssue, schoolCards, restoreSchools, selectDig, selectHunt, setEditorialPriority } from '../src/sim/editorial';

describe('editorial desk', () => {
  it('restores earned school levels once and keeps both choices distinct up to the last level', () => {
    const state = createGame(content, 82, 'destroy', 'normal', { editorial: true });
    const desk = state.desk!;
    Reflect.deleteProperty(desk, 'offers');
    desk.levels.facts = 2;
    desk.points.facts = 12;
    restoreSchools(state);
    expect(desk.levels.facts).toBe(4);
    expect(desk.offers.map(o => o.level)).toEqual([1, 2, 3, 4]);
    expect(new Set(desk.offers.flatMap(o => o.cards)).size).toBe(8);
    restoreSchools(state);
    advanceSchools(state);
    expect(desk.offers).toHaveLength(4);
    for (const offer of [...desk.offers]) {
      for (const id of offer.cards) expect(content.upgrades.some(u => u.id === id)).toBe(true);
      chooseUpgrade(state, offer.cards[0]);
    }
    expect(state.upgrades).toHaveLength(4);
  });

  it('keeps one priority on reload and rewards the selected investigation when published', () => {
    let state = createGame(content, 111, 'destroy', 'normal', { editorial: true });
    selectDig(state, content, 'pensioners');
    state = JSON.parse(JSON.stringify(state));
    restoreSchools(state);
    expect(editorialFocus(state, content)).toEqual({ priority: 'dig', target: 'pensioners' });
    prepareIssue(state, content);
    expect(state.hand).toHaveLength(1);
    expect(content.cards.find(t => t.id === state.hand[0].templateId)?.target).toBe('pensioners');
    const uid = state.desk!.lead!;
    prepareIssue(state, content);
    expect(state.desk!.lead).toBe(uid);
    expect(() => playTurn(state, content, { publish: [] })).toThrow();
    playTurn(state, content, { publish: [{ cardUid: uid, placement: 2, distortion: 0 }] });
    expect(state.desk!.points.investigation).toBe(1);
    expect(state.desk!.offers.some(o => o.beat === 'investigation')).toBe(true);
    const offers = structuredClone(state.desk!.offers);
    state = JSON.parse(JSON.stringify(state));
    restoreSchools(state);
    expect(state.desk!.offers).toEqual(offers);
    for (const offer of offers) {
      expect(new Set(offer.cards).size).toBe(2);
      expect(offer.cards.every(id => schoolCards[offer.beat].includes(id))).toBe(true);
      chooseUpgrade(state, 'invalid');
      expect(state.desk!.offers[0]).toEqual(offer);
      chooseUpgrade(state, offer.cards[1]);
      expect(state.upgrades).toContain(offer.cards[1]);
      expect(state.upgrades).not.toContain(offer.cards[0]);
    }
  });

  it('searches only the selected workplace even when an investigation target is saved', () => {
    const state = createGame(content, 111, 'destroy', 'normal', { editorial: true });
    const factory = state.buildings.find(b => b.open && b.type === 'factory')!;
    selectDig(state, content, 'pensioners');
    selectHunt(state, content, factory.id);
    expect(editorialFocus(state, content)).toEqual({ priority: 'hunt', target: 'pensioners' });
    prepareIssue(state, content);
    expect(state.hand).toHaveLength(1);
    expect(state.hand[0].building).toBe(factory.id);
    expect(state.desk!.byline[state.hand[0].uid]).toBe('tabloid');
  });

  it('falls back to a local story when the selected search target disappears', () => {
    const state = createGame(content, 111, 'destroy', 'normal', { editorial: true });
    setEditorialPriority(state, 'hunt');
    prepareIssue(state, content);
    expect(state.hand).toHaveLength(1);
    expect(state.desk!.byline[state.hand[0].uid]).toBe('facts');
  });
});
