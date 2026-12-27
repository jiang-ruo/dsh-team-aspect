// dsh-team-aspect 浏览器端（client）入口：左侧栏「审查」页。
//
// 同一个面板 id 同时注册到 `main`（页面）与 `sidebar.panellist`（左侧栏图标），
// 侧栏按钮由框架托管，点击切到本页。
//
// 页面内容：审查员列表 + 弹窗式「添加审查员」。数据走宿主接口
// `/plugins/dsh-team-aspect/reviewers`。
//
// 范围类字段（触发工具、目标范围）都是集合，条目可以是名字匹配或自然语言描述；
// 空集合表示"任意"——不用通配符表达"任意"。
//
// 整份代码必须包在 IIFE 里：这些 bundle 以经典脚本在全局作用域执行，顶层
// `const`/`function` 声明会与其它插件撞名并直接抛错，注册就不会发生
// （表现为 "loaded without registering ... via __ModuleLoader__.load"）。

(() => {
  /** 面板 / 侧栏行的唯一 id，等于插件包名。 */
  const PANEL_ID = 'dsh-team-aspect';
  /** 审查员接口路径。 */
  const API = '/plugins/dsh-team-aspect/reviewers';

  const STYLES = `
.dta-page { display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--dsw-alias-label-primary); }
.dta-head { padding: 18px 24px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dta-title { margin: 0; font-size: 16px; font-weight: 600; }
.dta-subtitle { margin: 6px 0 0; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dta-body { padding: 16px 24px 24px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; }
.dta-section { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.dta-section-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 10px 14px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dta-section-title { font-size: 13px; font-weight: 600; }
.dta-section-meta { font-size: 11px; color: var(--dsw-alias-label-tertiary); margin-left: 6px; }
.dta-add { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; padding: 3px 10px; border-radius: 7px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-primary); }
.dta-add:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dta-empty { padding: 18px 14px; font-size: 12px; line-height: 1.7; color: var(--dsw-alias-label-secondary); }
.dta-empty-center { display: flex; align-items: center; justify-content: center; min-height: 220px; text-align: center; color: var(--dsw-alias-label-tertiary); }
.dta-overlay { position: fixed; inset: 0; z-index: 60; display: flex; align-items: center; justify-content: center;
  background: var(--dsw-alias-bg-mask-1); padding: 24px; }
.dta-modal { width: min(600px, 100%); max-height: 82vh; overflow-y: auto; border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-1); box-shadow: var(--dsw-elevation-prominent); }
.dta-modal-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dta-modal-title { font-size: 13px; font-weight: 600; }
.dta-modal-body { padding: 14px 16px; display: grid; gap: 10px; }
.dta-modal-foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 12px 16px;
  border-top: 1px solid var(--dsw-alias-border-l1); }
.dta-row { display: flex; align-items: center; gap: 10px; padding: 10px 14px; font-size: 12px; }
.dta-row + .dta-row { border-top: 1px solid var(--dsw-alias-border-l1); }
.dta-row-main { flex: 1; min-width: 0; }
.dta-row-name { font-size: 12px; }
.dta-row-sub { font-size: 11px; color: var(--dsw-alias-label-tertiary); margin-top: 2px; }
.dta-badge { font-size: 11px; padding: 1px 6px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); color: var(--dsw-alias-label-tertiary); }
.dta-btn { font-size: 11px; padding: 2px 8px; border-radius: 6px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-secondary); }
.dta-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dta-btn-danger:hover { border-color: var(--dsw-alias-state-danger-primary); color: var(--dsw-alias-state-danger-primary); }
.dta-field { display: grid; gap: 4px; }
.dta-label { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dta-hint { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dta-input, .dta-textarea, .dta-select { width: 100%; box-sizing: border-box; font: inherit; font-size: 12px; padding: 6px 8px;
  border-radius: 7px; border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dta-textarea { min-height: 56px; resize: vertical; }
.dta-input::placeholder, .dta-textarea::placeholder { color: var(--dsw-alias-label-tertiary); opacity: 1; }
.dta-collapse { border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px; background: var(--dsw-alias-bg-layer-2); }
.dta-collapse-summary { display: flex; align-items: baseline; gap: 8px; padding: 8px 10px; font-size: 12px; cursor: pointer; list-style: none; }
.dta-collapse-summary::-webkit-details-marker { display: none; }
.dta-collapse-summary::marker { content: ''; }
.dta-collapse-title { font-weight: 600; }
.dta-collapse-meta { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dta-collapse-body { padding: 0 10px 10px; }
.dta-form-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.dta-spec-list { display: grid; gap: 6px; }
.dta-spec-row { display: flex; align-items: center; gap: 8px; width: 100%; box-sizing: border-box;
  padding: 6px 8px; font-size: 12px; border-radius: 7px;
  border: 1px solid var(--dsw-alias-border-l2); background: var(--dsw-alias-bg-layer-2); color: var(--dsw-alias-label-primary); }
.dta-spec-row-empty { border-style: dashed; background: transparent; color: var(--dsw-alias-label-tertiary); }
.dta-spec-text { flex: 1; min-width: 0; overflow-wrap: anywhere; }
.dta-spec-x { cursor: pointer; border: none; background: transparent; color: var(--dsw-alias-label-tertiary); font-size: 12px; line-height: 1; padding: 2px 4px; }
.dta-spec-x:hover { color: var(--dsw-alias-state-danger-primary); }
.dta-spec-add { display: flex; gap: 6px; }
.dta-spec-add .dta-select { width: 130px; flex: none; }
.dta-spec-add-block { display: grid; grid-template-columns: 1fr auto; gap: 6px; }
.dta-spec-add-block .dta-select { grid-column: 1 / -1; width: 100%; }
.dta-spec-add-block .dta-textarea { grid-column: 1 / 2; width: 100%; }
.dta-spec-add-block .dta-btn { grid-column: 2 / 3; align-self: end; }
.dta-primary { font-size: 12px; padding: 4px 12px; border-radius: 7px; cursor: pointer;
  border: 1px solid var(--dsw-alias-button-primary-fill); background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.dta-primary:disabled { opacity: .6; cursor: default; }
.dta-error { font-size: 11px; color: var(--dsw-alias-state-danger-primary); }
`;

  /** 触发工具条目。 */
  type ToolSpec = { kind: 'name'; pattern: string } | { kind: 'describe'; text: string };

  /** 目标范围条目。 */
  type TargetSpec =
    | { kind: 'all' }
    | { kind: 'root' }
    | { kind: 'subagents' }
    | { kind: 'name'; pattern: string }
    | { kind: 'describe'; text: string };

  type TargetKind = 'name' | 'describe' | 'root' | 'subagents' | 'all';

  interface Reviewer {
    id: string;
    name: string;
    purpose: string;
    criteria: string;
    trigger: { tools: ToolSpec[]; match: string };
    targets: TargetSpec[];
    enabled: boolean;
    createdAt: string;
  }

  interface Draft {
    name: string;
    purpose: string;
    criteria: string;
    match: string;
    enabled: boolean;
    tools: ToolSpec[];
    toolValue: string;
    targets: TargetSpec[];
    targetKind: TargetKind;
    targetValue: string;
  }

  const EMPTY_DRAFT: Draft = {
    name: '',
    purpose: '',
    criteria: '',
    match: '',
    enabled: true,
    tools: [],
    toolValue: '',
    targets: [],
    targetKind: 'describe',
    targetValue: '',
  };

  const TARGET_CHOICES: { value: TargetKind; label: string }[] = [
    { value: 'root', label: '主会话' },
    { value: 'subagents', label: '团队其它成员' },
    { value: 'name', label: '指定成员' },
    { value: 'describe', label: '提示词描述审查对象(可随成员动态添加)' },
  ];

  /** 与宿主 reviewers/model.ts 的 describeTools 保持一致。 */
  function describeTool(spec: ToolSpec): string {
    return spec.kind === 'name' ? `指定工具：${spec.pattern}` : `说明：${spec.text}`;
  }

  /** 与宿主 reviewers/model.ts 的 describeTargets 保持一致。 */
  function describeTarget(spec: TargetSpec): string {
    if (spec.kind === 'all') return '所有会话和成员';
    if (spec.kind === 'root') return '主会话';
    if (spec.kind === 'subagents') return '团队其它成员';
    if (spec.kind === 'name') return `指定成员：${spec.pattern}`;
    return `说明：${spec.text}`;
  }

  function sameSpec(a: ToolSpec | TargetSpec, b: ToolSpec | TargetSpec): boolean {
    if (a.kind !== b.kind) return false;
    if (a.kind === 'name' && b.kind === 'name') return a.pattern === b.pattern;
    if (a.kind === 'describe' && b.kind === 'describe') return a.text === b.text;
    return true;
  }

  /** 客户端用到的 slots 能力（只声明用到的部分）。 */
  interface SlotsService {
    register(seat: Record<string, unknown>, component: unknown): (() => void) | undefined;
  }

  interface ClientContext {
    slots: SlotsService;
    effect(fn: () => (() => void) | void, label?: string): void;
  }

  window.__ModuleLoader__.load({
    id: PANEL_ID,
    factory(require) {
      const React = require('react') as typeof import('react');
      const h = React.createElement;
      const { useState, useEffect, useCallback } = React;

      async function request(method: 'GET' | 'POST', body?: unknown): Promise<Reviewer[]> {
        const response = await fetch(API, {
          method,
          headers: body === undefined ? {} : { 'content-type': 'application/json' },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        });
        const payload = (await response.json()) as { reviewers?: Reviewer[]; error?: string };
        if (!response.ok) throw new Error(payload.error ?? `请求失败（${response.status}）`);
        return payload.reviewers ?? [];
      }

      /** 左侧栏图标。 */
      function SidebarIcon({ size = 16 }: { size?: number }) {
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

      function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
        return (
          <label className="dta-field">
            <span className="dta-label">
              {label}
              {hint ? <span className="dta-hint">　{hint}</span> : null}
            </span>
            {children}
          </label>
        );
      }

      /** 折叠区：默认收起，标题旁显示当前取值，展开后才显示具体设置。 */
      function Collapse({
        title,
        summary,
        children,
      }: {
        title: string;
        summary: string;
        children: React.ReactNode;
      }) {
        return (
          <details className="dta-collapse">
            <summary className="dta-collapse-summary">
              <span className="dta-collapse-title">{title}</span>
              <span className="dta-collapse-meta">{summary}</span>
            </summary>
            <div className="dta-collapse-body">{children}</div>
          </details>
        );
      }

      /** 集合编辑器：chip 列表 + 「类型 + 值 + 添加」。 */
      function SpecEditor({
        label,
        hint,
        emptyText,
        describeAsTextarea,
        rows,
        choices,
        kind,
        value,
        placeholder,
        onKind,
        onValue,
        onAdd,
        onRemove,
      }: {
        label?: string;
        hint?: string;
        emptyText?: string;
        /** 选「说明」时用大文本框而不是单行输入。 */
        describeAsTextarea?: boolean;
        rows: { key: string; text: string }[];
        choices: { value: string; label: string }[];
        kind: string;
        value: string;
        placeholder: string;
        onKind: (kind: string) => void;
        onValue: (value: string) => void;
        onAdd: () => void;
        onRemove: (key: string) => void;
      }) {
        const needsValue = kind === 'name' || kind === 'describe';
        const useTextarea = kind === 'describe' && describeAsTextarea === true;
        return (
          <div className="dta-field">
            {label || hint ? (
              <span className="dta-label">
                {label}
                {hint ? <span className="dta-hint">　{hint}</span> : null}
              </span>
            ) : null}

            <div className="dta-spec-list">
              {rows.length === 0 ? (
                emptyText ? (
                  <div className="dta-spec-row dta-spec-row-empty">
                    <span className="dta-spec-text">{emptyText}</span>
                  </div>
                ) : null
              ) : (
                rows.map((row) => (
                  <div className="dta-spec-row" key={row.key}>
                    <span className="dta-spec-text">{row.text}</span>
                    <button className="dta-spec-x" type="button" onClick={() => onRemove(row.key)}>
                      ×
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className={useTextarea ? 'dta-spec-add dta-spec-add-block' : 'dta-spec-add'}>
              <select
                className="dta-select"
                value={kind}
                onChange={(event: { target: { value: string } }) => onKind(event.target.value)}
              >
                {choices.map((choice) => (
                  <option key={choice.value} value={choice.value}>
                    {choice.label}
                  </option>
                ))}
              </select>

              {useTextarea ? (
                <textarea
                  className="dta-textarea"
                  placeholder={placeholder}
                  value={value}
                  onChange={(event: { target: { value: string } }) => onValue(event.target.value)}
                />
              ) : needsValue ? (
                <input
                  className="dta-input"
                  placeholder={placeholder}
                  value={value}
                  onChange={(event: { target: { value: string } }) => onValue(event.target.value)}
                />
              ) : null}

              <button className="dta-btn" type="button" onClick={onAdd}>
                添加
              </button>
            </div>
          </div>
        );
      }

      function ReviewerForm({
        draft,
        onChange,
        onSubmit,
        onCancel,
        busy,
        error,
      }: {
        draft: Draft;
        onChange: (patch: Partial<Draft>) => void;
        onSubmit: () => void;
        onCancel: () => void;
        busy: boolean;
        error: string;
      }) {
        /** 待确认的合并：主会话 + 团队其它成员 覆盖全部，但当前还带着其它条目。 */
        const [pendingMerge, setPendingMerge] = useState<{ merged: TargetSpec[] } | null>(null);

        /**
         * 写入目标范围并做规范化：
         * - `all` 是默认项，用户加了别的条目就自动顶掉它；
         * - 同时选了「主会话」和「团队其它成员」等价于「所有会话和成员」：
         *   没有其它条目时静默合并，带着指定成员/说明时先弹窗确认。
         */
        const commitTargets = (candidate: TargetSpec[]) => {
          const withoutAll = candidate.filter((spec) => spec.kind !== 'all');
          const hasRoot = withoutAll.some((spec) => spec.kind === 'root');
          const hasMembers = withoutAll.some((spec) => spec.kind === 'subagents');

          if (hasRoot && hasMembers) {
            const others = withoutAll.filter((spec) => spec.kind !== 'root' && spec.kind !== 'subagents');
            if (others.length > 0) {
              setPendingMerge({ merged: [] });
              return;
            }
            onChange({ targets: [] });
            return;
          }

          onChange({ targets: withoutAll });
        };

        const addTarget = () => {
          const text = draft.targetValue.trim();
          let spec: TargetSpec | undefined;
          if (draft.targetKind === 'name') spec = text ? { kind: 'name', pattern: text } : undefined;
          else if (draft.targetKind === 'describe') spec = text ? { kind: 'describe', text } : undefined;
          else spec = { kind: draft.targetKind };

          if (!spec) {
            onChange({ targetValue: '' });
            return;
          }
          const exists = draft.targets.some((entry) => sameSpec(entry, spec));
          if (exists) {
            onChange({ targetValue: '' });
            return;
          }
          commitTargets([...draft.targets.filter((entry) => entry.kind !== 'all'), spec]);
          onChange({ targetValue: '' });
        };

        return (
          <div className="dta-overlay" onClick={onCancel}>
            <div className="dta-modal" onClick={(event: { stopPropagation: () => void }) => event.stopPropagation()}>
              <div className="dta-modal-head">
                <span className="dta-modal-title">添加审查员</span>
                <button className="dta-btn" type="button" onClick={onCancel}>
                  关闭
                </button>
              </div>

              <div className="dta-modal-body">
                <Field label="名称">
                  <input
                    className="dta-input"
                    value={draft.name}
                    onChange={(event: { target: { value: string } }) => onChange({ name: event.target.value })}
                  />
                </Field>

                <Collapse
                  title="目标对象"
                  summary={draft.targets.length === 0 ? '所有会话和成员' : `${draft.targets.length} 条`}
                >
                  <SpecEditor
                    emptyText="所有会话和成员"
                    describeAsTextarea
                    rows={draft.targets.map((spec, index) => ({
                      key: `target-${index}`,
                      text: describeTarget(spec),
                    }))}
                    choices={TARGET_CHOICES}
                    kind={draft.targetKind}
                    value={draft.targetValue}
                    placeholder={
                      draft.targetKind === 'name'
                        ? '指定成员的名字，例如 tester'
                        : '用一段提示词描述要审查的对象，例如：只审查负责写测试的成员（新加入的成员也适用）'
                    }
                    onKind={(kind) => onChange({ targetKind: kind as TargetKind, targetValue: '' })}
                    onValue={(value) => onChange({ targetValue: value })}
                    onAdd={addTarget}
                    onRemove={(key) => {
                      const index = Number(key.split('-')[1]);
                      commitTargets(draft.targets.filter((_, position) => position !== index));
                    }}
                  />
                </Collapse>

                <Collapse
                  title="工具审查"
                  summary={draft.tools.length === 0 ? '所有工具' : describeTool(draft.tools[0] as ToolSpec)}
                >
                  <textarea
                    className="dta-textarea"
                    rows={2}
                    value={draft.toolValue}
                    placeholder="所有工具（可用自然语言描述）"
                    onChange={(event: { target: { value: string } }) => {
                      const value = event.target.value;
                      const text = value.trim();
                      // 纯标识符按工具名处理，其余按自然语言描述处理，两种情况宿主的匹配逻辑都支持。
                      const spec: ToolSpec | undefined = text
                        ? /^[A-Za-z0-9_.*\-]+$/.test(text)
                          ? { kind: 'name', pattern: text }
                          : { kind: 'describe', text }
                        : undefined;
                      onChange({ toolValue: value, tools: spec ? [spec] : [] });
                    }}
                  />
                </Collapse>

                <Field label="参数匹配" hint="留空不限制；支持子串或 /正则/">
                  <input
                    className="dta-input"
                    value={draft.match}
                    onChange={(event: { target: { value: string } }) => onChange({ match: event.target.value })}
                  />
                </Field>

                <Field label="目的" hint="你的意图，会作为判定依据">
                  <textarea
                    className="dta-textarea"
                    value={draft.purpose}
                    onChange={(event: { target: { value: string } }) => onChange({ purpose: event.target.value })}
                  />
                </Field>

                <Field label="判定条件" hint="必填：什么情况算违反">
                  <textarea
                    className="dta-textarea"
                    value={draft.criteria}
                    onChange={(event: { target: { value: string } }) => onChange({ criteria: event.target.value })}
                  />
                </Field>
              </div>

              <div className="dta-modal-foot">
                {error ? <span className="dta-error">{error}</span> : null}
                <button className="dta-btn" type="button" onClick={onCancel}>
                  取消
                </button>
                <button className="dta-primary" type="button" disabled={busy} onClick={onSubmit}>
                  保存
                </button>
              </div>

              {pendingMerge ? (
                <div className="dta-overlay">
                  <div className="dta-modal" style={{ width: 'min(440px, 100%)' }}>
                    <div className="dta-modal-head">
                      <span className="dta-modal-title">合并为「所有会话和成员」？</span>
                    </div>
                    <div className="dta-modal-body">
                      <p className="dta-hint">
                        「主会话」+「团队其它成员」已经覆盖全部会话和成员。合并会移除你另外添加的条目
                        （指定成员 / 说明）；选择保留则这次不加进去。
                      </p>
                    </div>
                    <div className="dta-modal-foot">
                      <button
                        className="dta-btn"
                        type="button"
                        onClick={() => setPendingMerge(null)}
                      >
                        保留不合并（不添加）
                      </button>
                      <button
                        className="dta-primary"
                        type="button"
                        onClick={() => {
                          onChange({ targets: pendingMerge.merged });
                          setPendingMerge(null);
                        }}
                      >
                        合并
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </div>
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
        const targets =
          reviewer.targets.length === 0 ? '所有会话和成员' : reviewer.targets.map(describeTarget).join(' + ');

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
      function ManagementPage() {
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

      return {
        inject: ['slots'],
        apply(ctx: ClientContext) {
          ctx.effect(() => {
            const style = document.createElement('style');
            style.textContent = STYLES;
            document.head.appendChild(style);
            return () => style.remove();
          }, 'dsh-team-aspect: styles');

          ctx.effect(() => {
            const offPage = ctx.slots.register({ name: 'main', key: PANEL_ID }, ManagementPage);
            const offRow = ctx.slots.register(
              { name: 'sidebar.panellist', id: PANEL_ID, order: 40, label: () => '审查' },
              SidebarIcon,
            );
            return () => {
              offRow?.();
              offPage?.();
            };
          }, 'dsh-team-aspect: sidebar page');
        },
      };
    },
  });
})();
