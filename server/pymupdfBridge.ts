import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const THIS_DIR = path.dirname(fileURLToPath(import.meta.url));
const PYMUPDF_SCRIPT_PATH = path.resolve(THIS_DIR, 'pymupdfService.py');

export interface PyMuPdfPageInfo {
  num: number;
  text: string;
  charCount: number;
  brokenMap?: boolean;
  alnumCount: number;
  hasTables: boolean;
  tableCount: number;
  imageCount: number;
  drawingsCount: number;
  isScanned: boolean;
  hasVisuals: boolean;
}

export interface PyMuPdfEmbeddedImage {
  id: string;
  pageNumber: number;
  boundingBox: [number, number, number, number];
  width: number;
  height: number;
  imageBase64: string;
}

export interface PyMuPdfRenderedPage {
  pageNumber: number;
  isScanned: boolean;
  width: number;
  height: number;
  imageBase64: string;
}

export interface PyMuPdfInspectResult {
  available: boolean;
  pythonBin?: string;
  totalPages: number;
  pages: PyMuPdfPageInfo[];
  scannedPageNumbers: number[];
  embeddedImages: PyMuPdfEmbeddedImage[];
  renderedPages: PyMuPdfRenderedPage[];
  error?: string;
}

export interface PyMuPdfProbeResult {
  available: boolean;
  pythonBin?: string;
  pymupdfVersion?: string;
  error?: string;
}

let cachedProbe: { value: PyMuPdfProbeResult; checkedAt: number } | null = null;
const PROBE_CACHE_MS = 30_000;
let pendingProbe: Promise<PyMuPdfProbeResult> | null = null;

function candidatePythonBins(): string[] {
  const fromEnv = process.env.PYTHON_BIN?.trim();
  return Array.from(
    new Set(
      [
        path.resolve(THIS_DIR, '../.venv-pdf/bin/python'),
        fromEnv,
        'python3',
        '/opt/homebrew/bin/python3',
        '/usr/local/bin/python3',
        'python',
      ].filter((v): v is string => Boolean(v)),
    ),
  );
}

export async function probePyMuPdf(force = false): Promise<PyMuPdfProbeResult> {
  if (!force && cachedProbe && Date.now() - cachedProbe.checkedAt < PROBE_CACHE_MS) {
    return cachedProbe.value;
  }

  if (pendingProbe) return pendingProbe;
  const task = runPyMuPdfProbe();
  pendingProbe = task;
  try { return await task; }
  finally { if (pendingProbe === task) pendingProbe = null; }
}

async function runPyMuPdfProbe(): Promise<PyMuPdfProbeResult> {
  for (const bin of candidatePythonBins()) {
    try {
      const { stdout } = await execFileAsync(bin, [PYMUPDF_SCRIPT_PATH, 'probe'], {
        timeout: 5000,
        maxBuffer: 1024 * 1024,
      });
      const parsed = JSON.parse(stdout.trim()) as {
        available?: boolean;
        pymupdfVersion?: string;
        error?: string;
      };
      if (parsed.available) {
        const res: PyMuPdfProbeResult = {
          available: true,
          pythonBin: bin,
          pymupdfVersion: parsed.pymupdfVersion || 'installed',
        };
        cachedProbe = { value: res, checkedAt: Date.now() };
        return res;
      }
    } catch {
      // Try next candidate Python binary
    }
  }

  const unavailable: PyMuPdfProbeResult = {
    available: false,
    error: 'PyMuPDF (fitz) غير متوفر في بيئة Python الحالية.',
  };
  cachedProbe = { value: unavailable, checkedAt: Date.now() };
  return unavailable;
}

export function resetPyMuPdfProbeCache(): void {
  cachedProbe = null;
}

export async function inspectPdfWithPyMuPdf(
  buffer: Buffer,
  options?: { maxRenderPages?: number; maxEmbeddedImages?: number; studio?: boolean },
): Promise<PyMuPdfInspectResult> {
  const probe = await probePyMuPdf();
  if (!probe.available || !probe.pythonBin) {
    return {
      available: false,
      totalPages: 0,
      pages: [],
      scannedPageNumbers: [],
      embeddedImages: [],
      renderedPages: [],
      error: probe.error,
    };
  }

  const workDir = await fs.mkdtemp(path.join(tmpdir(), 'yemken-fitz-'));
  const pdfPath = path.join(workDir, 'input.pdf');
  try {
    await fs.writeFile(pdfPath, buffer);
    const maxRender = String(options?.maxRenderPages ?? 14);
    const maxImgs = String(options?.maxEmbeddedImages ?? 16);
    const { stdout } = await execFileAsync(
      probe.pythonBin,
      [PYMUPDF_SCRIPT_PATH, options?.studio ? 'studio-inspect' : 'inspect', pdfPath, maxRender, maxImgs],
      {
        timeout: 90_000,
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    const parsed = JSON.parse(stdout) as PyMuPdfInspectResult;
    return {
      ...parsed,
      available: Boolean(parsed.available),
      pythonBin: probe.pythonBin,
    };
  } catch (err) {
    return {
      available: false,
      pythonBin: probe.pythonBin,
      totalPages: 0,
      pages: [],
      scannedPageNumbers: [],
      embeddedImages: [],
      renderedPages: [],
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}


export async function renderPdfPagesWithPyMuPdf(
  buffer: Buffer,
  pageNumbers: number[],
): Promise<PyMuPdfRenderedPage[]> {
  if (!Array.isArray(pageNumbers) || pageNumbers.length < 1 || pageNumbers.length > 3) {
    throw new Error('PyMuPDF: دفعة العرض يجب أن تحتوي من صفحة إلى 3 صفحات.');
  }
  const probe = await probePyMuPdf();
  if (!probe.available || !probe.pythonBin) throw new Error(probe.error || 'PyMuPDF غير متوفر لعرض صفحات PDF.');
  const workDir = await fs.mkdtemp(path.join(tmpdir(), 'yemken-fitz-render-'));
  const pdfPath = path.join(workDir, 'input.pdf');
  try {
    await fs.writeFile(pdfPath, buffer);
    const { stdout } = await execFileAsync(
      probe.pythonBin,
      [PYMUPDF_SCRIPT_PATH, 'render', pdfPath, pageNumbers.join(',')],
      { timeout: 45_000, maxBuffer: 24 * 1024 * 1024 },
    );
    const parsed = JSON.parse(stdout) as { available?: boolean; pages?: PyMuPdfRenderedPage[]; error?: string };
    if (!parsed.available || !Array.isArray(parsed.pages)) throw new Error(parsed.error || 'PyMuPDF تعذر عليه عرض صفحات PDF.');
    return parsed.pages;
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Groq:')) throw err;
    throw new Error('تعذر تجهيز صفحات PDF للقراءة: ' + (err instanceof Error ? err.message : String(err)));
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}


export async function processPdfPageBatchesWithPyMuPdf(
  buffer: Buffer,
  pageNumbers: number[],
  processBatch: (pages: PyMuPdfRenderedPage[]) => Promise<void>,
  batchSize = 2,
): Promise<void> {
  if (!Array.isArray(pageNumbers) || batchSize < 1 || batchSize > 3) {
    throw new Error('PyMuPDF: حجم دفعة العرض غير صالح.');
  }
  const probe = await probePyMuPdf();
  if (!probe.available || !probe.pythonBin) throw new Error(probe.error || 'PyMuPDF غير متوفر لعرض صفحات PDF.');
  const workDir = await fs.mkdtemp(path.join(tmpdir(), 'yemken-fitz-batches-'));
  const pdfPath = path.join(workDir, 'input.pdf');
  try {
    await fs.writeFile(pdfPath, buffer);
    for (let offset = 0; offset < pageNumbers.length; offset += batchSize) {
      const batch = pageNumbers.slice(offset, offset + batchSize);
      const { stdout } = await execFileAsync(
        probe.pythonBin,
        [PYMUPDF_SCRIPT_PATH, 'render', pdfPath, batch.join(',')],
        { timeout: 45_000, maxBuffer: 24 * 1024 * 1024 },
      );
      const parsed = JSON.parse(stdout) as { available?: boolean; pages?: PyMuPdfRenderedPage[]; error?: string };
      if (!parsed.available || !Array.isArray(parsed.pages)) {
        throw new Error(parsed.error || 'PyMuPDF تعذر عليه عرض صفحات PDF.');
      }
      await processBatch(parsed.pages);
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('Groq:')) throw err;
    throw new Error('تعذر تجهيز صفحات PDF للقراءة: ' + (err instanceof Error ? err.message : String(err)));
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

export async function cropPdfRegionWithPyMuPdf(
  buffer: Buffer,
  pageNumber: number,
  boundingBox: [number, number, number, number],
): Promise<{ imageBase64: string; width: number; height: number } | null> {
  const probe = await probePyMuPdf();
  if (!probe.available || !probe.pythonBin) return null;

  const workDir = await fs.mkdtemp(path.join(tmpdir(), 'yemken-fitz-crop-'));
  const pdfPath = path.join(workDir, 'input.pdf');
  try {
    await fs.writeFile(pdfPath, buffer);
    const boxArg = boundingBox.map((n) => Math.round(n)).join(',');
    const { stdout } = await execFileAsync(
      probe.pythonBin,
      [PYMUPDF_SCRIPT_PATH, 'crop', pdfPath, String(Math.round(pageNumber)), boxArg],
      {
        timeout: 20_000,
        maxBuffer: 16 * 1024 * 1024,
      },
    );
    const parsed = JSON.parse(stdout) as {
      available?: boolean;
      imageBase64?: string;
      width?: number;
      height?: number;
    };
    if (!parsed.imageBase64) return null;
    return {
      imageBase64: parsed.imageBase64,
      width: parsed.width ?? 0,
      height: parsed.height ?? 0,
    };
  } catch {
    return null;
  } finally {
    await fs.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

// Keep uploads isolated and limit the number of native OCR workers on small hosts.
let reading = false;
const readers: Array<() => void> = [];
export async function readLessonImage(base64: string) {
  const result = await readStudioImage(base64, false);
  return result && result.confidence >= 60 ? result.text : '';
}

export async function readStudioImage(base64: string, studio = true) {
  const data = process.env.PDF_OCR_DATA || path.resolve(THIS_DIR, '../.venv-pdf/tessdata');
  if (!await fs.access(data).then(() => true, () => false)) return '';
  const { pythonBin } = await probePyMuPdf();
  if (!pythonBin || readers.length >= 8) return '';
  if (reading) await new Promise<void>(resolve => readers.push(resolve));
  else reading = true;
  let dir: string | undefined;
  try {
    dir = await fs.mkdtemp(path.join(tmpdir(), 'lesson-ocr-'));
    const input = path.join(dir, 'page');
    await fs.writeFile(input, Buffer.from(base64, 'base64'));
    const {stdout} = await execFileAsync(pythonBin, [PYMUPDF_SCRIPT_PATH, studio ? 'studio-ocr' : 'ocr', input, data], {
      timeout: 18000, maxBuffer: 1024 * 1024, env: {...process.env, OMP_THREAD_LIMIT:'1'},
    });
    const {text, confidence} = JSON.parse(stdout);
    return typeof text === 'string' && Number.isFinite(confidence) && (text.match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= (studio ? 10 : 40)
      ? {text, confidence: Number(confidence)} : '';
  } catch {
    console.warn('[pdf-analysis] native OCR unavailable, attempting vision');
    return '';
  } finally {
    const next = readers.shift();
    if (next) next(); else reading = false;
    if (dir) await fs.rm(dir, {recursive:true, force:true}).catch(() => {});
  }
}
