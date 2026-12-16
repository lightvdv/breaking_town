import { ASSET_BASE, STORAGE_SUFFIX } from '../assets';
import { bootDone, bootLabel, bootProgress, preloadImages } from '../boot';
import { lang, tr } from '../i18n';
import { chooseLang } from '../lang';
import { versionLabel } from '../version';
import { storyTitle, type CardInstance, type Content } from '../sim';
import { buy, forecast, income, newTown, price, printIssue, properties, search, type Focus, type Town } from '../sim/ownership';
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
      if (focus.kind === 'hunt') paper.append(h('p', {}, tr('{0} · скидка +{1} п.', lots[focus.lot].name, preview.discount)));
      paper.append(action(tr('В печать · +{0}', money(preview.sales + preview.rent)), () => {
        printIssue(town, lots, c, spin);
        track('turn_end', { kind: 'estate', day: town.day - 1, spin, focus: focus.kind });
        sound.play('press');
        spin = 0;
        const event = cityEvent(town, lots, c);
        if (event?.id !== undefined) selected = event.id;
        draw();
        root.querySelector('.market')?.scrollIntoView({ block: 'nearest' });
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
    }, 'primary'));
    return paper;
  }

  let showPrices = false;
  function market() {
    const lot = lots[selected];
    const cost = price(town, lots, selected);
    const owned = town.owned.includes(selected);
    const event = cityEvent(town, lots, c);
    const map = cityMap(ground, town, lots, c, streets, event, id => {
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
        building, mine ? h('small', {}, '✓') : showPrices && h('small', {}, String(price(town, lots, id))));
    });
    const purchase = action(owned ? tr('Куплено') : tr('Купить за {0}', money(cost)), () => {
      if (!buy(town, lots, selected)) return;
      track('property_buy', { lot: selected, cost, day: town.day });
      if (won()) track('game_end', { kind: 'estate', day: town.day, outcome: 'win' });
      sound.play(won() ? 'win' : 'coin');
      draw();
      if (won()) root.querySelector('.paper')?.scrollIntoView({ block: 'nearest' });
    }, 'primary', owned || cost > town.cash);
    return h('section', { class: 'market' },
      h('div', { class: 'row' }, h('h2', {}, tr('Скупите город')), h('b', {}, town.owned.length + ' / ' + lots.length)),
      h('progress', { max: lots.length, value: town.owned.length }),
      h('div', { class: 'row map-tools' }, h('strong', {}, tr('✓ Моя недвижимость')),
        action(tr('Цены'), () => { showPrices = !showPrices; draw(); }, showPrices ? 'active' : '')),
      map,
      h('div', { class: 'opposition' }, art('ui/residents'),
        h('div', {}, h('strong', {}, tr('Сопротивление {0}%', town.resistance)),
          h('progress', { max: 100, value: town.resistance }),
          h('small', {}, town.resistance >= 50
            ? tr('Бойкот. Негативный выпуск купит на четверть меньше читателей.')
            : tr('Горожане сопротивляются негативу. С 50% начинается бойкот.')))),
      event && h('div', { class: 'city-event', role: 'status' }, art('fx/' + event.icon),
        h('div', {}, h('strong', {}, event.location), h('small', {}, event.text),
          !!town.last?.blocked && h('small', {}, tr('Город предотвратил {0} п. упадка', town.last.blocked)))),
      h('div', { class: 'deal' }, h('div', {}, h('strong', {}, lot.name),
        h('small', {}, lot.type === 'home' ? tr('Аренда') : tr('Доход'), ' +', money(lot.income), tr(' за выпуск')),
        !owned && cost > town.cash && h('small', {}, tr('Не хватает {0}', money(cost - town.cash)))), purchase));
  }

  function restart() {
    return action(tr('Новая игра'), () => {
      if (!won() && !confirm(tr('Начать заново? Текущая партия будет потеряна.'))) return;
      town = newTown(lots);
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
}
