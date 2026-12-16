import { ASSET_BASE } from '../assets';
import { tr } from '../i18n';
import type { BuildingType, Content } from '../sim/types';
import type { Lot, Town } from '../sim/ownership';
import { h } from './dom';

const width = 928;
const height = 544;
const url = (path: string) => ASSET_BASE + 'sprites/' + path + '.png';
const project = (x: number, y: number) => ({
  left: width / 2 + (x - y) * 32,
  top: 70 + (x + y) * 16,
});

function place(node: HTMLElement, x: number, y: number) {
  const point = project(x, y);
  node.style.left = point.left / width * 100 + '%';
  node.style.top = point.top / height * 100 + '%';
}

// The street grid stays fixed across issues. Render the ground only once.
export async function landscape() {
  const canvas = h('canvas', { width, height, 'aria-hidden': 'true' });
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = false;
  const paths = ['grass_1', 'grass_2', 'grass_3', 'road_x', 'road_y', 'road_cross', 'water_1', 'water_2'];
  const images = await Promise.all([...paths.map(t => 'tiles/' + t), 'decor/tree_1', 'decor/fountain'].map(async path => {
    const image = new Image();
    image.src = url(path);
    await image.decode();
    return image;
  }));
  for (let x = -12; x <= 26; x++) {
    for (let y = -12; y <= 26; y++) {
      const { left, top } = project(x, y);
      const river = x < -2 || y > 16;
      const across = y >= 0 && y <= 14 && y % 3 === 1;
      const along = x >= 0 && x <= 14 && x % 3 === 1;
      const seed = (x + 20) * 37 + (y + 21) * 17;
      let tile = seed % 3;
      if (river) tile = 6 + seed % 2;
      else if (across && along) tile = 5;
      else if (across || along) tile = across ? 3 : 4;
      ctx.drawImage(images[tile], left - 32, top - 16, 64, 32);
    }
  }
  for (let row = -2; row <= 32; row++) {
    for (let x = -2; x <= 24; x++) {
      const y = row - x;
      if (y > 16 || (y >= 0 && y <= 14 && y % 3 === 1) || (x <= 14 && x % 3 === 1)) continue;
      if (x >= 0 && x <= 14 && y >= 0 && y <= 14) continue;
      if ((x * 37 + y * 13) % 5 === 0) continue;
      const { left, top } = project(x, y);
      ctx.drawImage(images[8], left - 32, top - 48);
    }
  }
  for (const [x, y] of [[0, 12], [6, 6], [12, 0]]) {
    const { left, top } = project(x, y);
    ctx.drawImage(images[9], 0, 0, 64, 64, left - 40, top - 60, 80, 80);
  }
  return canvas;
}

const conflictSites: Record<string, BuildingType> = {
  conflict_shop_fight: 'shop', conflict_bar_brawl: 'entertainment', conflict_graffiti: 'home',
  conflict_hospital_queue: 'hospital', conflict_factory_gate: 'factory', conflict_hall_meeting: 'cityHall',
};

export function cityEvent(town: Town, lots: Lot[], c: Content) {
  if (!town.last) return;
  const { story, spin } = town.last;
  const template = c.cards.find(card => card.id === story.templateId);
  const site = template?.requires ?? conflictSites[story.templateId];
  const candidates = lots.flatMap((lot, id) => lot.type === site ? [id] : []);
  const id = story.building ?? (candidates.length ? candidates[story.uid % candidates.length] : undefined);
  const location = id === undefined ? tr('Центральная площадь') : lots[id].name;
  if (town.last.boycott) {
    return { id, location, row: 9, icon: 'doubted', text: tr('Бойкот газеты. Не продано {0} экз.', town.last.boycott) };
  }
  if (story.conflict) {
    const groups = story.conflict.map(group => c.groups.find(g => g.id === group)!.name);
    return { id, location, row: 16, icon: 'fight', text: tr('Спорят две группы — {0} и {1}', groups[1], groups[0]) };
  }
  if (story.building !== undefined) {
    return { id, location, row: 9, icon: 'believed_bad', text: tr('Жители протестуют. Скидка на объект {0}%', town.damage[story.building]) };
  }
  if (town.last.negative === false) {
    return { id, location, row: 13, icon: 'believed_good', text: tr('Жители успокаиваются') };
  }
  return spin
    ? { id, location, row: 12, icon: 'believed_bad', text: tr('Сенсация встревожила горожан') }
    : { id, location, row: 15, icon: 'talk', text: tr('Горожане обсуждают свежий выпуск') };
}

function person(group: string, row: number, variant: number) {
  const actor = h('i', { class: 'resident', 'aria-hidden': 'true' });
  actor.style.backgroundImage = 'url("' + url('residents/' + group + '_' + variant) + '")';
  actor.style.backgroundPositionY = row * 100 / 17 + '%';
  return actor;
}

// Keep the same people and the same clock across editorial and property actions.
export function streetLife(c: Content) {
  const layer = h('div', { class: 'streets', 'aria-hidden': 'true' });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const residents = Array.from({ length: 42 }, (_, i) => {
    const actor = person(c.groups[i % c.groups.length].id, 2, 1 + Math.floor(i / 4) % 2);
    actor.style.animationDelay = -i * 0.17 + 's';
    layer.append(actor);
    const x = 1 + (i % 5) * 3;
    const y = 1 + (Math.floor(i / 5) % 5) * 3;
    const endX = 1 + ((i + 1 + i % 3) % 5) * 3;
    const endY = 1 + ((Math.floor(i / 5) + 2 + i % 2) % 5) * 3;
    const corners = [[x, y], [endX, y], [endX, endY], [x, endY]];
    if (i % 2) corners.reverse();
    const speed = 1.2 + (i * 13 % 11) / 10;
    const stops = corners.map(([a, b], j) => {
      const [u, v] = corners[(j + 1) % corners.length];
      const duration = (Math.abs(u - a) + Math.abs(v - b)) / speed;
      return { a, b, u, v, duration, pause: (i + j) % 3 === 0 ? 2.1 : 0 };
    });
    return { actor, stops, cycle: stops.reduce((sum, stop) => sum + stop.duration + stop.pause, 0) };
  });

  let decline = 0;
  let reaction = 0;
  let destination = project(6, 6);
  let issue = 0;
  let started = 0;
  let previous = -100;
  function frame(now: number) {
    if (!layer.isConnected) return;
    requestAnimationFrame(frame);
    if (now - previous < (reduced.matches ? 500 : 40)) return;
    previous = now;
    const time = reduced.matches ? 0 : now / 1000;
    residents.forEach(({ actor, stops, cycle }, i) => {
      let phase = (time + i * 5.37) % cycle;
      for (const { a, b, u, v, duration, pause } of stops) {
        if (phase >= duration + pause) {
          phase -= duration + pause;
          continue;
        }
        const t = Math.min(1, phase / duration);
        const point = project(a + (u - a) * t, b + (v - b) * t);
        const elapsed = time - started - i % 6 * 0.4;
        const gathering = reaction && i % 4 === 0 && elapsed > 0 && elapsed < 12;
        if (gathering) {
          const progress = Math.min(1, elapsed / 3, (12 - elapsed) / 4);
          point.left += (destination.left + (i % 7 - 3) * 17 - point.left) * progress;
          point.top += (destination.top + 36 + i % 3 * 10 - point.top) * progress;
        }
        actor.style.transform = 'translate(' + (point.left / 32 * 100) + '%, ' +
          (point.top / 32 * 100) + '%) scaleX(' + (u - v < a - b ? -1 : 1) + ')';
        const walking = i * 4 < decline ? 7 : i % 3 === 0 ? 4 : 2;
        const reacting = gathering ? elapsed > 3 && elapsed < 8 : reaction && elapsed >= 0 && elapsed < 2.5;
        const row = reacting ? reaction : t === 1 ? 15 : walking + Number(u + v < a + b);
        actor.style.backgroundPositionY = row * 100 / 17 + '%';
        break;
      }
    });
  }

  requestAnimationFrame(frame);
  return (state: Town, row: number, x: number, y: number) => {
    destination = project(x, y);
    decline = state.decline;
    if (issue !== state.day) {
      issue = state.day;
      started = performance.now() / 1000;
      reaction = row;
    }
    return layer;
  };
}

export function cityMap(ground: HTMLCanvasElement, town: Town, lots: Lot[], c: Content, streets: ReturnType<typeof streetLife>,
  event: ReturnType<typeof cityEvent>, button: (id: number) => HTMLElement) {
  const map = h('div', { class: 'map' }, ground);
  ground.style.filter = 'saturate(' + (1 - town.decline / 145) + ') brightness(' + (1 - town.decline / 420) + ')';
  const homes = lots.flatMap((lot, id) => lot.type === 'home' ? [id] : []);
  const businesses = lots.flatMap((lot, id) => lot.type === 'home' ? [] : [id]);
  const order = homes.flatMap((id, i) => i < businesses.length ? [id, businesses[i]] : [id]);
  let eventX = 6;
  let eventY = 6;
  for (let slot = 0; slot < 25; slot++) {
    if ([4, 12, 20].includes(slot)) continue;
    const x = slot % 5 * 3;
    const y = Math.floor(slot / 5) * 3;
    const id = order.shift()!;
    const lot = button(id);
    place(lot, x, y);
    if (event?.id === id) {
      eventX = x;
      eventY = y;
    }
    map.append(lot);
  }
  map.append(streets(town, event?.row ?? 0, eventX, eventY));
  if (event) {
    const pair = town.last?.story.conflict;
    for (let i = 0; i < 5 + Math.floor(town.resistance / 20); i++) {
      const actor = person(pair?.[i % 2] ?? c.groups[i % c.groups.length].id, event.row, i % 2 + 1);
      const depth = i < 5 ? 0 : 0.65;
      place(actor, eventX + 0.15 + (i % 5) * 0.44 + depth, eventY + 1.9 - (i % 5) * 0.4 + depth);
      actor.classList.add('crowd');
      actor.style.animationDelay = -i * 0.13 + 's';
      map.append(actor);
    }
    const marker = h('img', { class: 'event-pin', src: url('fx/' + event.icon), alt: event.text });
    place(marker, eventX + 0.8, eventY - 0.5);
    map.append(marker);
  }
  return map;
}
