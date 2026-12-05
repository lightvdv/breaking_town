import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { createGame, playTurn } from '../src/sim/game';
import { advanceSchools, chooseUpgrade, editorialFocus, prepareIssue, schoolCards, restoreSchools, selectDig, selectHunt, setEffort } from '../src/sim/editorial';
import { createRng } from '../src/sim/rng';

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

  it('accumulates effort across issues and reload, then offers cards for publishing targeted dirt', () => {
    let state = createGame(content, 111, 'destroy', 'normal', { editorial: true });
    selectDig(state, content, 'pensioners');
    setEffort(state, content, 'dig', 50);
    for (let day = 1; day <= 2; day++) {
      state = JSON.parse(JSON.stringify(state));
      state.rng = createRng(1); // No local find at 50%.
      prepareIssue(state, content);
      expect(state.desk!.filler).toBe(false);
      expect(state.hand).toHaveLength(1);
      expect(state.desk!.focus.progress).toBe(day === 1 ? 50 : 0);
      const found = content.cards.find(t => t.id === state.hand[0].templateId);
      if (day === 1) expect(found?.source).toBe('fact');
      else expect(found?.target).toBe('pensioners');
      const uid = state.desk!.lead!;
      prepareIssue(state, content);
      expect(state.desk!.lead).toBe(uid);
      expect(() => playTurn(state, content, { publish: [] })).toThrow();
      playTurn(state, content, { publish: [{ cardUid: uid, placement: 2, distortion: 0 }] });
      if (day === 1) {
        const offer = state.desk!.offers[0];
        expect(offer.beat).toBe('facts');
        setEffort(state, content, 'dig', 45);
        expect(state.desk!.focus.dig).toBe(45);
        setEffort(state, content, 'dig', 50);
        chooseUpgrade(state, offer.cards[0]);
      }
    }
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

  it('caps efforts at 100% and searches the selected workplace', () => {
    const state = createGame(content, 111, 'destroy', 'normal', { editorial: true });
    const factory = state.buildings.find(b => b.open && b.type === 'factory')!;
    selectHunt(state, content, factory.id);
    expect(editorialFocus(state, content).hunt).toBe(10);
    selectDig(state, content, 'pensioners');
    setEffort(state, content, 'dig', 95);
    expect(editorialFocus(state, content).dig).toBe(90);
    selectDig(state, content, null);
    setEffort(state, content, 'hunt', 100);
    prepareIssue(state, content);
    expect(state.hand).toHaveLength(1);
    expect(state.hand[0].building).toBe(factory.id);
    expect(state.desk!.byline[state.hand[0].uid]).toBe('tabloid');
  });
});
