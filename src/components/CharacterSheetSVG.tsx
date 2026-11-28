import React from 'react';
import type { CharacterIdentityProfile, VisemeFrame } from '../studio/types.ts';

interface CharacterSheetSVGProps {
  character: CharacterIdentityProfile;
  view: 'front' | 'side' | 'back';
  expression?: 'neutral' | 'angry' | 'sad' | 'happy' | 'fear';
  viseme?: VisemeFrame['viseme'];
  size?: number;
}

export const CharacterSheetSVG: React.FC<CharacterSheetSVGProps> = ({
  character,
  view,
  expression = 'neutral',
  viseme = 'REST',
  size = 200,
}) => {
  const { primary, secondary, hair, eyes, skin, accent } = character.referenceSheet.palette;

  const mouthPath = () => {
    switch (viseme) {
      case 'A':
        return 'M 92 78 Q 100 88 108 78 Q 100 74 92 78 Z';
      case 'O':
        return 'M 95 76 A 5 6 0 1 0 105 76 A 5 6 0 1 0 95 76 Z';
      case 'E':
        return 'M 90 77 Q 100 83 110 77 Q 100 75 90 77 Z';
      case 'I':
        return 'M 91 77 L 109 77 L 107 80 L 93 80 Z';
      case 'U':
        return 'M 96 77 A 4 4 0 1 0 104 77 A 4 4 0 1 0 96 77 Z';
      case 'M':
        return 'M 93 78 L 107 78';
      default:
        if (expression === 'happy') return 'M 92 76 Q 100 83 108 76';
        if (expression === 'sad' || expression === 'fear') return 'M 93 81 Q 100 76 107 81';
        return 'M 94 78 L 106 78';
    }
  };

  const browTilt =
    expression === 'angry'
      ? { left: 'M 83 56 L 94 60', right: 'M 106 60 L 117 56' }
      : expression === 'sad' || expression === 'fear'
        ? { left: 'M 83 60 L 94 56', right: 'M 106 56 L 117 60' }
        : { left: 'M 83 57 L 94 57', right: 'M 106 57 L 117 57' };

  return (
    <svg
      width={size}
      height={size * 1.25}
      viewBox="0 0 200 250"
      className="select-none rounded-lg border border-slate-800/80 bg-[#070B14]"
      aria-label={`Character Reference ${character.name} - ${view}`}
    >
      <defs>
        <linearGradient id={`bg-${character.id}-${view}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0D1526" />
          <stop offset="100%" stopColor="#05070D" />
        </linearGradient>
      </defs>
      <rect width="200" height="250" fill={`url(#bg-${character.id}-${view})`} />
      {/* Reference calibration grid lines */}
      <line x1="0" y1="45" x2="200" y2="45" stroke="#1E293B" strokeDasharray="3 3" strokeWidth="0.8" />
      <line x1="0" y1="95" x2="200" y2="95" stroke="#1E293B" strokeDasharray="3 3" strokeWidth="0.8" />
      <line x1="0" y1="165" x2="200" y2="165" stroke="#1E293B" strokeDasharray="3 3" strokeWidth="0.8" />
      <line x1="100" y1="10" x2="100" y2="240" stroke="#1E293B" strokeDasharray="3 3" strokeWidth="0.8" />

      {/* Legs */}
      {view === 'side' ? (
        <path d="M 92 165 L 88 228 L 104 228 L 106 165 Z" fill={secondary} stroke="#020617" strokeWidth="1.5" />
      ) : (
        <>
          <path d="M 80 165 L 76 228 L 94 228 L 96 165 Z" fill={secondary} stroke="#020617" strokeWidth="1.5" />
          <path d="M 104 165 L 106 228 L 124 228 L 120 165 Z" fill={secondary} stroke="#020617" strokeWidth="1.5" />
        </>
      )}

      {/* Torso / Coat */}
      {view === 'side' ? (
        <path
          d="M 85 95 L 114 95 L 118 168 L 80 168 Z"
          fill={primary}
          stroke={accent}
          strokeWidth="1.5"
        />
      ) : (
        <path
          d="M 70 96 L 130 96 L 124 168 L 76 168 Z"
          fill={primary}
          stroke={accent}
          strokeWidth="1.5"
        />
      )}

      {/* Gold Emblem / Belt */}
      <rect x={view === 'side' ? 82 : 76} y="142" width={view === 'side' ? 34 : 48} height="6" fill={accent} />
      {view === 'back' && (
        <circle cx="100" cy="120" r="10" fill="none" stroke={accent} strokeWidth="2" />
      )}
      {view === 'front' && (
        <path d="M 88 96 L 100 116 L 112 96" fill="none" stroke={accent} strokeWidth="2" />
      )}

      {/* Arms */}
      {view !== 'side' ? (
        <>
          <path d="M 70 98 L 56 154 L 66 156 L 76 112 Z" fill={secondary} stroke="#020617" strokeWidth="1.2" />
          <path d="M 130 98 L 144 154 L 134 156 L 124 112 Z" fill={secondary} stroke="#020617" strokeWidth="1.2" />
        </>
      ) : (
        <path d="M 94 102 L 104 156 L 112 154 L 104 100 Z" fill={secondary} stroke={accent} strokeWidth="1.2" />
      )}

      {/* Neck */}
      <rect x="93" y="84" width="14" height="14" fill={skin} />

      {/* Head */}
      {view === 'side' ? (
        <path
          d="M 82 42 Q 112 36 118 58 L 122 68 L 116 74 L 114 86 Q 92 90 82 78 Z"
          fill={skin}
          stroke="#0F172A"
          strokeWidth="1.4"
        />
      ) : (
        <path
          d="M 78 52 Q 78 34 100 34 Q 122 34 122 52 L 120 74 Q 100 92 80 74 Z"
          fill={skin}
          stroke="#0F172A"
          strokeWidth="1.4"
        />
      )}

      {/* Hair */}
      {view === 'back' ? (
        <path
          d="M 74 52 Q 74 26 100 26 Q 126 26 126 52 L 124 88 Q 100 94 76 88 Z"
          fill={hair}
        />
      ) : view === 'side' ? (
        <path
          d="M 78 54 Q 76 26 106 28 Q 124 32 120 50 Q 102 44 92 64 L 80 76 Z"
          fill={hair}
        />
      ) : (
        <path
          d="M 75 56 Q 75 26 100 26 Q 125 26 125 56 L 120 46 L 110 54 L 100 42 L 90 54 L 80 46 Z"
          fill={hair}
        />
      )}

      {/* Facial Features (Front & Side) */}
      {view === 'front' && (
        <>
          <path d={browTilt.left} stroke={hair} strokeWidth="2.2" strokeLinecap="round" />
          <path d={browTilt.right} stroke={hair} strokeWidth="2.2" strokeLinecap="round" />
          {/* Anime Eyes */}
          <ellipse cx="89" cy="64" rx="5.5" ry={expression === 'happy' ? 3 : 6.2} fill="#FFFFFF" />
          <ellipse cx="111" cy="64" rx="5.5" ry={expression === 'happy' ? 3 : 6.2} fill="#FFFFFF" />
          <circle cx="89" cy="64" r="3.4" fill={eyes} />
          <circle cx="111" cy="64" r="3.4" fill={eyes} />
          <circle cx="90.5" cy="62.5" r="1.3" fill="#FFFFFF" />
          <circle cx="112.5" cy="62.5" r="1.3" fill="#FFFFFF" />
          {/* Nose & Mouth */}
          <path d="M 100 68 L 99 72" stroke="#9A725A" strokeWidth="1.2" />
          <path
            d={mouthPath()}
            fill={viseme === 'A' || viseme === 'O' || viseme === 'E' ? '#7F1D1D' : 'none'}
            stroke="#5C3A2E"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
        </>
      )}

      {view === 'side' && (
        <>
          <ellipse cx="109" cy="62" rx="3.2" ry="5.5" fill="#FFFFFF" />
          <circle cx="110" cy="62" r="2.5" fill={eyes} />
          <path d="M 115 76 L 111 76" stroke="#5C3A2E" strokeWidth="1.8" strokeLinecap="round" />
        </>
      )}

      {/* Label */}
      <text
        x="100"
        y="242"
        textAnchor="middle"
        fill="#94A3B8"
        fontSize="10"
        fontFamily="JetBrains Mono, monospace"
      >
        {view.toUpperCase()} · {character.japaneseName}
      </text>
    </svg>
  );
};
