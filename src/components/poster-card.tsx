'use client';

import { memo, useEffect, useState } from 'react';
import { useAppStore } from '@/lib/store';
import { cn } from '@/lib/utils';
import { SmartImage } from './smart-image';

/**
 * 极光版海报卡：无边框、图片为主、hover 上浮 + 外发光。
 * 支持评分、进度条、收藏红心。
 */
function PosterCardBase({
  title,
  pic,
  rating,
  progress,
  badge,
  onOpen,
  onToggleFav,
  faved = false,
  className,
}: {
  title: string;
  pic?: string;
  rating?: string;
  /** 0~1 观看进度，显示底部进度条 */
  progress?: number;
  badge?: string;
  onOpen: () => void;
  onToggleFav?: () => void;
  faved?: boolean;
  className?: string;
}) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [pic]);

  return (
    <div
      className={cn(
        'poster-tile spotlight group relative aspect-[2/3] w-full cursor-pointer overflow-hidden rounded-[20px] bg-white/[0.04] sm:rounded-[22px]',
        'ring-1 ring-inset ring-white/10',
        className
      )}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onMouseMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`);
        e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
      aria-label={title}
    >
      {pic && !failed ? (
        <SmartImage
          url={pic}
          mode={imageProxyMode}
          customProxy={customImageProxy}
          alt={title}
          className="h-full w-full object-cover saturate-[1.05] group-hover:scale-[1.07]"
          onExhausted={() => setFailed(true)}
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center bg-[radial-gradient(120%_90%_at_20%_0%,rgba(124,92,255,0.32),transparent_60%),linear-gradient(160deg,rgba(124,92,255,0.18),rgba(34,211,238,0.08))]">
          <span className="line-clamp-3 px-3 text-center font-display text-[13px] leading-snug text-white/60">{title}</span>
        </div>
      )}

      {/* 底部渐隐 + 标题：三段渐变让标题区压得住亮色海报，又不糊成黑块。
          徽标用实底 + 描边代替逐卡 backdrop-blur（一行 18 张同时模糊很吃性能） */}
      <div className="absolute inset-x-0 bottom-0 z-[2] bg-gradient-to-t from-black/[0.94] via-black/55 to-transparent px-3 pb-3 pt-12 transition-transform duration-300 group-hover:-translate-y-0.5">
        {rating && (
          <span className="mb-1.5 inline-flex items-center gap-0.5 rounded-full bg-gradient-to-b from-amber-400/25 to-black/55 px-2 py-[3px] text-[10.5px] font-bold tabular-nums text-amber-200 ring-1 ring-inset ring-amber-300/40">
            <svg viewBox="0 0 24 24" className="h-2.5 w-2.5" fill="currentColor" aria-hidden>
              <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z" />
            </svg>
            {rating}
          </span>
        )}
        <p className="truncate text-[13px] font-semibold leading-snug tracking-[0.01em] text-white [text-shadow:0_2px_10px_rgba(0,0,0,0.6)]" title={title}>
          {title}
        </p>
      </div>

      {badge && (
        <span className="absolute left-2 top-2 z-[2] rounded-full bg-black/60 px-2.5 py-[3px] text-[10px] font-semibold tracking-wide text-white/90 ring-1 ring-inset ring-white/20">
          {badge}
        </span>
      )}

      {typeof progress === 'number' && progress > 0 && (
        <div className="absolute inset-x-0 bottom-0 h-[3px] bg-white/15">
          <div
            className="h-full rounded-r-full bg-gradient-to-r from-violet-400 to-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.65)]"
            style={{ width: `${Math.min(100, Math.max(2, progress * 100))}%` }}
          />
        </div>
      )}

      {onToggleFav && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onToggleFav();
          }}
          aria-label={faved ? '取消追剧' : '加入追剧'}
          /* 外层 40px 触摸目标，视觉圆钮 28px，不压海报；已收藏时常显（触屏无 hover） */
          className="poster-overlay absolute right-0.5 top-0.5 z-[3] grid h-10 w-10 place-items-center"
          style={faved ? { opacity: 1, transform: 'none' } : undefined}
        >
          <span
            className={cn(
              'grid h-7 w-7 place-items-center rounded-full ring-1 ring-inset transition-colors duration-200',
              faved
                ? 'bg-rose-500/90 text-white ring-rose-300/40'
                : 'bg-black/55 text-white/80 ring-white/15 hover:text-white'
            )}
          >
            <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill={faved ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={2}>
              <path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 10-7.8 7.8l8.8 8.8 8.8-8.8a5.5 5.5 0 000-7.8z" />
            </svg>
          </span>
        </button>
      )}
    </div>
  );
}

/**
 * memo 化：只比较数据 props。回调由上层保证稳定（pickTitle/useCallback、fav.toggle），
 * 因此忽略函数引用变化是安全的；一行 18 张卡在收藏状态变化时只重渲染受影响的那张。
 */
export const PosterCard = memo(
  PosterCardBase,
  (a, b) =>
    a.title === b.title &&
    a.pic === b.pic &&
    a.rating === b.rating &&
    a.progress === b.progress &&
    a.badge === b.badge &&
    a.faved === b.faved &&
    a.className === b.className &&
    Boolean(a.onToggleFav) === Boolean(b.onToggleFav)
);
