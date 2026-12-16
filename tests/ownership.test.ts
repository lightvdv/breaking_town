import { expect, it } from 'vitest';
import { content } from '../src/content';
import { buy, income, newTown, price, printIssue, properties, search } from '../src/sim/ownership';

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
  for (let i = 0; i < 12; i++) {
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
