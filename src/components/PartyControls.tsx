import { useState, type ReactNode } from 'react';
import { PartyScene } from './PartyScene';
import { SlidersHorizontal, ArrowLeft, ArrowRight, BookOpen, Check, Users, X } from 'lucide-react';
import { PlatformGameMascot } from './PlatformGameMascot';
import './party.css';

interface HeaderProps {
  game: 'drawing' | 'words';
  compact: boolean;
  rules: boolean;
  onRules: () => void;
  onBack: () => void;
}

export function PartyHeader({game, compact, rules, onRules, onBack}: HeaderProps) {
  const drawing = game === 'drawing';
  return <>
    <PartyScene drawing={drawing}/>
    <header className="party-header" data-compact={compact}>
    <div className="party-brand">
      <div className="party-art" aria-hidden="true">
        <PlatformGameMascot game={game}/>
      </div>
      <div>
        <h1 className={drawing && !compact ? 'sr-only' : undefined}>{drawing ? 'خط ' : 'هات '}<em>{drawing ? 'مشبوه' : 'كلمة'}</em></h1>
        {!compact && <p>{drawing ? 'كل واحد يرسم خط… مين فيكم ما بعرف الكلمة؟' : 'حرف واحد، خانات كثيرة… مين بخلّص أول؟'}</p>}
      </div>
    </div>
    <div className="party-nav">
      <button type="button" onClick={onRules} aria-expanded={rules} aria-label="كيف تلعب؟">
        {rules ? <X size={18}/> : <BookOpen size={18}/>}<span>كيف تلعب؟</span>
      </button>
      <button type="button" aria-label="العودة" onClick={onBack}><ArrowRight size={20}/></button>
    </div>
  </header></>;
}

interface SetupProps {
  joining: boolean;
  title: string;
  children: [ReactNode, ReactNode, ReactNode];
}

export function PartySetup({joining, title, children}:SetupProps) {
  const [settings, setSettings] = useState(false);
  const [players, options, launch] = children;
  const showSettings = settings && !joining;
  return <div className="party-setup">
    <div className="setup-pages">
      <div className="setup-nav">
        <button aria-pressed={!showSettings} onClick={()=>setSettings(false)}><Users size={18}/>{title}</button>
        {!joining && <button aria-pressed={showSettings} onClick={()=>setSettings(true)}><SlidersHorizontal size={17}/>إعدادات الجولة</button>}
      </div>
      {showSettings ? options : players}
      {showSettings
        ? <div className="party-launch"><span>التعديلات محفوظة لهذه اللعبة</span>
            <button onClick={()=>setSettings(false)}>تم<Check size={18}/></button>
          </div>
        : launch}
    </div>
  </div>;
}

export function Option({selected,label,onClick,mark=false}:{
  selected:boolean;label:string;onClick:()=>void;mark?:boolean;
}){
  return <button type="button" aria-pressed={selected} className="party-option" onClick={onClick}>
    {mark && <span aria-hidden="true">{selected && <Check size={12} strokeWidth={3}/>}</span>}
    {label}
  </button>;
}

export function Launch({label,summary,disabled,onClick}: {
  label:string;summary:string;disabled:boolean;onClick:()=>void;
}){
  return <div className="party-launch">
    <span><Users size={16}/>{summary}</span>
    <button type="button" disabled={disabled} onClick={onClick}>{label}<ArrowLeft size={19}/></button>
  </div>;
}
