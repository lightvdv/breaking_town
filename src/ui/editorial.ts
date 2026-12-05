import { tr } from '../i18n';
import { track } from './analytics';
import { beats, chooseUpgrade, digStories, editorialFocus, huntStories, prepareIssue, selectDig, selectHunt, setEffort, thresholds, schoolCards, type Beat } from '../sim/editorial';
import { huntTargets } from '../sim/hunt';
import { buildingName } from '../sim/lookup';
import { cardTruth, storyTitle } from '../sim/news';
import type { CardInstance, Content, GameState } from '../sim/types';
import { h, select } from './dom';
import { personName } from './resistance';

const names = () => ({ facts: tr('Школа факта'), tabloid: tr('Жёлтая пресса'), investigation: tr('Расследования') });
const training = () => ({
  facts: tr('Печатайте правду.'),
  tabloid: tr('Публикуйте слухи или искажайте материал.'),
  investigation: tr('Доведите расследование до публикации.'),
});

export function editorialView(state: GameState, c: Content, distortion: number,
  refresh: () => void, save: () => void, article: (card: CardInstance) => HTMLElement,
  upgradeCard: (id: string, foot: HTMLElement | null) => HTMLElement): HTMLElement {
  const desk = state.desk!;
  const button = (label: string, action: () => void, disabled = false) =>
    h('button', { disabled, onclick: () => { action(); refresh(); } }, label);
  const offer = desk.offers[0];
  const award = offer
    ? h('section', { class: 'school-award' },
      h('h3', { class: 'section' }, tr('{0} · уровень {1}', names()[offer.beat], offer.level)),
      h('p', {}, tr('Выберите улучшение для газеты.')),
      h('div', { class: 'school-pair' }, ...offer.cards.map(id =>
        upgradeCard(id, button(tr('Взять'), () => chooseUpgrade(state, id))))))
    : null;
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
    const focus = editorialFocus(state, c);
    const local = h('output', { class: 'effort-value' });
    const controls = {
      hunt: { slider: h('input', { type: 'range', min: 0 }), value: h('output', { class: 'effort-value' }) },
      dig: { slider: h('input', { type: 'range', min: 0 }), value: h('output', { class: 'effort-value' }) },
    };
    const updateEffort = () => {
      local.textContent = `${100 - focus.hunt - focus.dig}%`;
      controls.hunt.slider.max = String(100 - focus.dig);
      controls.dig.slider.max = String(100 - focus.hunt);
      for (const action of ['hunt', 'dig'] as const) {
        controls[action].slider.value = String(focus[action]);
        controls[action].value.textContent = `${focus[action]}%`;
        controls[action].slider.setAttribute('aria-valuetext', `${focus[action]}%`);
      }
    };
    const targetRow = (action: 'hunt' | 'dig', label: string, prompt: string, selected: string,
      choices: { value: string; label: string }[], choose: (value: string) => void, status?: string) => {
      const target = choices.find(choice => choice.value === selected);
      const { slider, value } = controls[action];
      const picker = select([{ value: '', label: target ? tr('Снять цель') : prompt, disabled: !target }, ...choices],
        selected, id => { choose(id); refresh(); });
      picker.id = `desk-${action}-target`;
      picker.setAttribute('aria-label', prompt);
      slider.disabled = !target;
      slider.setAttribute('aria-label', label);
      const change = (share: number) => {
        setEffort(state, c, action, share);
        updateEffort();
        save();
      };
      slider.addEventListener('input', () => change(slider.valueAsNumber));
      const step = (delta: number) => h('button', {
        type: 'button', disabled: !target,
        'aria-label': delta < 0 ? tr('{0}: уменьшить на 5 п. п.', label) : tr('{0}: увеличить на 5 п. п.', label),
        onclick: () => change(focus[action] + delta),
      }, delta < 0 ? '−' : '+');
      return h('div', { class: 'effort-row' },
        h('div', { class: 'effort-heading' }, h('label', { for: picker.id }, label), value),
        picker, h('div', { class: 'effort-input' }, step(-5), slider, step(5)),
        target && status ? h('small', {}, status) : null);
    };
    const places = huntTargets(state).filter(b => huntStories(c, b).length)
      .map(b => ({ value: String(b.id), label: buildingName(state, c, b.id) }));
    const groups = c.groups.filter(g => digStories(state, c, g.id).length).map(g => ({ value: g.id, label: g.name }));
    const defenders = state.defenders.filter(d => digStories(state, c, d.id).length)
      .map(d => ({ value: d.id, label: personName(c, d.id) }));
    section.append(
      h('h3', {}, tr('Усилия редакции')),
      h('p', { class: 'effort-note' }, tr('Выберите цель и меняйте долю ползунком или кнопками − и +. Остаток идёт на локальные новости.')),
      h('div', { class: 'effort-row' }, h('div', { class: 'effort-heading' }, h('b', {}, tr('Искать локальные новости')), local)),
      targetRow('hunt', tr('Травить'), tr('Выберите место для травли'), String(state.hunt?.building ?? ''), places,
        id => selectHunt(state, c, id === '' ? null : Number(id))),
      targetRow('dig', tr('Копать'), tr('Выберите, на кого искать компромат'), focus.target ?? '', [...groups, ...defenders],
        id => selectDig(state, c, id || null), tr('Компромат собран на {0}%', focus.progress)),
    );
    updateEffort();
    section.append(button(tr('Перейти к редактуре'), () => {
      prepareIssue(state, c);
      if (state.desk?.phase === 'edit') track('editorial_focus_applied', {
        local_effort: 100 - focus.hunt - focus.dig, hunt_effort: focus.hunt, investigation_effort: focus.dig,
      });
    }, !!offer), ...(offer ? [h('p', { class: 'effort-note' }, tr('Перед поиском выберите улучшение школы.'))] : []));
  } else {
    section.append(h('h3', {}, tr('Главная новость')));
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
      award,
      owned.length ? h('h4', {}, tr('Улучшения газеты · {0}', owned.length)) : null,
      owned.length ? h('div', { class: 'school-pair' }, ...owned.map(id => upgradeCard(id, null))) : null));
}
