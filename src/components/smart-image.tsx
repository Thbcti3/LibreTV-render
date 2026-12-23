'use client';

import { useCallback, useEffect, useState } from 'react';
import { buildImageCandidates } from '@/lib/utils';

interface SmartImageProps {
  /** 原始图片地址（未经代理加工，降级链由本组件按加载方式生成） */
  url?: string;
  mode: 'direct' | 'proxy' | 'custom';
  customProxy?: string;
  alt: string;
  className?: string;
  loading?: 'lazy' | 'eager';
  /** 首屏关键图设 'high'，其余默认 'auto'（配合 lazy 不抢首屏带宽） */
  fetchPriority?: 'high' | 'low' | 'auto';
  /** 候选链耗尽后回调，调用方切换占位图等兜底 UI */
  onExhausted?: () => void;
}

/**
 * 带降级链的封面图组件：direct 模式按 buildImageCandidates 的顺序加载，
 * onError 逐级回退（豆瓣图：直连 → 公共镜像 → 内置代理）；
 * 全部失败后触发 onExhausted 并停止渲染，由调用方展示占位图。
 * referrerPolicy=no-referrer：不向图床暴露来源页，规避部分站点的 Referer 校验。
 */
export function SmartImage({
  url,
  mode,
  customProxy = '',
  alt,
  className,
  loading = 'lazy',
  fetchPriority = 'auto',
  onExhausted,
}: SmartImageProps) {
  const candidates = buildImageCandidates(url, mode, customProxy);
  const [idx, setIdx] = useState(0);
  const [loaded, setLoaded] = useState(false);

  // 地址或加载方式变化时重置降级进度
  useEffect(() => { setIdx(0); setLoaded(false); }, [url, mode, customProxy]);
  useEffect(() => {
    if (idx >= candidates.length) onExhausted?.();
    // 候选数组随 url/mode 变化，length 是充分的稳定信号
  }, [idx, candidates.length, onExhausted]);

  // 兜底：onLoad 因缓存/hydration 时序没触发时，2.8s 后也显示（与 CSS 动画一致）
  useEffect(() => {
    if (loaded) return;
    const t = setTimeout(() => setLoaded(true), 2800);
    return () => clearTimeout(t);
  }, [loaded, idx]);

  const imgRef = useCallback((el: HTMLImageElement | null) => {
    if (el && el.complete) {
      if (el.naturalWidth > 0) setLoaded(true);
      else setIdx((i) => i + 1);
    }
  }, []);

  const src = candidates[idx];
  if (!src) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={imgRef}
      src={src}
      alt={alt}
      className={fetchPriority === 'high' ? className : `smart-img ${className ?? ''}`}
      data-loaded={loaded || undefined}
      onLoad={() => setLoaded(true)}
      loading={loading}
      decoding="async"
      fetchPriority={fetchPriority}
      referrerPolicy="no-referrer"
      onError={() => setIdx((i) => i + 1)}
    />
  );
}
