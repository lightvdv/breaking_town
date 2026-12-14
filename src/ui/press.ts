import './press.css';
import { ASSET_BASE } from '../assets';
import { bootDone, bootLabel, bootProgress, preloadImages } from '../boot';
import { tr } from '../i18n';
import { CityScene } from '../render/scene';
import { buildingName, closedLine, type Content } from '../sim';
import { card, limit, progress, type Indicators, combine, facts, finished, publishPress, rules, sites, startPress, type Fact } from '../sim/press';
import { initAnalytics, track } from './analytics';
import { h } from './dom';
import { loadSettings } from './settings';

export async function mountPress(root: HTMLElement, content: Content): Promise<void> {
  bootLabel();
  const settings = loadSettings();
  initAnalytics(settings.analytics);
  const labels = facts();
  const art = (fact: string) => ASSET_BASE + 'press/' + fact + '.png';
  const seed = Number(new URLSearchParams(location.search).get('seed')) || Date.now();
  let game = startPress(content, seed);
  const selected: Fact[] = [];
  const host = h('div', { class: 'town' });
  const stats = h('header', {});
  const paper = h('section', { 'aria-live': 'polite' });
  const hand = h('div', { class: 'hand' });
  const action = h('button', { class: 'print' });
  const desk = h('main', {}, paper, hand, action);
  root.className = 'press';
  root.append(stats, host, desk);
  const metrics: Record<keyof Indicators, string> = {
    population: tr('Жители'), jobless: tr('Без работы'), crime: tr('Преступность'), panic: tr('Паника'), trust: tr('Доверие к власти'),
  };
  const keys = Object.keys(metrics) as (keyof Indicators)[];
  const stages = [tr('Благополучие'), tr('Беспокойство'), tr('Кризис'), tr('Хаос'), tr('Коллапс')];
  const stage = (n: number) => stages[rules.stages.filter(t => t <= n).length - 1];
  const delta = (n: number) => n > 0 ? '+' + n : String(n);
  const changes = (a: Indicators, b: Indicators) => keys.filter(k => b[k] !== a[k])
    .map(k => metrics[k] + ' ' + delta(b[k] - a[k])).join(' · ');
  let page = 0;
  let help = false;
  let filming = false;
  render();
  const [scene] = await Promise.all([
    CityScene.create(host, content, game.city, () => {}, bootProgress),
    preloadImages(Object.keys(labels).map(art), () => {}),
    document.fonts.ready,
  ]);
  new ResizeObserver(() => scene.resize()).observe(host);

  function view(index: number, instructions = false): void {
    page = index;
    help = instructions;
    render();
    paper.scrollTop = 0;
  }

  function choose(fact: Fact): void {
    const index = selected.indexOf(fact);
    if (index >= 0) selected.splice(index, 1);
    else {
      if (selected.length === 2) selected.shift();
      selected.push(fact);
    }
    render();
    hand.querySelector<HTMLButtonElement>('[data-fact="' + fact + '"]')?.focus({ preventScroll: true });
  }

  function report(): void {
    const item = game.history[page - 1];
    const last = page === game.history.length;
    const ending = last && finished(game);
    const before = game.history[page - 2]?.progress ?? 0;
    paper.replaceChildren(
      h('nav', {},
        h('button', {disabled: page === 1, onclick: () => view(page - 1)}, '←'),
        h('b', {}, tr('После выпуска № {0}', page)),
        h('button', {disabled: last, onclick: () => view(page + 1)}, '→')),
      h('h1', {}, ending ? (progress(game) === 100 ? tr('Город рухнул. Вы победили!') : tr('Срок вышел. Город устоял!')) : item.headline),
      ending ? h('b', {}, item.headline) : '',
      h('p', {}, stage(before) + ' ' + before + '% → ' + stage(item.progress) + ' ' + item.progress + '%'),
    );
    if (ending) paper.append(h('p', {}, tr('За всю партию · {0}', changes(game.initial, game.stats))));
    for (const {text, source, before, after} of item.changes) {
      const tag = source === page ? tr('Ваша статья') : !source ? tr('Жизнь города') : tr('Эхо выпуска № {0}', source);
      paper.append(h('article', {},
        source && source !== page ? h('button', {onclick: () => view(source)}, tag + ' ↗') : h('b', {}, tag),
        h('div', {}, text), h('small', {}, changes(before, after))));
    }
    if (last && !ending && game.pending.length) paper.append(h('p', {}, tr('Историй с продолжением · {0}', game.pending.length)));
  }

  function render(): void {
    const story = combine(game, selected);
    const last = page ? game.history[page - 1] : game.history.at(-1);
    const n = last?.progress ?? 0;
    const current = last?.changes.at(-1)?.after ?? game.initial;
    const previous = last?.changes[0].before ?? game.initial;
    stats.replaceChildren(
      h('nav', {},
        h('b', {}, tr('Выпуск {0} из {1}', page || game.issue, rules.issues)),
        h('strong', {}, stage(n) + ' · ' + n + '%'),
        h('button', {onclick: () => view(page, !help), 'aria-label': tr('Как играть')}, '?')),
      h('progress', {value: String(n), max: 100}),
      h('div', {class: 'indicators'}, ...keys.map(k => {
        const d = current[k] - previous[k];
        return h('div', {}, h('small', {}, metrics[k]), h('b', {}, current[k]),
          d !== 0 && h('span', {class: (k === 'population' || k === 'trust') === (d > 0) ? 'good' : ''}, delta(d)));
      })),
    );
    hand.replaceChildren();
    paper.className = help || page ? 'report' : '';
    action.disabled = false;
    if (help) {
      paper.replaceChildren(h('h1', {}, tr('Как играть')),
        h('p', {}, tr('Доведите город до коллапса за {0} выпусков. Цель — 100%.', rules.issues)),
        h('article', {}, tr('Первый факт выбирает цель. Второй подсказывает обвинение. Нажмите ещё раз, чтобы снять выбор.')),
        h('article', {}, tr('Фиолетовая карта переносит скандал прошлого выпуска. Соедините её с другим местом для двойного удара.')),
        h('article', {}, tr('На отметках {0} начинаются цепочки событий. Полная шкала закрывает здание. В сводке нажмите на номер старого выпуска, чтобы найти причину.', rules.thresholds.join(', '))),
        h('article', {}, tr('Преступность, паника и доверие к власти измеряются от 0 до 100. Каждый пункт роста первых двух или падения доверия даёт очко. Каждые два уехавших или новых безработных дают ещё одно. Цель — {0} очков. Улучшения отнимают очки.', rules.goal)));
      action.textContent = tr('Назад');
      return;
    }
    if (page) {
      report();
      action.textContent = page !== game.history.length ? tr('К последней сводке') : finished(game) ? tr('Сыграть ещё') : tr('Следующий выпуск');
      return;
    }
    const title = story?.headline ?? (selected.length ? tr('Добавьте второй факт') : tr('Соедините два факта'));
    let line = tr('Доведите город до коллапса за {0} выпусков. Цель — 100%.', rules.issues);
    if (story) {
      const site = story.target;
      const name = buildingName(game.city, content, game.places[site].id);
      const total = Math.min(limit, game.damage[site] + story.power);
      const impact = rules.impact[site].map((v, i) => v ? metrics[keys[i + 2]] + ' ' + delta(v * story.power) : '').filter(Boolean);
      line = [name, total === limit ? tr('Закроется') : total + '/' + limit, ...impact].join(' · ');
    } else if (selected.length) line = tr('Первый факт выбирает цель. Второй подсказывает обвинение.');
    paper.replaceChildren(h('h1', {}, title), h('p', {}, line));
    if (last) paper.append(h('button', {onclick: () => view(game.history.length)}, tr('История выпусков')));
    for (const fact of game.hand) {
      const site = sites.find(s => s === fact);
      const meter = h('div', { class: 'meter' });
      if (site) {
        const gain = story?.target === site ? story.power : 0;
        for (let i = 0; i < limit; i++) {
          meter.append(h('i', { class: i < game.damage[site] ? 'hit' : i < game.damage[site] + gain ? 'gain' : '' }));
        }
      }
      const caption = site ? content.buildings.find(b => b.type === site)!.name : tr('Из выпуска');
      hand.append(h('button', {
        class: site ? 'fact' : 'fact bonus', 'data-fact': fact, 'aria-pressed': String(selected.includes(fact)),
        onclick: () => choose(fact),
      }, h('small', {}, caption), h('img', { src: art(fact), alt: '' }), h('b', {}, card(game, fact)[0]),
      site ? meter : h('em', {}, tr('×2 в другом месте'))));
    }
    action.disabled = !story;
    action.textContent = tr('В печать');
  }

  action.onclick = async () => {
    if (filming) scene.skipCutscene();
    if (help) return view(page);
    if (page && page !== game.history.length) return view(game.history.length);
    if (finished(game)) {
      game = startPress(content, Date.now());
      scene.setState(game.city, false);
      scene.resetView();
      return view(0);
    }
    if (page) return view(0);
    if (filming) return;
    const story = publishPress(game, selected);
    if (!story) return;
    const place = game.places[story.target];
    if (!place.open) game.history.at(-1)!.changes[0].text += ' · ' + closedLine(game.city, content, place.id);
    track('press_issue', { pair: selected.join('+'), progress: progress(game), issue: game.issue - 1, final: finished(game) });
    selected.length = 0;
    scene.setState(game.city, true);
    filming = !settings.skipCutscenes;
    view(game.history.length);
    if (filming) {
      try {
        await scene.playMorning(place.id, Object.values(game.city.lastReactions)[0], story.next === 'queue');
      } finally {
        filming = false;
      }
    }
  };
  host.addEventListener('pointerdown', () => { if (filming) scene.skipCutscene(); });
  bootDone();
}
