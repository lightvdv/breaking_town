import './press.css';
import { ASSET_BASE } from '../assets';
import { bootDone, bootLabel, bootProgress, preloadImages } from '../boot';
import { tr } from '../i18n';
import { CityScene } from '../render/scene';
import { buildingName, closedLine, type Content } from '../sim';
import { combine, facts, finished, publishPress, rules, sites, startPress, type Fact } from '../sim/press';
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
  let result = '';
  let filming = false;
  render();
  const [scene] = await Promise.all([
    CityScene.create(host, content, game.city, () => {}, bootProgress),
    preloadImages(Object.keys(labels).map(art), () => {}),
    document.fonts.ready,
  ]);
  new ResizeObserver(() => scene.resize()).observe(host);

  function choose(fact: Fact): void {
    if (finished(game)) return;
    if (filming) scene.skipCutscene();
    const index = selected.indexOf(fact);
    if (index >= 0) selected.splice(index, 1);
    else {
      if (selected.length === 2) selected.shift();
      selected.push(fact);
    }
    render();
    hand.querySelector<HTMLButtonElement>('[data-fact="' + fact + '"]')?.focus({ preventScroll: true });
  }

  function render(): void {
    const story = combine(game, selected);
    const over = finished(game);
    stats.replaceChildren(
      h('b', {}, tr('Выпуск {0} из {1}', over ? game.issue - 1 : game.issue, rules.issues)),
      h('strong', {}, tr('Закройте три места · {0}/{1}', game.closed, rules.goal)),
    );
    let title = selected.length ? tr('Добавьте второй факт') : tr('Соедините два факта');
    let line = result || tr('Заполните шкалу скандала, чтобы закрыть место.');
    if (story) {
      title = story.headline;
      const site = story.target;
      const name = buildingName(game.city, content, game.places[site].id);
      const total = Math.min(game.limit[site], game.damage[site] + story.power);
      const forecast = total === game.limit[site] ? tr('Закроется') : total + '/' + game.limit[site];
      line = tr('{0} → {1} · Завтра — {2}', name, forecast, labels[story.next]);
    }
    if (over) title = game.closed >= rules.goal ? tr('Три места закрыты. Вы победили!') : tr('Срок вышел. Город устоял!');
    paper.replaceChildren(h('h1', {}, title), h('p', {}, line));
    hand.replaceChildren();
    if (!over) {
      for (const fact of game.hand) {
        const site = sites.find(s => s === fact);
        const meter = h('div', { class: 'meter' });
        if (site) {
          const gain = story?.target === site ? story.power : 0;
          for (let i = 0; i < game.limit[site]; i++) {
            meter.append(h('i', { class: i < game.damage[site] ? 'hit' : i < game.damage[site] + gain ? 'gain' : '' }));
          }
        }
        const caption = site ? content.buildings.find(b => b.type === site)!.name : tr('Из выпуска');
        hand.append(h('button', {
          class: site ? 'fact' : 'fact bonus', 'data-fact': fact, 'aria-pressed': String(selected.includes(fact)),
          onclick: () => choose(fact),
        }, h('small', {}, caption), h('img', { src: art(fact), alt: '' }), h('b', {}, labels[fact]),
        site ? meter : h('em', {}, tr('×2 в другом месте'))));
      }
    }
    action.disabled = filming || (!over && !story);
    action.textContent = over ? tr('Сыграть ещё') : tr('В печать');
  }

  action.onclick = async () => {
    if (filming) return;
    if (finished(game)) {
      game = startPress(content, Date.now());
      result = '';
      scene.setState(game.city, false);
      scene.resetView();
      render();
      return;
    }
    const story = publishPress(game, selected);
    if (!story) return;
    const place = game.places[story.target];
    track('press_issue', { pair: selected.join('+'), closed: game.closed, issue: game.issue - 1, final: finished(game) });
    selected.length = 0;
    result = place.open
      ? tr('{0} · Скандал {1}/{2}. {3}!', buildingName(game.city, content, place.id), game.damage[story.target], game.limit[story.target], labels[story.next])
      : tr('{0}! {1}!', closedLine(game.city, content, place.id), labels[story.next]);
    scene.setState(game.city, true);
    filming = !settings.skipCutscenes;
    render();
    if (filming) {
      try {
        await scene.playMorning(place.id, Object.values(game.city.lastReactions)[0], story.next === 'queue');
      } finally {
        filming = false;
        action.disabled = !finished(game) && selected.length !== 2;
      }
    }
  };
  host.addEventListener('pointerdown', () => { if (filming) scene.skipCutscene(); });
  bootDone();
}
