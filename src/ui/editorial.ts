import { ASSET_BASE } from '../assets';
import { tr } from '../i18n';
import { assign, authorFor, beats, duration, improve, prepareIssue, prices, specialists, type Beat } from '../sim/editorial';
import { cardTruth, maxDistortion, minDistortion, storyTitle } from '../sim/news';
import type { Content, GameState } from '../sim/types';
import { h } from './dom';

const names = () => ({ facts: tr('Школа факта'), tabloid: tr('Жёлтая пресса'), investigation: tr('Расследования') });
const tasks = () => ({ facts: tr('Проверить городские события'), tabloid: tr('Собрать слухи'), investigation: tr('Разобрать досье') });
const training = () => ({
  facts: tr('Печатайте правду.'),
  tabloid: tr('Публикуйте слухи или искажайте материал.'),
  investigation: tr('Доведите расследование до публикации.'),
});

export function editorialView(state: GameState, c: Content, distortion: number,
  changeDistortion: (value: number) => void, refresh: () => void): HTMLElement {
  const desk = state.desk!;
  const author = (id: string) => c.reporters.find(r => r.id === id)!.name;
  const button = (label: string, action: () => void, disabled = false) =>
    h('button', { disabled, onclick: () => { action(); refresh(); } }, label);
  const folders = beats.map(beat => {
    const level = desk.levels[beat];
    const cost = prices[level];
    const perk = level === 0 ? author(specialists[beat]) : tr('Мастерство');
    return h('div', { class: 'desk-folder' },
      h('img', { src: ASSET_BASE + 'sprites/reporters/' + specialists[beat] + '.png', width: 32, height: 32, alt: '' }), h('strong', {}, names()[beat]),
      h('small', {}, tr('Уровень {0} · опыт {1}', level, desk.points[beat])),
      h('small', {}, training()[beat]),
      level < 2 ? h('small', {}, level === 0 ? tr('Отдельный автор для этого поручения.') :
        beat === 'investigation' ? tr('Расследование за один день.') : tr('Гарантированная находка интересного материала.')) : null,
      cost === undefined ? h('b', {}, tr('Освоено')) :
        button(tr('{0} · {1} опыта', perk, cost), () => improve(state, beat), desk.points[beat] < cost));
  });
  const head = h('header', { class: 'desk-head' }, h('img', { src: ASSET_BASE + 'editorial-desk.png', alt: '' }),
    h('div', {}, h('small', {}, tr('Выпуск № {0}', state.turn)), h('h2', {}, tr('Редакторский стол'))));
  const section = h('section', { class: 'desk-work' });
  if (desk.phase === 'assign') {
    section.append(h('h3', {}, tr('Поручения на сегодня')));
    for (const beat of beats) {
      const id = authorFor(state, beat);
      section.append(button(tr('{0} · {1} · дн. {2}', tasks()[beat], author(id), duration(state, beat)),
        () => assign(state, beat), desk.jobs.some(j => j.author === id)));
    }
    for (const job of desk.jobs) section.append(h('p', {}, tr('{0} — {1}. К выпуску № {2}', author(job.author), tasks()[job.beat], job.due),
      job.started === state.turn ? button(tr('Отозвать'), () => { desk.jobs = desk.jobs.filter(j => j !== job); }) : null));
    section.append(button(tr('Перейти к редактуре'), () => prepareIssue(state, c)));
  } else {
    section.append(h('h3', {}, tr('Главная новость')));
    if (desk.filler) section.append(h('p', {}, tr('Готовых материалов нет. Сегодня печатаем дежурную заметку.')));
    for (const candidate of state.hand) {
      if (candidate.uid !== desk.lead) section.append(button(storyTitle(c, candidate, 0), () => { desk.lead = candidate.uid; changeDistortion(0); }));
    }
    const card = state.hand.find(x => x.uid === desk.lead)!;
    section.append(h('h2', {}, storyTitle(c, card, distortion)));
    if (!desk.filler) {
      section.append(h('small', {}, author(card.reporterId)));
      for (let i = minDistortion(card); i <= maxDistortion(card); i++) {
        const value = i;
        section.append(button(storyTitle(c, card, value), () => changeDistortion(value), value === distortion));
      }
      const earned: Beat = cardTruth(card, distortion) === 0 ? 'facts' : 'tabloid';
      section.append(h('p', {}, tr('После печати: +1 · {0}', names()[earned]),
        desk.byline[card.uid] === 'investigation' ? tr(' · +2 за расследование') : ''));
    }
  }
  return h('section', { class: 'editorial-desk' }, head, section, h('div', { class: 'desk-folders' }, ...folders));
}
