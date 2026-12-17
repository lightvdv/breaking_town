import { expect, it } from 'vitest';
import { content } from '../src/content';
import { buy, forecast, income, newTown, price, printIssue, properties, search, switchStory } from '../src/sim/ownership';

const lots = properties(content);

it('discounts a targeted site separately and pays each purchased property once', () => {
  const town = newTown(lots);
  const home = lots.findIndex(lot => lot.type === 'home');
  const factory = lots.findIndex(lot => lot.type === 'factory');
  expect(buy(town, lots, factory)).toBe(false);
  expect(buy(town, lots, home)).toBe(true);
  expect(buy(town, lots, home)).toBe(false);
  const cash = town.cash;
  town.focus = { kind: 'hunt', lot: factory };
  search(town, lots, content);
  printIssue(town, lots, content, 2);
  expect(town.cash).toBe(cash + town.last!.sales + lots[home].income);
  expect(price(town, lots, factory)).toBeLessThan(lots[factory].value * 0.75);
  expect(price(town, lots, home)).toBeLessThan(lots[home].value);
  expect(income(town, lots)).toBe(lots[home].income);
});

it('finds stories for every business and allows buying the whole town after collapse', () => {
  const town = newTown(lots);
  lots.forEach((lot, id) => {
    if (lot.type === 'home') return;
    town.focus = { kind: 'hunt', lot: id };
    search(town, lots, content);
    expect(town.story?.building).toBe(id);
    printIssue(town, lots, content, 0);
  });
  town.focus = { kind: 'conflict', readers: 'workers', against: 'youth' };
  for (let i = 0; i < 50 && town.decline < 100; i++) {
    search(town, lots, content);
    expect(town.story?.conflict).toEqual(['youth', 'workers']);
    printIssue(town, lots, content, 2);
  }
  expect(town.decline).toBe(100);
  town.focus = { kind: 'city' };
  for (let i = 0; i < 30 && town.owned.length < lots.length; i++) {
    search(town, lots, content);
    printIssue(town, lots, content, 0);
    lots.forEach((_, id) => buy(town, lots, id));
  }
  expect(town.owned).toHaveLength(lots.length);
  search(town, lots, content);
  expect(town.story).toBeUndefined();
});

it('applies resistance to the next negative issue and lets calm coverage ease it', () => {
  const town = newTown(lots);
  town.focus = { kind: 'hunt', lot: 0 };
  search(town, lots, content);
  const first = forecast(town, lots, content, 2);
  printIssue(town, lots, content, 2);
  expect(town.resistance).toBe(first.resistance);
  expect(town.resistance).toBeGreaterThan(0);
  town.resistance = 60;
  search(town, lots, content);
  const next = forecast(town, lots, content, 2);
  expect(next.discount).toBeLessThan(first.discount);
  expect(next.decline).toBeLessThan(first.decline);
  expect(next.boycott).toBeGreaterThan(0);
  printIssue(town, lots, content, 2);
  expect(town.last?.sales).toBe(next.sales);
  expect(town.damage[0]).toBe(first.discount + next.discount);
  town.focus = { kind: 'city' };
  search(town, lots, content);
  town.story!.templateId = 'festival';
  const calm = forecast(town, lots, content, 0);
  expect(calm.boycott).toBe(0);
  expect(calm.resistance).toBeLessThan(town.resistance);
});

it('offers two different leads and expires a local sale at the next printing', () => {
  const town = newTown(lots);
  town.focus = { kind: 'hunt', lot: 0 };
  search(town, lots, content);
  const first = town.story!;
  expect(town.alternative).toBeDefined();
  switchStory(town);
  expect(town.story!.templateId).not.toBe(first.templateId);
  expect(town.alternative).toEqual(first);
  expect(forecast(town, lots, content, 2).offer).toBe(0);
  printIssue(town, lots, content, 2);
  expect(town.alternative).toBeUndefined();
  expect(town.offer).toBe(0);
  expect(price(town, lots, 0)).toBeLessThan(price({ ...town, offer: undefined }, lots, 0));
  town.focus = { kind: 'city' };
  search(town, lots, content);
  expect(town.offer).toBe(0);
  if (forecast(town, lots, content, 0).negative) switchStory(town);
  expect(forecast(town, lots, content, 0).negative).toBe(false);
  printIssue(town, lots, content, 0);
  expect(town.offer).toBeUndefined();
});
