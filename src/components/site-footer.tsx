'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/components/auth';

/** 上游仓库最新 tag（即最新版本号），用于页脚的更新检测 */
const UPSTREAM_TAGS_API = 'https://api.github.com/repos/LibreSpark/LibreTV/tags?per_page=1';

/** 页脚版本号的更新检测结果；null 表示无需检测（本地 dev 构建） */
type UpstreamUpdate = { status: 'checking' | 'latest' | 'newer'; latest?: string };

/** 点分版本号比较：a 大于 b 返回正数 */
function compareVersions(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

/** 检测上游是否有更新的版本；检测失败或本地构建（dev）时静默返回 null */
function useUpstreamUpdate(current: string | null): UpstreamUpdate | null {
  const [state, setState] = useState<UpstreamUpdate | null>({ status: 'checking' });
  useEffect(() => {
    if (!current || current === 'dev') {
      setState(null);
      return;
    }
    // 按当前版本隔离缓存到 sessionStorage：一次会话最多请求一次 GitHub API
    const cacheKey = `upstream-latest-tag:${current}`;
    const cached = sessionStorage.getItem(cacheKey);
    if (cached) {
      setState(
        compareVersions(cached, current) > 0
          ? { status: 'newer', latest: cached }
          : { status: 'latest' },
      );
      return;
    }
    let alive = true;
    fetch(UPSTREAM_TAGS_API)
      .then((r) => (r.ok ? r.json() : []))
      .then((tags: { name?: string }[]) => {
        const name = tags[0]?.name?.replace(/^v/, '');
        if (!name || !alive) return;
        try {
          sessionStorage.setItem(cacheKey, name);
        } catch {
          /* 隐私模式等场景下缓存不可写，忽略即可 */
        }
        setState(
          compareVersions(name, current) > 0
            ? { status: 'newer', latest: name }
            : { status: 'latest' },
        );
      })
      .catch(() => {
        /* 网络受限 / 触发 GitHub 限流时静默跳过 */
        if (alive) setState(null);
      });
    return () => {
      alive = false;
    };
  }, [current]);
  return state;
}

/** 页脚仓库链接上的悬停提示：显示更新检测结果 */
function UpdateTip({ update }: { update: UpstreamUpdate | null }) {
  const tip =
    update === null
      ? null
      : update.status === 'newer'
        ? `发现新版本 v${update.latest}`
        : update.status === 'latest'
          ? '已是最新版本'
          : '正在检测更新…';
  if (!tip) return null;
  return (
    <span className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-lg border border-line bg-surface-raised px-2.5 py-1.5 text-[11px] text-muted shadow-[0_16px_40px_-16px_rgba(0,0,0,0.8)] group-hover:block">
      {tip}
    </span>
  );
}

/** 全站统一页脚：仓库链接 + 版本号（悬停显示上游更新检测结果） */
export function SiteFooter() {
  const { version } = useAuth();
  const upstreamUpdate = useUpstreamUpdate(version);
  return (
    <footer className="safe-px relative mt-6 pb-[max(2.5rem,env(safe-area-inset-bottom))] pt-12">
      {/* 顶部极光发丝线：两端淡出，替代生硬的整条边框 */}
      <div
        aria-hidden
        className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/45 to-transparent"
      />
      <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-40 bg-[radial-gradient(46%_100%_at_50%_0%,rgba(124,92,255,0.13),transparent_72%)]" />
      <div className="relative flex flex-col items-center gap-2.5 text-center">
        <p className="font-display text-[17px] font-semibold tracking-wide text-muted">
          Libre
          <span className="bg-gradient-to-r from-violet-400 to-cyan-300 bg-clip-text text-transparent">TV</span>
          <span className="ml-2.5 text-[11px] font-normal tracking-[0.22em] text-faint">极光影院 · 发现下一部好片</span>
        </p>
        <p className="flex flex-wrap items-center justify-center gap-x-2 text-xs text-faint">
          <a
            href="https://github.com/LibreSpark/LibreTV"
            target="_blank"
            rel="noopener noreferrer"
            className="group relative inline-flex min-h-10 cursor-help items-center gap-1.5 rounded-full px-2 transition-colors duration-200 hover:text-accent"
          >
            GitHub
            {version && (
              <span className="rounded-full border border-line bg-chip px-2 py-0.5 text-[11px] tabular-nums">
                v{version}
              </span>
            )}
            {version && <UpdateTip update={upstreamUpdate} />}
          </a>
          <span aria-hidden className="h-1 w-1 rounded-full bg-faint/50" />
          <span>AGPL-3.0 License</span>
        </p>
      </div>
    </footer>
  );
}
