import * as pdf from 'pdfjs-dist';
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';

// Character maps, fonts and decoders some PDFs need; vite.renderer.config.mts
// puts them beside the app.
const support = import.meta.env.DEV
  ? new URL('/node_modules/pdfjs-dist/', location.href).href
  : new URL('./pdf/', location.href).href;
const scannedPages = 6;

/** Text of a PDF, or pictures of its pages when it is a scan. */
export async function readPdf(data: Uint8Array, name: string, most: number) {
  pdf.GlobalWorkerOptions.workerPort ??= new PdfWorker();
  const task = pdf.getDocument({
    data,
    cMapUrl: support + 'cmaps/',
    standardFontDataUrl: support + 'standard_fonts/',
    wasmUrl: support + 'wasm/',
  });
  try {
    const document = await task.promise.catch((error: Error) => {
      throw new Error(
        error.name === 'PasswordException'
          ? 'it is protected with a password'
          : 'it is damaged or not a real PDF',
      );
    });
    const pages: string[] = [];
    let length = 0;
    let characters = 0;
    for (let n = 1; n <= document.numPages && length < most; n++) {
      const page = await document.getPage(n);
      const { items } = await page.getTextContent();
      let text = '';
      for (const item of items)
        if ('str' in item) text += item.str + (item.hasEOL ? '\n' : '');
      text = text.replace(/[ \t]+\n/g, '\n').trim();
      characters += text.replace(/\s/g, '').length;
      pages.push(`[Page ${n}]\n${text}`);
      length += text.length;
      page.cleanup();
    }
    // A scan has no text, or only a stray page number here and there.
    if (characters >= pages.length * 12)
      return {
        text: pages.join('\n\n'),
        images: [] as File[],
        note:
          pages.length < document.numPages
            ? `only the first ${pages.length} of ${document.numPages} pages fit`
            : '',
      };
    const images: File[] = [];
    const count = Math.min(document.numPages, scannedPages);
    for (let n = 1; n <= count; n++) {
      const page = await document.getPage(n);
      const { width, height } = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({
        scale: 1536 / Math.max(width, height),
      });
      const canvas = window.document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const blob = await new Promise<Blob | null>((done) =>
        canvas.toBlob(done, 'image/jpeg', 0.9),
      );
      if (blob)
        images.push(
          new File([blob], `${name} page ${n}.jpg`, { type: 'image/jpeg' }),
        );
      page.cleanup();
    }
    return {
      text: '[This is a scan. Its pages are attached as pictures.]',
      images,
      note:
        count < document.numPages
          ? `it is a scan, so only the first ${count} of ${document.numPages} pages are read, as pictures`
          : 'it is a scan, so its pages are read as pictures',
    };
  } finally {
    await task.destroy();
  }
}
