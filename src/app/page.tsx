'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { Header } from '@/components/header';
import { HomeSections } from '@/components/home-sections';
// 非首屏组件动态导入：详情弹窗（含播放相关逻辑）不进首页首屏包
const DetailModal = dynamic(
  () => import('@/components/detail-modal').then((m) => m.DetailModal),
  { ssr: false }
);
const RecommendSectionLazy = dynamic(
  () => import('@/components/douban-section').then((m) => m.RecommendSection),
  { ssr: false }
);
import { AggregatedCard, aggregateResults } from '@/components/video-card';
import { useAppStore, resolveSource, isInDisabledSubscription, isSourceDisabled } from '@/lib/store';
import { api } from '@/lib/client-api';
import type { SearchResultItem, SourceSearchOutcome } from '@/lib/types';
import { SearchHistoryDropdown, useSearchHistory } from '@/components/search-history';
import { cn, formatDisableTtl, validateSourceUrl } from '@/lib/utils';
import { useToast } from '@/components/toast';
import { EmptyState } from '@/components/states';
import { Icon } from '@/components/icon';
import { SiteFooter } from '@/components/site-footer';

/**
 * 首页：搜索（URL ?s= 驱动，可后退/分享）+ 豆瓣推荐。
 * 搜索状态由 React Query 管理，失败源在结果区顶部以非阻塞方式展示。
 */
/** 搜索结果分批渲染的批大小：一次挂载上千张卡片会明显掉帧 */
const RESULT_PAGE_SIZE = 60;

export default function HomePage() {
  return (
    <Suspense>
      <HomeContent />
    </Suspense>
  );
}

function HomeContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const { toast } = useToast();
  const urlQuery = searchParams.get('s') || '';
  // 精确订阅所需字段（对齐 live 页的做法）：搜索流式期间逐源写健康度、
  // 打开设置抽屉/历史面板等无关 store 变化，都不应触发首页整树重渲染
  const customAPIs = useAppStore((s) => s.customAPIs);
  const envSources = useAppStore((s) => s.envSources);
  const selectedKeys = useAppStore((s) => s.selectedKeys);
  const yellowFilter = useAppStore((s) => s.yellowFilter);
  const sourceHealth = useAppStore((s) => s.sourceHealth);
  const subscriptions = useAppStore((s) => s.subscriptions);
  const recommendSource = useAppStore((s) => s.recommendSource);
  const [input, setInput] = useState(urlQuery);
  const [detailItem, setDetailItem] = useState<SearchResultItem | null>(null);
  /** 流式搜索中已结算的源（data 就绪前用于增量渲染） */
  const [streamedOutcomes, setStreamedOutcomes] = useState<SourceSearchOutcome[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);

  // URL 驱动搜索：?s= 变化时回填输入框
  useEffect(() => {
    if (urlQuery) setInput(urlQuery);
  }, [urlQuery]);

  // 源名回显：失败/停用提示里显示友好名称而非裸 key
  const sourceName = (key: string) =>
    customAPIs.find((a) => a.key === key)?.name ??
    envSources.find((a) => a.key === key)?.name ??
    key;

  const selectedSources = useMemo(() => {
    // selectedKeys 可能含历史残留的重复 key：按 key 去重，避免同源重复搜索
    const seen = new Set<string>();
    return selectedKeys
      .map((key) => resolveSource({ customAPIs, envSources }, key))
      .filter((s): s is NonNullable<typeof s> => {
        if (!s || !validateSourceUrl(s.url) || seen.has(s.key)) return false;
        seen.add(s.key);
        return true;
      })
      // 自动停用期内的源不参与搜索（到期自动恢复）
      .filter((s) => !isSourceDisabled({ sourceHealth }, s.key))
      // 所属订阅被整体停用的源同样跳过（无损：各源勾选状态保留，重新启用即恢复）
      .filter((s) => !isInDisabledSubscription({ subscriptions }, s.key));
  }, [customAPIs, envSources, selectedKeys, sourceHealth, subscriptions]);
  const disabledSources = useMemo(
    () => selectedKeys.filter((key) => isSourceDisabled({ sourceHealth }, key)),
    [selectedKeys, sourceHealth]
  );
  // 来自已关闭订阅的源：勾选状态还在，但本次搜索用不到，必须明确告知
  const offSubscriptionSources = useMemo(
    () =>
      selectedKeys.filter(
        (key) => !isSourceDisabled({ sourceHealth }, key) && isInDisabledSubscription({ subscriptions }, key)
      ),
    [selectedKeys, sourceHealth, subscriptions]
  );

  const searchQuery = useQuery({
    queryKey: ['search', urlQuery, selectedKeys, yellowFilter],
    // 与 runSearch 的截断规则保持一致：顶栏搜索 / 手动构造长链接不会绕过上限
    queryFn: ({ signal }) => {
      setStreamedOutcomes([]);
      return api.search(urlQuery.slice(0, 100), selectedSources, yellowFilter, {
        signal,
        // 逐源结算即更新：结果边搜边渲染，同时滚动健康度
        onSource: (outcome) => {
          setStreamedOutcomes((prev) => [...prev, outcome]);
          for (const ev of useAppStore.getState().recordSourceHealth([outcome])) {
            toast(
              ev.permanent
                ? `「${sourceName(ev.key)}」多次失败，已停止参与搜索，可在设置中恢复`
                : `「${sourceName(ev.key)}」连续超时/失败，已停用 ${formatDisableTtl(ev.ttlMs ?? 0)}`,
              'warning'
            );
          }
        },
      });
    },
    enabled: Boolean(urlQuery) && selectedSources.length > 0,
    // 5 分钟内从播放页返回时直接使用缓存，不重新搜索（服务端另有 60s 结果缓存兜底）
    staleTime: 300_000,
  });

  // 最近搜索改为搜索框下拉（聚焦展开、按输入过滤），不再常驻首屏
  const searchHistory = useSearchHistory(input);

  const runSearch = (q: string) => {
    const query = q.trim().slice(0, 100);
    if (!query) {
      toast('请输入搜索内容', 'info');
      inputRef.current?.focus();
      return;
    }
    if (selectedSources.length === 0) {
      toast('请先在设置中添加并勾选点播源', 'warning');
      return;
    }
    router.push(`/?s=${encodeURIComponent(query)}`, { scroll: false });
    searchHistory.record(query);
  };

  // 稳定引用：供 memo 化的海报卡使用，避免每次渲染都换回调导致整行重渲染
  const runSearchRef = useRef(runSearch);
  runSearchRef.current = runSearch;
  const pickTitle = useCallback((title: string) => {
    setInput(title);
    runSearchRef.current(title);
  }, []);

  const pickHistory = (text: string) => {
    setInput(text);
    searchHistory.close();
    runSearch(text);
  };

  const isSearching = Boolean(urlQuery) && searchQuery.isFetching && !searchQuery.data;
  // 聚合数据未就绪时，用已结算源的结果增量渲染（健康源不再等坏源超时）
  const streamedList = useMemo(
    () => streamedOutcomes.flatMap((o) => o.list),
    [streamedOutcomes]
  );
  const list = useMemo(
    () => searchQuery.data?.list ?? (isSearching ? streamedList : []),
    [searchQuery.data, isSearching, streamedList]
  );
  const failures =
    searchQuery.data?.failures ??
    streamedOutcomes
      .filter((o) => !o.ok)
      .map((o) => ({ sourceKey: o.sourceKey, error: o.error || '请求失败', timedOut: o.timedOut }));
  // 跨源同名聚合：同名影片合并为一张卡片，展开后可选择具体来源
  const groups = useMemo(() => aggregateResults(list), [list]);

  // 结果类型筛选（按源站返回的 typeName 粗分）
  const [typeFilter, setTypeFilter] = useState<'all' | 'movie' | 'tv' | 'anime' | 'variety'>('all');
  const typeOfName = (name?: string) => {
    const s = name || '';
    if (/动漫|动画/.test(s)) return 'anime';
    if (/综艺/.test(s)) return 'variety';
    if (/电影|片/.test(s)) return 'movie';
    if (/剧/.test(s)) return 'tv';
    return 'other';
  };
  const filteredGroups = useMemo(
    () => (typeFilter === 'all' ? groups : groups.filter((g) => typeOfName(g.typeName) === typeFilter)),
    [groups, typeFilter]
  );
  const typeCounts = useMemo(() => {
    const c: Record<string, number> = { all: groups.length, movie: 0, tv: 0, anime: 0, variety: 0 };
    for (const g of groups) {
      const k = typeOfName(g.typeName);
      if (k in c) c[k] += 1;
    }
    return c;
  }, [groups]);

  // 分批渲染：新一次搜索（groups 变化）时重置回首批
  const [visibleCount, setVisibleCount] = useState(RESULT_PAGE_SIZE);
  const visibleGroups = useMemo(() => filteredGroups.slice(0, visibleCount), [filteredGroups, visibleCount]);
  useEffect(() => setVisibleCount(RESULT_PAGE_SIZE), [filteredGroups]);
  const hasMore = filteredGroups.length > visibleCount;
  const loadMore = useCallback(() => setVisibleCount((v) => v + RESULT_PAGE_SIZE), []);
  // 接近底部自动加载下一批（按钮保留作兜底/无障碍入口）
  const sentinelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) loadMore();
      },
      { rootMargin: '600px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore, visibleCount]);

  // 命令面板（Ctrl/Cmd+K 或 / 唤起）
  const [paletteOpen, setPaletteOpen] = useState(false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable);
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (e.key === '/' && !typing) {
        e.preventDefault();
        setPaletteOpen(true);
        return;
      }
      if (e.key === 'Escape') setPaletteOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="aurora-shell min-h-screen flex flex-col">
      <ScrollProgress />
      <div className="aurora-glow" aria-hidden />
      <div className="aurora-noise" aria-hidden />
      <Header showSearch />

      <main className="safe-px relative mx-auto w-full max-w-[1400px] flex-1 pb-8 pt-4">
        {/* 搜索区 */}
        <section className={cn('flex flex-col items-center sm:hidden', urlQuery ? 'mb-6' : 'mb-4')}>
          {urlQuery && <h1 className="sr-only">LibreTV 视频搜索</h1>}
          {/* 定位容器比胶囊宽一圈：浮层按它的宽度对齐，接缝处不会与胶囊边框错位 1px */}
          <div ref={searchHistory.containerRef} className="relative w-full max-w-2xl">
            <form
              className="w-full"
              onSubmit={(e) => {
                e.preventDefault();
                runSearch(input);
              }}
            >
              {/* 输入框与搜索按钮合并为一个胶囊：内部无边框，焦点态由容器统一表达；
                  下拉展开时改为「上圆下直」并隐去底边，与下方浮层拼成同一个面板 */}
              <div
                className={cn(
                  // 12px 圆角矩形（非胶囊）：收起态与展开态共用同一组上圆角，
                  // 展开时输入框这部分形状完全不发生变化，上下圆角也与下拉保持一致；
                  // 右侧与上下不留内边距，由搜索按钮拉伸填满、与搜索框边缘贴合
                  'flex items-stretch min-h-[52px] pl-4 border',
                  'transition-[background-color,border-color,border-radius,box-shadow] duration-200',
                  searchHistory.visible
                    ? // 展开时：外框（含上圆角）沿用输入框的聚焦样式不变，只把底边改为内部分隔线，
                      // 使输入区在展开状态下仍是边界清晰的独立输入框，而非与列表糊成一片
                      'rounded-t-2xl rounded-b-none border-accent border-b-line bg-surface-raised'
                    : 'rounded-[20px] glass !border-white/20 shadow-[0_22px_52px_-20px_rgba(124,92,255,0.65),inset_0_1px_0_rgba(255,255,255,0.16)] focus-within:!border-cyan-300/55 focus-within:ring-2 focus-within:ring-violet-400/35 focus-within:shadow-[0_26px_60px_-20px_rgba(34,211,238,0.55)]'
                )}
              >
                <input
                  ref={inputRef}
                  /* text-base（16px）避免 iOS 聚焦时自动放大页面 */
                  className="min-w-0 flex-1 bg-transparent pr-2 text-base text-content placeholder:text-faint focus:outline-none"
                  placeholder="输入影片名称..."
                  value={input}
                  maxLength={100}
                  onChange={(e) => {
                    setInput(e.target.value);
                    searchHistory.resetActive();
                  }}
                  onFocus={searchHistory.onFocus}
                  onKeyDown={(e) => searchHistory.onKeyDown(e, pickHistory)}
                  role="combobox"
                  aria-label="搜索影片"
                  aria-expanded={searchHistory.visible}
                  aria-controls="home-search-history"
                  aria-autocomplete="list"
                  aria-activedescendant={
                    searchHistory.visible && searchHistory.activeIndex >= 0
                      ? `home-search-history-${searchHistory.activeIndex}`
                      : undefined
                  }
                />
                {input && (
                  <button
                    type="button"
                    className="mr-1 grid h-10 w-10 shrink-0 place-items-center self-center rounded-full text-faint transition-[background-color,color,transform] duration-200 hover:bg-hover hover:text-content active:scale-95"
                    onClick={() => {
                      setInput('');
                      searchHistory.resetActive();
                      inputRef.current?.focus();
                    }}
                    aria-label="清空"
                  >
                    <Icon name="close" className="w-4 h-4" />
                  </button>
                )}
                {/* 主操作按钮：贴合搜索框右端——右侧圆角跟随容器、左侧直角，展开时右下角
                    跟着容器一起改直角；按压改用亮度反馈（缩放会让贴合边缘露出缝隙） */}
                <button
                  type="submit"
                  className={cn(
                    /* 极光渐变主按钮，与 Hero CTA 同一视觉语言 */
                    'aurora-cta btn-primary min-h-[52px] shrink-0 px-5 font-semibold text-white',
                    '!rounded-l-none',
                    searchHistory.visible ? '!rounded-tr-[20px] !rounded-br-none' : '!rounded-r-[20px]'
                  )}
                >
                  <Icon name="search" className="w-4 h-4" />
                  搜索
                </button>
              </div>
            </form>

            {/* 最近搜索：与输入框无缝拼接；浮层不占文档流，出现/消失不会顶动下方内容 */}
            {searchHistory.visible && (
              <SearchHistoryDropdown
                id="home-search-history"
                matches={searchHistory.matches}
                activeIndex={searchHistory.activeIndex}
                onPick={pickHistory}
                onRemove={searchHistory.remove}
                onClearAll={searchHistory.clearAll}
              />
            )}
          </div>
        </section>

        {/* 搜索结果 */}
        {urlQuery && (
          <section aria-label="搜索结果" className="mb-10">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-[15px] text-muted">
                “<span className="font-semibold text-content">{urlQuery}</span>” 的搜索结果
                {isSearching ? (
                  <span className="text-faint">
                    （已就绪 {streamedOutcomes.length}/{selectedSources.length} 个源…）
                  </span>
                ) : (
                  searchQuery.data && (
                    <span className="text-faint">
                      （{filteredGroups.length} 部影片 · {list.length} 条结果{failures.length > 0 && `，${failures.length} 个源失败`}）
                    </span>
                  )
                )}
              </h2>
            </div>

            {list.length > 0 && (
              <div className="mb-4 flex flex-wrap items-center gap-2">
                {([
                  ['all', '全部'],
                  ['movie', '电影'],
                  ['tv', '剧集'],
                  ['anime', '动漫'],
                  ['variety', '综艺'],
                ] as const).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setTypeFilter(k)}
                    data-active={typeFilter === k}
                    aria-pressed={typeFilter === k}
                    className="pill-tab inline-flex min-h-10 items-center rounded-full border border-white/10 bg-white/[0.03] px-3.5 text-[12.5px] text-white/60 hover:border-white/25 hover:text-white"
                  >
                    {label}
                    <span className="ml-1.5 text-[10.5px] tabular-nums text-white/35">{typeCounts[k] ?? 0}</span>
                  </button>
                ))}
              </div>
            )}

            {failures.length > 0 && (
              <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1.5 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs leading-relaxed">
                <span className="text-faint">{isSearching ? '以下源暂时无响应：' : '部分点播源请求失败：'}</span>
                {failures.map((f) => (
                  <span key={f.sourceKey} className={f.timedOut ? 'text-warning' : 'text-faint'}>
                    {f.timedOut ? '⏱' : '✗'} {sourceName(f.sourceKey)}
                    {f.timedOut ? ' 超时' : ''}
                  </span>
                ))}
              </div>
            )}

            {disabledSources.length > 0 && (
              <div className="mb-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-faint">
                {disabledSources.length} 个源因连续超时/失败已暂停参与搜索（临时停用的到期自动恢复，
                长期停用的需在设置中手动恢复）：{disabledSources.map((key) => sourceName(key)).join('、')}
              </div>
            )}

            {offSubscriptionSources.length > 0 && (
              <div className="mb-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-xs leading-relaxed text-faint">
                {offSubscriptionSources.length} 个源所属的订阅已停用，未参与本次搜索（在设置 → 数据源订阅中可重新启用）：
                {offSubscriptionSources.map((key) => sourceName(key)).join('、')}
              </div>
            )}

            {selectedSources.length === 0 ? (
              <NoSourceGuide hasSources={customAPIs.length > 0 || envSources.length > 0} />
            ) : list.length > 0 ? (
              <>
                <div className="grid grid-cols-1 items-start gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
                  {visibleGroups.map((group) => (
                    <AggregatedCard
                      key={group.key}
                      group={group}
                      sources={selectedSources}
                      onOpen={setDetailItem}
                    />
                  ))}
                </div>
                {hasMore && (
                  <div ref={sentinelRef} className="mt-6 flex justify-center">
                    <button className="btn-ghost min-h-11 rounded-full px-6 text-[13px]" onClick={loadMore}>
                      加载更多（还有 {filteredGroups.length - visibleCount} 部）
                    </button>
                  </div>
                )}
              </>
            ) : isSearching ? (
              <ResultsSkeleton />
            ) : (
              <EmptyState
                icon="search"
                title="没有找到匹配的结果"
                description="请尝试其他关键词或更换点播源"
                className="!py-16"
              />
            )}
          </section>
        )}

        {/* 首页推荐（有搜索时隐藏） */}
        {!urlQuery && (
          recommendSource === 'douban' ? (
            <HomeSections onPick={pickTitle} />
          ) : (
            <RecommendSectionLazy onPick={pickTitle} />
          )
        )}
      </main>

      <SiteFooter />

      {detailItem && <DetailModal item={detailItem} onClose={() => setDetailItem(null)} />}
      <BackToTop />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onSubmit={(q) => {
          setPaletteOpen(false);
          setInput(q);
          runSearch(q);
        }}
      />
    </div>
  );
}

function ResultsSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3" aria-hidden>
      {Array.from({ length: 6 }).map((_, i) => (
        // 结构对齐真实结果卡（左侧缩略图 + 右侧文字块），微光扫过代替整块脉冲
        <div key={i} className="card flex h-28 overflow-hidden !rounded-2xl">
          <div className="skeleton w-[105px] shrink-0 bg-chip sm:w-[120px]" />
          <div className="flex-1 space-y-2.5 p-3">
            <div className="skeleton h-4 w-3/4 rounded-full bg-chip" />
            <div className="skeleton h-3 w-1/2 rounded-full bg-chip" />
            <div className="skeleton h-3 w-full rounded-full bg-chip" />
          </div>
        </div>
      ))}
    </div>
  );
}

/** 无点播源 / 未勾选点播源时的引导（替代旧版首屏静默空白） */
function NoSourceGuide({ hasSources = false }: { hasSources?: boolean }) {
  return (
    <div className="mx-auto max-w-lg rounded-[28px] border border-dashed border-white/15 bg-gradient-to-b from-violet-400/[0.07] via-white/[0.02] to-transparent p-8 text-center shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_30px_70px_-36px_rgba(124,92,255,0.7)] sm:p-12">
      <h3 className="mb-2.5 font-display text-lg text-content">{hasSources ? '尚未勾选点播源' : '先添加一个点播源'}</h3>
      <p className="text-sm leading-relaxed text-muted">
        {hasSources ? (
          <>点击右上角「设置」，勾选要参与搜索的点播源后重新搜索。</>
        ) : (
          <>
            LibreTV 不内置任何采集站。点击右上角「设置 → 添加 API」，填入一个
            Apple CMS 采集站地址（如 <code className="text-accent text-xs">https://example.com/api.php/provide/vod</code>），
            勾选后即可开始搜索。
          </>
        )}
      </p>
    </div>
  );
}


/** 顶部阅读进度：极光渐变细线 */
function ScrollProgress() {
  const barRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        const el = barRef.current;
        if (!el) return;
        const h = document.documentElement.scrollHeight - window.innerHeight;
        const p = h > 0 ? Math.min(1, Math.max(0, window.scrollY / h)) : 0;
        // 直接改 transform，不触发 React 重渲染；transform 走合成层不引起重排
        el.style.transform = `scaleX(${p})`;
      });
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    window.addEventListener('resize', update);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, []);
  return <div ref={barRef} className="scroll-progress" aria-hidden />;
}

/** 回到顶部：滚动超过一屏后出现 */
function BackToTop() {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    let raf = 0;
    const update = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setVisible(window.scrollY > window.innerHeight));
    };
    update();
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', update);
    };
  }, []);
  return (
    <button
      type="button"
      aria-label="回到顶部"
      aria-hidden={!visible}
      tabIndex={visible ? 0 : -1}
      onClick={() => {
        const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
      }}
      className={
        'fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] right-5 z-[70] grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-[#0b0d18]/92 text-white/75 shadow-[0_16px_40px_-12px_rgba(124,92,255,.7)] transition-[opacity,transform,color] duration-300 hover:text-white active:scale-95 sm:right-6 ' +
        (visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0')
      }
    >
      <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
        <path d="M12 19V5M5 12l7-7 7 7" />
      </svg>
    </button>
  );
}

/** 全局搜索浮层：Ctrl/Cmd+K 或 / 唤起，回车即搜 */
function CommandPalette({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (q: string) => void;
}) {
  const [q, setQ] = useState('');
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQ('');
    const timer = setTimeout(() => ref.current?.focus(), 30);
    return () => clearTimeout(timer);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="cmd-backdrop fixed inset-0 z-[120] flex animate-fade-in items-start justify-center pt-[12svh] sm:pt-[18vh]"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-xl px-4" role="dialog" aria-modal="true" aria-label="快速搜索">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = q.trim();
            if (v) onSubmit(v);
          }}
          className="overflow-hidden rounded-3xl border border-white/12 bg-[#0b0d18]/95 shadow-[0_30px_80px_-20px_rgba(124,92,255,.6),inset_0_1px_0_rgba(255,255,255,0.1)]"
        >
          <div className="flex min-h-[60px] items-center gap-3 border-b border-white/8 px-5">
            <svg viewBox="0 0 24 24" className="h-4 w-4 text-white/40" fill="none" stroke="currentColor" strokeWidth={2}>
              <circle cx="11" cy="11" r="7" />
              <path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              ref={ref}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索影片、剧集、动漫…"
              aria-label="搜索影片、剧集、动漫"
              className="min-w-0 flex-1 bg-transparent text-base text-white placeholder:text-white/30 focus:outline-none sm:text-[15px]"
              maxLength={100}
            />
            <kbd className="rounded border border-white/15 px-1.5 py-0.5 text-[10px] text-white/40">ESC</kbd>
          </div>
          <div className="flex items-center justify-between px-5 py-2.5 text-[11px] text-white/30">
            <span>回车搜索 · 在 200 个点播源里同时查找</span>
            <span className="hidden sm:inline">/ 或 Ctrl+K 随时唤起</span>
          </div>
        </form>
      </div>
    </div>
  );
}
