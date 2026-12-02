/** Save text as a file through the browser's download. */
export function download(name: string, text: string, type = 'application/json') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Largest file the import buttons read; anything bigger is not one of ours. */
export const FILE_MAX = 1_000_000;

/** Ask for one file and read it as text. Null if the picker was cancelled. */
export function pickFile(accept: string): Promise<{ name: string; text: string } | { error: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.addEventListener('cancel', () => resolve(null));
    input.addEventListener('change', async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      if (file.size > FILE_MAX) return resolve({ error: 'That file is too large to be a grammarfree export.' });
      resolve({ name: file.name, text: await file.text() });
    });
    input.click();
  });
}

/** A file name with today's date, like grammarfree-styles-2026-11-05.json. */
export const datedName = (stem: string, ext: string) => `${stem}-${new Date().toISOString().slice(0, 10)}.${ext}`;
