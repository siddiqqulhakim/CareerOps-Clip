import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';

let workerConfigured = false;

function ensureWorker(): void {
  if (workerConfigured) return;
  if (typeof Worker !== 'undefined') {
    pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  }
  workerConfigured = true;
}

export function joinPageTexts(pages: string[]): string {
  return pages
    .map((p) => p.trim())
    .filter(Boolean)
    .join('\n\n');
}

export async function extractTextFromPdf(data: ArrayBuffer): Promise<string> {
  ensureWorker();
  const loadingTask = pdfjs.getDocument({ data: new Uint8Array(data), useSystemFonts: true });
  const doc = await loadingTask.promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    const text = content.items
      .map((item: any) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
      .join('');
    pages.push(text);
  }
  await loadingTask.destroy();
  return joinPageTexts(pages);
}
