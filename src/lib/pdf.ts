import * as pdfjsLib from 'pdfjs-dist';
// Bundle worker cleanly via Vite URL import
import workerSrc from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

pdfjsLib.GlobalWorkerOptions.workerSrc = workerSrc;

export interface ExtractedPdf {
  text: string;
  pageCount: number;
  pages: { pageNumber: number; text: string }[];
}

export async function extractTextFromPdf(file: File): Promise<ExtractedPdf> {
  const arrayBuffer = await file.arrayBuffer();
  const loadingTask = pdfjsLib.getDocument({ data: arrayBuffer });
  const pdf = await loadingTask.promise;
  const pages: { pageNumber: number; text: string }[] = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const strings: string[] = [];
    let lastY: number | null = null;

    for (const item of content.items) {
      if ('str' in item) {
        const y = Array.isArray(item.transform) ? item.transform[5] : null;
        if (lastY !== null && y !== null && Math.abs(y - lastY) > 6) {
          strings.push('\n');
        }
        strings.push(item.str);
        if (y !== null) lastY = y;
      }
    }

    const pageText = strings
      .join(' ')
      .replace(/ \n /g, '\n')
      .replace(/[ \t]+/g, ' ')
      .trim();

    pages.push({ pageNumber: i, text: pageText });
  }

  return {
    text: pages.map((p) => `--- Page ${p.pageNumber} ---\n${p.text}`).join('\n\n'),
    pageCount: pdf.numPages,
    pages,
  };
}
