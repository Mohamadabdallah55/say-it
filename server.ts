import { servePrecompressedAssets } from './server/staticCompression';
import { localBoardModel } from './server/localBoard';
import { withQuestionFallback, withLessonFallback } from './server/questionProvider';
import { wordRouter } from './server/wordRooms';
import { drawingRouter } from './server/drawingRooms';
import { legacyArtworkWebp } from './server/legacyArtworkWebp';
import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { networkInterfaces } from 'node:os';
import express from 'express';
import multer from 'multer';
import { maherRelay } from './server/maherRelay';
import { WebSocketServer } from 'ws';
import { sanitizeStateForRole } from './src/game/engine';
import {
  pointsForDifficulty,
  sanitizeDeckForExport,
  validateAndImportDeckJson,
} from './src/game/pdfValidation';
import type {
  AgeGroup,
  BoardPlanPreview,
  CardStatus,
  ClientRole,
  DeckCategory,
  Difficulty,
  ExtractedPdfVisual,
  PdfAnalysisReport,
  QuestionType,
  QuizQuestion,
} from './src/game/types';
import {
  analyzePdfLesson,
  generateBoardFromPlan,
  planBoardFromPdf,
  runDeckRegenerationAction,
  type RegenerateQuizAction,
} from './server/aiPdfEngine';
import {
  askGameAssistant,
  judgeGameAnswers,
  type AssistantChatMessage,
  type AssistantRoomContextInput,
  type JudgeAnswersParams,
} from './server/gameAssistant';
import {
  detectVisualRegionsFromPageImages,
  extractAndAnalyzeBatch,
  type ClientRenderedPageRef,
} from './server/pdfExtractorService';
import { probePyMuPdf } from './server/pymupdfBridge';
import { decodeUploadName } from './server/uploadName';
import { lessonWait } from './server/groqLimits';
import { lessonProvider, pdfGeminiConfigured } from './server/geminiClient';
import { requirePaidPdfStaff } from './server/paidPdfStaff';
import { nvidiaConfigured } from './server/nvidia';
import {
  formatGeminiError,
  isQuotaError,
  isServiceUnavailableError,
} from './server/geminiHelpers';
import { OFFICIAL_CATEGORIES } from './server/officialRemoteBanks';
import { SERVER_CURATED_QUESTIONS } from './server/curatedQuestionBanks';
import { serveClubLogoPreview } from './server/clubLogoPreview';
import { serveHashemiteUniversityPreview } from './server/hashemiteUniversityPreview';
import { serveZoomedImagePreview } from './server/zoomedImagePreview';
import {  CURATED_QUESTIONS , ALL_CURATED_CATEGORIES } from './src/game/starterDecks';
import { roomManager } from './server/roomStore';
import { serveQuranRecitation } from './server/quranRecitation';
import {
  deleteDeckById,
  deleteGenerationJob,
  getCachedPdfPlan,
  getDeckById,
  getGenerationJob,
  listResumableGenerationJobs,
  loadDecks,
  saveCachedPdfVisuals,
  saveDeck,
  selectLibrary,
} from './server/storage';

const portFlagIdx = process.argv.indexOf('--port');
const cliPort = portFlagIdx >= 0 ? Number(process.argv[portFlagIdx + 1]) : NaN;
const PORT =
  Number.isFinite(cliPort) && cliPort > 0
    ? cliPort
    : process.env.NODE_ENV === 'production'
      ? Number(process.env.PORT || 3000)
      : 3000;
const MAX_LESSON_FILES = 16;
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: MAX_LESSON_FILES, fieldSize: 16 * 1024 * 1024, fields: 4 },
});

let activePdfExtractions = 0;
const MAX_CONCURRENT_PDF_EXTRACTIONS = 1;
const MAX_PDF_BATCH_BYTES = 40 * 1024 * 1024;

async function startServer() {
  const studioV2 = process.env.PDF_STUDIO_V2 !== 'false';
  const app = express();
  app.use('/api/words', express.json({limit:'32kb'}), wordRouter);
  app.use('/api/drawing', express.json({limit:'128kb'}), drawingRouter);
  app.use(express.json({ limit: '25mb' }));

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  roomManager.startTicker();

  wss.on('connection', (ws, req) => {
    try {
      const url = new URL(req.url || '/', `http://localhost:${PORT}`);
      if(url.searchParams.get('mode')==='maher'){
        if(req.headers.origin && new URL(req.headers.origin).host!==req.headers.host)return ws.close(4003);
        const remote=req.socket.remoteAddress;
        const local=['127.0.0.1','::1','::ffff:127.0.0.1'].includes(remote??'');
        const lan=local&&Object.values(networkInterfaces()).flat().find(a=>
          a?.family==='IPv4'&&!a.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address));
        return maherRelay(ws,lan?'http://'+lan.address+':'+PORT:'');
      }
      const roomCode = (url.searchParams.get('room') || '').toUpperCase();
      const role = (url.searchParams.get('role') || 'projector') as ClientRole;
      const token = url.searchParams.get('token') || undefined;

      const auth = roomManager.verifyAccess(roomCode, role, token);
      if (!auth.allowed) {
        ws.send(JSON.stringify({ type: 'ERROR', error: auth.error }));
        ws.close(4003, 'Unauthorized');
        return;
      }

      roomManager.registerWs(ws, roomCode, role);

      ws.on('message', (raw) => {
        try {
          const msg = JSON.parse(raw.toString()) as {
            type?: string;
            command?: string;
            actionId?: string;
            payload?: Record<string, unknown>;
          };
          if (msg.type === 'COMMAND' && msg.command) {
            const res = roomManager.executeCommand({
              roomCode,
              role,
              token,
              command: msg.command,
              actionId: msg.actionId,
              payload: msg.payload,
            });
            if (!res.ok) {
              ws.send(JSON.stringify({ type: 'COMMAND_ERROR', error: res.error }));
            }
          }
        } catch {
          ws.send(JSON.stringify({ type: 'COMMAND_ERROR', error: 'صيغة رسالة غير صالحة.' }));
        }
      });
    } catch {
      ws.close();
    }
  });

  // Health checks must not spawn Python or contact any AI model.
  app.get('/api/health', (_req, res) => {
    if (studioV2) return res.json({ok:true,service:'yemken-hay',version:2,pdfStudio:2});
    res.json({ok:true,service:'yemken-hay',version:2,aiConfigured:pdfGeminiConfigured(),aiModel:lessonProvider().model,aiProvider:lessonProvider().provider});
  });

  const pdfAiStatus = async (_req: express.Request, res: express.Response) => {
    res.set('Cache-Control','no-store');
    const extraction = await probePyMuPdf().catch(() => null);
    const configured = pdfGeminiConfigured();
    res.json({
      engine: configured ? lessonProvider().provider : 'unavailable',
      configured,
      questionFallback: localBoardModel() ? 'ollama' : nvidiaConfigured() ? 'nvidia' : null,
      selectedTextModel: configured ? lessonProvider().model : null,
      selectedVisionModel: configured ? lessonProvider().model : null,
      pymupdfAvailable: Boolean(extraction?.available),
      pymupdfVersion: extraction?.pymupdfVersion,
      message: configured ? 'محرك الدروس مهيّأ على الخادم' : 'محرك الدروس غير مهيّأ على الخادم.',
    });
  };
  app.get('/api/pdf/version', (_req, res) => {
    res.set('Cache-Control', 'no-store').json({ version: studioV2 ? 2 : 1 });
  });
  if (studioV2) {
    const { studioRouter } = await import('./server/studio/routes');
    app.use('/api/pdf/v2', selectLibrary, studioRouter);
    // Cached legacy clients must never fall through to a different AI provider.
    app.use(['/api/pdf', '/api/local-ai/status'], (_req, res) =>
      res.status(410).json({error: 'حدّث الصفحة لفتح استوديو الدروس الجديد.'}));
  } else {
    app.use('/api/pdf/v2', (_req, res) =>
      res.status(404).json({error: 'حدّث الصفحة للعودة إلى الاستوديو السابق.'}));
    app.get('/api/pdf/ai-status', pdfAiStatus);
    app.get('/api/local-ai/status', pdfAiStatus);
  }

  // Official banks are bundled at process startup; reuse their serialized index.
  let builtinCatalogJson: string | undefined;
  app.get('/api/catalog/builtin-ids', (_req, res) => {
    if (builtinCatalogJson === undefined) {
    const questionIdsByCategory: Record<string, string[]> = {};
    for (const q of [...CURATED_QUESTIONS, ...SERVER_CURATED_QUESTIONS]) {
      if (q.status !== 'approved') continue;
      if (!questionIdsByCategory[q.categoryId]) {
        questionIdsByCategory[q.categoryId] = [];
      }
      questionIdsByCategory[q.categoryId].push(q.id);
    }
    for (const id of Object.keys(questionIdsByCategory)) questionIdsByCategory[id] = [...new Set(questionIdsByCategory[id])];
    const categories = [...new Map([...ALL_CURATED_CATEGORIES, ...OFFICIAL_CATEGORIES].map(c => [c.id, c])).values()].filter(c => (questionIdsByCategory[c.id]?.length ?? 0) > 0);
    builtinCatalogJson = JSON.stringify({ questionIdsByCategory, categories });
    }
    // Revalidate on every check; Express can answer unchanged ETags with 304.
    res.setHeader('Cache-Control', 'private, no-cache');
    res.type('application/json').send(builtinCatalogJson);
  });

  app.use('/api/pdf', requirePaidPdfStaff);
  app.use(['/api/decks', '/api/pdf'], selectLibrary);
  app.post('/api/rooms', selectLibrary);
  app.get('/api/quran-audio/:id', serveQuranRecitation);
  app.get('/api/club-logos/:id/preview', serveClubLogoPreview);
  app.get('/api/hashemite-university/photos/:id/preview', serveHashemiteUniversityPreview);
  app.get('/api/zoomed-image/photos/:id/preview', serveZoomedImagePreview);

  // --- Decks & USB JSON Export/Import ---
  app.get('/api/decks', (_req, res) => {
    res.json({ decks: loadDecks() });
  });

  app.get('/api/decks/:id', (req, res) => {
    const deck = getDeckById(req.params.id);
    if (!deck) return res.status(404).json({ error: 'البنك غير موجود.' });
    res.json({ deck });
  });

  app.delete('/api/decks/:id', (req, res) => {
    const deleted = deleteDeckById(req.params.id);
    if (!deleted) {
      return res.status(400).json({ error: 'لا يمكن حذف البنك الافتراضي أو غير الموجود.' });
    }
    res.json({ ok: true, decks: loadDecks() });
  });

  app.get('/api/decks/:id/export', (req, res) => {
    const deck = getDeckById(req.params.id);
    if (!deck) return res.status(404).json({ error: 'البنك غير موجود.' });
    const clean = sanitizeDeckForExport(deck);
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="yemken-hay-${deck.id}.json"`);
    res.send(JSON.stringify(clean, null, 2));
  });

  app.post('/api/decks/import', (req, res) => {
    const { payload, replaceExistingId, confirmOverwrite } = req.body as {
      payload?: unknown;
      replaceExistingId?: string;
      confirmOverwrite?: boolean;
    };

    const existingDecks = loadDecks();
    const targetDeck = replaceExistingId
      ? existingDecks.find((d) => d.id === replaceExistingId)
      : undefined;

    if (targetDeck && !confirmOverwrite) {
      return res.status(409).json({
        requiresConfirmation: true,
        existingTitle: targetDeck.title,
        error: 'يوجد بنك بنفس المعرف. يرجى تأكيد الاستبدال أو الاستيراد كبنك جديد.',
      });
    }

    const report = validateAndImportDeckJson(
      payload,
      existingDecks.map((d) => d.id),
    );
    if (!report.valid || !report.deck) {
      return res.status(400).json({ error: report.errors.join(' '), report });
    }

    const finalDeck =
      targetDeck && confirmOverwrite
        ? { ...report.deck, id: targetDeck.id }
        : { ...report.deck, id: `deck_imp_${Date.now()}` };

    saveDeck(finalDeck);
    res.json({ deck: finalDeck, report });
  });

  // --- Question Review & Manual Editing ---
  app.patch('/api/decks/:deckId/questions/:questionId/status', (req, res) => {
    const deck = getDeckById(req.params.deckId);
    if (!deck) return res.status(404).json({ error: 'البنك غير موجود.' });
    const { status } = req.body as { status?: CardStatus };
    if (status !== 'approved' && status !== 'needs_review' && status !== 'rejected') {
      return res.status(400).json({ error: 'حالة السؤال غير صالحة.' });
    }
    const updated = {
      ...deck,
      questions: deck.questions.map((q) =>
        q.id === req.params.questionId ? { ...q, status } : q,
      ),
      updatedAt: new Date().toISOString(),
    };
    saveDeck(updated);
    res.json({ deck: updated });
  });

  app.patch('/api/decks/:deckId/questions/:questionId', (req, res) => {
    const deck = getDeckById(req.params.deckId);
    if (!deck) return res.status(404).json({ error: 'البنك غير موجود.' });
    const patch = req.body as Partial<QuizQuestion>;
    const updated = {
      ...deck,
      questions: deck.questions.map((q) => {
        if (q.id !== req.params.questionId) return q;
        const nextDiff = patch.difficulty ?? q.difficulty;
        return {
          ...q,
          ...patch,
          difficulty: nextDiff,
          points: pointsForDifficulty(nextDiff),
        };
      }),
      updatedAt: new Date().toISOString(),
    };
    saveDeck(updated);
    res.json({ deck: updated });
  });

  app.post('/api/decks/:deckId/approve-all', (req, res) => {
    const deck = getDeckById(req.params.deckId);
    if (!deck) return res.status(404).json({ error: 'البنك غير موجود.' });
    const updated = {
      ...deck,
      questions: deck.questions.map((q) =>
        q.status === 'needs_review' ? { ...q, status: 'approved' as const } : q,
      ),
      updatedAt: new Date().toISOString(),
    };
    saveDeck(updated);
    res.json({ deck: updated });
  });

  app.post('/api/decks/:deckId/questions/:questionId/confirm-replace', (req, res) => {
    const deck = getDeckById(req.params.deckId);
    if (!deck) return res.status(404).json({ error: 'البنك غير موجود.' });
    const { candidateQuestion } = req.body as { candidateQuestion?: QuizQuestion };
    if (!candidateQuestion || !candidateQuestion.prompt || !candidateQuestion.answer) {
      return res.status(400).json({ error: 'السؤال البديل غير مكتمل.' });
    }
    const updated = {
      ...deck,
      questions: deck.questions.map((q) =>
        q.id === req.params.questionId ? candidateQuestion : q,
      ),
      updatedAt: new Date().toISOString(),
    };
    saveDeck(updated);
    res.json({ deck: updated });
  });

  const handlePdfAiError = (res: express.Response, err: unknown, fallbackMsg: string) => {
    console.error('[PDF AI Endpoint Error]', err);
    const rawMsg = err instanceof Error ? err.message : fallbackMsg;
    const isClientPdfError =
      rawMsg.includes('ممسوح ضوئيًا') ||
      rawMsg.includes('ليس ملف PDF') ||
      rawMsg.includes('فارغ') ||
      rawMsg.includes('تالف') ||
      rawMsg.includes('استخراج نص كافٍ') ||
      rawMsg.includes('حجم ملف الـ PDF') ||
      rawMsg.includes('صيغة الملف') ||
      rawMsg.includes('فشل قراءة ملف PDF');
    if (isClientPdfError) {
      return res.status(422).json({ error: rawMsg });
    }
    if (isQuotaError(err)) {
      return res.status(429).json({ error: formatGeminiError(err) });
    }
    if (isServiceUnavailableError(err)) {
      return res.status(503).json({ error: formatGeminiError(err) });
    }
    return res.status(500).json({ error: formatGeminiError(err) || fallbackMsg });
  };

  // --- 4-Stage Multi-File Local/Hybrid AI Engine Endpoints ---
  const handlePdfUploadExtract = (req: express.Request, res: express.Response) => {
    if (activePdfExtractions >= MAX_CONCURRENT_PDF_EXTRACTIONS) {
      return res.status(429).json({ error: 'هناك عملية تحليل ملفات أخرى قيد التنفيذ. انتظر اكتمالها ثم أعد المحاولة.' });
    }
    if (Number(req.headers['content-length']) > MAX_PDF_BATCH_BYTES + 17 * 1024 * 1024) {
      return res.status(413).json({error:'إجمالي ملفات الدرس لا يتجاوز 40 ميجابايت.'});
    }
    // Reserve the single heavy PDF slot before Multer buffers the upload.
    activePdfExtractions += 1;
    upload.fields([
      { name: 'files', maxCount: MAX_LESSON_FILES },
      { name: 'file', maxCount: 1 },
    ])(req, res, async (uploadErr) => {
      if (uploadErr) {
        activePdfExtractions = Math.max(0, activePdfExtractions - 1);
        const msg = ['LIMIT_FILE_COUNT','LIMIT_UNEXPECTED_FILE'].includes(uploadErr.code)
          ? 'الحد الأقصى 16 ملفًا في الدفعة.' :
          uploadErr instanceof multer.MulterError && uploadErr.code === 'LIMIT_FILE_SIZE'
            ? 'حجم أحد الملفات يتجاوز الحد الأقصى المسموح به (25 ميجابايت للملف).'
            : 'تعذر رفع الملفات. تأكد من سلامة الملفات وحاول مجددًا.';
        return res.status(400).json({ error: msg });
      }
      try {
        const uploadedRecord = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
        const filesList: Express.Multer.File[] = [
          ...(uploadedRecord.files ?? []),
          ...(uploadedRecord.file ?? []),
          ...(req.file ? [req.file] : []),
        ];
        if (filesList.length === 0) {
          return res.status(400).json({ error: 'يرجى اختيار ملف PDF أو صورة أولًا.' });
        }
        const totalUploadBytes = filesList.reduce((sum, file) => sum + file.size, 0);
        if (totalUploadBytes > MAX_PDF_BATCH_BYTES) {
          return res.status(413).json({ error: 'إجمالي الملفات يتجاوز 40 ميجابايت. ارفع ملفًا واحدًا أو قسّم الدرس إلى أجزاء.' });
        }
        const ageGroup = (req.body?.ageGroup as AgeGroup) || 'mixed';
        let clientRenderedPages: ClientRenderedPageRef[] | undefined;
        if (typeof req.body?.clientRenderedPages === 'string' && req.body.clientRenderedPages.trim()) {
          try {
            const parsedPages = JSON.parse(req.body.clientRenderedPages);
            if (Array.isArray(parsedPages)) {
              clientRenderedPages = parsedPages as ClientRenderedPageRef[];
            }
          } catch {
            // Ignore malformed optional client-rendered pages JSON
          }
        }

        const { cachedText, report } = await withLessonFallback(req.body.allowNvidia === 'true', () => extractAndAnalyzeBatch({
          files: filesList.map(f=>({buffer:f.buffer,fileName:decodeUploadName(f.originalname || 'lesson.pdf'),mimeType:f.mimetype})),
          ageGroup,
          clientRenderedPages,
        }));

        const cachedPlan = getCachedPdfPlan(report.fileHash);
        const validCachedPlan =
          cachedPlan?.plan?.boardMode === 'category_team_matrix' ? cachedPlan.plan : null;
        res.json({
          report,
          rawText: cachedText.fullText,
          pages: cachedText.pages,
          sourceFiles: cachedText.sourceFiles ?? report.sourceFiles ?? [],
          extractedVisuals: cachedText.extractedVisuals ?? [],
          suggestedCategories: report.suggestedCategories ?? [],
          cachedPlan: validCachedPlan,
        });
      } catch (err) {
        handlePdfAiError(res, err, 'تعذر تحليل الملفات المرفوعة.');
      } finally {
        activePdfExtractions = Math.max(0, activePdfExtractions - 1);
      }
    });
  };

  app.post('/api/pdf/extract', (req, res) => handlePdfUploadExtract(req, res));

  app.post('/api/pdf/analyze', (req, res) => handlePdfUploadExtract(req, res));

  app.get('/api/pdf/jobs', (req, res) => {
    const includeCompleted = req.query.all === '1';
    res.json({ jobs: listResumableGenerationJobs(includeCompleted) });
  });

  app.get('/api/pdf/jobs/:jobId', (req, res) => {
    const job = getGenerationJob(req.params.jobId);
    if (!job) return res.status(404).json({ error: 'جلسة التوليد غير موجودة.' });
    res.json({ job });
  });

  app.delete('/api/pdf/jobs/:jobId', (req, res) => {
    const deleted = deleteGenerationJob(req.params.jobId);
    res.json({ ok: deleted, jobs: listResumableGenerationJobs(false) });
  });

  app.post('/api/pdf/detect-images', async (req, res) => {
    try {
      const { pages, subjectHint } = req.body as {
        pages?: Array<{ pageNumber?: number; imageBase64?: string }>;
        subjectHint?: string;
      };
      if (!Array.isArray(pages) || pages.length === 0) {
        return res.json({ detections: [] });
      }
      const cleanPages = pages
        .filter(
          (p): p is { pageNumber: number; imageBase64: string } =>
            Boolean(p) &&
            typeof p.pageNumber === 'number' &&
            typeof p.imageBase64 === 'string' &&
            p.imageBase64.length > 32,
        )
        .slice(0, 6);
      const detections = await detectVisualRegionsFromPageImages({
        pages: cleanPages,
        subjectHint: typeof subjectHint === 'string' ? subjectHint : undefined,
      });
      res.json({ detections });
    } catch (err) {
      handlePdfAiError(res, err, 'تعذر اكتشاف الصور والأشكال من صفحات الـ PDF.');
    }
  });

  app.post('/api/pdf/save-visuals', (req, res) => {
    const { fileHash, extractedVisuals } = req.body as {
      fileHash?: string;
      extractedVisuals?: ExtractedPdfVisual[];
    };
    if (!fileHash || !/^[a-f0-9]{64}$/.test(fileHash) || !Array.isArray(extractedVisuals)) {
      return res.status(400).json({ error: 'بيانات الصور المستخرجة غير صالحة.' });
    }
    const cleanVisuals = extractedVisuals.filter(
      (v): v is ExtractedPdfVisual =>
        Boolean(v) &&
        typeof v.id === 'string' &&
        typeof v.pageNumber === 'number' &&
        typeof v.imageBase64 === 'string' &&
        typeof v.caption === 'string',
    );
    const updated = saveCachedPdfVisuals(fileHash, cleanVisuals);
    res.json({ ok: true, cached: Boolean(updated), count: cleanVisuals.length });
  });

  app.post('/api/pdf/plan-board', async (req, res) => {
    try {
      const {
        fileHash,
        analysis,
        teamCount,
        desiredCategoriesCount,
        categoryCount,
        selectedDifficulties,
        ageGroup,
        rawText,
        extractedText,
        text,
        pages,
      } = req.body as {
        fileHash?: string;
        analysis?: PdfAnalysisReport;
        teamCount?: number;
        desiredCategoriesCount?: number;
        categoryCount?: number;
        selectedDifficulties?: Difficulty[];
        ageGroup?: AgeGroup;
        rawText?: string;
        extractedText?: string;
        text?: string;
        pages?: Array<{ num: number; text: string }>;
      };
      if (!fileHash && !analysis) {
        return res.status(400).json({ error: 'نتائج تحليل الملف مطلوبة قبل بناء خطة اللوحة.' });
      }
      if (!analysis) {
        return res.status(400).json({ error: 'نتائج تحليل الملف مطلوبة قبل بناء خطة اللوحة.' });
      }
      const plan = await withLessonFallback(req.body.allowNvidia === true, () => planBoardFromPdf({
        fileHash: fileHash || analysis.fileHash,
        analysis,
        teamCount: Number(teamCount ?? 3),
        desiredCategoriesCount: Number(desiredCategoriesCount ?? categoryCount ?? 5),
        selectedDifficulties,
        ageGroup: ageGroup || 'mixed',
        rawText: rawText ?? extractedText ?? text,
        pages,
      }));
      res.json({ plan });
    } catch (err) {
      handlePdfAiError(res, err, 'تعذر إعداد خطة حزم الفرق.');
    }
  });

  app.post('/api/pdf/generate-board', async (req, res) => {
    const {
      fileHash,
      analysis,
      plan,
      ageGroup,
      selectedDifficulties,
      resumeJobId,
      includeBackups,
      existingDeckId,
      rawText,
      extractedText,
      text,
      pages,
      extractedVisuals,
      stream,
    } = req.body as {
      fileHash?: string;
      analysis?: PdfAnalysisReport;
      plan?: BoardPlanPreview;
      ageGroup?: AgeGroup;
      selectedDifficulties?: Difficulty[];
      resumeJobId?: string;
      includeBackups?: boolean;
      existingDeckId?: string;
      rawText?: string;
      extractedText?: string;
      text?: string;
      pages?: Array<{ num: number; text: string }>;
      extractedVisuals?: ExtractedPdfVisual[];
      stream?: boolean;
    };

    const savedJob = resumeJobId ? getGenerationJob(resumeJobId) : null;
    if (resumeJobId && (!savedJob || [fileHash, analysis?.fileHash, plan?.fileHash].some(hash => hash && hash !== savedJob.fileHash))) {
      return res.status(409).json({error:'تعذّر العثور على التوليد السابق لهذا الملف في مكتبتك. افتح الملف من الجلسة الأصلية أو ابدأ توليدًا جديدًا.'});
    }
    const effectiveAnalysis = analysis ?? savedJob?.analysis;
    const effectivePlan = plan ?? savedJob?.plan;
    const effectiveFileHash = fileHash || effectiveAnalysis?.fileHash || savedJob?.fileHash || '';

    if (!effectiveFileHash || !effectiveAnalysis || !effectivePlan) {
      return res.status(400).json({ error: 'خطة اللوحة مطلوبة قبل التوليد.' });
    }

    if (stream) {
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      // Keep the progress stream alive during slow AI calls, but never buffer
      // further updates for a disconnected client. Checkpoints remain active.
      const streamOpen = () => !res.destroyed && !res.writableEnded;
      const heartbeat = setInterval(() => {
        if (streamOpen() && !res.writableNeedDrain) res.write(': heartbeat\n\n');
      }, 15000);
      const stopHeartbeat = () => clearInterval(heartbeat);
      res.once('close', stopHeartbeat);

      const writeEvent = (event: string, data: unknown) => {
        if (streamOpen()) {
          if (event === 'progress' && res.writableNeedDrain) return;
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        }
      };

      let latestJobId = resumeJobId;
      const notify = (message: string) => writeEvent('waiting', { message });
      try {
        const result = await withQuestionFallback(req.body.allowNvidia === true, notify, () => lessonWait.run(
          seconds => writeEvent('waiting', { message: `Groq سيستأنف التوليد تلقائيًا خلال ${seconds} ثانية. اترك الصفحة مفتوحة.` }),
          () => generateBoardFromPlan({
            fileHash: effectiveFileHash,
            analysis: effectiveAnalysis,
            plan: effectivePlan,
            ageGroup: ageGroup || savedJob?.ageGroup || 'mixed',
            selectedDifficulties: selectedDifficulties ?? savedJob?.selectedDifficulties,
            resumeJobId,
            includeBackups: includeBackups !== false,
            existingDeckId,
            rawText: rawText ?? extractedText ?? text,
            pages,
            extractedVisuals,
            onProgress: (ev) => {
              if (ev.jobId) latestJobId = ev.jobId;
              writeEvent('progress', ev);
            },
          }),
        ));
        writeEvent('done', result);
        if (streamOpen()) res.end();
      } catch (err) {
        const errorMsg = formatGeminiError(err) || 'تعذر توليد أسئلة اللوحة من الملف.';
        writeEvent('error', {
          error: errorMsg,
          jobId: latestJobId,
          status: isQuotaError(err) ? 429 : isServiceUnavailableError(err) ? 503 : 500,
        });
        if (streamOpen()) res.end();
      } finally {
        stopHeartbeat();
        res.removeListener('close', stopHeartbeat);
      }
      return;
    }

    try {
      const result = await withQuestionFallback(req.body.allowNvidia === true, () => {}, () => generateBoardFromPlan({
        fileHash: effectiveFileHash,
        analysis: effectiveAnalysis,
        plan: effectivePlan,
        ageGroup: ageGroup || savedJob?.ageGroup || 'mixed',
        selectedDifficulties: selectedDifficulties ?? savedJob?.selectedDifficulties,
        resumeJobId,
        includeBackups: includeBackups !== false,
        existingDeckId,
        rawText: rawText ?? extractedText ?? text,
        pages,
        extractedVisuals,
      }));
      res.json(result);
    } catch (err) {
      handlePdfAiError(res, err, 'تعذر توليد أسئلة اللوحة من الملف.');
    }
  });

  app.post('/api/pdf/regenerate', async (req, res) => {
    try {
      const {
        deckId,
        action,
        questionId,
        targetDifficulty,
        targetType,
        updatedCategories,
      } = req.body as {
        deckId?: string;
        action?: RegenerateQuizAction;
        questionId?: string;
        targetDifficulty?: Difficulty;
        targetType?: QuestionType;
        updatedCategories?: DeckCategory[];
      };
      if (!deckId || !action) {
        return res.status(400).json({ error: 'معرّف البنك ونوع الإجراء مطلوبان.' });
      }
      const result = await withQuestionFallback(req.body.allowNvidia === true, () => {}, () => runDeckRegenerationAction({
        deckId,
        action,
        questionId,
        targetDifficulty,
        targetType,
        updatedCategories,
      }));
      res.json(result);
    } catch (err) {
      handlePdfAiError(res, err, 'تعذر تنفيذ عملية إعادة التوليد.');
    }
  });

  // --- Yazan assistant ---
  app.get('/api/assistant/status', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ configured: nvidiaConfigured(), provider: nvidiaConfigured() ? 'nvidia' : 'unavailable', ollamaFallback: false });
  });
  app.post('/api/assistant/chat', async (req, res) => {
    try {
      const { message, history, roomContext } = req.body as {
        message?: string;
        history?: AssistantChatMessage[];
        roomContext?: AssistantRoomContextInput;
      };
      if (typeof message!=='string' || !message.trim() || message.length>3000 || (history && !Array.isArray(history))) {
        return res.status(400).json({ error: 'يرجى كتابة سؤالك أولًا.' });
      }
      const result = await askGameAssistant({ message, history, roomContext });
      res.json(result);
    } catch (err) {
      handlePdfAiError(res, err, 'تعذر التواصل مع المساعد الذكي حاليًا.');
    }
  });

  app.post('/api/assistant/judge', async (req, res) => {
    try {
      const body = req.body as JudgeAnswersParams;
      if (!Array.isArray(body?.teamAnswers) || body.teamAnswers.length === 0) {
        return res.status(400).json({ error: 'يرجى إرسال إجابات الفرق للتحكيم.' });
      }
      const result = await judgeGameAnswers(body);
      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحكيم الإجابة حاليًا.';
      if (message.includes('صاحب الدور') || message.includes('افتح سؤالًا') || message.includes('أدخل الإجابة')) {
        return res.status(400).json({ error: message });
      }
      if (message.includes('لشاشة المشرف')) {
        return res.status(403).json({ error: message });
      }
      handlePdfAiError(res, err, 'تعذر تحكيم الإجابة حاليًا.');
    }
  });

  // --- Rooms & Multi-Screen Match API ---
  app.get('/api/rooms', selectLibrary, (_req, res) => {
    res.json({ rooms: roomManager.listRooms() });
  });

  app.post('/api/rooms', (req, res) => {
    try {
      const {
        deckId,
        selectedCategoryIds,
        teams,
        settings,
        extraCategories,
        extraQuestions,
        playedQuestionIdsByCategory,
        accountActive,
        clientDeck,
      } = req.body;
      if (!Array.isArray(teams) || teams.length < 2 || teams.length > 4) {
        return res.status(400).json({ error: 'يجب اختيار فريقين إلى أربعة فرق.' });
      }
      const room = roomManager.createRoom({
        deckId,
        selectedCategoryIds,
        teams,
        settings,
        extraCategories,
        extraQuestions,
        playedQuestionIdsByCategory,
        accountActive: Boolean(accountActive),
        clientDeck,
      });
      res.json({
        roomCode: room.roomCode,
        hostToken: room.hostToken,
        buzzerToken: room.buzzerToken,
        resetCategoryIds: room.resetCategoryIds ?? [],
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'تعذر إنشاء غرفة اللعب.',
      });
    }
  });

  app.get('/api/rooms/:code/state', (req, res) => {
    const role = ((req.query.role as string) || 'projector') as ClientRole;
    const token = req.query.token as string | undefined;
    const auth = roomManager.verifyAccess(req.params.code, role, token);
    if (!auth.allowed || !auth.room) {
      return res.status(403).json({ error: auth.error });
    }
    const sanitized =
      role === 'host'
        ? sanitizeStateForRole(auth.room, 'host', Date.now())
        : role === 'buzzer'
          ? sanitizeStateForRole(auth.room, 'buzzer', Date.now())
          : sanitizeStateForRole(auth.room, 'projector', Date.now());
    res.json({ state: sanitized });
  });

  const resolvePublicOrigin = (req: express.Request) => {
    const origin =
      process.env.APP_URL && process.env.APP_URL !== 'MY_APP_URL'
        ? process.env.APP_URL
        : `${req.protocol}://${req.get('host')}`;
    const linkOrigin = new URL(origin);
    if (['localhost', '127.0.0.1', '[::1]'].includes(linkOrigin.hostname)) {
      const lan = Object.values(networkInterfaces()).flat().find(address =>
        address?.family === 'IPv4' && !address.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address.address));
      if (lan) linkOrigin.hostname = lan.address;
    }
    return linkOrigin.origin;
  };

  app.get('/api/rooms/:code/share', async (req, res) => {
    const token = req.query.token as string | undefined;
    const auth = roomManager.verifyAccess(req.params.code, 'host', token);
    if (!auth.allowed) {
      return res.status(403).json({ error: auth.error });
    }
    const bundle = await roomManager.getShareBundle(req.params.code, resolvePublicOrigin(req));
    res.json({ share: bundle });
  });

  app.get('/api/rooms/:code/acting-qr', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    if (!token) {
      return res.status(400).json({ error: 'رمز التمثيل مفقود.' });
    }
    const qrBundle = await roomManager.getActingQr(
      req.params.code,
      token,
      resolvePublicOrigin(req),
    );
    if (!qrBundle) {
      return res.status(404).json({ error: 'رمز التمثيل غير متاح حاليًا.' });
    }
    res.json(qrBundle);
  });

  app.post('/api/rooms/:code/acting-reveal', (req, res) => {
    const { token, deviceId } = req.body as { token?: string; deviceId?: string };
    if (!token || !deviceId) {
      return res.status(400).json({ status: 'expired', message: 'بيانات الكشف غير مكتملة.' });
    }
    const outcome = roomManager.claimSilentActingWord(req.params.code, token, deviceId);
    res.json(outcome);
  });

  app.post('/api/rooms/:code/command', (req, res) => {
    const { role, token, command, actionId, payload } = req.body as {
      role?: ClientRole;
      token?: string;
      command?: string;
      actionId?: string;
      payload?: Record<string, unknown>;
    };
    if (!command) {
      return res.status(400).json({ error: 'الأمر مطلوب.' });
    }
    const result = roomManager.executeCommand({
      roomCode: req.params.code,
      role: role || 'projector',
      token,
      command,
      actionId,
      payload,
    });
    if (!result.ok) {
      return res.status(403).json({ error: result.error });
    }
    res.json(result);
  });

  app.use((req, res, next) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    const root = process.env.NODE_ENV === 'production' ? path.resolve(process.cwd(), 'dist') : process.cwd();
    const replacement = legacyArtworkWebp(root, req.url);
    if (!replacement) return next();
    res.type('image/webp').sendFile(replacement);
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    // Match rooms are not public search landing pages.
    app.use((req, res, next) => {
      if (req.query.room || req.query.role) res.setHeader('X-Robots-Tag', 'noindex');
      next();
    });
    app.use(servePrecompressedAssets(distDir));
    app.use(express.static(distDir, { setHeaders: (res, file) => {
      if (file.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache, must-revalidate');
    }}));
    // Do not return the SPA home page for missing game guides or sitemap files.
    app.get(['/games/*', '/sitemap.xml', '/robots.txt'], (_req, res) => res.status(404).send('Not found'));
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, must-revalidate');
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    // Production serves the built assets and does not need the development toolchain.
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const bindAddress = process.env.YEMKEN_LOCAL_ONLY === 'true' ? '127.0.0.1' : '0.0.0.0';
  server.listen(PORT, bindAddress, () => {
    console.log(`Yemken Hay Server listening on http://${bindAddress}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
