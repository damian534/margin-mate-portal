// Looks at one file on the person's own device before it is uploaded: picture quality, and the words on it. The file never goes
// anywhere for this, and anything unreadable, unsupported or slow simply has nothing said about it.
import { askedFor, cleanChecks, readText, type Asked, type FileChecks } from '../../supabase/functions/_shared/documentChecks';

const LONG_SIDE = 1600; const SMALL_SIDE = 600; const LIMIT_MS = 12_000;
/** Edge sharpness of the clearest fifth of the strong edges: about 0.5 and up when in focus, near 0.1 when blurred. Null when there is too little to judge. */
export function sharpness(grey: Uint8Array | Uint8ClampedArray, width: number, height: number): number | null {
  const R = 10; const found: number[] = [];
  const along = (start: number, step: number, length: number) => { for (let i = R; i < length - R - 1; i += R) { let low = 255; let high = 0; let jump = 0; let last = grey[start + (i - R) * step];
    for (let j = i - R; j <= i + R; j++) { const value = grey[start + j * step]; if (value < low) low = value; if (value > high) high = value; const change = Math.abs(value - last); if (change > jump) jump = change; last = value; }
    if (high - low >= 50) found.push(jump / (high - low)); } };
  for (let y = 2; y < height - 2; y += 4) along(y * width, 1, width); for (let x = 2; x < width - 2; x += 4) along(x, width, height);
  return found.length < 200 ? null : found.sort((a, b) => a - b)[Math.floor(found.length * 0.8)];
}
export const BLURRY_BELOW = 0.25;
/** Writing that runs off one side of a light page. */
export function writingAtEdge(grey: Uint8Array | Uint8ClampedArray, width: number, height: number): boolean {
  const crosses = (start: number, step: number, length: number) => { let sum = 0; for (let i = 0; i < length; i++) sum += grey[start + i * step]; const mean = sum / length; if (mean < 150) return false;
    let dark = 0; let turns = 0; let was = false; for (let i = 0; i < length; i++) { const is = grey[start + i * step] < mean - 60; if (is) dark++; if (is !== was) turns++; was = is; }
    return turns >= 16 && dark / length > 0.03 && dark / length < 0.45; };
  return width > 50 && height > 50 && (crosses(2, width, height) || crosses(width - 3, width, height) || crosses(2 * width, 1, width) || crosses((height - 3) * width, 1, width));
}
const canvasOf = (width: number, height: number) => { const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(width)); canvas.height = Math.max(1, Math.round(height)); const context = canvas.getContext('2d', { willReadFrequently: true })!; context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); return { canvas, context }; };
function look(canvas: HTMLCanvasElement, photo: boolean): FileChecks {
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height); const grey = new Uint8Array(canvas.width * canvas.height); for (let i = 0; i < grey.length; i++) grey[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 150 + data[i * 4 + 2] * 29) >> 8;
  const sharp = sharpness(grey, canvas.width, canvas.height); return { ...(sharp !== null && sharp < BLURRY_BELOW ? { blurry: true as const } : {}), ...(photo && writingAtEdge(grey, canvas.width, canvas.height) ? { cut_off: true as const } : {}) };
}
/** Reads the words in a picture with a reader that is part of this site and runs on this device. */
async function wordsIn(canvas: HTMLCanvasElement, over: AbortSignal): Promise<string> {
  const [library, worker, core, language] = await Promise.all([import('tesseract.js'), import('tesseract.js/dist/worker.min.js?raw'), import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?raw'), import('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url')]);
  const { createWorker } = library.default ?? library; /* Handed over as part of this page, so nothing is fetched from anywhere else. */ const urls = [worker.default, core.default].map(code => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))); const free = () => urls.forEach(url => URL.revokeObjectURL(url));
  urls.push(URL.createObjectURL(await (await fetch(language.default, { signal: over })).blob()));
  const reader = await createWorker('eng', 1, { langPath: `${urls[2]}#`, workerPath: urls[0], corePath: `${urls[1]}#core.js`, cacheMethod: 'none', errorHandler: () => undefined }).finally(free);
  const stop = () => void reader.terminate(); over.addEventListener('abort', stop); if (over.aborted) { stop(); return ''; }
  try { const { data: page } = await reader.recognize(canvas); return page.confidence >= 55 ? page.text : ''; } finally { over.removeEventListener('abort', stop); stop(); }
}
async function examine(file: File, asked: Asked, over: AbortSignal, keep: (facts: FileChecks) => void) {
  const readable = askedFor(asked.name).length > 0; let canvas: HTMLCanvasElement; let facts: FileChecks = {};
  if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
    const pdfjs = await import('pdfjs-dist'); pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
    try {
      let text = ''; for (let n = 1; n <= Math.min(pdf.numPages, 3); n++) text += ` ${(await (await pdf.getPage(n)).getTextContent()).items.map(item => 'str' in item ? item.str : '').join(' ')}`;
      if (text.trim().length >= 40) { keep(readText(text)); return; }
      // No words inside, so it is a scan: look at its first page like a picture.
      const page = await pdf.getPage(1); const size = page.getViewport({ scale: 1 }); const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(size.width, size.height) }); const made = canvasOf(viewport.width, viewport.height); canvas = made.canvas; await page.render({ canvasContext: made.context, viewport }).promise; facts = look(canvas, false);
    } finally { void pdf.destroy(); }
  } else if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/i.test(file.name)) {
    const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }); const { width, height } = picture; const scale = Math.min(1, LONG_SIDE / Math.max(width, height)); const made = canvasOf(width * scale, height * scale); canvas = made.canvas; made.context.drawImage(picture, 0, 0, canvas.width, canvas.height); picture.close();
    facts = { ...look(canvas, true), ...(Math.max(width, height) < SMALL_SIDE ? { low_res: [width, height] as [number, number] } : {}) };
  } else return;
  keep(facts);
  if (facts.blurry || facts.low_res || !readable) return;
  const read = readText(await wordsIn(canvas, over)); if (Object.keys(read).length) keep({ ...facts, ...read, from_photo: true });
}
/** Never throws and never takes long: whatever is known when time runs out is what is used. */
export async function scanFile(file: File, asked: Asked): Promise<FileChecks | null> {
  let facts: FileChecks = {}; const over = new AbortController(); let timer = 0;
  await Promise.race([examine(file, asked, over.signal, next => { if (!over.signal.aborted) facts = next; }).catch(() => undefined), new Promise<void>(done => { timer = window.setTimeout(done, LIMIT_MS); })]);
  window.clearTimeout(timer); over.abort(); return cleanChecks(facts);
}
