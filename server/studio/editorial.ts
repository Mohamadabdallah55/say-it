import type { QuizQuestion } from '../../src/game/types';
import { clean, norm } from '../../src/studio/model';

export const writer = [
  'حرر مسابقة عربية تُقرأ بصوت عالٍ. انتقِ من أهداف الفئة حقائق محورية وعلاقات ذات معنى، ثم اختر لكل خانة فكرة مختلفة. تجنب الحواشي وأرقام الصفحات والحفظ العشوائي.',
  'ابدأ بسياق قصير عند الحاجة واسأل عن شيء واحد له جواب حاسم. احذف الحشو مثل «حسب النص». لا تحل إلى مرفق أو نص غائب ولا تكشف الجواب. راع العمر ونوّع افتتاحيات الأسئلة.',
  'easy تعرّف أو تذكّر مباشر. medium طبّق مفهومًا على حالة أو فسّر علاقة. hard اربط قرينتين من الدليل للوصول لاستنتاج وحيد واشرح خطوتيه. وازن التحدي بين الفرق بلا تعقيد لغوي.',
  'انسخ sourceSnippet حرفيًا من صفحة sourceRef مع الجواب وقرائنه. فسّر لماذا يصح الجواب دون ترديده. لا تخمّن ولا تكرر أفكار avoid.',
  'للاختيار المتعدد فقط اكتب ثلاثة خيارات من نوع واحد متقاربة الطول، إجابة صحيحة بنصها وبديلين معقولين خاطئين قطعًا. غيّر موضع الإجابة.',
  'أعد سؤالًا لكل id بنفس difficulty، ويمكن إضافة بديل واحد لأصعب خانة بنفس id إذا كان له دليل مستقل.',
  'JSON {"items":[{"id":"","difficulty":"","prompt":"","answer":"","acceptableAnswers":[],"options":[],"sourceRef":"","sourceSnippet":"","explanation":""}]}',
].join(' ');

export const critic = [
  'احكم على كل سؤال مستقلًا. أجب من الدليل وحده ثم قارن بالجواب والمتغيرات. ارفض الملتبس أو المجتزأ أو الإجابة غير الدقيقة أو غير المدعومة أو سؤالًا يكشف جوابه أو يكرر فكرة سابقة.',
  'افحص انتماءه للفئة، سلامة العربية، قصر الصياغة ووضوحها عند سماعها مرة، ملاءمة العمر وتكافؤ الفرق. ارفض البدائل السخيفة أو وجود جوابين صحيحين.',
  'easy تذكر مباشر، medium علاقة أو تطبيق، hard قرينتان وخطوتان مدعومتان بالدليل. طول السؤال وغرابة الاسم لا يرفعان الصعوبة. علل الرفض باقتراح محدد.',
  'JSON {"checks":[{"id":"","pass":true,"reason":""}]}',
].join(' ');

export function polish(input: unknown) {
  const s = clean(input, 260)
    .replace(/\s+/g, ' ')
    .replace(/[؟?!.،\s]+$/u, '');
  if (
    !s ||
    !/\p{Script=Arabic}/u.test(s) ||
    /[؟?]|_{2,}|\.{3}|…|حسب النص|وفق[اً]* للنص|أعلاه|رقم الصفحة|السؤال التالي|ضع هنا/u.test(s)
  )
    return '';
  return s + '؟';
}

// Rank only after validating the source. A concise question with a fresh opening wins ties.
export function rank(q: QuizQuestion, previous: QuizQuestion[]) {
  const stem = (s: string) => norm(s).split(' ').slice(0, 2).join(' ');
  const repeated = previous.filter((x) => stem(x.prompt) === stem(q.prompt)).length;
  const length = norm(q.prompt).split(' ').length;
  const clear = length >= 4 && length <= (q.difficulty === 'hard' ? 32 : 21);
  const explained = norm(q.explanation || '').split(' ').length >= 6;
  return (clear ? 3 : 0) + (explained ? 1 : 0) - repeated * 2;
}
