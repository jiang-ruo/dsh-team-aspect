// 左侧栏「审查」页：审查员列表 + 弹窗式添加。

import { request } from './api.ts';
import { describeTarget, describeTool } from './describe.ts';
import { h, getReact } from './runtime.ts';
import { EMPTY_DRAFT } from './types.ts';
import type { Draft, Reviewer } from './types.ts';
import { ReviewerForm } from './ui.tsx';

/** 左侧栏图标。 */
export function SidebarIcon({ size = 16 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M12 3l7 3v5.5c0 4.2-2.9 7.6-7 9.5-4.1-1.9-7-5.3-7-9.5V6l7-3z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}

function ReviewerRow({
  reviewer,
  onToggle,
  onDelete,
  busy,
}: {
  reviewer: Reviewer;
  onToggle: () => void;
  onDelete: () => void;
  busy: boolean;
}) {
  const tools = reviewer.trigger.tools.length === 0 ? '任意工具' : reviewer.trigger.tools.map(describeTool).join(' + ');
  const args = reviewer.trigger.match ? `，参数匹配 ${reviewer.trigger.match}` : '';
  const targets = reviewer.targets.length === 0 ? '所有会话和成员' : reviewer.targets.map(describeTarget).join(' + ');

  return (
    <div className="dta-row">
      <div className="dta-row-main">
        <div className="dta-row-name">{reviewer.name}</div>
        <div className="dta-row-sub">
          {tools}
          {args} · {targets}
        </div>
      </div>
      <span className="dta-badge">{reviewer.enabled ? '启用' : '停用'}</span>
      <button className="dta-btn" type="button" disabled={busy} onClick={onToggle}>
        {reviewer.enabled ? '停用' : '启用'}
      </button>
      <button className="dta-btn dta-btn-danger" type="button" disabled={busy} onClick={onDelete}>
        删除
      </button>
    </div>
  );
}

/** 管理页主体：审查员列表 + 弹窗式添加。 */
export function ManagementPage() {
  const { useState, useEffect, useCallback } = getReact();

  const [reviewers, setReviewers] = useState<Reviewer[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState('');

  const refresh = useCallback(async () => {
    try {
      setReviewers(await request('GET'));
      setError('');
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const submit = async () => {
    setBusy(true);
    setFormError('');
    try {
      setReviewers(
        await request('POST', {
          action: 'save',
          reviewer: {
            name: draft.name,
            purpose: draft.purpose,
            criteria: draft.criteria,
            trigger: { tools: draft.tools, match: draft.match },
            targets: draft.targets,
            enabled: draft.enabled,
          },
        }),
      );
      setDraft(EMPTY_DRAFT);
      setFormOpen(false);
    } catch (cause) {
      setFormError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (reviewer: Reviewer) => {
    setBusy(true);
    try {
      setReviewers(await request('POST', { action: 'toggle', id: reviewer.id, enabled: !reviewer.enabled }));
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (reviewer: Reviewer) => {
    setBusy(true);
    try {
      setReviewers(await request('POST', { action: 'delete', id: reviewer.id }));
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dta-page">
      <header className="dta-head">
        <h1 className="dta-title">审查</h1>
        <p className="dta-subtitle">
          命中审查员触发条件的工具调用会交给判定器判断，判为违反即拒绝，并留下记录。
        </p>
      </header>
      <div className="dta-body">
        <section className="dta-section">
          <div className="dta-section-head">
            <span className="dta-section-title">
              审查员<span className="dta-section-meta">{reviewers.length} 位</span>
            </span>
            <button
              className="dta-add"
              type="button"
              onClick={() => {
                setDraft(EMPTY_DRAFT);
                setFormError('');
                setFormOpen(true);
              }}
            >
              ＋ 添加审查员
            </button>
          </div>

          {loading ? (
            <div className="dta-empty dta-empty-center">加载中…</div>
          ) : reviewers.length === 0 ? (
            <div className="dta-empty dta-empty-center">还没有审查员</div>
          ) : (
            reviewers.map((reviewer) => (
              <ReviewerRow
                key={reviewer.id}
                reviewer={reviewer}
                busy={busy}
                onToggle={() => void toggle(reviewer)}
                onDelete={() => void remove(reviewer)}
              />
            ))
          )}

          {error ? <div className="dta-empty dta-error">{error}</div> : null}
        </section>
      </div>

      {formOpen ? (
        <ReviewerForm
          draft={draft}
          onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
          onSubmit={() => void submit()}
          onCancel={() => {
            setFormOpen(false);
            setFormError('');
          }}
          busy={busy}
          error={formError}
        />
      ) : null}
    </div>
  );
}
