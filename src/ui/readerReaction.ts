import { lang, tr } from '../i18n';
import type { ExposedStory, PublicationReport } from '../sim/types';
import { h } from './dom';

function readerReactionLevel(population: number, believed: number): number {
  const share = population > 0 ? believed / population : 0;
  if (share < 0.1) return 0;
  if (share < 0.35) return 1;
  if (share < 0.6) return 2;
  if (share < 0.85) return 3;
  return 4;
}

export function exposureLossLabel(loss: number): string {
  return tr('Репутация −{0} п. п.', new Intl.NumberFormat(lang(), { maximumFractionDigits: 1 }).format(loss));
}

export function readerReactionCard(p: PublicationReport, audience: { population: number; circulation: number }, assetBase: string, exposure?: ExposedStory): HTMLElement {
  const { population, circulation } = audience;
  const level = readerReactionLevel(population, p.readerBelieved);
  const lowAudienceLimit = population * 0.2;
  const lowReach = level === 0 && p.reached < lowAudienceLimit;
  const lowCirculation = lowReach && circulation < lowAudienceLimit;
  const variant = p.exposed ? 7 : p.reached === 0 ? 0 : lowReach ? 1 : level + 2;
  const titles = [
    tr('Новость никто не прочитал'),
    tr('Мало кто прочитал новость'),
    tr('Мало кто поверил новости'),
    tr('Новости поверили немногие горожане'),
    tr('Новости поверила примерно половина города'),
    tr('Новости поверило большинство горожан'),
    tr('Новости поверил почти весь город'),
    tr('Новость разоблачена'),
  ];
  const number = new Intl.NumberFormat(lang());
  const sheet = variant < 4 ? 'reader_reactions_1.webp' : 'reader_reactions_2.webp';
  const x = variant % 2 === 0 ? '3%' : '97%';
  const y = variant % 4 < 2 ? '3%' : '97%';
  return h('section', { class: 'reader-reaction' },
    p.exposed ? h('div', { class: 'reader-reaction-exposure' },
      h('h3', { class: 'reader-reaction-stamp' }, titles[variant]),
      exposure ? h('span', {}, exposureLossLabel(exposure.trustLoss)) : null,
    ) : h('h3', {}, titles[variant]),
    h('div', {
      class: 'reader-reaction-art',
      'aria-hidden': 'true',
      style: `background-image: url("${assetBase}sprites/ui/${sheet}"); background-position: ${x} ${y}`,
    }),
    h('dl', {},
      h('dt', {}, tr('Прочли')), h('dd', {}, number.format(p.reached)),
      h('dt', {}, tr('Поверили')), h('dd', {}, number.format(p.exposed ? 0 : p.readerBelieved)),
    ),
    !p.exposed && lowCirculation
      ? h('p', { class: 'reader-reaction-tip' }, tr('Увеличьте тираж. Интересные выпуски привлекают новых читателей.'))
      : null,
  );
}
