import { ASSET_BASE } from '../assets';
import { tr } from '../i18n';
import { track } from './analytics';
import { beats, chooseUpgrade, digStories, editorialFocus, huntStories, prepareIssue, selectDig, selectHunt, setEditorialPriority, thresholds, schoolCards, type Beat, type EditorialPriority } from '../sim/editorial';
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
  refresh: () => void, article: (card: CardInstance) => HTMLElement,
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
    const places = huntTargets(state).filter(b => huntStories(c, b).length)
      .map(b => ({ value: String(b.id), label: buildingName(state, c, b.id) }));
    const groups = c.groups.filter(g => digStories(state, c, g.id).length).map(g => ({ value: g.id, label: g.name }));
    const defenders = state.defenders.filter(d => digStories(state, c, d.id).length)
      .map(d => ({ value: d.id, label: personName(c, d.id) }));
    const people = [...groups, ...defenders];
    const hunt = places.find(place => place.value === String(state.hunt?.building));
    const dig = people.find(person => person.value === focus.target);
    const refreshControl = (control: HTMLElement) => {
      const focused = document.activeElement === control;
      refresh();
      if (focused) document.getElementById(control.id)?.focus({ preventScroll: true });
    };
    const choice = (priority: EditorialPriority, label: string, sublabel: string, picker?: HTMLSelectElement, unavailable = false) => {
      const selected = priority === focus.priority;
      const radio = h('input', {
        type: 'radio', name: 'desk-priority', id: `desk-priority-${priority}`, checked: selected, disabled: unavailable,
        onchange: () => {
          setEditorialPriority(state, priority);
          refreshControl(radio);
        },
      });
      return h('div', { class: `priority-option${selected ? ' selected' : ''}` },
        h('label', { class: 'priority-choice' }, radio,
          h('span', { class: `priority-art priority-art-${priority}`, 'aria-hidden': 'true',
            style: `background-image: url("${ASSET_BASE}sprites/ui/editorial_priorities.webp")` }),
          h('span', { class: 'priority-copy' }, h('b', {}, label), sublabel ? h('small', {}, sublabel) : null),
          h('span', { class: 'priority-mark', 'aria-hidden': 'true' }),
        ),
        selected ? picker : null,
      );
    };
    const targetPicker = (id: string, prompt: string, options: { value: string; label: string }[], current: string,
      onPick: (value: string) => void) => {
      const picker = select([{ value: '', label: prompt, disabled: true }, ...options], current, value => {
        onPick(value);
        refreshControl(picker);
      }, !options.length);
      picker.id = id;
      picker.setAttribute('aria-label', prompt);
      return picker;
    };
    const huntPrompt = tr('Выберите место для травли');
    const digPrompt = tr('Выберите, на кого искать компромат');
    const canSearch = focus.priority === 'local' || (focus.priority === 'hunt' ? !!hunt : !!dig);
    section.classList.add('desk-planning');
    section.append(
      h('h3', { id: 'desk-priority-title' }, tr('Что ищем сегодня?')),
      h('div', { class: 'priority-list', role: 'radiogroup', 'aria-labelledby': 'desk-priority-title' },
        choice('local', tr('Новости города'), ''),
        choice('hunt', tr('Травля'), focus.priority === 'hunt' ? '' : hunt?.label ?? huntPrompt,
          targetPicker('desk-hunt-target', huntPrompt, places, hunt?.value ?? '', value => selectHunt(state, c, Number(value))),
          !places.length),
        choice('dig', tr('Компромат'), focus.priority === 'dig' ? '' : dig?.label ?? digPrompt,
          targetPicker('desk-dig-target', digPrompt, people, dig?.value ?? '', value => selectDig(state, c, value)),
          !people.length),
      ),
      ...(offer ? [h('p', { class: 'priority-note' }, tr('Перед поиском выберите улучшение школы.'))] : []),
      h('button', {
        class: 'primary priority-search', disabled: !!offer || !canSearch || !!state.outcome, onclick: () => {
          prepareIssue(state, c);
          if (state.desk?.phase === 'edit') track('editorial_focus_applied', {
            priority: focus.priority, local_effort: focus.priority === 'local' ? 100 : 0,
            hunt_effort: focus.priority === 'hunt' ? 100 : 0, investigation_effort: focus.priority === 'dig' ? 100 : 0,
          });
          refresh();
        },
      }, tr('Искать новости')),
    );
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
