import { normalizeBoundingBox } from '../../src/utils/pdfImageCropMath';
import { clean, evidenceText, norm, supports, type Source } from '../../src/studio/model';
import { polish } from './editorial';
import { StudioError, type Ask } from './gateway';
import { detectSelfAnsweringLeak } from '../questionQualityGuard';

export function cropBox(value: unknown) {
  if (!Array.isArray(value) || value.some((n) => typeof n !== 'number' || n < 0 || n > 1000))
    return null;
  const box = normalizeBoundingBox(value, 80);
  if (!box || value[0] >= value[2] || value[1] >= value[3]) return null;
  const [top, left, bottom, right] = box;
  return (bottom - top) * (right - left) <= 740000 ? box : null;
}
export async function artwork(
  action: 'compose' | 'inspect',
  page: Source,
  body: any,
  jpeg: string,
  ask: Ask,
) {
  const { question: q } = body;
  if (
    !q ||
    q.sourceRef !== page.id ||
    !supports(page, clean(q.sourceSnippet, 900)) ||
    !clean(q.answer) ||
    !clean(q.prompt) ||
    !['easy', 'medium', 'hard'].includes(q.difficulty)
  ) {
    throw new StudioError('راجع السؤال ودليله في الصفحة الأصلية.');
  }
  const context = {
    prompt: q.prompt,
    answer: q.answer,
    options: Array.isArray(q.options) ? q.options : [],
    evidence: q.sourceSnippet,
    difficulty: q.difficulty,
    age: body.age,
  };
  if (action === 'compose') {
    const r = await ask(
      'هذه صفحة السؤال الأصلية. انتقِ فقط رسمًا أو جدولًا أو خريطة يحتاجها اللاعب لحل نفس السؤال بنفس الدليل والجواب والخيارات والصعوبة. إن كانت الصفحة نصًا فقط أو كان الشكل للزينة أو يكشف الجواب فأعد {"found":false}. وإلا أعد {"found":true,"box":[ymin,xmin,ymax,xmax],"prompt":"..."} بإحداثيات من 0 إلى 1000 من أعلى اليسار. ضم المحاور والمفتاح والوحدات كاملة بهامش ضيق. استبعد العنوان الكاشف والحلول والتذييل. صغ سؤالًا عربيًا وجيزًا يتطلب قراءة الشكل دون تغيير المعنى.',
      context,
      450,
      (x) => x?.found === false || (x?.found === true && !!cropBox(x.box) && !!polish(x.prompt)),
      jpeg,
    );
    if (!r.found) return { found: false };
    const prompt = polish(r.prompt);
    if (
      !prompt ||
      detectSelfAnsweringLeak(prompt, q.answer, q.questionType) ||
      (' ' + norm(prompt) + ' ').includes(' ' + norm(q.answer) + ' ')
    )
      return { found: false };
    return { found: true, box: cropBox(r.box), prompt };
  }
  // Withhold the expected answer and evidence from the second reader.
  const r = await ask(
    'حل السؤال من الجزء المصور وحده. أعد {"answer":"","legible":true,"necessary":true,"leak":false}. اجعل legible خطأ عند اقتطاع محور أو رمز أو وحدة مهمة، وnecessary خطأ إن كان الرسم زخرفيًا أو نصًا عاديًا أو السؤال لا يحتاج إليه، وleak صحيحًا إذا ظهر الحل مكتوبًا أو محددًا.',
    { prompt: q.prompt, options: context.options },
    280,
    (x) =>
      typeof x?.answer === 'string' &&
      [x.legible, x.necessary, x.leak].every((v) => typeof v === 'boolean'),
    jpeg,
  );
  return {
    pass:
      r.legible === true &&
      r.necessary === true &&
      r.leak === false &&
      !!norm(q.answer) &&
      evidenceText(clean(r.answer)) === evidenceText(q.answer),
  };
}
