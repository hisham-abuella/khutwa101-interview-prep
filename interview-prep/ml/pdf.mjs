// Read the text of a user's PDF on this device with PDF.js 6.5.438 (vendored, security-reviewed
// 2026-12-16). No URL is ever passed to PDF.js, so it fetches nothing but its own worker; the
// bytes come from the file picker. The result is plain text and is escaped before it joins HTML.
const V = new URL('../../vendor/pdfjs-6.5.438/', import.meta.url).href;
export default async function () {
  const pdfjs = await import(V + 'pdf.min.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc = V + 'pdf.worker.min.mjs';      // same origin: no blob: wrapper
  return {
    async text(buf) {
      const task = pdfjs.getDocument({ data: new Uint8Array(buf), useWasm: false, enableXfa: false });
      const doc = await task.promise;
      const out = [];
      try {
        for (let i = 1; i <= Math.min(doc.numPages, 20); i++) {
          const page = await doc.getPage(i);
          const tc = await page.getTextContent();
          out.push(tc.items.map(it => (it.str || '') + (it.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+\n/g, '\n'));
        }
      } finally { await task.destroy(); }
      return out.join('\n\n').replace(/\n{3,}/g, '\n\n').trim();
    },
  };
}
