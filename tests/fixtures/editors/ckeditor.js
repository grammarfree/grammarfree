// CKEditor 5 is GPL-2.0-or-later or commercial. It is used here under the GPL, in tests only: nothing in this
// folder is part of the extension or the site.
import { ClassicEditor } from '@ckeditor/ckeditor5-editor-classic';
import { Essentials } from '@ckeditor/ckeditor5-essentials';
import { Paragraph } from '@ckeditor/ckeditor5-paragraph';

const editor = await ClassicEditor.create(document.querySelector('#editor'), { licenseKey: 'GPL', plugins: [Essentials, Paragraph], toolbar: ['undo', 'redo'] });
window.modelText = () => [...editor.model.document.getRoot().getChildren()]
  .map((block) => [...block.getChildren()].map((n) => n.data).join('')).join('\n');
