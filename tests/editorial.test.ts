import { describe, expect, it } from 'vitest';
import { content } from '../src/content';
import { createGame, playTurn } from '../src/sim/game';
import { assign, improve, prepareIssue } from '../src/sim/editorial';
import { createRng } from '../src/sim/rng';

describe('editorial desk', () => {
  it('carries an investigation through two filler issues and reload, then unlocks a specialist', () => {
    let state = createGame(content, 111, 'destroy', 'normal', { editorial: true });
    assign(state, 'investigation');
    assign(state, 'facts');
    expect(state.desk!.jobs).toHaveLength(1);
    for (let day = 1; day <= 3; day++) {
      state = JSON.parse(JSON.stringify(state));
      state.rng = createRng(1);
      prepareIssue(state, content);
      expect(state.desk!.filler).toBe(day < 3);
      const uid = state.desk!.lead!;
      prepareIssue(state, content);
      expect(state.desk!.lead).toBe(uid);
      expect(() => playTurn(state, content, { publish: [] })).toThrow();
      playTurn(state, content, { publish: [{ cardUid: uid, placement: 2, distortion: 0 }] });
    }
    expect(state.desk!.points.investigation).toBe(2);
    expect(state.desk!.points.facts + state.desk!.points.tabloid).toBe(1);
    improve(state, 'investigation');
    expect(state.desk!.points.investigation).toBe(0);
    assign(state, 'facts');
    assign(state, 'investigation');
    expect(state.desk!.jobs.map(j => j.author)).toEqual(['petrova', 'lebedev']);
  });
});
