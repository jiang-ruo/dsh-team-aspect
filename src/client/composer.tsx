// 对话输入区的「审查」控件：会话级选择。
//
// 位置：注册到 `conversation.input.left`（渲染在权限/计划 chip 组右侧）。
// 外观：与权限 chip 同款——图标 + 文案 + 数量角标 + 展开箭头。
// 交互：点按钮 -> 在按钮上方就地弹出面板（挂到 body，避免祖先 transform 造成错位）；
//       面板是一张切换卡片：左「审查组」、右「审查员」，两边勾选可同时生效，
//       例如「审查组 1 + 不在组 1 的审查员 2」。
// 存储：会话级，按 sessionId 存到宿主（session-selections.json），随时可改。

import { clearSession, loadSession, saveSession } from './api.ts';
import { h, getReact, portal } from './runtime.ts';
import type { Group, Reviewer, SessionSelection } from './types.ts';

/** 面板宽度（定位时要保证不超出视口）。 */
const PANEL_WIDTH = 210;

/** 空选择：本会话还没单独设置时用它（不预先勾任何项）。 */
const EMPTY_SELECTION: SessionSelection = { groupIds: [], reviewerIds: [], excludedInGroup: [] };

/** 这个成员是否在指定组里被单独关掉。 */
function excludedHere(selection: SessionSelection, groupId: string, reviewerId: string): boolean {
  return (selection.excludedInGroup ?? []).some(
    (entry) => entry.groupId === groupId && entry.reviewerId === reviewerId,
  );
}

/**
 * 全局配置下一共有多少审查员会生效（只用于 chip 上的数字）。
 * 全局模式下不往面板里预先勾选，但数字要照实显示。
 */
function globalActiveCount(groups: readonly Group[], reviewers: readonly Reviewer[]): number {
  return reviewers.filter((reviewer) => {
    if (!reviewer.enabled) return false;
    const containing = groups.filter((group) => group.members.includes(reviewer.id));
    if (containing.length === 0) return true;
    return containing.some((group) => group.enabled);
  }).length;
}

/** 显式选择下实际会生效的审查员数（与宿主判定同一套规则）。 */
function selectionActiveCount(
  selection: SessionSelection,
  groups: readonly Group[],
  reviewers: readonly Reviewer[],
): number {
  return reviewers.filter((reviewer) => {
    if (selection.reviewerIds.includes(reviewer.id)) return true;
    return groups.some(
      (group) =>
        group.members.includes(reviewer.id) &&
        selection.groupIds.includes(group.id) &&
        !excludedHere(selection, group.id, reviewer.id),
    );
  }).length;
}

function toggle(list: readonly string[], id: string): string[] {
  return list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];
}

/**
 * 某个审查员此刻是否勾选。
 * - 传了 `ofGroupId`（组展开里）：只看这个组——组已选即勾上，可被「单独关掉」抵消；
 *   不看单个勾选名单，审查员页签的勾选不会让它亮起来。
 * - 不传（审查员页签）：只看单个勾选，不受所属组影响——两个页签互不联动。
 */
function memberChecked(selection: SessionSelection, group: Group | undefined, reviewerId: string): boolean {
  if (!group) return false;
  if (!group.members.includes(reviewerId)) return false;
  if (!selection.groupIds.includes(group.id)) return false;
  return !excludedHere(selection, group.id, reviewerId);
}

/**
 * 切换组展开里的成员：只动「排除名单」，绝不写单个勾选名单。
 * 组未选中时成员行是禁用的（此时组本来就不生效，没有可关的东西）。
 */
function toggleMemberInGroup(
  selection: SessionSelection,
  reviewer: Reviewer,
  group: Group,
): SessionSelection {
  const groupId = group.id;
  const inGroup = group.members.includes(reviewer.id) && selection.groupIds.includes(groupId);
  if (!inGroup) return selection;

  const checked = memberChecked(selection, group, reviewer.id);
  return {
    ...selection,
    excludedInGroup: checked
      ? [...selection.excludedInGroup, { groupId, reviewerId: reviewer.id }]
      : selection.excludedInGroup.filter(
          (entry) => !(entry.groupId === groupId && entry.reviewerId === reviewer.id),
        ),
  };
}

/** 切换审查员页签里的成员：只改「单个勾选」这一份名单，不碰组，也不碰排除名单。 */
function toggleMemberAlone(selection: SessionSelection, reviewer: Reviewer): SessionSelection {
  return {
    ...selection,
    reviewerIds: toggle(selection.reviewerIds, reviewer.id),
  };
}

/** chip 上的盾牌图标（与左侧栏入口同形）。 */
function ChipIcon() {
  return (
    <svg
      width={14}
      height={14}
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

/** chip 上的展开箭头：与权限 chip 一致，默认朝下，展开时旋转 180°。 */
function Chevron({ open }: { open: boolean }) {
  return (
    <svg
      width={12}
      height={12}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 120ms ease' }}
    >
      <path d="M6 9l6 6 6-6" />
    </svg>
  );
}

/** 面板里的一行：名字在左，勾在右；选中打勾，未选中为空。 */
function PickRow({
  label,
  sub,
  checked,
  disabled,
  title,
  onToggle,
}: {
  label: string;
  sub?: string | undefined;
  checked: boolean;
  disabled?: boolean | undefined;
  title?: string | undefined;
  onToggle: () => void;
}) {
  return (
    <button
      className="dta-pick"
      type="button"
      role="checkbox"
      aria-checked={checked}
      disabled={disabled}
      title={title}
      onClick={onToggle}
    >
      <span className="dta-pick-name">{label}</span>
      {sub ? <span className="dta-pick-sub">{sub}</span> : null}
      <span className="dta-pick-mark" aria-hidden>
        {checked ? (
          <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4}
            strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6L9 17l-5-5" />
          </svg>
        ) : null}
      </span>
    </button>
  );
}

/** 输入区里的「审查」控件（会话级）。 */
export function SessionReviewerChip(props: { sessionId?: string }) {
  const { useState, useEffect, useRef, useCallback } = getReact();

  const sessionId = props.sessionId ?? '';
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'groups' | 'reviewers'>('groups');
  const [groups, setGroups] = useState<Group[]>([]);
  const [reviewers, setReviewers] = useState<Reviewer[]>([]);
  const [draft, setDraft] = useState<SessionSelection>(EMPTY_SELECTION);
  const [explicit, setExplicit] = useState(false);
  /** 展开了成员的审查组 id。 */
  const [expanded, setExpanded] = useState<string[]>([]);
  const [error, setError] = useState('');
  const [position, setPosition] = useState<{ left: number; bottom: number } | null>(null);

  const chipRef = useRef<HTMLElement | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);

  /** 拉取宿主状态并铺到面板上。 */
  const reload = useCallback(async () => {
    if (!sessionId) return;
    try {
      const state = await loadSession(sessionId);
      setGroups(state.groups);
      setReviewers(state.reviewers);
      if (state.selection) {
        setDraft(state.selection);
        setExplicit(true);
      } else {
        setDraft(EMPTY_SELECTION);
        setExplicit(false);
      }
      setError('');
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    }
  }, [sessionId]);

  // 一进页面就拉一次：chip 上的数字不能等到点开面板才出现。
  useEffect(() => {
    void reload();
  }, [reload]);

  /** 面板贴着按钮：左边缘对齐，浮在按钮上方。 */
  const placePanel = useCallback(() => {
    const rect = chipRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.max(8, Math.min(rect.left, window.innerWidth - PANEL_WIDTH - 8));
    setPosition({ left, bottom: window.innerHeight - rect.top + 6 });
  }, []);

  const openPanel = () => {
    placePanel();
    setOpen(true);
    void reload();
  };

  // 打开时：点面板外或按 Escape 关闭；滚动 / 改窗口大小后重新贴合按钮。
  useEffect(() => {
    if (!open) return undefined;

    const onPointerDown = (event: Event) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (chipRef.current?.contains(target)) return;
      if (panelRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    const onReflow = () => placePanel();

    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onReflow);
    window.addEventListener('scroll', onReflow, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onReflow);
      window.removeEventListener('scroll', onReflow, true);
    };
  }, [open, placePanel]);

  /** 改动即保存：勾一下立刻落盘，不引入「保存」按钮。 */
  const persist = async (next: SessionSelection) => {
    setDraft(next);
    setExplicit(true);
    if (!sessionId) return;
    try {
      await saveSession(sessionId, next);
      setError('');
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    }
  };

  const resetToGlobal = async () => {
    if (!sessionId) return;
    try {
      await clearSession(sessionId);
      setDraft(EMPTY_SELECTION);
      setExplicit(false);
      setError('');
    } catch (cause) {
      setError(String(cause instanceof Error ? cause.message : cause));
    }
  };

  /** 取消「使用全局配置」：把当前生效集合固化成本会话的显式设置。 */
  const makeExplicit = async () => {
    await persist(EMPTY_SELECTION);
  };

  // 两种模式都用同一个口径：本会话实际会生效的审查员人数。
  const count = explicit
    ? selectionActiveCount(draft, groups, reviewers)
    : globalActiveCount(groups, reviewers);

  return (
    <div className="dta-chip-wrap">
      <button
        ref={chipRef as never}
        className="dta-chip"
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="本会话的审查设置"
        title="本会话启用哪些审查组 / 审查员"
        onClick={() => (open ? setOpen(false) : openPanel())}
      >
        <span className="dta-chip-icon" aria-hidden>
          <ChipIcon />
        </span>
        <span className="dta-chip-label">审查</span>
        {count > 0 ? <span className="dta-chip-badge">{count}</span> : null}
        <span className="dta-chip-chevron" aria-hidden>
          <Chevron open={open} />
        </span>
      </button>

      {portal(
        open && position ? (
          <div
            ref={panelRef as never}
            className="dta-pop"
            role="dialog"
            aria-label="本会话审查设置"
            style={{ left: `${position.left}px`, bottom: `${position.bottom}px`, width: `${PANEL_WIDTH}px` }}
          >
            <div className={explicit ? 'dta-pop-main' : 'dta-pop-main dta-pop-main-off'}>
              <div className="dta-tabs" role="tablist">
                <button
                  className={tab === 'groups' ? 'dta-tab dta-tab-on' : 'dta-tab'}
                  type="button"
                  role="tab"
                  aria-selected={tab === 'groups'}
                  disabled={!explicit}
                  onClick={() => setTab('groups')}
                >
                  审查组{` (${draft.groupIds.length})`}
                </button>
                <button
                  className={tab === 'reviewers' ? 'dta-tab dta-tab-on' : 'dta-tab'}
                  type="button"
                  role="tab"
                  aria-selected={tab === 'reviewers'}
                  disabled={!explicit}
                  onClick={() => setTab('reviewers')}
                >
                  审查员{` (${draft.reviewerIds.length})`}
                </button>
              </div>

              <div className="dta-pop-body">
                {tab === 'groups' ? (
                  groups.length === 0 ? (
                    <div className="dta-empty">还没有审查组</div>
                  ) : (
                    groups.map((group) => {
                      const members = group.members
                        .map((memberId) => reviewers.find((reviewer) => reviewer.id === memberId))
                        .filter((reviewer): reviewer is Reviewer => reviewer !== undefined);
                      const isOpen = expanded.includes(group.id);
                      return (
                        <div className="dta-group" key={group.id}>
                          <div className="dta-group-head">
                            <PickRow
                              label={group.name}
                              checked={draft.groupIds.includes(group.id)}
                              disabled={!explicit}
                              title={group.enabled ? undefined : '全局默认停用；本会话勾选即生效'}
                              onToggle={() => void persist({ ...draft, groupIds: toggle(draft.groupIds, group.id) })}
                            />
                            <button
                              className="dta-expand"
                              type="button"
                              aria-expanded={isOpen}
                              aria-label={isOpen ? '收起成员' : '展开成员'}
                              title={isOpen ? '收起成员' : '展开成员'}
                              disabled={!explicit || members.length === 0}
                              onClick={() =>
                                setExpanded(
                                  isOpen ? expanded.filter((id) => id !== group.id) : [...expanded, group.id],
                                )
                              }
                            >
                              <Chevron open={isOpen} />
                            </button>
                          </div>

                          {isOpen ? (
                            members.length === 0 ? (
                              <div className="dta-empty dta-empty-tight">该组还没有成员</div>
                            ) : (
                              members.map((reviewer) => (
                                <div className="dta-member" key={reviewer.id}>
                                  <PickRow
                                    label={reviewer.name}
                                    checked={memberChecked(draft, group, reviewer.id)}
                                    disabled={!explicit || !draft.groupIds.includes(group.id)}
                                    title={
                                      draft.groupIds.includes(group.id)
                                        ? '在本会话里单独关掉这个成员'
                                        : '先勾选这个审查组，才能单独调整成员'
                                    }
                                    onToggle={() => void persist(toggleMemberInGroup(draft, reviewer, group))}
                                  />
                                </div>
                              ))
                            )
                          ) : null}
                        </div>
                      );
                    })
                  )
                ) : reviewers.length === 0 ? (
                  <div className="dta-empty">还没有审查员</div>
                ) : (
                  reviewers.map((reviewer) => (
                    <PickRow
                      key={reviewer.id}
                      label={reviewer.name}
                      checked={memberChecked(draft, undefined, reviewer.id)}
                      disabled={!explicit}
                      title="这里只控制单独勾选"
                      onToggle={() => void persist(toggleMemberAlone(draft, reviewer))}
                    />
                  ))
                )}
              </div>
            </div>

            <div className="dta-pop-foot">
              {error ? <span className="dta-error">{error}</span> : null}
              <label className="dta-foot-check" title="勾选后本会话沿用全局启用状态，不再单独设置">
                <input
                  type="checkbox"
                  checked={!explicit}
                  onChange={() => (explicit ? void resetToGlobal() : void makeExplicit())}
                />
                <span>使用全局配置</span>
              </label>
            </div>
          </div>
        ) : null,
      )}
    </div>
  );
}
