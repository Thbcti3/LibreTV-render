'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLiveQuery } from 'dexie-react-hooks';
import { api } from '@/lib/client-api';
import { useAppStore } from '@/lib/store';
import { cn, buildWatchUrl } from '@/lib/utils';
import { db } from '@/lib/db';
import type { DoubanItem } from '@/lib/types';
import { SmartImage } from './smart-image';
import { PosterCard } from './poster-card';
import { useFavorites } from './use-favorites';
import { useNearViewport, usePrefersReducedMotion } from './use-in-view';

/**
 * 极光版首页 · 编辑式排版
 * Hero：左侧衬线大标题 + 右侧悬浮海报；章节：编号 + 发丝线；卡片：鼠标聚光。
 */

// tag 均取自豆瓣 search_subjects 官方常用标签（与 douban-section 的标签表一致，已验证可用）
const ROWS = [
  { id: 'hot', title: '热度飙升', en: 'TRENDING', sub: '全网都在追', type: 'tv' as const, tag: '热门' },
  { id: 'movie', title: '热门电影', en: 'FEATURE', sub: '院线 & 经典', type: 'movie' as const, tag: '热门' },
  { id: 'us', title: '美剧', en: 'US SERIES', sub: '欧美剧集', type: 'tv' as const, tag: '美剧' },
  { id: 'kdrama', title: '韩剧', en: 'K-DRAMA', sub: '韩国剧集', type: 'tv' as const, tag: '韩剧' },
  { id: 'cndrama', title: '国产剧', en: 'CHINESE DRAMA', sub: '国产好剧', type: 'tv' as const, tag: '国产剧' },
  { id: 'anime', title: '日本动漫', en: 'ANIME', sub: '日本动画', type: 'tv' as const, tag: '日本动画' },
  { id: 'guoman', title: '国产动漫', en: 'DONGHUA', sub: '高分优先', type: 'movie' as const, tag: '国产动画' },
  { id: 'jpmovie', title: '日本电影', en: 'JAPANESE FILM', sub: '日影精选', type: 'movie' as const, tag: '日本' },
  { id: 'krmovie', title: '韩国电影', en: 'KOREAN FILM', sub: '韩影精选', type: 'movie' as const, tag: '韩国' },
  { id: 'eumovie', title: '欧美电影', en: 'WESTERN FILM', sub: '欧美大片', type: 'movie' as const, tag: '欧美' },
  { id: 'cnmovie', title: '华语电影', en: 'CHINESE FILM', sub: '华语佳作', type: 'movie' as const, tag: '华语' },
  { id: 'animmovie', title: '动画电影', en: 'ANIMATED FILM', sub: '动画长片', type: 'movie' as const, tag: '动画' },
  { id: 'toprated', title: '豆瓣高分', en: 'TOP RATED', sub: '口碑之作', type: 'movie' as const, tag: '豆瓣高分' },
  { id: 'variety', title: '综艺', en: 'VARIETY', sub: '热门综娱', type: 'tv' as const, tag: '综艺' },
  { id: 'doc', title: '纪录片', en: 'DOCUMENTARY', sub: '高分纪实', type: 'tv' as const, tag: '纪录片' },
];

const TABS = [
  { id: 'hot', label: '热度' },
  { id: 'movie', label: '电影' },
  { id: 'us', label: '美剧' },
  { id: 'kdrama', label: '韩剧' },
  { id: 'cndrama', label: '国产剧' },
  { id: 'anime', label: '动漫' },
  { id: 'guoman', label: '国产动漫' },
  { id: 'jpmovie', label: '日本电影' },
  { id: 'krmovie', label: '韩国电影' },
  { id: 'eumovie', label: '欧美电影' },
  { id: 'cnmovie', label: '华语电影' },
  { id: 'animmovie', label: '动画电影' },
  { id: 'toprated', label: '豆瓣高分' },
  { id: 'variety', label: '综艺' },
  { id: 'doc', label: '纪录片' },
];

export function HomeSections({ onPick }: { onPick: (title: string) => void }) {
  const [tab, setTab] = useState('hot');
  const fav = useFavorites();
  const reducedMotion = usePrefersReducedMotion();
  const queryClient = useQueryClient();
  // hover/聚焦分类 tab 时预取该行数据，点过去时已就绪
  const prefetchRow = useCallback(
    (id: string) => {
      const row = ROWS.find((r) => r.id === id);
      if (!row) return;
      void queryClient.prefetchQuery({
        queryKey: ['douban', row.type, row.tag, 'row'],
        queryFn: ({ signal }) => api.douban(row.type, row.tag, 0, 18, signal),
        staleTime: 10 * 60_000,
      });
    },
    [queryClient]
  );

  const jumpTo = useCallback(
    (id: string) => {
      setTab(id);
      document
        .getElementById(`home-row-${id}`)
        ?.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });
    },
    [reducedMotion]
  );

  // scrollspy：滚动时高亮当前分类（以视口上部 35% 为判定线）
  useEffect(() => {
    const sections = TABS.map((t) => document.getElementById(`home-row-${t.id}`)).filter(
      (el): el is HTMLElement => !!el
    );
    if (sections.length === 0 || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) setTab(e.target.id.replace('home-row-', ''));
        }
      },
      { rootMargin: '-30% 0px -60% 0px' }
    );
    sections.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);

  const randomPick = useCallback(() => {
    const tiles = Array.from(document.querySelectorAll('#home-row-hot .poster-tile')) as HTMLElement[];
    tiles[Math.floor(Math.random() * Math.max(1, tiles.length))]?.click();
  }, []);

  return (
    <div className="pb-10">
      <HeroCarousel onPick={onPick} fav={fav} />
      <StatsBar favCount={fav.items.length} />
      <HotSearchBar onPick={onPick} />

      {/* 分类条：全幅出血、贴顶栏下沿（顶栏 h-14）；右侧渐隐提示可横滑 */}
      <div className="sticky top-14 z-30 -mx-4 mt-8">
        <div className="cat-bar flex items-center gap-2 px-4 py-2">
          <nav
            aria-label="首页分类"
            className="mask-fade-r row-scroller scrollbar-none flex flex-1 items-center gap-1 overflow-x-auto pr-10"
          >
            {TABS.map((t) => (
              <button
                key={t.id}
                onClick={() => jumpTo(t.id)}
                onMouseEnter={() => prefetchRow(t.id)}
                onFocus={() => prefetchRow(t.id)}
                data-active={tab === t.id}
                aria-current={tab === t.id ? 'true' : undefined}
                className="pill-tab inline-flex min-h-10 shrink-0 items-center rounded-full px-3.5 text-[13px] font-medium text-white/55 hover:bg-white/[0.06] hover:text-white"
              >
                {t.label}
              </button>
            ))}
          </nav>
          <button
            onClick={randomPick}
            aria-label="随机打开一部热门影片"
            className="flex min-h-10 shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3.5 text-[12px] text-white/65 transition-[border-color,background-color,color,transform] duration-200 hover:border-violet-400/40 hover:text-white active:scale-95"
          >
            <svg viewBox="0 0 24 24" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth={2}>
              <path d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />
            </svg>
            随机
          </button>
        </div>
      </div>

      <div className="mt-10 space-y-14 sm:mt-14 sm:space-y-[4.5rem]">
        <ContinueRow />
        <FavRow fav={fav} onPick={onPick} />
        {ROWS.map((row, i) => (
          <CategoryRow key={row.id} row={row} index={i + 1} onPick={onPick} fav={fav} />
        ))}
      </div>
    </div>
  );
}

/* --------------------------- 数据条 / 热门搜索 --------------------------- */

/** Hero 下方数据条：只展示真实可得数据（源数量来自 store，分类数来自 ROWS） */
function StatsBar({ favCount }: { favCount: number }) {
  const envCount = useAppStore((s) => s.envSources.length);
  const customCount = useAppStore((s) => s.customAPIs.length);
  const selectedCount = useAppStore((s) => s.selectedKeys.length);
  const historyCount = useLiveQuery(() => db.history.count(), []) ?? 0;
  const stats = [
    { label: '点播源', value: envCount + customCount },
    { label: '已启用源', value: selectedCount },
    { label: '精选分类', value: ROWS.length },
    { label: '我的追剧', value: favCount },
    { label: '观看记录', value: historyCount },
  ];
  return (
    <dl
      aria-label="站点数据"
      /* 桌面端上浮叠进 Hero 底部渐隐区，衔接更顺；移动端正常排布避免压住轮播控件 */
      className="aurora-panel relative z-10 mt-6 grid grid-cols-5 divide-x divide-white/[0.07] overflow-hidden rounded-3xl py-4 sm:-mt-10 sm:py-5"
    >
      {/* 顶部极光细线 */}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/50 to-transparent"
      />
      {stats.map((st) => (
        <div key={st.label} className="flex flex-col-reverse px-1 text-center sm:px-2">
          <dt className="mt-2 text-[10px] tracking-[0.18em] text-white/40 sm:text-[10.5px]">{st.label}</dt>
          <dd className="stat-value font-display text-[20px] font-semibold leading-none tabular-nums sm:text-[24px]">
            {st.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

/** 热门搜索快捷词条：复用 Hero/热度行的同一缓存，不产生额外请求 */
function HotSearchBar({ onPick }: { onPick: (title: string) => void }) {
  const query = useQuery({
    queryKey: ['douban', 'tv', '热门', 'row'],
    queryFn: ({ signal }) => api.douban('tv', '热门', 0, 18, signal),
    staleTime: 10 * 60_000,
  });
  const terms = useMemo(() => (query.data?.items ?? []).slice(0, 10), [query.data]);
  if (terms.length === 0) return null;
  return (
    <div className="mt-5 flex items-center gap-2.5">
      <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] font-medium tracking-[0.14em] text-white/50">
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 text-rose-400" fill="currentColor" aria-hidden>
          <path d="M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14c0 4.42 3.58 8 8 8s8-3.58 8-8C20 8.61 17.41 3.8 13.5.67zM11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8z" />
        </svg>
        热门搜索
      </span>
      <div
        className="mask-fade-r row-scroller scrollbar-none flex flex-1 items-center gap-2 overflow-x-auto py-1 pr-10"
        aria-label="热门搜索词条"
      >
        {terms.map((t, i) => (
          <button
            key={t.id}
            onClick={() => onPick(t.title)}
            className="inline-flex min-h-10 shrink-0 items-center rounded-full border border-white/10 bg-gradient-to-b from-white/[0.09] to-white/[0.03] px-3.5 text-[12.5px] text-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.1),0_8px_20px_-12px_rgba(0,0,0,0.8)] transition-[border-color,color,transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:border-violet-400/60 hover:text-white hover:shadow-[0_12px_26px_-12px_rgba(124,92,255,0.65)] active:scale-95"
          >
            <span className={cn('mr-1.5 font-semibold tabular-nums', i < 3 ? 'text-rose-400' : 'text-white/30')}>
              {i + 1}
            </span>
            {t.title}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ------------------------------ Hero ------------------------------ */

function HeroCarousel({ onPick, fav }: { onPick: (t: string) => void; fav: ReturnType<typeof useFavorites> }) {
  const imageProxyMode = useAppStore((s) => s.imageProxyMode);
  const customImageProxy = useAppStore((s) => s.customImageProxy);
  // 与「热度飙升」行共用同一 queryKey/参数：首屏只发一次请求，Hero 与该行共享缓存
  const query = useQuery({
    queryKey: ['douban', 'tv', '热门', 'row'],
    queryFn: ({ signal }) => api.douban('tv', '热门', 0, 18, signal),
    staleTime: 10 * 60_000,
  });
  const slides = useMemo(() => (query.data?.items ?? []).slice(0, 5), [query.data]);
  const [index, setIndex] = useState(0);
  const [hoverPaused, setHoverPaused] = useState(false);
  const [focusPaused, setFocusPaused] = useState(false);
  const [docHidden, setDocHidden] = useState(false);
  const [coverFailed, setCoverFailed] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const touchStart = useRef<{ x: number; y: number } | null>(null);

  const go = useCallback(
    (dir: 1 | -1) => {
      if (slides.length <= 1) return;
      setIndex((i) => (i + dir + slides.length) % slides.length);
    },
    [slides.length]
  );

  // 数据刷新后张数可能变少，避免 index 越界空白
  useEffect(() => {
    if (index >= slides.length && slides.length > 0) setIndex(0);
  }, [index, slides.length]);

  // 页面切到后台时暂停轮播，回来再继续（省电也避免回来时已跳过好几张）
  useEffect(() => {
    const onVis = () => setDocHidden(document.hidden);
    onVis();
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  const paused = hoverPaused || focusPaused || docHidden || reducedMotion;
  useEffect(() => {
    if (paused || slides.length <= 1) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % slides.length), 7000);
    return () => clearInterval(timer);
  }, [paused, slides.length, index]);

  const current = slides[index];
  useEffect(() => setCoverFailed(false), [current?.id]);
  const isFav = current ? fav.has(current.title) : false;

  return (
    <section
      className="hero-shell relative -mx-4 overflow-hidden outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-300/70"
      aria-roledescription="轮播"
      aria-label="精选推荐"
      tabIndex={0}
      onMouseEnter={() => setHoverPaused(true)}
      onMouseLeave={() => setHoverPaused(false)}
      onFocus={() => setFocusPaused(true)}
      onBlur={() => setFocusPaused(false)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowRight') { e.preventDefault(); go(1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); go(-1); }
        else if (e.key === 'Home') { e.preventDefault(); setIndex(0); }
        else if (e.key === 'End') { e.preventDefault(); setIndex(Math.max(0, slides.length - 1)); }
      }}
      onTouchStart={(e) => {
        const t = e.touches[0];
        touchStart.current = { x: t.clientX, y: t.clientY };
      }}
      onTouchEnd={(e) => {
        const start = touchStart.current;
        touchStart.current = null;
        if (!start) return;
        const t = e.changedTouches[0];
        const dx = t.clientX - start.x;
        const dy = t.clientY - start.y;
        // 横向滑动幅度足够且明显大于纵向才切图，避免与页面上下滚动打架
        if (Math.abs(dx) >= 48 && Math.abs(dx) > Math.abs(dy) * 1.5) go(dx < 0 ? 1 : -1);
      }}
    >
      <div className="hero-bg absolute inset-0">
        {current?.cover && !coverFailed && (
          <SmartImage url={current.cover} mode={imageProxyMode} customProxy={customImageProxy} alt="" loading="eager" fetchPriority="high" className="kenburns h-full w-full scale-[1.02] object-cover opacity-80 saturate-[1.08]" onExhausted={() => setCoverFailed(true)} />
        )}
        {/* 压暗分层：整体轻压 + 左侧保文字对比 + 顶部收边；不再用 mix-blend-screen（全幅混合合成贵） */}
        <div className="absolute inset-0 bg-[#05060d]/35" />
        <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_42%,transparent_52%,rgba(3,4,9,0.55)_100%)]" />
        <div className="absolute inset-0 bg-gradient-to-r from-[#06070f]/85 via-[#06070f]/40 to-transparent" />
        <div className="absolute inset-0 bg-gradient-to-b from-[#06070f]/70 via-transparent to-transparent" />
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(42% 55% at 14% 22%, rgba(124,92,255,.34), transparent 70%), radial-gradient(38% 48% at 82% 10%, rgba(34,211,238,.20), transparent 70%)',
          }}
        />
        {/* 底部渐隐到页面底色，与数据条/分类条无缝衔接 */}
        <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-[#06070f] via-[#06070f]/72 to-transparent" />
      </div>

      <div className="relative mx-auto flex h-[min(74svh,640px)] min-h-[480px] max-w-[1400px] items-center px-5 pb-8 pt-6 sm:px-6 sm:pb-16 md:h-[68vh] md:max-h-[720px] md:min-h-[540px]">
        {current ? (
          <div className="grid w-full grid-cols-1 items-center gap-10 md:grid-cols-[1.15fr_0.85fr]">
            {/* key 随切片变化触发入场动画；hover/聚焦时轮播暂停，不会抢走焦点 */}
            <div key={current.id} className="hero-enter max-w-2xl">
              <div className="mb-4 flex items-center gap-3 sm:mb-5">
                <span className="section-index">
                  {String(index + 1).padStart(2, '0')} / {String(slides.length).padStart(2, '0')}
                </span>
                <span className="hairline w-10" />
                <span className="rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[10px] uppercase tracking-[0.3em] text-white/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">Editor&apos;s Pick</span>
              </div>

              <h1 className="hero-title line-clamp-2 font-display text-[clamp(2.45rem,8.5vw,5.1rem)] font-semibold leading-[1.06] text-white [text-wrap:balance]">
                {current.title}
              </h1>

              <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 text-[12px] text-white/60 sm:mt-6">
                <span className="inline-flex items-center rounded-full border border-white/20 bg-black/35 px-3 py-1 font-medium text-white/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
                  {current.isTv ? '剧集' : '电影'}
                </span>
                {current.rating && (
                  <span className="inline-flex items-center gap-1 rounded-full border border-amber-300/35 bg-gradient-to-b from-amber-400/20 to-amber-400/5 px-3 py-1 font-semibold tabular-nums text-amber-200 shadow-[0_6px_18px_-8px_rgba(251,191,36,0.7)]">
                    <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor" aria-hidden>
                      <path d="M12 2l2.9 6.6 7.1.6-5.4 4.7 1.6 7L12 17.3 5.8 20.9l1.6-7L2 9.2l7.1-.6z" />
                    </svg>
                    {current.rating}
                  </span>
                )}
                <span aria-hidden className="h-1 w-1 rounded-full bg-white/30" />
                <span className="tracking-[0.14em]">豆瓣精选 · 极光推荐</span>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-3 sm:mt-9">
                <button
                  onClick={() => onPick(current.title)}
                  className="aurora-cta inline-flex min-h-12 items-center gap-2 rounded-full px-8 text-[14px] font-semibold tracking-wide text-white"
                >
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor"><path d="M8 5v14l11-7z" /></svg>
                  立即观看
                </button>
                <button
                  onClick={() => fav.toggle({ title: current.title, pic: current.cover, rating: current.rating })}
                  className={cn(
                    'inline-flex min-h-12 items-center gap-2 rounded-full border px-7 text-[14px] tracking-wide transition-[border-color,background-color,color,transform] duration-200 hover:-translate-y-px active:scale-[0.98]',
                    isFav
                      ? 'border-rose-400/60 bg-rose-500/15 text-rose-200'
                      : 'border-white/20 bg-black/25 text-white/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)] hover:border-white/40 hover:text-white'
                  )}
                >
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill={isFav ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={1.8}>
                    <path d="M20.8 4.6a5.5 5.5 0 00-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 10-7.8 7.8l8.8 8.8 8.8-8.8a5.5 5.5 0 000-7.8z" />
                  </svg>
                  {isFav ? '已收藏' : '追剧'}
                </button>
              </div>

              <div className="mt-7 flex items-center gap-1.5 sm:mt-8">
                <button
                  onClick={() => go(-1)}
                  aria-label="上一张推荐"
                  className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-black/20 text-white/65 transition-[border-color,color,transform] duration-200 hover:border-white/40 hover:text-white active:scale-95"
                >
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2}><path d="M15 19l-7-7 7-7" /></svg>
                </button>
                {slides.map((s, i) => (
                  <button
                    key={s.id}
                    onClick={() => setIndex(i)}
                    aria-label={`第 ${i + 1} 张：${s.title}`}
                    aria-current={i === index ? 'true' : undefined}
                    className="group flex h-10 items-center px-1"
                  >
                    {/* 固定宽度 + scaleX 伸缩，只动 transform，不逐帧改 width 触发布局 */}
                    <span
                      className={cn(
                        'block h-[3px] w-10 origin-left rounded-full transition-[transform,background-color] duration-500',
                        i === index
                          ? 'scale-x-100 bg-gradient-to-r from-violet-400 to-cyan-300 shadow-[0_0_10px_rgba(124,92,255,0.7)]'
                          : 'scale-x-[0.35] bg-white/25 group-hover:bg-white/50'
                      )}
                    />
                  </button>
                ))}
                <button
                  onClick={() => go(1)}
                  aria-label="下一张推荐"
                  className="grid h-10 w-10 place-items-center rounded-full border border-white/15 bg-black/20 text-white/65 transition-[border-color,color,transform] duration-200 hover:border-white/40 hover:text-white active:scale-95"
                >
                  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2}><path d="M9 5l7 7-7 7" /></svg>
                </button>
                <span className="sr-only" role="status">
                  当前推荐：{current.title}（第 {index + 1} 张，共 {slides.length} 张）
                </span>
              </div>
            </div>

            <div key={current.id} className="hero-enter hidden justify-self-end md:block">
              <div className="relative w-[248px] rotate-[1.5deg] transition-transform duration-500 hover:rotate-0 hover:scale-[1.03] lg:w-[276px]">
                {/* 光晕用多段透明渐变代替 blur-2xl 滤镜 */}
                <div
                  aria-hidden
                  className="absolute -inset-8 rounded-[2.5rem] bg-[radial-gradient(70%_70%_at_30%_20%,rgba(124,92,255,0.38),transparent_70%),radial-gradient(70%_70%_at_80%_90%,rgba(34,211,238,0.26),transparent_70%)]"
                />
                <div className="relative aspect-[2/3] overflow-hidden rounded-[22px] shadow-[0_36px_90px_-24px_rgba(0,0,0,.92),0_18px_44px_-18px_rgba(124,92,255,0.5)] ring-1 ring-inset ring-white/30">
                  {current.cover && (
                    <SmartImage url={current.cover} mode={imageProxyMode} customProxy={customImageProxy} alt={current.title} loading="eager" fetchPriority="high" className="h-full w-full object-cover" />
                  )}
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* 骨架对齐 Hero 文案结构（眉题/大标题/元信息/按钮），微光扫过而非整块脉冲 */
          <div aria-hidden className="w-full max-w-2xl">
            <div className="skeleton h-3 w-40 rounded-full bg-white/[0.07]" />
            <div className="skeleton mt-6 h-14 w-4/5 rounded-2xl bg-white/[0.07] sm:h-[72px]" />
            <div className="mt-6 flex gap-3">
              <div className="skeleton h-6 w-16 rounded-full bg-white/[0.07]" />
              <div className="skeleton h-6 w-20 rounded-full bg-white/[0.07]" />
            </div>
            <div className="mt-9 flex gap-3">
              <div className="skeleton h-11 w-36 rounded-full bg-white/[0.09]" />
              <div className="skeleton h-11 w-28 rounded-full bg-white/[0.07]" />
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/* --------------------------- 继续观看 --------------------------- */

function ContinueRow() {
  const router = useRouter();
  const history = useLiveQuery(() => db.history.orderBy('timestamp').reverse().limit(16).toArray(), []);
  const items = useMemo(
    () => (history ?? []).filter((h) => h.duration > 0 && h.playbackPosition > 10).slice(0, 12),
    [history]
  );

  if (items.length === 0) return null;

  return (
    <RowShell title="继续观看" en="RESUME" sub="从上次停下的地方接着看">
      {items.map((h) => (
        <div key={h.id} className="w-[124px] shrink-0 snap-start sm:w-[152px] lg:w-[160px]">
          <PosterCard
            title={h.title}
            pic={h.pic}
            badge={`EP ${h.episodeIndex + 1}`}
            progress={h.duration > 0 ? h.playbackPosition / h.duration : undefined}
            onOpen={() =>
              router.push(buildWatchUrl({ sourceKey: h.sourceKey, vodId: h.vodId, index: h.episodeIndex, title: h.title, sourceUrl: h.sourceUrl }))
            }
          />
        </div>
      ))}
    </RowShell>
  );
}

/* ---------------------------- 追剧 ---------------------------- */

function FavRow({ fav, onPick }: { fav: ReturnType<typeof useFavorites>; onPick: (t: string) => void }) {
  if (fav.items.length === 0) return null;
  return (
    <RowShell title="我的追剧" en="WATCHLIST" sub={`${fav.items.length} 部`}>
      {fav.items.slice(0, 20).map((f) => (
        <div key={f.title} className="w-[124px] shrink-0 snap-start sm:w-[152px] lg:w-[160px]">
          <PosterCard
            title={f.title}
            pic={f.pic}
            rating={f.rating}
            onOpen={() => onPick(f.title)}
            faved
            onToggleFav={() => fav.toggle({ title: f.title, pic: f.pic, rating: f.rating })}
          />
        </div>
      ))}
    </RowShell>
  );
}

/* -------------------------- 分类行 -------------------------- */

function CategoryRow({
  row,
  index,
  onPick,
  fav,
}: {
  row: (typeof ROWS)[number];
  index: number;
  onPick: (t: string) => void;
  fav: ReturnType<typeof useFavorites>;
}) {
  // 接近视口（提前 700px）才发请求：15 行不再首屏齐发；热度行与 Hero 共享缓存可直接启用
  const { ref: nearRef, near } = useNearViewport<HTMLElement>('700px 0px');
  const query = useQuery({
    queryKey: ['douban', row.type, row.tag, 'row'],
    queryFn: ({ signal }) => api.douban(row.type, row.tag, 0, 18, signal),
    staleTime: 10 * 60_000,
    enabled: row.id === 'hot' || near,
  });

  const items = useMemo(() => {
    const list = query.data?.items ?? [];
    if (row.id !== 'guoman') return list;
    const score = (s?: string) => {
      const n = parseFloat(s || '');
      return Number.isFinite(n) ? n : 0;
    };
    return [...list].sort((a, b) => score(b.rating) - score(a.rating) || a.title.localeCompare(b.title, 'zh-Hans-CN'));
  }, [query.data, row.id]);

  return (
    <RowShell id={row.id} title={row.title} en={row.en} sub={row.sub} index={index} shellRef={nearRef} busy={query.isFetching}>
      {query.isError && items.length === 0 ? (
        <div className="flex w-full items-center gap-3 rounded-3xl border border-white/10 bg-gradient-to-b from-white/[0.06] to-white/[0.02] px-5 py-6 text-sm text-white/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          <span>「{row.title}」加载失败</span>
          <button
            onClick={() => void query.refetch()}
            className="inline-flex min-h-10 items-center rounded-full border border-white/15 px-4 text-xs text-white/85 transition-[border-color,color,transform] duration-200 hover:border-violet-400/50 hover:text-white active:scale-95"
          >
            重试
          </button>
        </div>
      ) : items.length === 0
        ? Array.from({ length: 9 }).map((_, i) => (
            // 骨架与真实海报卡同尺寸（aspect-[2/3] + 底部标题区），数据到达不跳动
            <div key={i} aria-hidden className="w-[124px] shrink-0 sm:w-[152px] lg:w-[160px]">
              <div className="skeleton relative aspect-[2/3] overflow-hidden rounded-[20px] bg-gradient-to-b from-white/[0.07] to-white/[0.03] ring-1 ring-inset ring-white/10 sm:rounded-[22px]">
                <div className="absolute inset-x-0 bottom-0 space-y-1.5 p-3">
                  <div className="h-3 w-2/3 rounded-full bg-white/10" />
                  <div className="h-3 w-1/3 rounded-full bg-white/[0.07]" />
                </div>
              </div>
            </div>
          ))
        : items.map((item: DoubanItem) => (
            <div key={item.id} className="w-[124px] shrink-0 snap-start sm:w-[152px] lg:w-[160px]">
              <PosterCard
                title={item.title}
                pic={item.cover}
                rating={item.rating}
                onOpen={() => onPick(item.title)}
                faved={fav.has(item.title)}
                onToggleFav={() => fav.toggle({ title: item.title, pic: item.cover, rating: item.rating })}
              />
            </div>
          ))}
    </RowShell>
  );
}

/* -------------------------- 通用外壳 -------------------------- */

function RowShell({
  id,
  title,
  en,
  sub,
  index,
  shellRef,
  busy,
  children,
}: {
  id?: string;
  title: string;
  en: string;
  sub?: string;
  index?: number;
  shellRef?: React.RefObject<HTMLElement | null>;
  busy?: boolean;
  children: React.ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const wrapRef = useRef<HTMLElement>(null);
  const [shown, setShown] = useState(false);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const reducedMotion = usePrefersReducedMotion();
  const scrollTo = (dx: number) =>
    scroller.current?.scrollBy({ left: dx, behavior: reducedMotion ? 'auto' : 'smooth' });

  // 左右按钮到头禁用：滚动/尺寸/内容变化时重算（rAF 节流，避免 scroll 高频 setState）
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setCanLeft(el.scrollLeft > 4);
        setCanRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 4);
      });
    };
    update();
    el.addEventListener('scroll', update, { passive: true });
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : null;
    ro?.observe(el);
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true });
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('scroll', update);
      ro?.disconnect();
      mo.disconnect();
    };
  }, []);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            setShown(true);
            io.disconnect();
          }
        }
      },
      { rootMargin: '180px' }
    );
    io.observe(el);
    // 兜底：无论是否进入视口，1.2 秒后都显示，避免异常环境下整块空白
    const fallback = setTimeout(() => setShown(true), 1200);
    return () => {
      clearTimeout(fallback);
      io.disconnect();
    };
  }, []);

  return (
    <section
      ref={(el) => {
        wrapRef.current = el;
        if (shellRef) (shellRef as { current: HTMLElement | null }).current = el;
      }}
      id={id ? `home-row-${id}` : undefined}
      aria-label={title}
      aria-busy={busy || undefined}
      className={cn('scroll-mt-28 reveal home-row-cv', shown && 'is-in')}
    >
      <header className="mb-4 flex items-center justify-between gap-4 sm:mb-5">
        <div className="min-w-0">
          <div className="mb-2 flex items-center gap-3">
            {index !== undefined && <span className="section-index">{String(index).padStart(2, '0')}</span>}
            <span className="section-index !text-white/30">{en}</span>
            <span className="hairline w-8 shrink-0" />
          </div>
          <div className="flex items-center gap-3">
            {/* 极光竖线锚点：标题层级一眼可扫 */}
            <span aria-hidden className="h-6 w-[3px] shrink-0 rounded-full bg-gradient-to-b from-violet-400 to-cyan-300 shadow-[0_0_12px_rgba(124,92,255,0.65)] sm:h-7" />
            <h2 className="truncate font-display text-[23px] font-semibold leading-none tracking-tight text-white sm:text-[28px]">{title}</h2>
            {sub && <span className="hidden truncate rounded-full border border-white/[0.08] bg-white/[0.03] px-2.5 py-1 text-[11px] tracking-wide text-white/45 min-[420px]:block">{sub}</span>}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            onClick={() => scrollTo(-640)}
            disabled={!canLeft}
            aria-label={`${title}向左滚动`}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-gradient-to-b from-white/[0.08] to-white/[0.02] text-white/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] transition-[border-color,color,opacity,transform] duration-200 hover:-translate-y-px hover:border-violet-400/50 hover:text-white active:scale-95 disabled:pointer-events-none disabled:opacity-25"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2}><path d="M15 19l-7-7 7-7" /></svg>
          </button>
          <button
            onClick={() => scrollTo(640)}
            disabled={!canRight}
            aria-label={`${title}向右滚动`}
            className="grid h-10 w-10 place-items-center rounded-full border border-white/10 bg-gradient-to-b from-white/[0.08] to-white/[0.02] text-white/60 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)] transition-[border-color,color,opacity,transform] duration-200 hover:-translate-y-px hover:border-violet-400/50 hover:text-white active:scale-95 disabled:pointer-events-none disabled:opacity-25"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2}><path d="M9 5l7 7-7 7" /></svg>
          </button>
        </div>
      </header>

      <div
        ref={scroller}
        role="region"
        aria-label={`${title}列表`}
        tabIndex={0}
        /* pt/pb/px 给 hover 上浮与阴影留呼吸空间，避免被 overflow 裁掉；
           边缘 mask 按可滑方向渐隐（到头自动取消对应侧）；snap 改 proximity 不抢滚动 */
        className={cn(
          'row-scroller scrollbar-none -mx-1 flex snap-x snap-proximity gap-3 overflow-x-auto px-1 pb-3 pt-2 outline-none focus-visible:ring-2 focus-visible:ring-cyan-300/60 sm:gap-4',
          canLeft && canRight ? 'mask-fade-x' : canRight ? 'mask-fade-r' : canLeft ? 'mask-fade-l' : undefined
        )}
      >
        {children}
      </div>
    </section>
  );
}
