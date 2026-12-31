import { createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { createEditor, Node } from 'slate';
import { withHistory } from 'slate-history';
import { Editable, Slate, withReact } from 'slate-react';

let editor;
function App() {
  [editor] = useState(() => withHistory(withReact(createEditor())));
  return createElement(Slate, { editor, initialValue: [{ type: 'paragraph', children: [{ text: '' }] }] }, createElement(Editable));
}
createRoot(document.querySelector('#editor')).render(createElement(App));
window.modelText = () => editor.children.map((n) => Node.string(n)).join('\n');
