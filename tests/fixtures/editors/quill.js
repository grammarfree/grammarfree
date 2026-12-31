import Quill from 'quill';
import css from 'quill/dist/quill.snow.css?inline';
import { addStyle } from './style.js';

addStyle(css);
const quill = new Quill('#editor', { theme: 'snow' });
window.modelText = () => quill.getText().replace(/\n$/, '');
