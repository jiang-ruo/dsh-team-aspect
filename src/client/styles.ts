// 客户端样式：只用 DSH 的设计令牌，跟随主题切换。

export const STYLES = `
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
.dta-btn-danger:hover { border-color: var(--dsw-alias-state-error-primary); color: var(--dsw-alias-state-error-primary); }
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
.dta-textarea-lg { min-height: 140px; }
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
.dta-spec-x:hover { color: var(--dsw-alias-state-error-primary); }
.dta-spec-add { display: flex; gap: 6px; }
.dta-spec-add .dta-select { width: 130px; flex: none; }
.dta-spec-add-block { display: grid; grid-template-columns: 1fr auto; gap: 6px; }
.dta-spec-add-block .dta-select { grid-column: 1 / -1; width: 100%; }
.dta-spec-add-block .dta-textarea { grid-column: 1 / 2; width: 100%; }
.dta-spec-add-block .dta-btn { grid-column: 2 / 3; align-self: end; }
.dta-primary { font-size: 12px; padding: 4px 12px; border-radius: 7px; cursor: pointer;
  border: 1px solid var(--dsw-alias-button-primary-fill); background: var(--dsw-alias-button-primary-fill); color: var(--dsw-alias-label-primary-foreground); }
.dta-primary:disabled { opacity: .6; cursor: default; }
.dta-error { font-size: 11px; color: var(--dsw-alias-state-error-primary); }
.dta-rec-page { display: flex; flex-direction: column; height: 100%; min-height: 0; color: var(--dsw-alias-label-primary); }
.dta-rec-top { display: flex; align-items: baseline; gap: 8px; padding: 12px 16px; border-bottom: 1px solid var(--dsw-alias-border-l1); }
.dta-rec-title { font-size: 13px; font-weight: 600; }
.dta-rec-top .dta-add { margin-left: auto; }
.dta-rec-list { flex: 1 1 auto; min-height: 0; overflow-y: auto; padding: 10px 16px 16px; display: flex; flex-direction: column; gap: 8px; }
.dta-rec-item { border: 1px solid var(--dsw-alias-border-l1); border-radius: 10px; background: var(--dsw-alias-bg-layer-1); }
.dta-rec-head { display: flex; align-items: center; gap: 8px; padding: 8px 12px; font-size: 12px; cursor: pointer; list-style: none; }
.dta-rec-head::-webkit-details-marker { display: none; }
.dta-rec-time { color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dta-rec-tag { font-size: 11px; padding: 1px 7px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l2); }
.dta-tone-ok { color: var(--dsw-alias-state-success-primary); border-color: currentColor; }
.dta-tone-deny { color: var(--dsw-alias-state-error-primary); border-color: currentColor; }
.dta-tone-warn { color: var(--dsw-alias-state-warn-primary); border-color: currentColor; }
.dta-tone-muted { color: var(--dsw-alias-label-tertiary); }
.dta-rec-tool { font-weight: 500; }
.dta-rec-ms { margin-left: auto; color: var(--dsw-alias-label-tertiary); font-variant-numeric: tabular-nums; }
.dta-rec-body { padding: 4px 12px 12px; display: flex; flex-direction: column; gap: 6px; }
.dta-rec-line { display: grid; grid-template-columns: 72px 1fr; gap: 8px; font-size: 12px; line-height: 1.6; }
.dta-rec-label { color: var(--dsw-alias-label-tertiary); }
.dta-rec-line span:last-child { white-space: pre-wrap; word-break: break-word; }
.dta-rec-block { border-top: 1px dashed var(--dsw-alias-border-l1); padding-top: 6px; }
.dta-rec-block-head { display: flex; align-items: baseline; gap: 8px; font-size: 12px; color: var(--dsw-alias-label-secondary); cursor: pointer; list-style: none; }
.dta-rec-block-head::-webkit-details-marker { display: none; }
.dta-rec-block-meta { font-size: 11px; color: var(--dsw-alias-label-tertiary); }
.dta-rec-pre { margin: 6px 0 0; padding: 8px 10px; border-radius: 8px; background: var(--dsw-alias-bg-layer-2);
  font-size: 11px; line-height: 1.6; white-space: pre-wrap; word-break: break-word; max-height: 320px; overflow: auto; }
`;
