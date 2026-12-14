import './lang';
import '@fontsource/pt-sans/400.css';
import '@fontsource/pt-sans/700.css';
import { content } from './content';
import { bootFailed } from './boot';
import { tr } from './i18n';

const root = document.getElementById('app')!;
async function start(): Promise<void> {
  const params = new URLSearchParams(location.search);
  const desk = params.has('desk') || params.has('new') || params.has('debug');
  if (params.has('press') || (import.meta.env.BASE_URL.endsWith('/dev/') && !desk)) {
    const { mountPress } = await import('./ui/press');
    await mountPress(root, content);
  } else {
    await import('./ui/style.css');
    const { mountApp } = await import('./ui/app');
    mountApp(root, content);
  }
}

start().catch(error => {
  console.error(error);
  bootFailed(tr('Ошибка загрузки. Обновите страницу.'));
});
