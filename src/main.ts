import './lang';
import '@fontsource/pt-sans/400.css';
import '@fontsource/pt-sans/700.css';
import { content } from './content';
import { bootFailed } from './boot';
import { tr } from './i18n';

const root = document.getElementById('app')!;
async function start(): Promise<void> {
  if (new URLSearchParams(location.search).has('press')) {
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
