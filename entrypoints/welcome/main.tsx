import { render } from 'preact';
import { mountChecker } from '../../src/content/checker';
import { bootPage } from '../../src/pages/boot';
import { App } from './App';
import './welcome.css';

bootPage();
render(<App />, document.getElementById('app')!);
// Content scripts don't run on extension pages, so the practice text gets the checker directly.
mountChecker();
