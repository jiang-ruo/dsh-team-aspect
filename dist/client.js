// dsh-team-aspect client —— 由 build.mjs 从 src/client 打包生成，请勿直接编辑。
"use strict";
(() => {
  // src/client/constants.ts
  var PANEL_ID = "dsh-team-aspect";
  var API = "/plugins/dsh-team-aspect/reviewers";

  // src/client/api.ts
  async function call(method, url, body) {
    const response = await fetch(url, {
      method,
      headers: body === void 0 ? {} : { "content-type": "application/json" },
      ...body === void 0 ? {} : { body: JSON.stringify(body) }
    });
    const payload = await response.json();
    if (!response.ok) throw new Error(typeof payload.error === "string" ? payload.error : `请求失败（${response.status}）`);
    return payload;
  }
  async function request(method, body) {
    const payload = await call(method, API, body);
    return {
      reviewers: payload.reviewers ?? [],
      groups: payload.groups ?? []
    };
  }
  async function loadSession(sessionId) {
    const payload = await call("GET", `${API}?session=${encodeURIComponent(sessionId)}`);
    return {
      reviewers: payload.reviewers ?? [],
      groups: payload.groups ?? [],
      selection: payload.selection ?? null
    };
  }
  async function saveSession(sessionId, selection) {
    await call("POST", API, { action: "save-session", sessionId, ...selection });
  }
  async function clearSession(sessionId) {
    await call("POST", API, { action: "clear-session", sessionId });
  }

  // src/client/runtime.ts
  var react;
  var createPortalFn;
  function installReact(api) {
    react = api;
  }
  function installPortal(fn) {
    createPortalFn = fn;
  }
  function portal(node) {
    if (!createPortalFn) return node;
    try {
      return createPortalFn(node, document.body);
    } catch {
      return node;
    }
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

  // src/client/composer.tsx
  var PANEL_WIDTH = 210;
  function effectiveSelection(groups, reviewers) {
    const enabledGroups = groups.filter((group) => group.enabled);
    const groupIds = enabledGroups.map((group) => group.id);
    const activeGroupIds = new Set(groupIds);
    const reviewerIds = reviewers.filter((reviewer) => reviewer.enabled).filter((reviewer) => !reviewer.groupId || !activeGroupIds.has(reviewer.groupId)).map((reviewer) => reviewer.id);
    return { groupIds, reviewerIds, excludedReviewerIds: [] };
  }
  function toggle(list, id) {
    return list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id];
  }
  function memberChecked(selection, reviewer) {
    if (selection.excludedReviewerIds.includes(reviewer.id)) return false;
    if (selection.reviewerIds.includes(reviewer.id)) return true;
    return reviewer.groupId ? selection.groupIds.includes(reviewer.groupId) : false;
  }
  function toggleMemberIn(selection, reviewer) {
    const inGroup = reviewer.groupId ? selection.groupIds.includes(reviewer.groupId) : false;
    const excluded = selection.excludedReviewerIds.includes(reviewer.id);
    const checked = memberChecked(selection, reviewer);
    if (inGroup) {
      return {
        ...selection,
        excludedReviewerIds: checked ? [...selection.excludedReviewerIds, reviewer.id] : selection.excludedReviewerIds.filter((id) => id !== reviewer.id)
      };
    }
    return {
      ...selection,
      reviewerIds: toggle(selection.reviewerIds, reviewer.id),
      excludedReviewerIds: excluded ? selection.excludedReviewerIds.filter((id) => id !== reviewer.id) : selection.excludedReviewerIds
    };
  }
  function ChipIcon() {
    return /* @__PURE__ */ h(
      "svg",
      {
        width: 14,
        height: 14,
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
  function Chevron({ open }) {
    return /* @__PURE__ */ h(
      "svg",
      {
        width: 12,
        height: 12,
        viewBox: "0 0 24 24",
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
        "aria-hidden": true,
        style: { transform: open ? "rotate(180deg)" : "none", transition: "transform 120ms ease" }
      },
      /* @__PURE__ */ h("path", { d: "M6 9l6 6 6-6" })
    );
  }
  function PickRow({
    label,
    sub,
    checked,
    disabled,
    title,
    onToggle
  }) {
    return /* @__PURE__ */ h(
      "button",
      {
        className: "dta-pick",
        type: "button",
        role: "checkbox",
        "aria-checked": checked,
        disabled,
        title,
        onClick: onToggle
      },
      /* @__PURE__ */ h("span", { className: "dta-pick-name" }, label),
      sub ? /* @__PURE__ */ h("span", { className: "dta-pick-sub" }, sub) : null,
      /* @__PURE__ */ h("span", { className: "dta-pick-mark", "aria-hidden": true }, checked ? /* @__PURE__ */ h(
        "svg",
        {
          width: 14,
          height: 14,
          viewBox: "0 0 24 24",
          fill: "none",
          stroke: "currentColor",
          strokeWidth: 2.4,
          strokeLinecap: "round",
          strokeLinejoin: "round"
        },
        /* @__PURE__ */ h("path", { d: "M20 6L9 17l-5-5" })
      ) : null)
    );
  }
  function SessionReviewerChip(props) {
    const { useState, useEffect, useRef, useCallback } = getReact();
    const sessionId = props.sessionId ?? "";
    const [open, setOpen] = useState(false);
    const [tab, setTab] = useState("groups");
    const [groups, setGroups] = useState([]);
    const [reviewers, setReviewers] = useState([]);
    const [draft, setDraft] = useState({ groupIds: [], reviewerIds: [], excludedReviewerIds: [] });
    const [explicit, setExplicit] = useState(false);
    const [expanded, setExpanded] = useState([]);
    const [error, setError] = useState("");
    const [position, setPosition] = useState(null);
    const chipRef = useRef(null);
    const panelRef = useRef(null);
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
          setDraft(effectiveSelection(state.groups, state.reviewers));
          setExplicit(false);
        }
        setError("");
      } catch (cause) {
        setError(String(cause instanceof Error ? cause.message : cause));
      }
    }, [sessionId]);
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
    useEffect(() => {
      if (!open) return void 0;
      const onPointerDown = (event) => {
        const target = event.target;
        if (!target) return;
        if (chipRef.current?.contains(target)) return;
        if (panelRef.current?.contains(target)) return;
        setOpen(false);
      };
      const onKeyDown = (event) => {
        if (event.key === "Escape") setOpen(false);
      };
      const onReflow = () => placePanel();
      document.addEventListener("pointerdown", onPointerDown, true);
      document.addEventListener("keydown", onKeyDown, true);
      window.addEventListener("resize", onReflow);
      window.addEventListener("scroll", onReflow, true);
      return () => {
        document.removeEventListener("pointerdown", onPointerDown, true);
        document.removeEventListener("keydown", onKeyDown, true);
        window.removeEventListener("resize", onReflow);
        window.removeEventListener("scroll", onReflow, true);
      };
    }, [open, placePanel]);
    const persist = async (next) => {
      setDraft(next);
      setExplicit(true);
      if (!sessionId) return;
      try {
        await saveSession(sessionId, next);
        setError("");
      } catch (cause) {
        setError(String(cause instanceof Error ? cause.message : cause));
      }
    };
    const resetToGlobal = async () => {
      if (!sessionId) return;
      try {
        await clearSession(sessionId);
        setDraft(effectiveSelection(groups, reviewers));
        setExplicit(false);
        setError("");
      } catch (cause) {
        setError(String(cause instanceof Error ? cause.message : cause));
      }
    };
    const makeExplicit = async () => {
      await persist(effectiveSelection(groups, reviewers));
    };
    const count = draft.groupIds.length + draft.reviewerIds.length;
    return /* @__PURE__ */ h("div", { className: "dta-chip-wrap" }, /* @__PURE__ */ h(
      "button",
      {
        ref: chipRef,
        className: "dta-chip",
        type: "button",
        "aria-haspopup": "dialog",
        "aria-expanded": open,
        "aria-label": "本会话的审查设置",
        title: "本会话启用哪些审查组 / 审查员",
        onClick: () => open ? setOpen(false) : openPanel()
      },
      /* @__PURE__ */ h("span", { className: "dta-chip-icon", "aria-hidden": true }, /* @__PURE__ */ h(ChipIcon, null)),
      /* @__PURE__ */ h("span", { className: "dta-chip-label" }, "审查"),
      explicit && count > 0 ? /* @__PURE__ */ h("span", { className: "dta-chip-badge" }, count) : null,
      /* @__PURE__ */ h("span", { className: "dta-chip-chevron", "aria-hidden": true }, /* @__PURE__ */ h(Chevron, { open }))
    ), portal(
      open && position ? /* @__PURE__ */ h(
        "div",
        {
          ref: panelRef,
          className: "dta-pop",
          role: "dialog",
          "aria-label": "本会话审查设置",
          style: { left: `${position.left}px`, bottom: `${position.bottom}px`, width: `${PANEL_WIDTH}px` }
        },
        /* @__PURE__ */ h("div", { className: explicit ? "dta-pop-main" : "dta-pop-main dta-pop-main-off" }, /* @__PURE__ */ h("div", { className: "dta-tabs", role: "tablist" }, /* @__PURE__ */ h(
          "button",
          {
            className: tab === "groups" ? "dta-tab dta-tab-on" : "dta-tab",
            type: "button",
            role: "tab",
            "aria-selected": tab === "groups",
            disabled: !explicit,
            onClick: () => setTab("groups")
          },
          "审查组",
          ` (${draft.groupIds.length})`
        ), /* @__PURE__ */ h(
          "button",
          {
            className: tab === "reviewers" ? "dta-tab dta-tab-on" : "dta-tab",
            type: "button",
            role: "tab",
            "aria-selected": tab === "reviewers",
            disabled: !explicit,
            onClick: () => setTab("reviewers")
          },
          "审查员",
          ` (${draft.reviewerIds.length})`
        )), /* @__PURE__ */ h("div", { className: "dta-pop-body" }, tab === "groups" ? groups.length === 0 ? /* @__PURE__ */ h("div", { className: "dta-empty" }, "还没有审查组") : groups.map((group) => {
          const members = reviewers.filter((reviewer) => reviewer.groupId === group.id);
          const isOpen = expanded.includes(group.id);
          return /* @__PURE__ */ h("div", { className: "dta-group", key: group.id }, /* @__PURE__ */ h("div", { className: "dta-group-head" }, /* @__PURE__ */ h(
            PickRow,
            {
              label: group.name,
              checked: draft.groupIds.includes(group.id),
              disabled: !explicit,
              title: group.enabled ? void 0 : "全局默认停用；本会话勾选即生效",
              onToggle: () => void persist({ ...draft, groupIds: toggle(draft.groupIds, group.id) })
            }
          ), /* @__PURE__ */ h(
            "button",
            {
              className: "dta-expand",
              type: "button",
              "aria-expanded": isOpen,
              "aria-label": isOpen ? "收起成员" : "展开成员",
              title: isOpen ? "收起成员" : "展开成员",
              disabled: !explicit || members.length === 0,
              onClick: () => setExpanded(
                isOpen ? expanded.filter((id) => id !== group.id) : [...expanded, group.id]
              )
            },
            /* @__PURE__ */ h(Chevron, { open: isOpen })
          )), isOpen ? members.length === 0 ? /* @__PURE__ */ h("div", { className: "dta-empty dta-empty-tight" }, "该组还没有成员") : members.map((reviewer) => /* @__PURE__ */ h("div", { className: "dta-member", key: reviewer.id }, /* @__PURE__ */ h(
            PickRow,
            {
              label: reviewer.name,
              checked: memberChecked(draft, reviewer),
              disabled: !explicit,
              title: reviewer.enabled ? "单独关掉这个成员" : "全局默认停用；本会话勾选即生效",
              onToggle: () => void persist(toggleMemberIn(draft, reviewer))
            }
          ))) : null);
        }) : reviewers.length === 0 ? /* @__PURE__ */ h("div", { className: "dta-empty" }, "还没有审查员") : reviewers.map((reviewer) => /* @__PURE__ */ h(
          PickRow,
          {
            key: reviewer.id,
            label: reviewer.name,
            checked: memberChecked(draft, reviewer),
            disabled: !explicit,
            title: reviewer.groupId ? "该成员由所选审查组覆盖" : void 0,
            onToggle: () => void persist(toggleMemberIn(draft, reviewer))
          }
        )))),
        /* @__PURE__ */ h("div", { className: "dta-pop-foot" }, error ? /* @__PURE__ */ h("span", { className: "dta-error" }, error) : null, /* @__PURE__ */ h("label", { className: "dta-foot-check", title: "勾选后本会话沿用全局启用状态，不再单独设置" }, /* @__PURE__ */ h(
          "input",
          {
            type: "checkbox",
            checked: !explicit,
            onChange: () => explicit ? void resetToGlobal() : void makeExplicit()
          }
        ), /* @__PURE__ */ h("span", null, "使用全局配置")))
      ) : null
    ));
  }

  // src/client/describe.ts
  function describeTarget(spec) {
    if (spec.kind === "all") return "所有会话和成员";
    if (spec.kind === "root") return "主会话";
    if (spec.kind === "subagents") return "团队其它成员";
    if (spec.kind === "name") return `指定成员：${spec.pattern}`;
    return `说明：${spec.text}`;
  }
  function sameTarget(a, b) {
    if (a.kind !== b.kind) return false;
    if (a.kind === "name" && b.kind === "name") return a.pattern === b.pattern;
    if (a.kind === "describe" && b.kind === "describe") return a.text === b.text;
    return true;
  }

  // src/client/types.ts
  var EMPTY_DRAFT = {
    name: "",
    purpose: "",
    criteria: "",
    toolPrompt: "",
    enabled: false,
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
    title,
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
      if (draft.targets.some((entry) => sameTarget(entry, spec))) {
        onChange({ targetValue: "" });
        return;
      }
      commitTargets([...draft.targets.filter((entry) => entry.kind !== "all"), spec]);
      onChange({ targetValue: "" });
    };
    return /* @__PURE__ */ h("div", { className: "dta-overlay", onClick: onCancel }, /* @__PURE__ */ h("div", { className: "dta-modal", onClick: (event) => event.stopPropagation() }, /* @__PURE__ */ h("div", { className: "dta-modal-head" }, /* @__PURE__ */ h("span", { className: "dta-modal-title" }, title), /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", onClick: onCancel }, "关闭")), /* @__PURE__ */ h("div", { className: "dta-modal-body" }, /* @__PURE__ */ h(Field, { label: "名称" }, /* @__PURE__ */ h(
      "input",
      {
        className: "dta-input",
        value: draft.name,
        onChange: (event) => onChange({ name: event.target.value })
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
        summary: draft.toolPrompt.trim() ? `已填写（${draft.toolPrompt.trim().length} 字）` : "所有工具"
      },
      /* @__PURE__ */ h(
        "textarea",
        {
          className: "dta-textarea",
          rows: 2,
          value: draft.toolPrompt,
          placeholder: "所有工具（可以用自然语言描述需要审查的工具类型）",
          onChange: (event) => onChange({ toolPrompt: event.target.value })
        }
      )
    )), /* @__PURE__ */ h("div", { className: "dta-modal-foot" }, error ? /* @__PURE__ */ h("span", { className: "dta-error" }, error) : null, /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", onClick: onCancel }, "取消"), /* @__PURE__ */ h("button", { className: "dta-primary", type: "button", disabled: busy, onClick: onSubmit }, "保存")), pendingMerge ? /* @__PURE__ */ h("div", { className: "dta-overlay" }, /* @__PURE__ */ h("div", { className: "dta-modal", style: { width: "min(440px, 100%)" } }, /* @__PURE__ */ h("div", { className: "dta-modal-head" }, /* @__PURE__ */ h("span", { className: "dta-modal-title" }, "合并为「所有会话和成员」？")), /* @__PURE__ */ h("div", { className: "dta-modal-body" }, /* @__PURE__ */ h("p", { className: "dta-hint" }, "「主会话」+「团队其它成员」已经覆盖全部会话和成员。合并会移除你另外添加的条目 （指定成员 / 说明）；选择保留则这次不加进去。")), /* @__PURE__ */ h("div", { className: "dta-modal-foot" }, /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", onClick: () => setPendingMerge(null) }, "保留不合并（不添加）"), /* @__PURE__ */ h(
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
  function EnableSwitch({
    checked,
    busy,
    onChange,
    title
  }) {
    return /* @__PURE__ */ h("label", { className: "dta-switch", title }, /* @__PURE__ */ h("input", { type: "checkbox", checked, disabled: busy, onChange, "aria-label": "全局启用" }), /* @__PURE__ */ h("span", { className: "dta-switch-track", "aria-hidden": true }), /* @__PURE__ */ h("span", null, "全局启用"));
  }
  function GroupRow({
    group,
    count,
    busy,
    onToggle,
    onEdit,
    onDelete
  }) {
    return /* @__PURE__ */ h("div", { className: "dta-row" }, /* @__PURE__ */ h("div", { className: "dta-row-main" }, /* @__PURE__ */ h("div", { className: "dta-row-name" }, group.name), /* @__PURE__ */ h("div", { className: "dta-row-sub" }, count, " 位审查员")), /* @__PURE__ */ h(
      EnableSwitch,
      {
        checked: group.enabled,
        busy,
        onChange: onToggle,
        title: "全局启用：关闭后组内审查员整体不生效"
      }
    ), /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", disabled: busy, onClick: onEdit }, "编辑"), /* @__PURE__ */ h("button", { className: "dta-btn dta-btn-danger", type: "button", disabled: busy, onClick: onDelete }, "删除"));
  }
  function ReviewerRow({
    reviewer,
    busy,
    onToggle,
    onEdit,
    onDelete
  }) {
    const targets = reviewer.targets.length === 0 ? "所有会话和成员" : reviewer.targets.map(describeTarget).join(" + ");
    return /* @__PURE__ */ h("div", { className: "dta-row" }, /* @__PURE__ */ h("div", { className: "dta-row-main" }, /* @__PURE__ */ h("div", { className: "dta-row-name" }, reviewer.name), /* @__PURE__ */ h("div", { className: "dta-row-sub" }, targets)), /* @__PURE__ */ h(
      EnableSwitch,
      {
        checked: reviewer.enabled,
        busy,
        onChange: onToggle,
        title: "全局启用：开启后对所有会话与成员生效"
      }
    ), /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", disabled: busy, onClick: onEdit }, "编辑"), /* @__PURE__ */ h("button", { className: "dta-btn dta-btn-danger", type: "button", disabled: busy, onClick: onDelete }, "删除"));
  }
  function BoardColumn({
    title,
    meta,
    actionLabel,
    onAction,
    children
  }) {
    return /* @__PURE__ */ h("section", { className: "dta-section dta-column" }, /* @__PURE__ */ h("div", { className: "dta-section-head" }, /* @__PURE__ */ h("span", { className: "dta-section-title" }, title, /* @__PURE__ */ h("span", { className: "dta-section-meta" }, meta)), /* @__PURE__ */ h("button", { className: "dta-add", type: "button", onClick: onAction }, actionLabel)), /* @__PURE__ */ h("div", { className: "dta-column-body" }, children));
  }
  function ManagementPage() {
    const { useState, useEffect, useCallback } = getReact();
    const [reviewers, setReviewers] = useState([]);
    const [groups, setGroups] = useState([]);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [formOpen, setFormOpen] = useState(false);
    const [editingId, setEditingId] = useState(null);
    const [draft, setDraft] = useState(EMPTY_DRAFT);
    const [formError, setFormError] = useState("");
    const [pendingDelete, setPendingDelete] = useState(null);
    const [groupDraft, setGroupDraft] = useState(null);
    const [groupError, setGroupError] = useState("");
    const refresh = useCallback(async () => {
      try {
        const state = await request("GET");
        setReviewers(state.reviewers);
        setGroups(state.groups);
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
    const apply = (state) => {
      setReviewers(state.reviewers);
      setGroups(state.groups);
    };
    const submit = async () => {
      setBusy(true);
      setFormError("");
      try {
        apply(
          await request("POST", {
            action: "save",
            ...editingId ? { id: editingId } : {},
            reviewer: {
              name: draft.name,
              purpose: draft.purpose,
              criteria: draft.criteria,
              toolPrompt: draft.toolPrompt,
              targets: draft.targets,
              enabled: draft.enabled
            }
          })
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
    const toggle2 = async (reviewer) => {
      setBusy(true);
      try {
        apply(await request("POST", { action: "toggle", id: reviewer.id, enabled: !reviewer.enabled }));
      } catch (cause) {
        setError(String(cause instanceof Error ? cause.message : cause));
      } finally {
        setBusy(false);
      }
    };
    const toggleGroup = async (group) => {
      setBusy(true);
      try {
        apply(await request("POST", { action: "toggle-group", id: group.id, enabled: !group.enabled }));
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
          await request("POST", {
            action: target.kind === "group" ? "delete-group" : "delete",
            id: target.id
          })
        );
        setPendingDelete(null);
      } catch (cause) {
        setError(String(cause instanceof Error ? cause.message : cause));
      } finally {
        setBusy(false);
      }
    };
    const submitGroup = async () => {
      const current = groupDraft;
      if (!current) return;
      const name = current.name.trim();
      if (!name) {
        setGroupError("组名不能为空");
        return;
      }
      if (groups.some((group) => group.name === name && group.id !== current.id)) {
        setGroupError("已有同名的组");
        return;
      }
      const existing = current.id ? groups.find((group) => group.id === current.id) : void 0;
      setBusy(true);
      try {
        apply(
          await request("POST", {
            action: "save-group",
            ...current.id ? { id: current.id } : {},
            group: { name, enabled: existing?.enabled ?? false },
            reviewerIds: current.memberIds
          })
        );
        setGroupDraft(null);
        setGroupError("");
      } catch (cause) {
        setGroupError(String(cause instanceof Error ? cause.message : cause));
      } finally {
        setBusy(false);
      }
    };
    const toggleMember = (reviewerId) => {
      setGroupDraft((current) => {
        if (!current) return current;
        const memberIds = current.memberIds.includes(reviewerId) ? current.memberIds.filter((id) => id !== reviewerId) : [...current.memberIds, reviewerId];
        return { ...current, memberIds };
      });
    };
    const toDraft = (reviewer) => ({
      name: reviewer.name,
      purpose: reviewer.purpose,
      criteria: reviewer.criteria,
      toolPrompt: reviewer.toolPrompt,
      enabled: reviewer.enabled,
      targets: reviewer.targets,
      targetKind: "describe",
      targetValue: ""
    });
    return /* @__PURE__ */ h("div", { className: "dta-page" }, /* @__PURE__ */ h("header", { className: "dta-head" }, /* @__PURE__ */ h("h1", { className: "dta-title" }, "审查"), /* @__PURE__ */ h("p", { className: "dta-subtitle" }, "命中审查员触发条件的工具调用会交给判定器判断，判为违反即拒绝，并留下记录。")), /* @__PURE__ */ h("div", { className: "dta-body" }, /* @__PURE__ */ h("div", { className: "dta-board" }, /* @__PURE__ */ h(
      BoardColumn,
      {
        title: "审查员",
        meta: `${reviewers.length} 位`,
        actionLabel: "＋ 添加审查员",
        onAction: () => {
          setDraft(EMPTY_DRAFT);
          setEditingId(null);
          setFormError("");
          setFormOpen(true);
        }
      },
      loading ? /* @__PURE__ */ h("div", { className: "dta-empty dta-empty-center" }, "加载中…") : reviewers.length === 0 ? /* @__PURE__ */ h("div", { className: "dta-empty dta-empty-center" }, "还没有审查员") : reviewers.map((reviewer) => /* @__PURE__ */ h(
        ReviewerRow,
        {
          key: reviewer.id,
          reviewer,
          busy,
          onToggle: () => void toggle2(reviewer),
          onEdit: () => {
            setDraft(toDraft(reviewer));
            setEditingId(reviewer.id);
            setFormError("");
            setFormOpen(true);
          },
          onDelete: () => setPendingDelete({ kind: "reviewer", id: reviewer.id, name: reviewer.name })
        }
      ))
    ), /* @__PURE__ */ h(
      BoardColumn,
      {
        title: "审查组",
        meta: `${groups.length} 组`,
        actionLabel: "＋ 新建审查组",
        onAction: () => {
          setGroupDraft({ name: "", memberIds: [] });
          setGroupError("");
        }
      },
      loading ? /* @__PURE__ */ h("div", { className: "dta-empty dta-empty-center" }, "加载中…") : groups.length === 0 ? /* @__PURE__ */ h("div", { className: "dta-empty dta-empty-center" }, "还没有审查组") : groups.map((group) => /* @__PURE__ */ h(
        GroupRow,
        {
          key: group.id,
          group,
          count: reviewers.filter((reviewer) => reviewer.groupId === group.id).length,
          busy,
          onToggle: () => void toggleGroup(group),
          onEdit: () => {
            setGroupDraft({
              id: group.id,
              name: group.name,
              memberIds: reviewers.filter((reviewer) => reviewer.groupId === group.id).map((reviewer) => reviewer.id)
            });
            setGroupError("");
          },
          onDelete: () => setPendingDelete({ kind: "group", id: group.id, name: group.name })
        }
      ))
    )), error ? /* @__PURE__ */ h("div", { className: "dta-empty dta-error" }, error) : null), formOpen ? /* @__PURE__ */ h(
      ReviewerForm,
      {
        title: editingId ? "编辑审查员" : "添加审查员",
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
    ) : null, groupDraft ? /* @__PURE__ */ h("div", { className: "dta-overlay", onClick: () => setGroupDraft(null) }, /* @__PURE__ */ h(
      "div",
      {
        className: "dta-modal",
        style: { width: "min(480px, 100%)" },
        onClick: (event) => event.stopPropagation()
      },
      /* @__PURE__ */ h("div", { className: "dta-modal-head" }, /* @__PURE__ */ h("span", { className: "dta-modal-title" }, groupDraft.id ? "编辑审查组" : "新建审查组")),
      /* @__PURE__ */ h("div", { className: "dta-modal-body" }, /* @__PURE__ */ h(
        "input",
        {
          className: "dta-input",
          placeholder: "组名，例如：写文件前必审",
          value: groupDraft.name,
          autoFocus: true,
          onChange: (event) => setGroupDraft((current) => current ? { ...current, name: event.target.value } : current)
        }
      ), /* @__PURE__ */ h("div", { className: "dta-hint" }, "组内审查员（已选 ", groupDraft.memberIds.length, " 位）。 勾选会把审查员移入本组，取消勾选会把它移出本组。"), /* @__PURE__ */ h("div", { className: "dta-check-list" }, reviewers.length === 0 ? /* @__PURE__ */ h("div", { className: "dta-empty" }, "还没有审查员，先去左边添加") : reviewers.map((reviewer) => {
        const other = reviewer.groupId && reviewer.groupId !== groupDraft.id ? groups.find((group) => group.id === reviewer.groupId)?.name : void 0;
        return /* @__PURE__ */ h("label", { className: "dta-check-item", key: reviewer.id }, /* @__PURE__ */ h(
          "input",
          {
            type: "checkbox",
            checked: groupDraft.memberIds.includes(reviewer.id),
            onChange: () => toggleMember(reviewer.id)
          }
        ), /* @__PURE__ */ h("span", { className: "dta-check-name" }, reviewer.name), other ? /* @__PURE__ */ h("span", { className: "dta-section-meta" }, "现属：", other) : null);
      })), !groupDraft.id ? /* @__PURE__ */ h("p", { className: "dta-hint" }, "新建的组默认不启用；开启后组内审查员才生效。") : null, groupError ? /* @__PURE__ */ h("span", { className: "dta-error" }, groupError) : null),
      /* @__PURE__ */ h("div", { className: "dta-modal-foot" }, /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", onClick: () => setGroupDraft(null) }, "取消"), /* @__PURE__ */ h("button", { className: "dta-primary", type: "button", disabled: busy, onClick: () => void submitGroup() }, "保存"))
    )) : null, pendingDelete ? /* @__PURE__ */ h("div", { className: "dta-overlay", onClick: () => setPendingDelete(null) }, /* @__PURE__ */ h(
      "div",
      {
        className: "dta-modal",
        style: { width: "min(420px, 100%)" },
        onClick: (event) => event.stopPropagation()
      },
      /* @__PURE__ */ h("div", { className: "dta-modal-head" }, /* @__PURE__ */ h("span", { className: "dta-modal-title" }, "删除", pendingDelete.kind === "group" ? "审查组" : "审查员", "？")),
      /* @__PURE__ */ h("div", { className: "dta-modal-body" }, /* @__PURE__ */ h("p", { className: "dta-hint" }, "将删除「", pendingDelete.name, "」，此操作不可撤销。")),
      /* @__PURE__ */ h("div", { className: "dta-modal-foot" }, /* @__PURE__ */ h("button", { className: "dta-btn", type: "button", onClick: () => setPendingDelete(null) }, "取消"), /* @__PURE__ */ h("button", { className: "dta-btn dta-btn-danger", type: "button", disabled: busy, onClick: () => void confirmDelete() }, "删除"))
    )) : null);
  }

  // src/client/styles.ts
  var STYLES = `
.dta-page { display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--dsw-alias-label-primary); }
.dta-head { padding: 18px 24px 12px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dta-title { margin: 0; font-size: 16px; font-weight: 600; }
.dta-subtitle { margin: 6px 0 0; font-size: 12px; color: var(--dsw-alias-label-tertiary); }
.dta-body { padding: 16px 24px 24px; overflow: hidden; display: flex; flex-direction: column; gap: 12px; min-height: 0; }
.dta-board { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 14px; min-height: 0; flex: 1 1 auto; }
.dta-column { display: flex; flex-direction: column; min-height: 0; overflow: hidden; }
.dta-column-body { overflow-y: auto; min-height: 0; display: flex; flex-direction: column; }
@media (max-width: 860px) { .dta-board { grid-template-columns: 1fr; } .dta-column { max-height: 46vh; } }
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
.dta-switch { display: inline-flex; align-items: center; gap: 8px; cursor: pointer; font-size: 12px; color: var(--dsw-alias-label-secondary); user-select: none; }
.dta-switch input { position: absolute; opacity: 0; width: 0; height: 0; }
.dta-switch-track { position: relative; width: 30px; height: 17px; border-radius: 999px; flex: 0 0 auto;
  background: var(--dsw-alias-bg-layer-2); border: 1px solid var(--dsw-alias-border-l2); transition: background .15s, border-color .15s; }
.dta-switch-track::after { content: ''; position: absolute; top: 1px; left: 1px; width: 13px; height: 13px; border-radius: 50%;
  background: var(--dsw-alias-label-tertiary); transition: transform .15s, background .15s; }
.dta-switch input:checked + .dta-switch-track { background: var(--dsw-alias-button-primary-fill); border-color: transparent; }
.dta-switch input:checked + .dta-switch-track::after { transform: translateX(13px); background: var(--dsw-alias-label-primary-foreground); }
.dta-switch input:disabled + .dta-switch-track { opacity: .5; }
.dta-switch input:focus-visible + .dta-switch-track { outline: 2px solid var(--dsw-alias-button-info-fill); outline-offset: 2px; }
.dta-btn { font-size: 11px; padding: 2px 8px; border-radius: 6px; cursor: pointer;
  border: 1px solid var(--dsw-alias-border-l2); background: transparent; color: var(--dsw-alias-label-secondary); }
.dta-btn:hover { background: var(--dsw-alias-interactive-bg-hover); color: var(--dsw-alias-label-primary); }
.dta-btn-danger:hover { border-color: var(--dsw-alias-state-danger-primary); color: var(--dsw-alias-state-danger-primary); }
.dta-field { display: grid; gap: 4px; }
.dta-label { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dta-hint { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dta-check-list { max-height: 220px; overflow-y: auto; border: 1px solid var(--dsw-alias-border-l1); border-radius: 8px;
  display: flex; flex-direction: column; }
.dta-check-item { display: flex; align-items: center; gap: 8px; padding: 7px 10px; font-size: 12px; cursor: pointer; }
.dta-check-item + .dta-check-item { border-top: 1px solid var(--dsw-alias-border-l1); }
.dta-check-item:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dta-check-name { flex: 1 1 auto; }
/* 输入区 chip：完全对齐权限选择器的 .trigger 规格（28px 高、无边框、radius-sm、13px/500）。 */
.dta-chip-wrap { display: inline-flex; }
.dta-chip { display: inline-flex; align-items: center; gap: 4px; min-width: 0; max-width: 220px; height: 28px;
  padding: 0 4px 0 12px; border: none; border-radius: var(--dsw-radius-sm); outline: none;
  background: transparent; color: var(--dsw-alias-label-secondary);
  font-size: 13px; line-height: 20px; font-weight: 500; cursor: pointer; }
@media (hover: hover) { .dta-chip:hover { background: var(--dsw-alias-interactive-bg-hover); } }
.dta-chip:focus-visible { box-shadow: 0 0 0 2px var(--dsw-focus-ring-color, var(--dsw-alias-state-business-primary)); }
.dta-chip-icon { display: inline-flex; flex: 0 0 auto; }
.dta-chip-icon svg { width: 16px; height: 16px; }
.dta-chip-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dta-chip-badge { flex: none; min-width: 15px; height: 15px; padding: 0 4px; border-radius: 999px; display: inline-flex;
  align-items: center; justify-content: center; font-size: 10px; font-weight: 600; line-height: 1;
  background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.dta-chip-chevron { display: inline-flex; flex: 0 0 auto; color: var(--dsw-alias-label-caption);
  transition: transform 120ms ease; }
.dta-pop { position: fixed; z-index: 90; display: flex; flex-direction: column; overflow: hidden;
  border: 1px solid var(--dsw-alias-border-l1); border-radius: 12px; background: var(--dsw-alias-bg-layer-1);
  box-shadow: var(--dsw-elevation-prominent); }
.dta-tabs { display: grid; grid-template-columns: 1fr 1fr; gap: 4px; padding: 8px 8px 0; }
.dta-tab { font-size: 12px; padding: 5px 8px; border-radius: 8px; border: 1px solid transparent; background: transparent;
  color: var(--dsw-alias-label-secondary); cursor: pointer; }
.dta-tab:hover { background: var(--dsw-alias-interactive-bg-hover); }
.dta-tab-on { background: var(--dsw-alias-bg-layer-2); border-color: var(--dsw-alias-border-l2); color: var(--dsw-alias-label-primary); }
.dta-pop-body { max-height: 260px; overflow-y: auto; padding: 8px 0; }
.dta-pop-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 8px 10px;
  border-top: 1px solid var(--dsw-alias-border-l1); }
/* 弹出层里的选择行：名字在左，勾在右；不用原生 checkbox。 */
.dta-pick { display: flex; align-items: center; gap: 8px; width: 100%; padding: 7px 10px; border: none;
  background: transparent; color: var(--dsw-alias-label-primary); font-size: 12px; line-height: 18px;
  text-align: left; cursor: pointer; }
.dta-pick:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dta-pick:disabled { color: var(--dsw-alias-label-dimmed); cursor: default; }
.dta-pick + .dta-pick { border-top: 1px solid var(--dsw-alias-border-l1); }
.dta-pick-name { flex: 1 1 auto; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dta-pick-sub { flex: none; font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dta-pick-mark { flex: none; width: 14px; height: 14px; display: inline-flex; align-items: center;
  justify-content: center; color: var(--dsw-alias-button-primary-fill); }
.dta-foot-check { display: inline-flex; align-items: center; gap: 6px; font-size: 12px;
  color: var(--dsw-alias-label-secondary); cursor: pointer; }
/* 使用全局配置时，上面的选择区整体灰掉并禁止交互。 */
.dta-pop-main { display: flex; flex-direction: column; min-height: 0; }
.dta-pop-main-off { opacity: .45; pointer-events: none; }
.dta-group { display: flex; flex-direction: column; }
.dta-group + .dta-group { border-top: 1px solid var(--dsw-alias-border-l1); }
.dta-group-head { display: flex; align-items: center; }
.dta-group-head .dta-pick { flex: 1 1 auto; }
.dta-expand { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 24px; height: 24px;
  margin-right: 6px; padding: 0; border: none; border-radius: var(--dsw-radius-sm); background: transparent;
  color: var(--dsw-alias-label-caption); cursor: pointer; }
.dta-expand:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover); }
.dta-expand:disabled { opacity: .4; cursor: default; }
.dta-member .dta-pick { padding-left: 26px; }
.dta-empty-tight { padding: 8px 10px 8px 26px; }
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
      try {
        const reactDom = require2("react-dom");
        installPortal(
          typeof reactDom.createPortal === "function" ? reactDom.createPortal : void 0
        );
      } catch {
        installPortal(void 0);
      }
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
          ctx.effect(() => {
            let off;
            ctx.slots.inject("conversation.input.left", () => {
              off = ctx.slots.register(
                { name: "conversation.input.left", id: `${PANEL_ID}:session-review`, order: -10 },
                SessionReviewerChip
              );
            });
            return () => off?.();
          }, "dsh-team-aspect: composer chip");
        }
      };
    }
  });
})();
