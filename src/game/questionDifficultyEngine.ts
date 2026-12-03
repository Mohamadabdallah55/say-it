import type { Difficulty, PointValue, QuizQuestion, QuestionDifficultyAudit } from './types';

export const QUESTION_DIFFICULTY_ENGINE_VERSION = '1.0.0';

type CategoryProfile =
  | 'football' | 'islamic' | 'quran' | 'language' | 'science'
  | 'world' | 'jordan' | 'visual' | 'general' | 'unknown';

const normalize = (value: string): string =>
  (value || '')
    .normalize('NFKC')
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

function categoryProfile(question: Partial<QuizQuestion>): CategoryProfile {
  const id = (question.categoryId || '').toLowerCase();
  const name = normalize(question.categoryName || '');
  const key = `${id} ${name}`;

  if (/football|soccer|champions|real_madrid|barcelona|el_clasico|club_logos|world_cup|cat_sports|كرة القدم|رياضة/.test(key)) return 'football';
  if (/juz_|rub_yasin|quran|قرآن|القران/.test(key)) return 'quran';
  if (/rashidun|prophet|prophetic|sahabi|hadith|islamic|ثقافة اسلامية|ثقافة إسلامية/.test(key)) return 'islamic';
  if (/arabic|english|reversed_words|dialect|proverbs|لغة عربية|لغة انجليزية|كلمات/.test(key)) return 'language';
  if (/science|medical|geometry|brain_teasers|puzzles|علوم|طب|هندسة/.test(key)) return 'science';
  if (/flags|capitals|world_wars|history|world_food|country_maps|عواصم|عملات|تاريخ|دول|اعلام/.test(key)) return 'world';
  if (/jordan|hashemite|guess_price|الاردن|الأردن|اردن/.test(key)) return 'jordan';
  if (/apps|four_pictures|visual_memory|silent_acting|guess_sound|zoomed_image|clarify_image|صور|بصري|ذاكرة بصرية/.test(key)) return 'visual';
  if (id === 'cat_general' || name.includes('معلومات عامة')) return 'general';
  return 'unknown';
}

function suggestedTier(score: number): 200 | 400 | 600 {
  if (score < 38) return 200;
  if (score < 70) return 400;
  return 600;
}

function fingerprint(question: Partial<QuizQuestion>): string {
  const source = [
    question.id, question.categoryId, question.categoryName, question.questionType,
    question.prompt, question.answer, question.points, question.difficulty,
    (question.options || []).join('|'), (question.orderItems || []).join('|'),
    (question.correctOrder || []).join('|'), question.status,
    Boolean(question.imageUrl || question.imageBase64 || question.previewImageUrl || question.beforeImageUrls?.length),
    Boolean(question.audioUrl || question.audioUrls?.length || question.videoUrl),
    Boolean(question.isSensitiveReligious),
  ].join('¦');
  let hash = 2166136261;
  for (let index = 0; index < source.length; index += 1) {
    hash = Math.imul(hash ^ source.charCodeAt(index), 16777619);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function assessQuestionDifficulty(
  question: QuizQuestion,
  options: { autoApply?: boolean; duplicatePrompt?: boolean } = {},
): QuestionDifficultyAudit {
  const prompt = normalize(question.prompt || '');
  const answer = normalize(question.answer || '');
  const answerWords = answer.split(' ').filter(Boolean).length;
  const profile = categoryProfile(question);
  const qualityFlags: string[] = [];
  const reasons: string[] = [];
  let score = 50;
  let signals = 0;

  const addSignal = (delta: number, reason: string) => {
    score += delta;
    signals += 1;
    reasons.push(reason);
  };

  const typeDelta: Record<string, number> = {
    direct_qa: -6,
    complete: -8,
    multiple_choice: -10,
    who_am_i: 3,
    true_false_explain: 5,
    order_steps: 9,
    spot_error: 10,
    connect_two: 12,
    buzzer_challenge: 1,
    analysis_reasoning: 15,
    pantomime_optional: 0,
  };
  addSignal(typeDelta[question.questionType] ?? 0, 'تم احتساب نوع السؤال.');

  if (/^(ما عاصمة|ما هي عاصمة|ما عاصمه|ما هي عاصمه)/.test(prompt)) {
    addSignal(-14, 'سؤال عاصمة مباشر.');
  } else if (/^(كم عدد|ما لون|ما اسم|من هو|من هي|في اي دولة يقع|اكمل|what is the capital of|how many|who is)/.test(prompt)) {
    addSignal(-9, 'صيغة استرجاع مباشر.');
  }

  if (/لماذا|ما السبب|علل|فسر|استنتج|قارن|حلل|ما العلاقه|كيف يؤثر|ماذا يحدث لو|اكتشف الخطا|صحح|احسب|رتب|why|compare|analyze|infer|calculate/.test(prompt)) {
    addSignal(12, 'يتطلب تفسيراً أو مقارنة أو استنتاجاً.');
  }

  if (/\b(19|20)\d{2}\b|\d{1,2}:\d{2}|الدقيقه|الموسم|الجوله|رقم قياسي/.test(prompt)) {
    addSignal(6, 'يتضمن تفصيلاً زمنياً أو رقمياً محدداً.');
  }

  const multiPart = /وما|واذكر|ثم|قبل|بعد|مع التعليل|والسبب|اذا|لو/.test(prompt);
  const answerSeparators = (answer.match(/[،,؛;←]/g) || []).length;
  if (multiPart || answerSeparators >= 2 || answerWords >= 9) {
    addSignal(answerWords >= 9 || answerSeparators >= 2 ? 5 : 3, 'السؤال أو الإجابة متعدد الأجزاء.');
  } else if (answerWords <= 2 && question.questionType !== 'order_steps') {
    addSignal(-2, 'الإجابة قصيرة ومباشرة نسبياً.');
  }

  if (question.questionType === 'order_steps') {
    const count = question.orderItems?.filter(Boolean).length || 0;
    if (count >= 6) addSignal(8, 'ترتيب ست خطوات أو أكثر.');
    else if (count === 5) addSignal(6, 'ترتيب خمس خطوات.');
    else if (count === 4) addSignal(4, 'ترتيب أربع خطوات.');
    else if (count === 3) addSignal(2, 'ترتيب ثلاث خطوات.');
  }

  if (profile === 'football' && /نهائي|موسم|هداف|انتقال|دقيقه|بطوله|ترتيب|رقم قياسي/.test(prompt)) {
    addSignal(7, 'تفصيل كروي تاريخي أو إحصائي.');
  } else if (profile === 'language' && /اعراب|جذر|استعاره|كنايه|مفعول|فاعل|صرفي|بلاغه|اشتقاق/.test(prompt)) {
    addSignal(9, 'تحليل لغوي أو قاعدة متخصصة.');
  } else if (profile === 'science' && /احسب|معادله|قانون|تحويل وحدات|تفاعل|وراثه|ضغط|طاقه|قوه|سرعه|كتله/.test(prompt)) {
    addSignal(8, 'تطبيق قانون أو علاقة علمية.');
  } else if (profile === 'world' && /الحرب|معاهده|امبراطور|تاريخ|تاسست|في اي عام/.test(prompt)) {
    addSignal(6, 'تفصيل تاريخي محدد.');
  } else if (profile === 'jordan' && /متى تأسس|متى تاسس|من مؤسس|اي عام|أي عام/.test(prompt)) {
    addSignal(4, 'تفصيل تاريخي محلي.');
  }

  if (!prompt) qualityFlags.push('empty_prompt');
  if (!answer) qualityFlags.push('empty_answer');
  if (/^(ما|ما هو|اذكر) (عنوان|اسم) (الدرس|الملف|المستند|الوحده|الوثيقه)/.test(prompt)) {
    qualityFlags.push('meta_question');
  }
  if (question.questionType === 'direct_qa' && /^(نعم|لا|yes|no)$/.test(answer)) {
    qualityFlags.push('binary_direct_answer');
  }
  if (
    !['multiple_choice', 'order_steps', 'true_false_explain'].includes(question.questionType) &&
    answer.length >= 6 && prompt.includes(answer)
  ) qualityFlags.push('possible_answer_leak');

  if (question.questionType === 'multiple_choice') {
    const choices = (question.options || []).map(normalize).filter(Boolean);
    const hasCorrectAnswer = choices.includes(answer) ||
      (question.acceptableAnswers || []).some(item => choices.includes(normalize(item)));
    const hasValidIndex = Number.isInteger(question.correctOptionIndex) &&
      Number(question.correctOptionIndex) >= 0 &&
      Number(question.correctOptionIndex) < choices.length;
    if (choices.length < 3 || new Set(choices).size < 3 || (!hasCorrectAnswer && !hasValidIndex)) {
      qualityFlags.push('malformed_multiple_choice');
    }
  }

  if (question.questionType === 'order_steps') {
    const items = (question.orderItems || []).map(normalize).filter(Boolean);
    const order = (question.correctOrder || []).map(normalize).filter(Boolean);
    if (items.length < 3 || new Set(items).size !== items.length ||
      (order.length > 0 && (order.length !== items.length || new Set(order).size !== order.length ||
        order.some(item => !items.includes(item))))) {
      qualityFlags.push('malformed_order_question');
    }
  }

  if (options.duplicatePrompt) qualityFlags.push('duplicate_prompt_candidate');
  const currentPoints = Number(question.points);
  if (![200, 400, 600].includes(currentPoints)) qualityFlags.push('non_standard_board_tier');

  score = clamp(Math.round(score), 0, 100);
  const suggestion = suggestedTier(score);
  const hasMedia = Boolean(
    question.imageUrl || question.imageBase64 || question.previewImageUrl ||
    question.beforeImageUrls?.length || question.audioUrl || question.audioUrls?.length || question.videoUrl,
  );
  const restrictedProfile = ['islamic', 'quran', 'visual', 'jordan', 'unknown'].includes(profile) ||
    Boolean(question.isSensitiveReligious);

  let confidence = 56 + Math.min(signals, 5) * 6;
  if (score <= 28 || score >= 82) confidence += 7;
  if (hasMedia) confidence -= 8;
  if (profile === 'unknown') confidence -= 12;
  confidence -= Math.min(28, qualityFlags.length * 10);
  if (restrictedProfile) confidence = Math.min(confidence, 70);
  confidence = Math.round(clamp(confidence, 30, 94));

  const safeMargin = suggestion === 200
    ? score <= 30
    : suggestion === 400
      ? score >= 48 && score <= 58
      : score >= 82;
  const eligible = question.status === 'approved' &&
    !restrictedProfile &&
    qualityFlags.length === 0 &&
    confidence >= 80 &&
    safeMargin &&
    [200, 400, 600].includes(currentPoints);
  const wouldReclassify = eligible && suggestion !== currentPoints;
  const applied = Boolean(wouldReclassify && options.autoApply !== false);
  const decision: QuestionDifficultyAudit['decision'] =
    qualityFlags.length > 0 || confidence < 68 || (restrictedProfile && suggestion !== currentPoints)
      ? 'needs_review'
      : wouldReclassify
        ? (options.autoApply === false ? 'would_reclassify' : 'auto_reclassified')
        : 'kept';

  if (restrictedProfile) reasons.push('هذه الفئة تحتاج مراجعة بشرية؛ لن يغير المحرك مستواها تلقائياً.');
  if (reasons.length === 0) reasons.push('لا توجد إشارات كافية لتغيير المستوى بأمان.');

  return {
    engineVersion: QUESTION_DIFFICULTY_ENGINE_VERSION,
    fingerprint: fingerprint(question),
    profile,
    score,
    confidence,
    currentPoints,
    suggestedPoints: suggestion,
    appliedPoints: applied ? suggestion : currentPoints,
    decision,
    applied,
    reasons,
    qualityFlags,
  };
}

export function applyQuestionDifficultyEngine(
  questions: QuizQuestion[],
  options: { autoApply?: boolean } = {},
): QuizQuestion[] {
  const promptCounts = new Map<string, number>();
  for (const question of questions) {
    const key = normalize(question.prompt || '');
    if (key) promptCounts.set(key, (promptCounts.get(key) || 0) + 1);
  }

  return questions.map(question => {
    const key = normalize(question.prompt || '');
    const duplicatePrompt = Boolean(key && (promptCounts.get(key) || 0) > 1);
    const currentFingerprint = fingerprint(question);
    const previousAudit = question.difficultyAudit;
    if (!duplicatePrompt &&
      previousAudit?.engineVersion === QUESTION_DIFFICULTY_ENGINE_VERSION &&
      previousAudit.fingerprint === currentFingerprint) return question;

    const audit = assessQuestionDifficulty(question, { ...options, duplicatePrompt });
    const updatedDifficulty: Difficulty = audit.suggestedPoints === 200 ? 'easy' : audit.suggestedPoints === 400 ? 'medium' : 'hard';
    const updated: QuizQuestion = audit.applied
      ? {
          ...question,
          points: audit.suggestedPoints as PointValue,
          difficulty: updatedDifficulty,
        }
      : question;

    return {
      ...updated,
      difficultyAudit: {
        ...audit,
        fingerprint: fingerprint(updated),
      },
    };
  });
}
