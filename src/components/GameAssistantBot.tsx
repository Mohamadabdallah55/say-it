import './yazan.css';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, Loader2, RotateCcw, Scale, Send, X, XCircle } from 'lucide-react';
import type { JudgeVerdict } from '../game/answerJudge';
import { soundFX } from '../utils/sound';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  provider?: 'nvidia' | 'nashmi_gemini' | 'local_guide' | 'unavailable';
}

interface AssistantTeamSummary {
  id: string;
  name: string;
  color?: string;
}

interface GameAssistantBotProps {
  roomCode?: string;
  role?: 'host' | 'projector';
  token?: string;
  phase?: string;
  activeQuestionPrompt?: string;
  teams?: AssistantTeamSummary[];
  currentTurnTeamId?: string;
  compact?: boolean;
  triggerVariant?: 'pill' | 'icon';
}

function Yazan({className=''}:{className?:string}) {
  return <img src="/brand/yazan.png" width={64} height={64} alt="" className={className} />;
}

const suggestions=[
  ['حساب النقاط','كيف تعمل اللوحة وحساب النقاط في يمكن هاي؟'],
  ['شرح البطاقات','شو وظائف البطاقات الخاصة مثل الحفرة وإجابتان ونقاط مضاعفة؟'],
  ['التمثيل الصامت','كيف يشتغل تحدي التمثيل الصامت ووضع الفئات؟'],
];

const DEFAULT_TEAMS: AssistantTeamSummary[] = [
  { id: 'team_1', name: 'الفريق الأول', color: '#E11D48' },
  { id: 'team_2', name: 'الفريق الثاني', color: '#279ED6' },
];

const INITIAL_GREETING: ChatMessage = {
  id: 'welcome',
  role: 'assistant',
  text: 'أهلًا، أنا يزن! اسألني عن قوانين اللعب والبطاقات. وإذا اختلفتوا على إجابة، افتحوا التحكيم وبنراجعها سوا.',
};

export const GameAssistantBot = memo(function GameAssistantBot({
  roomCode,
  role,
  token,
  phase,
  activeQuestionPrompt,
  teams,
  currentTurnTeamId,
  compact = false,
  triggerVariant = 'pill',
}: GameAssistantBotProps) {
  const [open, setOpen] = useState(false);
  const [viewMode, setViewMode] = useState<'chat' | 'judge'>('chat');
  const [messages, setMessages] = useState<ChatMessage[]>([INITIAL_GREETING]);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [teamAnswerDrafts, setTeamAnswerDrafts] = useState<Record<string, string>>({});
  const [customQuestionPrompt, setCustomQuestionPrompt] = useState('');
  const [customExpectedAnswer, setCustomExpectedAnswer] = useState('');
  const [judging, setJudging] = useState(false);
  const [judgeError, setJudgeError] = useState<string | null>(null);
  const [judgeVerdict, setJudgeVerdict] = useState<JudgeVerdict | null>(null);
  const [judgeProvider, setJudgeProvider] = useState<'nvidia' | 'nashmi_gemini' | 'local_judge' | null>(null);

  const chatPending = useRef(false);
  const judgePending = useRef(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);

  const orderedTeams = useMemo(() => {
    const base = teams && teams.length >= 2 ? teams : DEFAULT_TEAMS;
    const turnId = currentTurnTeamId && base.some((t) => t.id === currentTurnTeamId)
      ? currentTurnTeamId
      : base[0].id;
    const turnTeam = base.find((t) => t.id === turnId) || base[0];
    const others = base.filter((t) => t.id !== turnTeam.id);
    return [
      { ...turnTeam, isTurnOwner: true },
      ...others.map((t) => ({ ...t, isTurnOwner: false })),
    ];
  }, [teams, currentTurnTeamId]);

  const turnOwnerTeam = orderedTeams[0];
  const turnOwnerAnswer = (teamAnswerDrafts[turnOwnerTeam.id] || '').trim();
  const hasActiveRoomRound = Boolean(roomCode && activeQuestionPrompt);

  useEffect(() => {
    if (open && viewMode === 'chat' && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [open, viewMode, messages, sending, error]);

  useEffect(() => {
    setJudgeVerdict(null);
    setJudgeError(null);
  }, [activeQuestionPrompt, currentTurnTeamId]);

  useEffect(() => {
    if (!open) return;
    const dialog=dialogRef.current!;
    dialog.showModal();
    const overflow=document.body.style.overflow;
    document.body.style.overflow='hidden';
    return ()=>{dialog.close();document.body.style.overflow=overflow;};
  }, [open]);

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? input).trim();
    if (!text || chatPending.current) return;
    chatPending.current = true;

    setError(null);
    const userMsg: ChatMessage = {
      id: `u_${Date.now()}`,
      role: 'user',
      text,
    };
    setMessages((prev) => [...prev, userMsg]);
    if (!textOverride) setInput('');
    setSending(true);

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          history: messages
            .filter((m) => m.id !== 'welcome')
            .slice(-8)
            .map((m) => ({ role: m.role, text: m.text })),
          roomContext: roomCode
            ? {
                roomCode,
                role,
                token,
                phase,
                activeQuestionPrompt,
              }
            : undefined,
        }),
      });
      const data = (await res.json()) as { reply?: string; error?: string; provider?: ChatMessage['provider'] };
      if (!res.ok || !data.reply) {
        throw new Error(data.error || 'تعذر الحصول على رد المساعد الذكي.');
      }
      setMessages((prev) => [
        ...prev,
        { id: `a_${Date.now()}`, role: 'assistant', text: data.reply!, provider: data.provider },
      ]);
      soundFX.playClick();
    } catch (err) {
      if (!textOverride) setInput(draft=>draft || text);
      setError(err instanceof Error ? err.message : 'تعذر التواصل مع المساعد.');
    } finally {
      chatPending.current = false;
      setSending(false);
    }
  };

  const submitJudgeAnswers = async () => {
    if (!turnOwnerAnswer || judgePending.current) return;
    judgePending.current = true;
    setJudgeError(null);
    setJudging(true);
    try {
      const res = await fetch('/api/assistant/judge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          teamAnswers: orderedTeams.map((t) => ({
            teamId: t.id,
            teamName: t.name,
            isTurnOwner: t.isTurnOwner,
            answer: (teamAnswerDrafts[t.id] || '').trim(),
          })),
          roomContext: roomCode
            ? {
                roomCode,
                role,
                token,
                phase,
                activeQuestionPrompt,
              }
            : undefined,
          customQuestionPrompt: !hasActiveRoomRound ? customQuestionPrompt.trim() || undefined : undefined,
          customExpectedAnswer: !hasActiveRoomRound ? customExpectedAnswer.trim() || undefined : undefined,
        }),
      });
      const data = (await res.json()) as { verdict?: JudgeVerdict; error?: string; provider?: 'nvidia' | 'nashmi_gemini' | 'local_judge' };
      if (!res.ok || !data.verdict) {
        throw new Error(data.error || 'تعذر تحكيم الإجابة حاليًا.');
      }
      setJudgeVerdict(data.verdict);
      setJudgeProvider(data.provider ?? null);
      soundFX.playClick();
    } catch (err) {
      setJudgeError(err instanceof Error ? err.message : 'تعذر تحكيم الإجابة.');
    } finally {
      judgePending.current = false;
      setJudging(false);
    }
  };

  const resetJudgeRound = () => {
    setTeamAnswerDrafts({});
    setJudgeVerdict(null);
    setJudgeError(null);
  };

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          soundFX.playClick();
          setOpen(true);
        }}
        title="يزن — مساعد وحكم يمكن هاي"
        aria-label="فتح يزن المساعد والحكم الذكي"
        className={
          triggerVariant === 'icon'
            ? 'game-btn-3d bg-[#FFE047] text-[#1F112E] w-11 h-11 min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center shrink-0 cursor-pointer'
            : `game-btn-3d bg-[#FFD95A] text-[#291B40] rounded-xl font-display font-black flex items-center gap-2 cursor-pointer shrink-0 ${
                compact ? 'px-2.5 py-2 text-xs min-h-[44px]' : 'px-3.5 py-2 text-sm min-h-[44px]'
              }`
        }
      >
        <Yazan className={triggerVariant === 'icon' ? 'w-8 h-8' : 'w-7 h-7'} />
        {triggerVariant !== 'icon' && <span>يزن الحكم</span>}
      </button>

      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <dialog
            ref={dialogRef} dir="rtl" className="yazan-dialog" data-testid="nabeeh-modal"
            aria-labelledby="nabeeh-modal-title" onCancel={()=>setOpen(false)}
            onClick={e=>{if(e.target===e.currentTarget)setOpen(false)}}
          >
            <div className="yazan-shell">
              <header className="yazan-head">
                <Yazan className="yazan-portrait"/>
                <div><h2 id="nabeeh-modal-title">يزن</h2><p>مساعدك وحَكَم المباراة</p></div>
                {viewMode==='chat' && messages.length>1 &&
                  <button type="button" aria-label="محادثة جديدة" title="محادثة جديدة" disabled={sending}
                    onClick={()=>{setMessages([INITIAL_GREETING]);setInput('');setError(null);inputRef.current?.focus()}}>
                    <RotateCcw size={18}/>
                  </button>}
                <button type="button" onClick={()=>setOpen(false)} aria-label="إغلاق المساعد"><X size={21}/></button>
              </header>
              <div className="yazan-tabs">
                <button type="button" data-testid="back-to-chat-btn" aria-pressed={viewMode==='chat'}
                  onClick={()=>setViewMode('chat')}>المحادثة</button>
                <button type="button" data-testid="open-judge-mode-btn" aria-pressed={viewMode==='judge'}
                  onClick={()=>{soundFX.playClick();setViewMode('judge')}}><Scale size={18}/> حكّم الإجابة</button>
              </div>
              {viewMode === 'judge' && judgeVerdict && judgeProvider &&
                <div className="yazan-origin" role="status">{judgeProvider==='local_judge'?'تحكيم محلي':'تحكيم يزن'}</div>}
              {viewMode === 'chat' ? (
                <>
                  <div ref={scrollRef} className="yazan-thread" role="log" aria-live="polite" aria-label="محادثتك مع يزن">
                    {messages.map(msg=><div key={msg.id} className="yazan-message" data-from={msg.role}>
                      {msg.role==='assistant' && <Yazan/>}
                      <div><p dir="auto">{msg.text}</p>
                        {msg.provider==='unavailable' && <small>الردّ المباشر غير متاح</small>}
                      </div>
                    </div>)}
                    {sending && <div role="status" className="yazan-typing"><i/><i/><i/> يزن بكتب…</div>}
                    {error && <p className="yazan-error" role="alert">{error}</p>}
                  </div>
                  <div className="yazan-prompts" aria-label="أسئلة سريعة">
                    {suggestions.map(([label,text])=><button key={label} type="button" disabled={sending}
                      onClick={()=>void sendMessage(text)}>{label}</button>)}
                  </div>
                  <form className="yazan-compose" onSubmit={e=>{e.preventDefault();void sendMessage()}}>
                    <textarea ref={inputRef} rows={1} maxLength={3000} value={input} aria-label="رسالتك ليزن"
                      onChange={e=>setInput(e.target.value)} placeholder="اكتب سؤالك ليزن…"
                      onKeyDown={e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){e.preventDefault();void sendMessage()}}}/>
                    <button type="submit" disabled={!input.trim() || sending} aria-label="إرسال للمساعد">
                      <Send size={19}/>
                    </button>
                  </form>
                </>
              ) : (
                <div
                  data-testid="judge-mode-panel"
                  className="flex-1 overflow-y-auto px-6 pb-6 pt-2 space-y-4 bg-[#FFF8EA]"
                >
                  <p className="text-xs sm:text-sm font-bold text-[#63349B] leading-relaxed text-center sm:text-right">
                    اكتب إجابة الفريق صاحب الدور (إجبارية)، وأضف إجابات الفرق الأخرى إذا حاولوا السرقة.
                    الفوز يتطلب اكتمالًا فوق 80%، وصاحب الدور له الأولوية إذا تجاوزت إجابته هذا الحد.
                  </p>

                  {!hasActiveRoomRound && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-2xl border-2 border-[#1F112E]/15 bg-white/80 p-3">
                      <div className="space-y-1">
                        <label
                          htmlFor="judge-custom-question"
                          className="block text-[11px] font-display font-black text-[#1F112E]/75"
                        >
                          السؤال (خارج جولة نشطة)
                        </label>
                        <input
                          id="judge-custom-question"
                          type="text"
                          value={customQuestionPrompt}
                          onChange={(e) => setCustomQuestionPrompt(e.target.value)}
                          placeholder="مثال: ما عاصمة الأردن؟"
                          className="w-full rounded-full border-2 border-[#1F112E]/20 focus:border-[#63349B] bg-white px-3.5 py-2 text-xs font-bold text-[#1F112E] outline-none"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="judge-custom-answer"
                          className="block text-[11px] font-display font-black text-[#1F112E]/75"
                        >
                          الإجابة المرجعية للتحكيم
                        </label>
                        <input
                          id="judge-custom-answer"
                          type="text"
                          value={customExpectedAnswer}
                          onChange={(e) => setCustomExpectedAnswer(e.target.value)}
                          placeholder="مثال: عمّان"
                          className="w-full rounded-full border-2 border-[#1F112E]/20 focus:border-[#63349B] bg-white px-3.5 py-2 text-xs font-bold text-[#1F112E] outline-none"
                        />
                      </div>
                    </div>
                  )}

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void submitJudgeAnswers();
                    }}
                    className="space-y-4"
                  >
                    {orderedTeams.map((team) => {
                      const inputId = `judge-team-input-${team.id}`;
                      return (
                        <div key={team.id} className="space-y-1.5">
                          <label
                            htmlFor={inputId}
                            className="block font-display font-black text-xs sm:text-sm text-[#63349B]"
                          >
                            {team.isTurnOwner
                              ? `إجابة ${team.name} (صاحب الدور)`
                              : `إجابة ${team.name} (اختياري)`}
                          </label>
                          <input
                            id={inputId}
                            data-testid={inputId}
                            type="text"
                            value={teamAnswerDrafts[team.id] || ''}
                            onChange={(e) =>
                              setTeamAnswerDrafts((prev) => ({
                                ...prev,
                                [team.id]: e.target.value,
                              }))
                            }
                            placeholder={
                              team.isTurnOwner
                                ? 'الإجابة كما قالها الفريق...'
                                : 'اتركه فارغًا إذا لم يجب'
                            }
                            className="w-full rounded-full border-2 border-[#1F112E]/20 focus:border-[#63349B] bg-white px-4 py-3 text-sm font-bold text-[#1F112E] outline-none placeholder:text-[#1F112E]/35 transition"
                          />
                        </div>
                      );
                    })}

                    {judgeError && (
                      <div
                        role="alert"
                        className="rounded-2xl border-2 border-[#F05B63] bg-[#FFE5E7] px-4 py-2.5 text-xs sm:text-sm font-bold text-[#991B1B]"
                      >
                        {judgeError}
                      </div>
                    )}

                    <button
                      type="submit"
                      data-testid="judge-submit-btn"
                      disabled={!turnOwnerAnswer || judging}
                      className={`w-full rounded-full py-3.5 px-6 font-display font-black text-base flex items-center justify-center gap-2 transition ${
                        !turnOwnerAnswer || judging
                          ? 'bg-[#CBBBD8] text-white cursor-not-allowed'
                          : 'bg-[#63349B] hover:bg-[#522883] text-white border-2 border-[#1F112E] shadow-[0_4px_0_#1F112E] cursor-pointer active:translate-y-0.5'
                      }`}
                    >
                      {judging ? (
                        <>
                          <Loader2 className="w-5 h-5 animate-spin" />
                          <span>جارٍ التحكيم...</span>
                        </>
                      ) : (
                        <span>احكم الآن</span>
                      )}
                    </button>
                  </form>

                  {judgeVerdict && (
                    <div
                      data-testid="judge-verdict-card"
                      className="rounded-2xl border-2 border-[#1F112E] bg-white p-4 space-y-3 shadow-[0_4px_0_#1F112E]"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border-2 border-[#1F112E] px-3 py-1 font-display font-black text-xs sm:text-sm ${
                            judgeVerdict.winnerTeamId
                              ? 'bg-[#E6F9F0] text-[#065F46]'
                              : 'bg-[#FFE5E7] text-[#991B1B]'
                          }`}
                        >
                          {judgeVerdict.winnerTeamId ? (
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                          ) : (
                            <XCircle className="w-4 h-4 shrink-0" />
                          )}
                          <span>
                            {judgeVerdict.winnerTeamName
                              ? `الفائز بالتحكيم: ${judgeVerdict.winnerTeamName}`
                              : 'لا يوجد فائز (أقل من 80%)'}
                          </span>
                        </span>

                        <button
                          type="button"
                          onClick={resetJudgeRound}
                          className="inline-flex items-center gap-1 text-xs font-black text-[#63349B] hover:underline cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>تصفير الإجابات</span>
                        </button>
                      </div>

                      <p className="text-xs sm:text-sm font-bold text-[#1F112E] leading-relaxed">
                        {judgeVerdict.summary}
                      </p>

                      <div className="space-y-2">
                        {judgeVerdict.teamResults.map((res) => (
                          <div
                            key={res.teamId}
                            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
                              judgeVerdict.winnerTeamId === res.teamId
                                ? 'border-[#00A86B] bg-[#F0FDF4]'
                                : 'border-[#1F112E]/15 bg-[#FFFDF7]'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 font-display font-black text-[#1F112E]">
                              <span>
                                {res.teamName}
                                {res.isTurnOwner ? ' (صاحب الدور)' : ''}
                              </span>
                              <span
                                dir="ltr"
                                className={`tabular-nums px-2 py-0.5 rounded-full text-[11px] ${
                                  res.passed
                                    ? 'bg-[#DCFCE7] text-[#065F46]'
                                    : 'bg-[#F3F4F6] text-[#4B5563]'
                                }`}
                              >
                                {res.completeness}%
                              </span>
                            </div>
                            <p className="mt-1 font-medium text-[#1F112E]/75">{res.reason}</p>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
});
