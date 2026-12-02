import { ASSET_BASE } from '../assets';
import { tr } from '../i18n';
import { assign, authorFor, beats, duration, chooseUpgrade, prepareIssue, thresholds, schoolCards, type Beat } from '../sim/editorial';
import { cardTruth, storyTitle } from '../sim/news';
import type { CardInstance, Content, GameState } from '../sim/types';
import { h } from './dom';

const names = () => ({ facts: tr('Школа факта'), tabloid: tr('Жёлтая пресса'), investigation: tr('Расследования') });
const tasks = () => ({ facts: tr('Проверить городские события'), tabloid: tr('Собрать слухи'), investigation: tr('Разобрать досье') });
const training = () => ({
  facts: tr('Печатайте правду.'),
  tabloid: tr('Публикуйте слухи или искажайте материал.'),
  investigation: tr('Доведите расследование до публикации.'),
});

export function editorialView(state: GameState, c: Content, distortion: number,
  refresh: () => void, article: (card: CardInstance) => HTMLElement,
  upgradeCard: (id: string, foot: HTMLElement | null) => HTMLElement): HTMLElement {
  const desk = state.desk!;
  const author = (id: string) => c.reporters.find(r => r.id === id)!.name;
  const button = (label: string, action: () => void, disabled = false) =>
    h('button', { disabled, onclick: () => { action(); refresh(); } }, label);
  const offer = desk.offers[0];
  if (offer) {
    return h('section', { class: 'school-award' },
      h('h3', { class: 'section' }, tr('{0} · уровень {1}', names()[offer.beat], offer.level)),
      h('p', {}, tr('Выберите улучшение для газеты.')),
      h('div', { class: 'school-pair' }, ...offer.cards.map(id =>
        upgradeCard(id, button(tr('Взять'), () => chooseUpgrade(state, id))))));
  }
  const progress = beats.map(beat => {
    const level = desk.levels[beat];
    const next = thresholds[level];
    return h('div', { class: 'event-bar', title: training()[beat] },
      h('b', {}, tr('{0} · уровень {1}', names()[beat], level)),
      h('span', { class: 'event-track' }, h('i', { style: `width: ${next ? 100 * desk.points[beat] / next : 100}%` })),
      h('small', {}, next ? tr('Опыт {0}/{1}', desk.points[beat], next) : tr('Освоено')));
  });
  const section = h('section', { class: 'desk-work' });
  if (desk.phase === 'assign') {
    section.append(h('h3', {}, tr('Поручения на сегодня')));
    for (const beat of beats) {
      const id = authorFor(state, beat);
      const busy = desk.jobs.some(j => j.author === id);
      section.append(h('div', { class: 'assignment-row' },
        h('img', { class: 'portrait', src: ASSET_BASE + 'sprites/reporters/' + id + '.png', alt: '', width: 40, height: 40 }),
        h('div', {}, h('b', {}, tasks()[beat]), h('small', {}, tr('{0} · {1} · дн. {2}', author(id), names()[beat], duration(state, beat)))),
        button(tr('Поручить'), () => assign(state, beat), busy)));
    }
    for (const job of desk.jobs) section.append(h('p', {}, tr('{0} — {1}. К выпуску № {2}', author(job.author), tasks()[job.beat], job.due),
      job.started === state.turn ? button(tr('Отозвать'), () => { desk.jobs = desk.jobs.filter(j => j !== job); }) : null));
    section.append(button(tr('Перейти к редактуре'), () => prepareIssue(state, c)));
  } else {
    section.append(h('h3', {}, tr('Главная новость')));
    if (desk.filler) section.append(h('p', {}, tr('Готовых материалов нет. Сегодня печатаем дежурную заметку.')));
    for (const candidate of state.hand) {
      if (candidate.uid !== desk.lead) section.append(button(storyTitle(c, candidate, 0), () => { desk.lead = candidate.uid; }));
    }
    const card = state.hand.find(x => x.uid === desk.lead)!;
    section.append(article(card));
    if (!desk.filler) {
      const earned: Beat = cardTruth(card, distortion) === 0 ? 'facts' : 'tabloid';
      section.append(h('p', {}, tr('После печати: +1 · {0}', names()[earned]),
        desk.byline[card.uid] === 'investigation' ? tr(' · +2 за расследование') : ''));
    }
  }
  const owned = state.upgrades.filter(id => beats.some(beat => schoolCards[beat].includes(id)));
  return h('section', { class: 'editorial-desk' }, section,
    h('aside', { class: 'desk-ledger' }, h('h3', { class: 'section' }, tr('Школы газеты')),
      h('p', { class: 'school-note' }, tr('За каждый уровень выберите одну из двух карт школы.')), ...progress,
      owned.length ? h('details', {}, h('summary', {}, tr('Улучшения газеты · {0}', owned.length)),
        h('div', { class: 'school-pair' }, ...owned.map(id => upgradeCard(id, null)))) : null));
}
