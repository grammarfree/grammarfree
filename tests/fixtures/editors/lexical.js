import { createEmptyHistoryState, registerHistory } from '@lexical/history';
import { registerRichText } from '@lexical/rich-text';
import { $createParagraphNode, $getRoot, createEditor } from 'lexical';

const field = document.querySelector('#editor');
field.contentEditable = 'true';
const editor = createEditor({ onError: (e) => { throw e; } });
editor.setRootElement(field);
registerRichText(editor);
// 300 ms is what Lexical's own history plugin for React uses.
registerHistory(editor, createEmptyHistoryState(), 300);
editor.update(() => { $getRoot().append($createParagraphNode()); });
window.modelText = () => editor.getEditorState().read(() => $getRoot().getTextContent());
