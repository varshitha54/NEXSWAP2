import { useState } from 'react';

interface BookCoverProps {
  src?: string;
  title: string;
  author: string;
  className?: string;
}

const COVER_PALETTES = [
  { bg: 'bg-[#1B4332]', ink: 'text-[#F5F2EA]', muted: 'text-[#C8D8CE]', rule: 'border-[#3A6351]' },
  { bg: 'bg-[#2C3E50]', ink: 'text-[#F5F2EA]', muted: 'text-[#BCC9D4]', rule: 'border-[#4B6175]' },
  { bg: 'bg-[#3D352E]', ink: 'text-[#F6F1E9]', muted: 'text-[#CFC3B7]', rule: 'border-[#5F544A]' },
  { bg: 'bg-[#464F49]', ink: 'text-[#F5F3EE]', muted: 'text-[#C5CFC8]', rule: 'border-[#657069]' },
  { bg: 'bg-[#232320]', ink: 'text-[#F6F4EF]', muted: 'text-[#BFBBB2]', rule: 'border-[#45443F]' },
];

export function BookCover({ src, title, author, className = '' }: BookCoverProps) {
  const [failed, setFailed] = useState(false);
  const hash = Array.from(title).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const palette = COVER_PALETTES[hash % COVER_PALETTES.length];

  if (src && !failed) {
    return (
      <div className={`relative overflow-hidden bg-[#EFECE6] ${className}`}>
        <img
          src={src}
          alt={title}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.03]"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative flex flex-col justify-between overflow-hidden p-5 ${palette.bg} ${palette.ink} ${className}`}
    >
      <div className={`border-b pb-3 ${palette.rule}`}>
        <p className={`text-[11px] tracking-wide ${palette.muted} line-clamp-1`}>
          NexSwap Edition
        </p>
      </div>
      <div className="my-auto py-4">
        <p className="font-display text-lg font-medium leading-snug line-clamp-3">
          {title}
        </p>
      </div>
      <div className={`border-t pt-3 ${palette.rule}`}>
        <p className={`text-xs ${palette.muted} line-clamp-1`}>{author}</p>
      </div>
    </div>
  );
}
