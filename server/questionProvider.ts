import { AsyncLocalStorage } from 'node:async_hooks';
import { localBoardModel, localBoardRequest } from './localBoard';
import { groqConfigured, groqLesson } from './groq';
import { nvidiaConfigured, nvidiaLesson } from './nvidia';

type BoardProvider = { nvidiaUnavailable?: boolean; reason?: string; switched: boolean; local: boolean; notify: (message: string) => void };
const session = new AsyncLocalStorage<BoardProvider>();

// Keep fallback state isolated to one HTTP request. Chat has its own provider.
export function activeLessonEngine() {
  const state = session.getStore();
  if (state?.switched) return state.local ? 'ollama' : 'nvidia';
  return groqConfigured() ? 'groq' : 'ollama';
}

export function withLessonFallback<T>(allow:boolean, task:()=>T):T {
  return allow && nvidiaConfigured() && groqConfigured()
    ? session.run({ switched:false, local:false, notify:()=>{} }, task) : task();
}

export function withQuestionFallback<T>(allow: boolean, notify: BoardProvider['notify'], task: () => T): T {
  const local = Boolean(localBoardModel());
  return local || (allow && nvidiaConfigured())
    ? session.run({ switched: local && !groqConfigured(), local, notify }, task) : task();
}

export async function requestLessonJson(params: Parameters<typeof groqLesson>[0]): Promise<string> {
  const board = session.getStore();
  if (!board || board.nvidiaUnavailable) return groqLesson(params);
  if (!board.switched) {
    try {
      return await groqLesson({...params, fastFallback:true});
    } catch (error) {
      if (!(error instanceof Error) || !/^Groq:.*(?:\(429\)|HTTP (?:413|502|503|504)|تعذر الاتصال|رد فارغ أو غير مكتمل|صيغة JSON غير صالحة)/.test(error.message)) throw error;
      board.reason = error.message;
      board.switched = true;
      board.notify(board.reason + ' نتابع توليد الأسئلة والتحقق منها عبر ' + (board.local ? 'Ollama' : 'NVIDIA') + '.');
    }
  }
  if (board.local) {
    try { return await localBoardRequest(params); }
    catch (error) {
      const detail = error instanceof Error && error.message.startsWith('Ollama:') ? error.message : 'تعذر الاتصال بنموذج Ollama المحلي.';
      throw new Error([board.reason, detail].filter(Boolean).join(' '));
    }
  }
  try {
    return await nvidiaLesson(params);
  } catch (error) {
    const detail = error instanceof Error && error.message.startsWith('NVIDIA:') ? error.message : 'تعذر إكمال طلب NVIDIA.';
    if (/HTTP (429|502|503|504)|انتهت مهلة|تعذر الوصول|رد غير مكتمل/.test(detail) && groqConfigured()) {
      board.nvidiaUnavailable = true;
      board.switched = false;
      board.notify('تعذّر استخدام NVIDIA. نتابع عبر Groq بعد انتهاء مهلة الطلبات.');
      try { return await groqLesson(params); }
      catch (retry) {
        throw new Error(detail + ' ' + (retry instanceof Error ? retry.message : 'تعذّر الاتصال بـ Groq.'));
      }
    }
    throw new Error(board.reason + ' ' + detail);
  }
}
