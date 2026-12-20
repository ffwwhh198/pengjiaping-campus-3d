import React, { useState } from 'react';
import { Award, CheckCircle2, X } from 'lucide-react';
import { LUT_TRIVIA_QUESTIONS } from '../../npc/NpcProfiles';

interface TriviaWidgetProps {
  open: boolean;
  onComplete: (score: number) => void;
  onClose: () => void;
}

/**
 * Compact Non-Blocking Pop-In for Zhao Ming's 3-Question LUT Campus Trivia Challenge.
 */
export const LutTriviaWidget: React.FC<TriviaWidgetProps> = ({ open, onComplete, onClose }) => {
  const [step, setStep] = useState(0);
  const [score, setScore] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);

  if (!open) return null;
  const q = LUT_TRIVIA_QUESTIONS[step];

  const handlePick = (idx: number) => {
    if (picked !== null) return;
    setPicked(idx);
    const nextScore = idx === q.answerIdx ? score + 1 : score;
    setScore(nextScore);

    setTimeout(() => {
      if (step + 1 < LUT_TRIVIA_QUESTIONS.length) {
        setStep(step + 1);
        setPicked(null);
      } else {
        onComplete(nextScore);
        setStep(0);
        setScore(0);
        setPicked(null);
      }
    }, 950);
  };

  return (
    <div className="fixed top-20 left-1/2 -translate-x-1/2 z-40 w-[410px] pointer-events-auto select-none">
      <div className="bg-slate-950/92 backdrop-blur-xl border border-amber-400/45 rounded-2xl p-4 shadow-2xl">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
            <Award className="w-4 h-4" />
            赵明的《兰理工趣味问答》 ({step + 1}/{LUT_TRIVIA_QUESTIONS.length})
          </div>
          <button type="button" onClick={onClose} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="text-sm font-semibold text-white mb-3 leading-snug">{q.q}</div>

        <div className="flex flex-col gap-1.5">
          {q.options.map((opt, idx) => {
            const isCorrect = idx === q.answerIdx;
            let cls = 'bg-white/6 hover:bg-white/14 border-white/12 text-slate-100';
            if (picked !== null) {
              if (isCorrect) cls = 'bg-emerald-500/30 border-emerald-400 text-emerald-100';
              else if (idx === picked) cls = 'bg-rose-500/30 border-rose-400 text-rose-100';
            }
            return (
              <button
                key={idx}
                type="button"
                onClick={() => handlePick(idx)}
                className={`px-3 py-2 rounded-xl border text-left text-xs font-medium flex items-center justify-between transition ${cls}`}
              >
                <span>{opt}</span>
                {picked !== null && isCorrect && <CheckCircle2 className="w-4 h-4 text-emerald-300" />}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
