import React from 'react';
import type { SubtitleEvent } from '../../core/EventBus';

interface CinemaSubtitlesProps {
  subtitle: SubtitleEvent | null;
}

const LANDMARK_KEYWORDS = ['问鼎堂', '宜海', '银杏林', '红柳广场', '舒卷楼', '田径场', '裕香楼', '西门'];

function highlightText(text: string): React.ReactNode {
  const regex = new RegExp(`(${LANDMARK_KEYWORDS.join('|')})`, 'g');
  const parts = text.split(regex);
  return parts.map((part, i) =>
    LANDMARK_KEYWORDS.includes(part) ? (
      <span key={i} className="text-amber-300 font-semibold">
        {part}
      </span>
    ) : (
      <React.Fragment key={i}>{part}</React.Fragment>
    )
  );
}

/**
 * GTA-Style Zero-Interrupt Cinema Subtitles:
 * Rolls cleanly at bottom-center with crisp dark outline shadow; never pauses the 3D world or blocks view.
 */
export const CinemaSubtitles: React.FC<CinemaSubtitlesProps> = ({ subtitle }) => {
  if (!subtitle) return null;

  return (
    <div className="fixed bottom-[54px] left-1/2 -translate-x-1/2 z-30 pointer-events-none max-w-[500px] px-2 text-center">
      <div
        className="inline-block bg-black/75 border border-white/15 rounded-xl px-3.5 py-1.5 shadow-2xl"
        style={{ textShadow: '0 1.5px 3px rgba(0,0,0,0.95)' }}
      >
        <span
          className="font-bold text-[12.5px] mr-1"
          style={{ color: subtitle.speakerColor || '#FBBF24' }}
        >
          {subtitle.speaker}：
        </span>
        <span className="text-[12.5px] text-white font-medium leading-snug">
          {highlightText(subtitle.text)}
        </span>
      </div>
    </div>
  );
};
