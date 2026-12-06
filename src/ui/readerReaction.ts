import { lang, tr } from '../i18n';
import type { ExposedStory, PublicationReport } from '../sim/types';
import { h } from './dom';

function readerReactionLevel(read: number, believed: number): number {
  if (read === 0 || believed < read * 0.1) return 0;
  if (believed < read * 0.35) return 1;
  if (believed < read * 0.6) return 2;
  if (believed < read * 0.85) return 3;
  return 4;
}

export function exposureLossLabel(loss: number): string {
  return tr('Репутация −{0} п. п.', new Intl.NumberFormat(lang(), { maximumFractionDigits: 1 }).format(loss));
}

export function readerReactionCard(p: PublicationReport, assetBase: string, exposure?: ExposedStory): HTMLElement {
  const level = readerReactionLevel(p.reached, p.readerBelieved);
  const titles = [
    tr('Новость почти никого не убедила'),
    tr('Новости поверили немногие'),
    tr('Новости поверила примерно половина'),
    tr('Новости поверило большинство'),
    tr('Новости поверили почти все'),
  ];
  const number = new Intl.NumberFormat(lang());
  const art = p.exposed ? 'reader_exposed.webp' : 'reader_reactions.webp';
  return h('section', { class: 'reader-reaction' },
    p.exposed ? h('div', { class: 'reader-reaction-exposure' },
      h('h3', { class: 'reader-reaction-stamp' }, tr('Новость разоблачена')),
      exposure ? h('span', {}, exposureLossLabel(exposure.trustLoss)) : null,
    ) : h('h3', {}, p.reached ? titles[level] : tr('Новость никто не прочитал')),
    h('div', {
      class: p.exposed ? 'reader-reaction-art exposed' : 'reader-reaction-art',
      'aria-hidden': 'true',
      style: `background-image: url("${assetBase}sprites/ui/${art}"); --reaction-level: ${level}`,
    }),
    h('dl', {},
      h('dt', {}, tr('Прочли')), h('dd', {}, number.format(p.reached)),
      h('dt', {}, tr('Поверили')), h('dd', {}, number.format(p.exposed ? 0 : p.readerBelieved)),
    ),
  );
}
