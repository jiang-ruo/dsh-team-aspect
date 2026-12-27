// 左侧栏「审查」页：看板布局——审查员在左，审查组在右。
// 配弹窗式添加与删除确认。

import { request } from './api.ts';
import { describeTarget, describeTool } from './describe.ts';
import { h, getReact } from './runtime.ts';
import { EMPTY_DRAFT } from './types.ts';
import type { Draft, Group, Reviewer } from './types.ts';
import { ReviewerForm } from './ui.tsx';
import type { ReactNode } from 'react';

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

/** 启用开关：列表行里统一用它，文案固定为「全局启用」。 */
function EnableSwitch({
  checked,
  busy,
  onChange,
  title,
}: {
  checked: boolean;
  busy: boolean;
  onChange: () => void;
  title: string;
}) {
  return (
    <label className="dta-switch" title={title}>
      <input type="checkbox" checked={checked} disabled={busy} onChange={onChange} aria-label="全局启用" />
      <span className="dta-switch-track" aria-hidden />
      <span>全局启用</span>
    </label>
  );
}

function GroupRow({
  group,
  count,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  group: Group;
  count: number;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="dta-row">
      <div className="dta-row-main">
        <div className="dta-row-name">{group.name}</div>
        <div className="dta-row-sub">{count} 位审查员</div>
      </div>
      <EnableSwitch
        checked={group.enabled}
        busy={busy}
        onChange={onToggle}
        title="全局启用：关闭后组内审查员整体不生效"
      />
      <button className="dta-btn" type="button" disabled={busy} onClick={onEdit}>
        编辑
      </button>
      <button className="dta-btn dta-btn-danger" type="button" disabled={busy} onClick={onDelete}>
        删除
      </button>
    </div>
  );
}

function ReviewerRow({
  reviewer,
  busy,
  onToggle,
  onEdit,
  onDelete,
}: {
  reviewer: Reviewer;
  busy: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const tools = reviewer.trigger.tools.length === 0 ? '任意工具' : reviewer.trigger.tools.map(describeTool).join(' + ');
  const targets = reviewer.targets.length === 0 ? '所有会话和成员' : reviewer.targets.map(describeTarget).join(' + ');

  return (
    <div className="dta-row">
      <div className="dta-row-main">
        <div className="dta-row-name">{reviewer.name}</div>
        <div className="dta-row-sub">
          {tools} · {targets}
        </div>
      </div>
      <EnableSwitch
        checked={reviewer.enabled}
        busy={busy}
        onChange={onToggle}
        title="全局启用：开启后对所有会话与成员生效"
      />
      <button className="dta-btn" type="button" disabled={busy} onClick={onEdit}>
        编辑
      </button>
      <button className="dta-btn dta-btn-danger" type="button" disabled={busy} onClick={onDelete}>
        删除
      </button>
    </div>
  );
}

/** 待删除目标：审查员与审查组共用同一个确认框。 */
interface PendingDelete {
  kind: 'reviewer' | 'group';
  id: string;
  name: string;
}

/** 看板的一列：标题 + 计数 + 右上角操作 + 可独立滚动的列表。 */
function BoardColumn({
  title,
  meta,
  actionLabel,
  onAction,
  children,
}: {
  title: string;
  meta: string;
  actionLabel: string;
  onAction: () => void;
  children: ReactNode;
}) {
  return (
    <section className="dta-section dta-column">
      <div className="dta-section-head">
        <span className="dta-section-title">
          {title}
          <span className="dta-section-meta">{meta}</span>
        </span>
        <button className="dta-add" type="button" onClick={onAction}>
          {actionLabel}
        </button>
      </div>
      <div className="dta-column-body">{children}</div>
    </section>
  );
}

/** 管理页主体：看板（左审查员 / 右审查组）。 */
export function ManagementPage() {
  const { useState, useEffect, useCallback } = getReact();

  const [reviewers, setReviewers] = useState<Reviewer[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [formOpen, setFormOpen] = useState(false);
  /** 正在编辑的审查员 id；null 表示新建。 */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT);
  const [formError, setFormError] = useState('');
  /** 删除必须二次确认。 */
  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  /** 审查组弹窗：id 为空表示新建；memberIds 是该组应包含的审查员。 */
  const [groupDraft, setGroupDraft] = useState<{ id?: string; name: string; memberIds: string[] } | null>(null);
  const [groupError, setGroupError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const state = await request('GET');
      setReviewers(state.reviewers);
      setGroups(state.groups);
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

  const apply = (state: { reviewers: Reviewer[]; groups: Group[] }) => {
    setReviewers(state.reviewers);
    setGroups(state.groups);
  };

  const submit = async () => {
    setBusy(true);
    setFormError('');
    try {
      apply(
        await request('POST', {
          action: 'save',
          ...(editingId ? { id: editingId } : {}),
          reviewer: {
            name: draft.name,
            purpose: draft.purpose,
            criteria: draft.criteria,
            trigger: { tools: draft.tools },
            targets: draft.targets,
            enabled: draft.enabled,
          },
        }),
      );
      setDraft(EMPTY_DRAFT);
      setEditingId(null);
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
      apply(await request('POST', { action: 'toggle', id: reviewer.id, enabled: !reviewer.enabled }));
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  const toggleGroup = async (group: Group) => {
    setBusy(true);
    try {
      apply(await request('POST', { action: 'toggle-group', id: group.id, enabled: !group.enabled }));
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    const target = pendingDelete;
    if (!target) return;
    setBusy(true);
    try {
      apply(
        await request('POST', {
          action: target.kind === 'group' ? 'delete-group' : 'delete',
          id: target.id,
        }),
      );
      setPendingDelete(null);
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  /** 保存审查组：新建与编辑共用，成员按「组拉人」语义同步。 */
  const submitGroup = async () => {
    const current = groupDraft;
    if (!current) return;

    const name = current.name.trim();
    if (!name) {
      setGroupError('组名不能为空');
      return;
    }
    if (groups.some((group) => group.name === name && group.id !== current.id)) {
      setGroupError('已有同名的组');
      return;
    }

    const existing = current.id ? groups.find((group) => group.id === current.id) : undefined;
    setBusy(true);
    try {
      apply(
        await request('POST', {
          action: 'save-group',
          ...(current.id ? { id: current.id } : {}),
          group: { name, enabled: existing?.enabled ?? false },
          reviewerIds: current.memberIds,
        }),
      );
      setGroupDraft(null);
      setGroupError('');
    } catch (cause) {
      setGroupError(String(cause instanceof Error ? cause.message : cause));
    } finally {
      setBusy(false);
    }
  };

  /** 组弹窗里勾选/取消某个审查员。 */
  const toggleMember = (reviewerId: string) => {
    setGroupDraft((current) => {
      if (!current) return current;
      const memberIds = current.memberIds.includes(reviewerId)
        ? current.memberIds.filter((id) => id !== reviewerId)
        : [...current.memberIds, reviewerId];
      return { ...current, memberIds };
    });
  };

  const toDraft = (reviewer: Reviewer): Draft => ({
    name: reviewer.name,
    purpose: reviewer.purpose,
    criteria: reviewer.criteria,
    enabled: reviewer.enabled,
    tools: reviewer.trigger.tools,
    toolValue: reviewer.trigger.tools[0]?.pattern ?? '',
    targets: reviewer.targets,
    targetKind: 'describe',
    targetValue: '',
  });

  return (
    <div className="dta-page">
      <header className="dta-head">
        <h1 className="dta-title">审查</h1>
        <p className="dta-subtitle">
          命中审查员触发条件的工具调用会交给判定器判断，判为违反即拒绝，并留下记录。
        </p>
      </header>
      <div className="dta-body">
        <div className="dta-board">
          <BoardColumn
            title="审查员"
            meta={`${reviewers.length} 位`}
            actionLabel="＋ 添加审查员"
            onAction={() => {
              setDraft(EMPTY_DRAFT);
              setEditingId(null);
              setFormError('');
              setFormOpen(true);
            }}
          >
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
                  onEdit={() => {
                    setDraft(toDraft(reviewer));
                    setEditingId(reviewer.id);
                    setFormError('');
                    setFormOpen(true);
                  }}
                  onDelete={() => setPendingDelete({ kind: 'reviewer', id: reviewer.id, name: reviewer.name })}
                />
              ))
            )}
          </BoardColumn>

          <BoardColumn
            title="审查组"
            meta={`${groups.length} 组`}
            actionLabel="＋ 新建审查组"
            onAction={() => {
              setGroupDraft({ name: '', memberIds: [] });
              setGroupError('');
            }}
          >
            {loading ? (
              <div className="dta-empty dta-empty-center">加载中…</div>
            ) : groups.length === 0 ? (
              <div className="dta-empty dta-empty-center">还没有审查组</div>
            ) : (
              groups.map((group) => (
                <GroupRow
                  key={group.id}
                  group={group}
                  count={reviewers.filter((reviewer) => reviewer.groupId === group.id).length}
                  busy={busy}
                  onToggle={() => void toggleGroup(group)}
                  onEdit={() => {
                    setGroupDraft({
                      id: group.id,
                      name: group.name,
                      memberIds: reviewers
                        .filter((reviewer) => reviewer.groupId === group.id)
                        .map((reviewer) => reviewer.id),
                    });
                    setGroupError('');
                  }}
                  onDelete={() => setPendingDelete({ kind: 'group', id: group.id, name: group.name })}
                />
              ))
            )}
          </BoardColumn>
        </div>

        {error ? <div className="dta-empty dta-error">{error}</div> : null}
      </div>

      {formOpen ? (
        <ReviewerForm
          title={editingId ? '编辑审查员' : '添加审查员'}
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

      {groupDraft ? (
        <div className="dta-overlay" onClick={() => setGroupDraft(null)}>
          <div
            className="dta-modal"
            style={{ width: 'min(480px, 100%)' }}
            onClick={(event: { stopPropagation: () => void }) => event.stopPropagation()}
          >
            <div className="dta-modal-head">
              <span className="dta-modal-title">{groupDraft.id ? '编辑审查组' : '新建审查组'}</span>
            </div>
            <div className="dta-modal-body">
              <input
                className="dta-input"
                placeholder="组名，例如：写文件前必审"
                value={groupDraft.name}
                autoFocus
                onChange={(event: { target: { value: string } }) =>
                  setGroupDraft((current) => (current ? { ...current, name: event.target.value } : current))
                }
              />

              <div className="dta-hint">
                组内审查员（已选 {groupDraft.memberIds.length} 位）。
                勾选会把审查员移入本组，取消勾选会把它移出本组。
              </div>
              <div className="dta-check-list">
                {reviewers.length === 0 ? (
                  <div className="dta-empty">还没有审查员，先去左边添加</div>
                ) : (
                  reviewers.map((reviewer) => {
                    const other = reviewer.groupId && reviewer.groupId !== groupDraft.id
                      ? groups.find((group) => group.id === reviewer.groupId)?.name
                      : undefined;
                    return (
                      <label className="dta-check-item" key={reviewer.id}>
                        <input
                          type="checkbox"
                          checked={groupDraft.memberIds.includes(reviewer.id)}
                          onChange={() => toggleMember(reviewer.id)}
                        />
                        <span className="dta-check-name">{reviewer.name}</span>
                        {other ? <span className="dta-section-meta">现属：{other}</span> : null}
                      </label>
                    );
                  })
                )}
              </div>

              {!groupDraft.id ? <p className="dta-hint">新建的组默认不启用；开启后组内审查员才生效。</p> : null}
              {groupError ? <span className="dta-error">{groupError}</span> : null}
            </div>
            <div className="dta-modal-foot">
              <button className="dta-btn" type="button" onClick={() => setGroupDraft(null)}>
                取消
              </button>
              <button className="dta-primary" type="button" disabled={busy} onClick={() => void submitGroup()}>
                保存
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingDelete ? (
        <div className="dta-overlay" onClick={() => setPendingDelete(null)}>
          <div
            className="dta-modal"
            style={{ width: 'min(420px, 100%)' }}
            onClick={(event: { stopPropagation: () => void }) => event.stopPropagation()}
          >
            <div className="dta-modal-head">
              <span className="dta-modal-title">
                删除{pendingDelete.kind === 'group' ? '审查组' : '审查员'}？
              </span>
            </div>
            <div className="dta-modal-body">
              <p className="dta-hint">将删除「{pendingDelete.name}」，此操作不可撤销。</p>
            </div>
            <div className="dta-modal-foot">
              <button className="dta-btn" type="button" onClick={() => setPendingDelete(null)}>
                取消
              </button>
              <button className="dta-btn dta-btn-danger" type="button" disabled={busy} onClick={() => void confirmDelete()}>
                删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
