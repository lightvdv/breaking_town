import { expect, it } from 'vitest';
import { content } from '../src/content';
import { combine, finished, progress, publishPress, rules, sites, startPress } from '../src/sim/press';

it('targets the lead, doubles cross-town fallout and preserves the original source', () => {
  const p = startPress(content, 7);
  expect(combine(p, ['shop', 'shop'])).toBeNull();
  expect(combine(p, ['hospital', 'factory'])?.target).toBe('hospital');
  publishPress(p, ['factory', 'hospital']);
  const first = structuredClone(p.history[0]);
  const other = sites.find(s => s !== 'factory' && p.hand.includes(s))!;
  expect(combine(p, ['strike', other])?.power).toBe(2);
  for (let i = 0; i < 4; i++) publishPress(p, p.hand.slice(0, 2));
  expect(p.history[0]).toEqual(first);
  const echoes = p.history.slice(1).flatMap(h => h.changes.filter(c => c.source === 1));
  expect(echoes).toHaveLength(2);
  expect(echoes[0].after.jobless).toBeGreaterThan(echoes[0].before.jobless);
  expect(echoes[1].after.crime).toBeGreaterThan(echoes[1].before.crime);
});

it('keeps the archive, people and available cards consistent through the deadline', () => {
  const p = startPress(content, 11);
  for (let i = 0; i < rules.issues && !finished(p); i++) {
    const lead = p.hand.includes('shop') ? 'shop' : p.hand[0];
    const other = p.hand.find(s => s !== lead)!;
    expect(publishPress(p, [lead, other])).toBeTruthy();
    const active = p.city.residents.filter(r => r.status === 'active');
    expect(p.stats.population).toBe(active.length);
    expect(p.stats.jobless).toBe(active.filter(r => r.job === null).length);
    expect(p.history.at(-1)?.progress).toBe(progress(p));
    expect(p.hand).not.toContain(sites.find(s => !p.places[s].open));
  }
  expect(p.places.shop.open).toBe(false);
  expect(finished(p)).toBe(true);
  expect(publishPress(p, p.hand.slice(0, 2))).toBeNull();
});
