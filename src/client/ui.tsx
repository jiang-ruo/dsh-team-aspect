// 「添加审查员」表单与它的零件：字段、折叠区、集合编辑器。

import { describeTarget, describeTool, sameSpec } from './describe.ts';
import { h, getReact } from './runtime.ts';
import { TARGET_CHOICES } from './types.ts';
import type { Draft, TargetSpec, TargetKind, ToolSpec } from './types.ts';
import type { ReactNode } from 'react';

/** 一个带标签的字段。 */
export function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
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
export function Collapse({ title, summary, children }: { title: string; summary: string; children: ReactNode }) {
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
export function SpecEditor({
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
        {rows.length === 0
          ? emptyText
            ? (
                <div className="dta-spec-row dta-spec-row-empty">
                  <span className="dta-spec-text">{emptyText}</span>
                </div>
              )
            : null
          : rows.map((row) => (
              <div className="dta-spec-row" key={row.key}>
                <span className="dta-spec-text">{row.text}</span>
                <button className="dta-spec-x" type="button" onClick={() => onRemove(row.key)}>
                  ×
                </button>
              </div>
            ))}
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

/** 添加审查员的弹窗。 */
export function ReviewerForm({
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
  const { useState } = getReact();

  /** 目标对象的合并确认：主会话 + 团队其它成员 覆盖全部，但当前还带着其它条目。 */
  const [pendingMerge, setPendingMerge] = useState<{ merged: TargetSpec[] } | null>(null);

  /**
   * 写入目标对象并做规范化：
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
    if (draft.targets.some((entry) => sameSpec(entry, spec))) {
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
            summary={
              draft.tools.length === 0 ? '所有工具' : describeTool(draft.tools[0] as ToolSpec)
            }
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
                  ? /^[A-Za-z0-9_.*-]+$/.test(text)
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
                <button className="dta-btn" type="button" onClick={() => setPendingMerge(null)}>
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
