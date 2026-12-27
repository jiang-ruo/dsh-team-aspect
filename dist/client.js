// dsh-team-aspect client —— 由 build.mjs 从 src/client 打包生成，请勿直接编辑。
"use strict";
(() => {
  // src/client/constants.ts
  var PANEL_ID = "dsh-team-aspect";
  var API = "/plugins/dsh-team-aspect/reviewers";

  // src/client/api.ts
  async function request(method, body) {
    const response = await fetch(API, {
      method,
      headers: body === void 0 ? {} : { "content-type": "application/json" },
      ...body === void 0 ? {} : { body: JSON.stringify(body) }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error ?? `请求失败（${response.status}）`);
    return payload.reviewers ?? [];
  }

  // src/client/describe.ts
  function describeTool(spec) {
    return spec.kind === "name" ? `指定工具：${spec.pattern}` : `说明：${spec.text}`;
  }
  function describeTarget(spec) {
    if (spec.kind === "all") return "所有会话和成员";
    if (spec.kind === "root") return "主会话";
    if (spec.kind === "subagents") return "团队其它成员";
    if (spec.kind === "name") return `指定成员：${spec.pattern}`;
    return `说明：${spec.text}`;
  }
  function sameSpec(a, b) {
    if (a.kind !== b.kind) return false;
    if (a.kind === "name" && b.kind === "name") return a.pattern === b.pattern;
    if (a.kind === "describe" && b.kind === "describe") return a.text === b.text;
    return true;
  }

  // src/client/runtime.ts
  var react;
  function installReact(api) {
    react = api;
  }
  function getReact() {
    if (!react) throw new Error("dsh-team-aspect: React 尚未注入");
    return react;
  }
  function h(type, props, ...children) {
    const api = getReact();
    return api.createElement(
      type,
      props,
      ...children
    );
  }

  // src/client/types.ts
  var EMPTY_DRAFT = {
    name: "",
    purpose: "",
    criteria: "",
    match: "",
    enabled: true,
    tools: [],
    toolValue: "",
    targets: [],
    targetKind: "describe",
    targetValue: ""
  };
  var TARGET_CHOICES = [
    { value: "root", label: "主会话" },
    { value: "subagents", label: "团队其它成员" },
    { value: "name", label: "指定成员" },
    { value: "describe", label: "提示词描述审查对象(可随成员动态添加)" }
  ];

  // src/client/ui.tsx
  function Field({ label, hint, children }) {
    return /* @__PURE__ */ h("label", { className: "dta-field" }, /* @__PURE__ */ h("span", { className: "dta-label" }, label, hint ? /* @__PURE__ */ h("span", { className: "dta-hint" }, "　", hint) : null), children);
  }
  function Collapse({ title, summary, children }) {
    return /* @__PURE__ */ h("details", { className: "dta-collapse" }, /* @__PURE__ */ h("summary", { className: "dta-collapse-summary" }, /* @__PURE__ */ h("span", { className: "dta-collapse-title" }, title), /* @__PURE__ */ h("span", { className: "dta-collapse-meta" }, summary)), /* @__PURE__ */ h("div", { className: "dta-collapse-body" }, children));
  }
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
    onRemove
  }) {
    const needsValue = kind === "name" || kind === "describe";
    const useTextarea = kind === "describe" && describeAsTextarea === true;
    return /* @__PURE__ */ h("div", { className: "dta-field" }, label || hint ? /* @__PURE__ */ h("span", { className: "dta-label" }, label, hint ? /* @__PURE__ */ h("span", { className: "dta-hint" }, "　", hint) : null) : null, /* @__PURE__ */ h("div", { className: "dta-spec-list" }, rows.length === 0 ? emptyText ? /* @__PURE__ */ h("div", { className: "dta-spec-row dta-spec-row-empty" }, /* @__PURE__ */ h("span", { className: "dta-spec-text" }, emptyText)) : null : rows.map((row) => /* @__PURE__ */ h("div", { className: "dta-spec-row", key: row.key }, /* @__PURE__ */ h("span", { className: "dta-spec-text" }, row.text), /* @__PURE__ */ h("button", { className: "dta-spec-x", type: "button", onClick: () => onRemove(row.key) }, "×")))), /* @__PURE__ */ h("div", { className: useTextarea ? "dta-spec-add dta-spec-add-block" : "dta-spec-add" }, /* @__PURE__ */ h(
      "select",
      {
        className: "dta-select",
        value: kind,
        onChange: (event) => onKind(event.target.value)
      },
      choices.map((choice) => /* @__PURE__ */ h("option", { key: choice.value, value: choice.value }, choice.label))
    ), useTextarea ? /* @__PURE__ */ h(
      "textarea",
      {
        className: "dta-textarea",
        placeholder,
        value,
        onChange: (event) => onValue(event.target.value)
      }
    ) : needsValue ? /* @__PURE__ */ h(
      "input",
      {
        className: "dta-input",
        placeholder,
        value,
        onChange: (event) => onValue(event.target.value)
      }
    ) : null, /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", onClick: onAdd }, "添加")));
  }
  function ReviewerForm({
    draft,
    onChange,
    onSubmit,
    onCancel,
    busy,
    error
  }) {
    const { useState } = getReact();
    const [pendingMerge, setPendingMerge] = useState(null);
    const commitTargets = (candidate) => {
      const withoutAll = candidate.filter((spec) => spec.kind !== "all");
      const hasRoot = withoutAll.some((spec) => spec.kind === "root");
      const hasMembers = withoutAll.some((spec) => spec.kind === "subagents");
      if (hasRoot && hasMembers) {
        const others = withoutAll.filter((spec) => spec.kind !== "root" && spec.kind !== "subagents");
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
      let spec;
      if (draft.targetKind === "name") spec = text ? { kind: "name", pattern: text } : void 0;
      else if (draft.targetKind === "describe") spec = text ? { kind: "describe", text } : void 0;
      else spec = { kind: draft.targetKind };
      if (!spec) {
        onChange({ targetValue: "" });
        return;
      }
      if (draft.targets.some((entry) => sameSpec(entry, spec))) {
        onChange({ targetValue: "" });
        return;
      }
      commitTargets([...draft.targets.filter((entry) => entry.kind !== "all"), spec]);
      onChange({ targetValue: "" });
    };
    return /* @__PURE__ */ h("div", { className: "dta-overlay", onClick: onCancel }, /* @__PURE__ */ h("div", { className: "dta-modal", onClick: (event) => event.stopPropagation() }, /* @__PURE__ */ h("div", { className: "dta-modal-head" }, /* @__PURE__ */ h("span", { className: "dta-modal-title" }, "添加审查员"), /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", onClick: onCancel }, "关闭")), /* @__PURE__ */ h("div", { className: "dta-modal-body" }, /* @__PURE__ */ h(Field, { label: "名称" }, /* @__PURE__ */ h(
      "input",
      {
        className: "dta-input",
        value: draft.name,
        onChange: (event) => onChange({ name: event.target.value })
      }
    )), /* @__PURE__ */ h(
      Collapse,
      {
        title: "目标对象",
        summary: draft.targets.length === 0 ? "所有会话和成员" : `${draft.targets.length} 条`
      },
      /* @__PURE__ */ h(
        SpecEditor,
        {
          emptyText: "所有会话和成员",
          describeAsTextarea: true,
          rows: draft.targets.map((spec, index) => ({
            key: `target-${index}`,
            text: describeTarget(spec)
          })),
          choices: TARGET_CHOICES,
          kind: draft.targetKind,
          value: draft.targetValue,
          placeholder: draft.targetKind === "name" ? "指定成员的名字，例如 tester" : "用一段提示词描述要审查的对象，例如：只审查负责写测试的成员（新加入的成员也适用）",
          onKind: (kind) => onChange({ targetKind: kind, targetValue: "" }),
          onValue: (value) => onChange({ targetValue: value }),
          onAdd: addTarget,
          onRemove: (key) => {
            const index = Number(key.split("-")[1]);
            commitTargets(draft.targets.filter((_, position) => position !== index));
          }
        }
      )
    ), /* @__PURE__ */ h(
      Collapse,
      {
        title: "工具审查",
        summary: draft.tools.length === 0 ? "所有工具" : describeTool(draft.tools[0])
      },
      /* @__PURE__ */ h(
        "textarea",
        {
          className: "dta-textarea",
          rows: 2,
          value: draft.toolValue,
          placeholder: "所有工具（可用自然语言描述）",
          onChange: (event) => {
            const value = event.target.value;
            const text = value.trim();
            const spec = text ? /^[A-Za-z0-9_.*-]+$/.test(text) ? { kind: "name", pattern: text } : { kind: "describe", text } : void 0;
            onChange({ toolValue: value, tools: spec ? [spec] : [] });
          }
        }
      )
    ), /* @__PURE__ */ h(Field, { label: "参数匹配", hint: "留空不限制；支持子串或 /正则/" }, /* @__PURE__ */ h(
      "input",
      {
        className: "dta-input",
        value: draft.match,
        onChange: (event) => onChange({ match: event.target.value })
      }
    )), /* @__PURE__ */ h(Field, { label: "目的", hint: "你的意图，会作为判定依据" }, /* @__PURE__ */ h(
      "textarea",
      {
        className: "dta-textarea",
        value: draft.purpose,
        onChange: (event) => onChange({ purpose: event.target.value })
      }
    )), /* @__PURE__ */ h(Field, { label: "判定条件", hint: "必填：什么情况算违反" }, /* @__PURE__ */ h(
      "textarea",
      {
        className: "dta-textarea",
        value: draft.criteria,
        onChange: (event) => onChange({ criteria: event.target.value })
      }
    ))), /* @__PURE__ */ h("div", { className: "dta-modal-foot" }, error ? /* @__PURE__ */ h("span", { className: "dta-error" }, error) : null, /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", onClick: onCancel }, "取消"), /* @__PURE__ */ h("button", { className: "dta-primary", type: "button", disabled: busy, onClick: onSubmit }, "保存")), pendingMerge ? /* @__PURE__ */ h("div", { className: "dta-overlay" }, /* @__PURE__ */ h("div", { className: "dta-modal", style: { width: "min(440px, 100%)" } }, /* @__PURE__ */ h("div", { className: "dta-modal-head" }, /* @__PURE__ */ h("span", { className: "dta-modal-title" }, "合并为「所有会话和成员」？")), /* @__PURE__ */ h("div", { className: "dta-modal-body" }, /* @__PURE__ */ h("p", { className: "dta-hint" }, "「主会话」+「团队其它成员」已经覆盖全部会话和成员。合并会移除你另外添加的条目 （指定成员 / 说明）；选择保留则这次不加进去。")), /* @__PURE__ */ h("div", { className: "dta-modal-foot" }, /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", onClick: () => setPendingMerge(null) }, "保留不合并（不添加）"), /* @__PURE__ */ h(
      "button",
      {
        className: "dta-primary",
        type: "button",
        onClick: () => {
          onChange({ targets: pendingMerge.merged });
          setPendingMerge(null);
        }
      },
      "合并"
    )))) : null));
  }

  // src/client/page.tsx
  function SidebarIcon({ size = 16 }) {
    return /* @__PURE__ */ h(
      "svg",
      {
        width: size,
        height: size,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 1.7,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true
      },
      /* @__PURE__ */ h("path", { d: "M12 3l7 3v5.5c0 4.2-2.9 7.6-7 9.5-4.1-1.9-7-5.3-7-9.5V6l7-3z" }),
      /* @__PURE__ */ h("path", { d: "M9 12l2 2 4-4" })
    );
  }
  function ReviewerRow({
    reviewer,
    onToggle,
    onDelete,
    busy
  }) {
    const tools = reviewer.trigger.tools.length === 0 ? "任意工具" : reviewer.trigger.tools.map(describeTool).join(" + ");
    const args = reviewer.trigger.match ? `，参数匹配 ${reviewer.trigger.match}` : "";
    const targets = reviewer.targets.length === 0 ? "所有会话和成员" : reviewer.targets.map(describeTarget).join(" + ");
    return /* @__PURE__ */ h("div", { className: "dta-row" }, /* @__PURE__ */ h("div", { className: "dta-row-main" }, /* @__PURE__ */ h("div", { className: "dta-row-name" }, reviewer.name), /* @__PURE__ */ h("div", { className: "dta-row-sub" }, tools, args, " · ", targets)), /* @__PURE__ */ h("span", { className: "dta-badge" }, reviewer.enabled ? "启用" : "停用"), /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", disabled: busy, onClick: onToggle }, reviewer.enabled ? "停用" : "启用"), /* @__PURE__ */ h("button", { className: "dta-btn dta-btn-danger", type: "button", disabled: busy, onClick: onDelete }, "删除"));
  }
  function ManagementPage() {
    const { useState, useEffect, useCallback } = getReact();
    const [reviewers, setReviewers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [formOpen, setFormOpen] = useState(false);
    const [draft, setDraft] = useState(EMPTY_DRAFT);
    const [formError, setFormError] = useState("");
    const refresh = useCallback(async () => {
      try {
        setReviewers(await request("GET"));
        setError("");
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
      setFormError("");
      try {
        setReviewers(
          await request("POST", {
            action: "save",
            reviewer: {
              name: draft.name,
              purpose: draft.purpose,
              criteria: draft.criteria,
              trigger: { tools: draft.tools, match: draft.match },
              targets: draft.targets,
              enabled: draft.enabled
            }
          })
        );
        setDraft(EMPTY_DRAFT);
        setFormOpen(false);
      } catch (cause) {
        setFormError(String(cause instanceof Error ? cause.message : cause));
      } finally {
        setBusy(false);
      }
    };
    const toggle = async (reviewer) => {
      setBusy(true);
      try {
        setReviewers(await request("POST", { action: "toggle", id: reviewer.id, enabled: !reviewer.enabled }));
      } catch (cause) {
        setError(String(cause instanceof Error ? cause.message : cause));
      } finally {
        setBusy(false);
      }
    };
    const remove = async (reviewer) => {
      setBusy(true);
      try {
        setReviewers(await request("POST", { action: "delete", id: reviewer.id }));
      } catch (cause) {
        setError(String(cause instanceof Error ? cause.message : cause));
      } finally {
        setBusy(false);
      }
    };
    return /* @__PURE__ */ h("div", { className: "dta-page" }, /* @__PURE__ */ h("header", { className: "dta-head" }, /* @__PURE__ */ h("h1", { className: "dta-title" }, "审查"), /* @__PURE__ */ h("p", { className: "dta-subtitle" }, "命中审查员触发条件的工具调用会交给判定器判断，判为违反即拒绝，并留下记录。")), /* @__PURE__ */ h("div", { className: "dta-body" }, /* @__PURE__ */ h("section", { className: "dta-section" }, /* @__PURE__ */ h("div", { className: "dta-section-head" }, /* @__PURE__ */ h("span", { className: "dta-section-title" }, "审查员", /* @__PURE__ */ h("span", { className: "dta-section-meta" }, reviewers.length, " 位")), /* @__PURE__ */ h(
      "button",
      {
        className: "dta-add",
        type: "button",
        onClick: () => {
          setDraft(EMPTY_DRAFT);
          setFormError("");
          setFormOpen(true);
        }
      },
      "＋ 添加审查员"
    )), loading ? /* @__PURE__ */ h("div", { className: "dta-empty dta-empty-center" }, "加载中…") : reviewers.length === 0 ? /* @__PURE__ */ h("div", { className: "dta-empty dta-empty-center" }, "还没有审查员") : reviewers.map((reviewer) => /* @__PURE__ */ h(
      ReviewerRow,
      {
        key: reviewer.id,
        reviewer,
        busy,
        onToggle: () => void toggle(reviewer),
        onDelete: () => void remove(reviewer)
      }
    )), error ? /* @__PURE__ */ h("div", { className: "dta-empty dta-error" }, error) : null)), formOpen ? /* @__PURE__ */ h(
      ReviewerForm,
      {
        draft,
        onChange: (patch) => setDraft((current) => ({ ...current, ...patch })),
        onSubmit: () => void submit(),
        onCancel: () => {
          setFormOpen(false);
          setFormError("");
        },
        busy,
        error: formError
      }
    ) : null);
  }

  // src/client/styles.ts
  var STYLES = `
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

  // src/client/index.tsx
  window.__ModuleLoader__.load({
    id: PANEL_ID,
    factory(require2) {
      installReact(require2("react"));
      return {
        inject: ["slots"],
        apply(ctx) {
          ctx.effect(() => {
            const style = document.createElement("style");
            style.textContent = STYLES;
            document.head.appendChild(style);
            return () => style.remove();
          }, "dsh-team-aspect: styles");
          ctx.effect(() => {
            const offPage = ctx.slots.register({ name: "main", key: PANEL_ID }, ManagementPage);
            const offRow = ctx.slots.register(
              { name: "sidebar.panellist", id: PANEL_ID, order: 40, label: () => "审查" },
              SidebarIcon
            );
            return () => {
              offRow?.();
              offPage?.();
            };
          }, "dsh-team-aspect: sidebar page");
        }
      };
    }
  });
})();
