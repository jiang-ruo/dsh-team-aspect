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
