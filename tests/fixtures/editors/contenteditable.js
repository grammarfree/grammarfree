// A bare contenteditable: the browser edits it and there is no model, so the text on the page is the truth.
const field = document.querySelector('#editor');
field.contentEditable = 'true';
window.modelText = () => field.innerText.replace(/\n$/, '');
