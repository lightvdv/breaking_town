import './lang';
import '@fontsource/pt-sans/400.css';
import '@fontsource/pt-sans/700.css';
import './ui/estate.css';
import { content } from './content';
import { mountEstate } from './ui/estate';

void mountEstate(document.getElementById('app')!, content);
