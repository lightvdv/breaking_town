import { ASSET_BASE, STORAGE_SUFFIX } from '../assets';
import { bootDone, bootLabel, bootProgress, preloadImages } from '../boot';
import { lang, tr } from '../i18n';
import { chooseLang } from '../lang';
import { versionLabel } from '../version';
import type { CityScene } from '../render/scene';
import { createGame, storyTitle, type CardInstance, type Content, type Reaction } from '../sim';
import { buy, forecast, income, newTown, price, printIssue, properties, search, switchStory, type Focus, type Town } from '../sim/ownership';
import { cityEvent, cityMap, landscape, streetLife } from './estateCity';
import { h, select } from './dom';
import { initAnalytics, setAnalytics, track } from './analytics';
import { loadSettings, saveSettings } from './settings';
import { sound } from './sound';

const key = 'breaking-town-estate-v1' + STORAGE_SUFFIX;
const sprite = (path: string) => ASSET_BASE + 'sprites/' + path + '.png';
const art = (path: string) => h('img', { src: sprite(path), alt: '' });
const money = (amount: number) => tr('{0} ₽', amount.toLocaleString(lang()));
const action = (label: string, onclick: () => void, style = '', disabled = false) =>
  h('button', { class: style, onclick, disabled }, label);

export async function mountEstate(root: HTMLElement, c: Content) {
  const lots = properties(c);
  const settings = loadSettings();
  initAnalytics(settings.analytics);
  sound.setVolumes(settings.musicVolume, settings.sfxVolume);
  root.addEventListener('pointerdown', () => sound.unlock());
  let town = newTown(lots);
  let storageError = false;
  try {
    const saved = localStorage.getItem(key);
    if (saved) {
      const data: Town = JSON.parse(saved);
      if (data.damage.length === lots.length && data.owned.every(id => lots[id])) town = { ...town, ...data };
    }
  } catch {
    storageError = true;
  }
  let selected = lots.findIndex((lot, id) => lot.type === 'home' && !town.owned.includes(id));
  if (selected < 0) selected = 0;
  let spin: 0 | 2 = 0;
  const won = () => town.owned.length === lots.length;
  const houseArt = (type: string) => sprite('buildings/' + type + '_active');
  const picture = (story: CardInstance) =>
    art('news/' + story.templateId + (story.conflict ? '__' + story.conflict.join('__') : ''));
  const stat = (icon: string, label: string, value: string) =>
    h('div', { class: 'stat' }, art('ui/' + icon), h('div', {}, h('small', {}, label), h('strong', {}, value)));

  let catalog = false;
  let scene: CityScene | undefined;
  const host = h('div', { class: 'live-city' });
  const world = createGame(c, 17);
  let showing = false;
  const skip = action(tr('Пропустить'), () => scene?.skipCutscene(), 'skip-city');
  skip.hidden = true;

  function updateCity(printed: boolean) {
    if (!scene) return;
    const event = cityEvent(town, lots, c);
    const reaction: Reaction = town.last?.boycott ? 'doubted' : event?.row === 13 ? 'happy'
      : event?.row === 16 || event?.row === 9 ? 'outraged' : event?.row === 12 ? 'scared' : 'talk';
    world.turn = town.day;
    world.lastReactions = {};
    for (const r of world.residents) {
      const affected = (r.id * 37 + town.day * 7) % 100;
      r.protestTurns = event?.row === 9 && affected < 15 ? 1 : 0;
      r.fearTurns = reaction === 'scared' && affected < 15 ? 1 : 0;
      r.status = (r.id * 17) % 100 < town.decline * 0.35 ? 'left' : 'active';
      if (printed && (affected < 36 || town.last?.story.conflict?.includes(r.group))) {
        world.lastReactions[r.id] = reaction;
      }
    }
    scene.setState(world, printed);
    if (!printed || showing || settings.skipCutscenes || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    showing = true;
    skip.hidden = false;
    void scene.playMorning(event?.id ?? null, reaction).finally(() => {
      showing = false;
      skip.hidden = true;
    });
  }

  function changeFocus(focus: Focus) {
    town.focus = focus;
    draw();
  }

  function editor() {
    const focus = town.focus;
    const paper = h('section', { class: 'paper' },
      h('div', { class: 'edition' }, h('span', {}, tr('Выпуск № {0}', town.day)),
        h('span', {}, tr('Ежедневная газета')), h('span', {}, money(2))),
      h('div', { class: 'mast' }, tr('Городской вестник')),
      h('div', { class: 'folio' }, tr('Доверие {0}%', town.trust), h('b', {}, tr('Сопротивление {0}%', town.resistance))));
    if (won()) {
      paper.append(art('ui/governor'), h('h2', {}, tr('Весь город ваш!')),
        h('p', {}, tr('Вы скупили все участки за {0} выпусков.', town.day - 1)), restart());
      return paper;
    }
    if (town.story) {
      const preview = forecast(town, lots, c, spin);
      const framing = (level: 0 | 2, name: string) => action(name, () => {
        spin = level;
        draw();
      }, spin === level ? 'active' : '');
      if (town.alternative) {
        const other = town.alternative;
        const alternative = forecast({ ...town, story: other }, lots, c, spin);
        paper.append(h('button', { class: 'other-story', onclick: () => {
          switchStory(town);
          draw();
        } }, picture(other), h('span', {}, h('b', {}, tr('Выбрать другую новость')),
          h('small', {}, storyTitle(c, other, spin)),
          h('small', {}, tr('Продажи {0} экз. • Упадок +{1}', alternative.copies, alternative.decline)))));
      }
      paper.append(h('h3', { class: 'kicker' }, tr('Главная новость')),
        h('div', { class: 'headline' }, picture(town.story),
          h('h2', {}, storyTitle(c, town.story, spin))),
        h('h3', { class: 'kicker' }, tr('Подача новости')),
        h('div', { class: 'row' }, framing(0, tr('Как есть')), framing(2, tr('Раздуть'))),
        h('p', {}, tr('Продажи {0} экз. • Доверие {1}% • Упадок +{2}', preview.copies, preview.trust, preview.decline)));
      paper.append(h('div', { class: 'projection' },
        tr('После печати сопротивление составит {0}%', preview.resistance),
        preview.blocked > 0 && h('strong', {}, tr('Город сдержит упадок на {0} п.', preview.blocked)),
        preview.boycott > 0 && h('strong', {}, tr('Бойкот сократит продажи на {0} экз.', preview.boycott))));
      if (preview.offer !== undefined) paper.append(h('strong', { class: 'sale-text' },
        tr('После печати — ещё −20% на объект «{0}»', lots[preview.offer].name)));
      if (focus.kind === 'hunt') paper.append(h('p', {}, tr('{0} · скидка +{1} п.', lots[focus.lot].name, preview.discount)));
      paper.append(action(tr('В печать · +{0}', money(preview.sales + preview.rent)), () => {
        scene?.skipCutscene();
        catalog = false;
        printIssue(town, lots, c, spin);
        track('turn_end', { kind: 'estate', day: town.day - 1, spin, focus: focus.kind });
        sound.play('press');
        spin = 0;
        const event = cityEvent(town, lots, c);
        if (event?.id !== undefined) selected = event.id;
        draw();
        updateCity(true);
        root.querySelector('.city-frame')?.scrollIntoView({ block: 'nearest' });
      }, 'primary'));
      return paper;
    }

    const choice = (value: Focus, icon: string, title: string, caption: string) =>
      h('button', { class: 'choice' + (focus.kind === value.kind ? ' active' : ''),
        onclick: () => { if (focus.kind !== value.kind) changeFocus(value); } }, art('news/' + icon),
        h('span', {}, h('strong', {}, title), h('small', {}, caption)));
    const targets = lots.flatMap((lot, id) => lot.type === 'home' ? [] : [{ value: String(id), label: lot.name }]);
    const last = town.last;
    const event = cityEvent(town, lots, c);
    paper.append(h('article', { class: 'front' },
      h('div', { class: 'kicker' }, last ? tr('Вчера на первой полосе') : tr('Деловая хроника')),
      h('h2', {}, last ? storyTitle(c, last.story, last.spin) : tr('Город выставили на продажу')),
      h('div', { class: 'columns' },
        last ? picture(last.story) : art('news/cityhall_meeting'),
        h('p', {}, event ? event.location + '. ' + event.text + '.' :
          tr('На торги вышли дома, магазины и завод. Редакция планирует выкупить весь город на доходы от газеты и аренды.'))),
      last && h('div', { class: 'byline' }, tr('Продано {0} экз. • Выручка {1}', last.sales / 2, money(last.sales)))) ,
      h('h2', { class: 'kicker' }, tr('Что ищем сегодня?')),
      choice({ kind: 'city' }, 'festival', tr('Новости города'), tr('События и жизнь горожан')),
      choice({ kind: 'hunt', lot: Number(targets[0].value) }, 'factory_accident', tr('Травля'), tr('Снизить цену конкретного объекта')),
      choice({ kind: 'conflict', readers: c.groups[0].id, against: c.groups[1].id },
        'conflict_shop_fight', tr('Стравить группы'), tr('Больше продаж и быстрее упадок')));
    if (focus.kind === 'hunt') {
      paper.append(h('label', {}, tr('Объект'), select(targets, String(focus.lot),
        value => changeFocus({ kind: 'hunt', lot: Number(value) }))));
    }
    if (focus.kind === 'conflict') {
      const groupPicker = (field: 'readers' | 'against', other: string, label: string) =>
        h('label', {}, label, select(c.groups.map(g => ({ value: g.id, label: g.name, disabled: g.id === other })),
          focus[field], value => changeFocus({ ...focus, [field]: value })));
      paper.append(h('div', { class: 'row' }, groupPicker('readers', focus.against, tr('Кого')),
        groupPicker('against', focus.readers, tr('Против кого'))));
    }
    paper.append(action(tr('Искать новости'), () => {
      search(town, lots, c);
      sound.play('paper');
      draw();
      root.querySelector('.paper')?.scrollIntoView({ block: 'nearest' });
    }, 'primary'));
    return paper;
  }

  let showPrices = false;
  function market() {
    const lot = lots[selected];
    const cost = price(town, lots, selected);
    const owned = town.owned.includes(selected);
    const event = cityEvent(town, lots, c);
    const propertyButton = (id: number) => {
      const item = lots[id];
      const mine = town.owned.includes(id);
      const label = mine ? tr('Куплено') : money(price(town, lots, id));
      const title = item.name + ' · ' + label;
      const building = h('div', { class: 'building' });
      building.style.backgroundImage = 'url("' + houseArt(item.type) + '")';
      building.style.backgroundSize = item.type === 'home' ? '400% 300%' : '400% 100%';
      if (item.type === 'home') building.style.backgroundPositionY = (id % 3) * 50 + '%';
      return h('button', { class: 'lot' + (mine ? ' mine' : '') + (id === selected ? ' selected' : ''),
        title, 'aria-label': title, onclick: () => { selected = id; draw(); } },
        building, mine ? h('small', {}, '✓') : (catalog || showPrices) && h('small', {}, String(price(town, lots, id))));
    };
    const map = catalog
      ? h('div', { class: 'catalog' }, ...lots.map((item, id) => {
          const cell = propertyButton(id);
          if (town.offer === id) cell.classList.add('discount');
          cell.append(h('span', {}, item.name));
          return cell;
        }))
      : scene ? host : cityMap(ground, town, lots, c, streets, event, propertyButton);
    scene?.markProperties(town.owned, selected, town.offer);
    const purchase = action(owned ? tr('Куплено') : tr('Купить за {0}', money(cost)), () => {
      if (!buy(town, lots, selected)) return;
      track('property_buy', { lot: selected, cost, day: town.day });
      if (won()) track('game_end', { kind: 'estate', day: town.day, outcome: 'win' });
      sound.play(won() ? 'win' : 'coin');
      if (town.owned.length === 1) catalog = false;
      draw();
      if (town.owned.length === 1) root.querySelector('.paper')?.scrollIntoView({ block: 'nearest' });
      if (won()) root.querySelector('.paper')?.scrollIntoView({ block: 'nearest' });
    }, 'primary', owned || cost > town.cash);
    return h('section', { class: 'market' },
      h('div', { class: 'row' }, h('h2', {}, tr('Скупите город')), h('b', {}, town.owned.length + ' / ' + lots.length)),
      h('progress', { max: lots.length, value: town.owned.length }),
      h('div', { class: 'row map-tools' },
        action(tr('Город'), () => { catalog = false; draw(); }, catalog ? '' : 'active'),
        action(tr('Здания'), () => { scene?.skipCutscene(); catalog = true; draw(); }, catalog ? 'active' : ''),
        !catalog && !scene && action(tr('Цены'), () => { showPrices = !showPrices; draw(); }, showPrices ? 'active' : ''),
        !catalog && !!scene && action('−', () => scene?.zoomBy(-1)),
        !catalog && !!scene && action('+', () => scene?.zoomBy(1)),
        !catalog && !!scene && action(tr('Обзор'), () => scene?.resetView())),
      h('div', { class: 'city-frame' }, map, !catalog && skip),
      town.offer !== undefined && action(tr('До следующей печати · {0} −20% · {1}', lots[town.offer].name,
        money(price(town, lots, town.offer))), () => { selected = town.offer!; draw(); }, 'offer-link'),
      h('div', { class: 'deal' }, h('div', {}, h('strong', {}, lot.name),
        h('small', {}, lot.type === 'home' ? tr('Аренда') : tr('Доход'), ' +', money(lot.income), tr(' за выпуск')),
        !owned && cost > town.cash && h('small', {}, tr('Не хватает {0}', money(cost - town.cash)))), purchase),
      h('div', { class: 'opposition' }, art('ui/residents'),
        h('div', {}, h('strong', {}, tr('Сопротивление {0}%', town.resistance)),
          h('progress', { max: 100, value: town.resistance }),
          h('small', {}, town.resistance >= 50
            ? tr('Бойкот. Негативный выпуск купит на четверть меньше читателей.')
            : tr('Горожане сопротивляются негативу. С 50% начинается бойкот.')))),
      event && h('div', { class: 'city-event', role: 'status' }, art('fx/' + event.icon),
        h('div', {}, h('strong', {}, event.location), h('small', {}, event.text),
          !!town.last?.blocked && h('small', {}, tr('Город предотвратил {0} п. упадка', town.last.blocked)))));
  }

  function restart() {
    return action(tr('Новая игра'), () => {
      if (!won() && !confirm(tr('Начать заново? Текущая партия будет потеряна.'))) return;
      scene?.skipCutscene();
      town = newTown(lots);
      updateCity(false);
      catalog = false;
      selected = lots.findIndex(lot => lot.type === 'home');
      spin = 0;
      draw();
    });
  }

  function draw() {
    try {
      localStorage.setItem(key, JSON.stringify(town));
      storageError = false;
    } catch {
      storageError = true;
    }
    const last = town.last;
    const help = h('details', {}, h('summary', {}, tr('Как играть')),
      h('p', {}, tr('Купите все здания с землёй. Выберите объект на карте и нажмите «Купить». Каждый выпуск приносит выручку от газеты и доход со всех покупок.')),
      h('p', {}, tr('Выберите тему, найдите новость и решите, как её подать. Сенсации продаются лучше, но снижают доверие и будущий тираж. Факты возвращают доверие.')),
      h('p', {}, tr('Упадок даёт скидку до 70%. Травля даёт дополнительную скидку до 50%. В конфликте вторая группа становится героем обвинений. Срока нет.')),
      h('p', {}, tr('Бирюзовые флажки отмечают ваши здания. Золотая рамка показывает выбор. После печати значок над улицей указывает место события.')),
      h('p', {}, tr('Негатив повышает сопротивление на 10 пунктов, сенсация на 20, максимум до 80%. Оно ослабляет упадок и скидку от травли. При 50% и выше негатив теряет четверть продаж. Спокойная городская новость без искажений снижает сопротивление на 25 пунктов.')),
      h('p', {}, tr('Сравните две новости и выберите одну. Негативный выпуск о здании даёт ещё 20% скидки на него до следующей печати. В разделе «Здания» можно выбрать любой объект, в разделе «Город» — двигать карту и менять масштаб.')),
      restart(), action(settings.analytics ? tr('Статистика включена') : tr('Статистика отключена'), () => {
        settings.analytics = !settings.analytics;
        saveSettings(settings);
        setAnalytics(settings.analytics);
        draw();
      }), h('small', {}, versionLabel));
    root.replaceChildren(
      h('header', {}, art('ui/issue_3'), h('h1', {}, tr('Утка в номер')), help,
        action(lang() === 'ru' ? 'EN' : 'RU', () => chooseLang(lang() === 'ru' ? 'en' : 'ru'))),
      h('div', { class: 'stats' }, stat('money', tr('Касса'), money(town.cash)),
        stat('place_1', tr('За выпуск'), '+' + money(income(town, lots))),
        stat('city_state_' + Math.floor(town.decline / 25), tr('Упадок'), town.decline + '%'),
        stat('price_2', tr('Скидка на землю'), Math.round(town.decline * 0.7) + '%')),
      ...(storageError ? [h('p', {}, tr('Сохранение недоступно'))] : []),
      !won() && town.day <= 2 ? h('div', { class: 'first-steps' },
        h('strong', {}, tr('Цель — купить все 22 здания')),
        h('span', {}, town.story ? tr('Сравните заголовки, выберите подачу и нажмите «В печать».')
          : town.owned.length === 0 ? tr('Выберите дом в разделе «Здания» и купите его. За каждый выпуск вы получите аренду.')
          : tr('Выберите тему и нажмите «Искать новости». Продажи газеты и аренда оплатят следующую покупку.')),
        action(town.owned.length === 0 && !town.story ? tr('К зданиям') : tr('К газете'), () => {
          const buying = !town.owned.length && !town.story;
          if (buying) { catalog = true; draw(); }
          root.querySelector(buying ? '.catalog' : '.paper')?.scrollIntoView({ block: 'start' });
        })) : h('div', { hidden: true }),
      h('main', {}, editor(), market()),
      ...(last ? [h('footer', {}, picture(last.story), h('div', {}, h('small', {}, tr('Итоги выпуска № {0}', town.day - 1)),
        h('strong', {}, storyTitle(c, last.story, last.spin)),
        h('div', {}, tr('Газета +{0} • Недвижимость +{1} • Упадок +{2}', money(last.sales), money(last.rent), last.decline))))] : []));
  }
  bootLabel();
  const [ground] = await Promise.all([
    landscape(), preloadImages([...new Set(lots.map(lot => houseArt(lot.type)))], bootProgress),
  ]);
  const streets = streetLife(c);
  draw();
  bootDone();

  // Load the original animated city behind the playable low-cost map.
  host.classList.add('preparing');
  root.after(host);
  try {
    const { CityScene } = await import('../render/scene');
    scene = await CityScene.create(host, c, world, () => {});
    scene.enableProperties(id => { selected = id; draw(); });
    host.classList.remove('preparing');
    host.remove();
    updateCity(false);
    const observer = new ResizeObserver(() => {
      if (host.clientWidth && host.clientHeight) scene?.resizeHost();
    });
    observer.observe(host);
    draw();
  } catch {
    host.remove();
    scene = undefined;
  }
}
