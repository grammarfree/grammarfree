import { render } from 'preact';
import { bootPage } from '../../src/pages/boot';
import { App } from './App';
import './options.css';

bootPage();
render(<App />, document.getElementById('app')!);
