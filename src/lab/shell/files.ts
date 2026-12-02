/* Saving text from the lab and reading a file into it. */

/** A safe file name for a model's export: `crane.fold.txt`, `dog-ear.ts`. */
export function fileName(model: string, ext: 'fold.txt' | 'ts'): string {
  return `${model.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'model'}.${ext}`;
}

/** Hands `text` to the browser as a download. */
export function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Asks for a text file and resolves with its contents, or null when the dialog is dismissed. */
export function pickText(accept = '.txt,.fold,text/plain'): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('change', () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      file.text().then(resolve, () => resolve(null));
    });
    input.addEventListener('cancel', () => resolve(null));
    input.click();
  });
}
