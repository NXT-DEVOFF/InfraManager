import type { CSSProperties, ReactNode } from 'react';
import { AlertTriangle, LoaderCircle } from 'lucide-react';
import type { HealthStatus, IntegrationKind } from '../../shared/types';
import { KIND_META, kindStyle } from '../catalog';
import { clampPercent, healthMeta, type Tone } from '../lib/format';

export function Spinner({ size = 16, className = '' }: { size?: number; className?: string }) {
  return <LoaderCircle size={size} className={`spin ${className}`.trim()} aria-hidden="true" />;
}

export function StatusPill({ status, label, compact = false }: { status: HealthStatus | 'pending'; label?: string; compact?: boolean }) {
  const meta = healthMeta(status);
  return (
    <span className={`status-pill tone-${meta.tone} ${compact ? 'status-pill-compact' : ''}`}>
      <span className={`status-dot ${status === 'offline' ? 'dot-offline' : ''}`} />
      {label ?? meta.label}
    </span>
  );
}

export interface BadgeProps {
  tone?: Tone;
  children: ReactNode;
  icon?: ReactNode;
  className?: string;
}

export function Badge({ tone = 'neutral', children, icon, className = '' }: BadgeProps) {
  return (
    <span className={`badge tone-${tone} ${className}`.trim()}>
      {icon}
      {children}
    </span>
  );
}

export function KindIcon({ kind, size = 'md' }: { kind: IntegrationKind; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  const meta = KIND_META[kind];
  const Icon = meta.icon;
  return (
    <span className={`kind-icon kind-icon-${size}`} style={kindStyle(meta.color)}>
      <Icon size={size === 'sm' ? 14 : size === 'md' ? 18 : size === 'lg' ? 22 : 28} strokeWidth={1.9} />
    </span>
  );
}

export function Meter({
  percent,
  tone = 'auto',
  thin = false,
  className = '',
}: {
  percent: number | null | undefined;
  tone?: Tone | 'auto';
  thin?: boolean;
  className?: string;
}) {
  const safe = percent === null || percent === undefined ? 0 : clampPercent(percent);
  let resolved: Tone | 'ok' | 'idle';
  if (tone === 'auto') resolved = safe >= 90 ? 'danger' : safe >= 75 ? 'warning' : safe >= 1 ? 'ok' : 'idle';
  else resolved = tone;
  return (
    <div
      className={`meter meter-${resolved} ${thin ? 'meter-thin' : ''} ${className}`.trim()}
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(safe)}
    >
      <span style={{ width: `${safe}%` }} />
    </div>
  );
}

export function MetricBar({
  label,
  value,
  sub,
  percent,
  tone = 'auto',
}: {
  label: string;
  value: string;
  sub?: string;
  percent: number | null | undefined;
  tone?: Tone | 'auto';
}) {
  return (
    <div className="metric-bar">
      <div className="metric-bar-head">
        <span className="metric-bar-label">{label}</span>
        <span className="metric-bar-value">{value}</span>
      </div>
      <Meter percent={percent} tone={tone} thin />
      {sub ? <div className="metric-bar-sub">{sub}</div> : null}
    </div>
  );
}

export function Skeleton({ width, height = 14, radius = 8, className = '' }: { width?: string | number; height?: number; radius?: number; className?: string }) {
  const style: CSSProperties = { width: width ?? '100%', height, borderRadius: radius };
  return <span className={`skeleton ${className}`.trim()} style={style} aria-hidden="true" />;
}

export function SkeletonCard() {
  return (
    <div className="card skeleton-card">
      <div className="row gap-12">
        <Skeleton width={44} height={44} radius={13} />
        <div className="grow">
          <Skeleton width="48%" height={15} />
          <div style={{ height: 8 }} />
          <Skeleton width="30%" height={11} />
        </div>
      </div>
      <div style={{ height: 22 }} />
      <Skeleton width="72%" height={26} />
      <div style={{ height: 10 }} />
      <Skeleton width="55%" height={12} />
      <div style={{ height: 22 }} />
      <Skeleton width="100%" height={6} />
    </div>
  );
}

export function InlineNotice({
  tone = 'info',
  title,
  children,
  action,
}: {
  tone?: Tone;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className={`inline-notice tone-${tone}`}>
      <AlertTriangle size={17} className="inline-notice-icon" aria-hidden="true" />
      <div className="grow">
        {title ? <div className="inline-notice-title">{title}</div> : null}
        <div className="inline-notice-body">{children}</div>
      </div>
      {action ? <div className="inline-notice-action">{action}</div> : null}
    </div>
  );
}

export function Card({
  children,
  className = '',
  as: Tag = 'div',
  ...rest
}: {
  children: ReactNode;
  className?: string;
  as?: 'div' | 'section' | 'article';
} & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <Tag className={`card ${className}`.trim()} {...rest}>
      {children}
    </Tag>
  );
}

export function SectionHeader({
  title,
  subtitle,
  icon,
  actions,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="section-header">
      <div className="section-header-left">
        {icon ? <span className="section-header-icon">{icon}</span> : null}
        <div>
          <h2 className="section-title">{title}</h2>
          {subtitle ? <p className="section-subtitle">{subtitle}</p> : null}
        </div>
      </div>
      {actions ? <div className="section-header-actions">{actions}</div> : null}
    </div>
  );
}

export function StatCard({
  label,
  value,
  sub,
  icon,
  tone = 'neutral',
  loading = false,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon: ReactNode;
  tone?: Tone;
  loading?: boolean;
}) {
  return (
    <div className={`stat-card tone-border-${tone}`}>
      <div className="stat-card-top">
        <span className="stat-card-label">{label}</span>
        <span className={`stat-card-icon tone-${tone}`}>{icon}</span>
      </div>
      {loading ? (
        <>
          <Skeleton width={72} height={26} />
          <div style={{ height: 8 }} />
          <Skeleton width="60%" height={11} />
        </>
      ) : (
        <>
          <div className="stat-card-value">{value}</div>
          {sub ? <div className="stat-card-sub">{sub}</div> : null}
        </>
      )}
    </div>
  );
}

export function EmptyBlock({
  icon,
  title,
  text,
  action,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-block">
      <div className="empty-block-icon">{icon}</div>
      <h3>{title}</h3>
      <p>{text}</p>
      {action ? <div className="empty-block-action">{action}</div> : null}
    </div>
  );
}
