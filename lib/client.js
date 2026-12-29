/* eslint-disable */
/**
 * lky-tech-wallpaper-switcher — browser half (prebuilt lazy-CJS bundle).
 *
 * Registers the "桌面背景" sidebar panel and the scripts/root-scoped main panel
 * through the DSH slot system, paints the selected image behind the app, and
 * talks to the host half under /dsh-wallpaper.
 */
window.__ModuleLoader__.load({
  id: "lky-tech-wallpaper-switcher",
  factory: function (require) {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    var React = require("react");
    var h = React.createElement;
    var useState = React.useState;
    var useEffect = React.useEffect;
    var useRef = React.useRef;

    var PANEL_ID = "wallpaper";
    var API_BASE = "/dsh-wallpaper";
    var LAYER_ID = "dsh-wallpaper-layer";
    var STYLE_ID = "dsh-wallpaper-style";
    var BODY_ATTR = "data-dsh-wallpaper";
    var MAX_UPLOAD_MB = 25;
    var MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024;
    var DEFAULT_INTERVAL = 10;
    var INTERVAL_OPTIONS = [
      { value: 1, label: "1 分钟" },
      { value: 5, label: "5 分钟" },
      { value: 10, label: "10 分钟" },
      { value: 30, label: "30 分钟" },
      { value: 60, label: "1 小时" }
    ];

    // ---------------------------------------------------------------------
    // Styles
    // ---------------------------------------------------------------------

    var BACKGROUND_CSS = [
      "/* Wallpaper layer: inert unless the host page marks the body as active. */",
      "#dsh-wallpaper-layer { display: none; }",
      "body[data-dsh-wallpaper=\"on\"] {",
      "  background-color: transparent !important;",
      "  --dsw-alias-bg-base: color-mix(in srgb, var(--dsw-static-neutral-bluish-00, #ffffff) 36%, transparent) !important;",
      "  --dsw-alias-bg-layer-1: color-mix(in srgb, var(--dsw-static-neutral-bluish-00, #ffffff) 60%, transparent) !important;",
      "  --dsw-alias-bg-layer-2: color-mix(in srgb, var(--dsw-static-neutral-bluish-00, #ffffff) 60%, transparent) !important;",
      "  --dsw-alias-bg-layer-3: color-mix(in srgb, var(--dsw-static-neutral-bluish-00, #ffffff) 60%, transparent) !important;",
      "  --dsw-alias-bg-module-platform: color-mix(in srgb, var(--dsw-static-neutral-bluish-00, #ffffff) 60%, transparent) !important;",
      "  --dsw-specific-sidebar-fill: color-mix(in srgb, var(--dsw-static-neutral-bluish-50, #f7f8fa) 56%, transparent) !important;",
      "}",
      "body[data-ds-dark-theme][data-dsh-wallpaper=\"on\"] {",
      "  --dsw-alias-bg-base: color-mix(in srgb, var(--dsw-static-neutral-bluish-950, #111318) 44%, transparent) !important;",
      "  --dsw-alias-bg-layer-1: color-mix(in srgb, var(--dsw-static-neutral-bluish-875, #1c1f26) 64%, transparent) !important;",
      "  --dsw-alias-bg-layer-2: color-mix(in srgb, var(--dsw-static-neutral-bluish-850, #22262e) 64%, transparent) !important;",
      "  --dsw-alias-bg-layer-3: color-mix(in srgb, var(--dsw-static-neutral-bluish-850, #22262e) 64%, transparent) !important;",
      "  --dsw-alias-bg-module-platform: color-mix(in srgb, var(--dsw-static-neutral-bluish-875, #1c1f26) 64%, transparent) !important;",
      "  --dsw-specific-sidebar-fill: color-mix(in srgb, var(--dsw-static-neutral-bluish-900, #171a20) 60%, transparent) !important;",
      "}",
      "body[data-dsh-wallpaper=\"on\"] > #dsh-wallpaper-layer {",
      "  display: block; position: fixed; inset: 0; z-index: 0; overflow: hidden;",
      "  pointer-events: none; background: #0b0b0d;",
      "}",
      "body[data-dsh-wallpaper=\"on\"] > #dsh-wallpaper-layer::after {",
      "  content: \"\"; position: absolute; inset: 0; pointer-events: none;",
      "  background: rgba(0, 0, 0, 0.45);",
      "}",
      "body[data-dsh-wallpaper=\"on\"]:not([data-ds-dark-theme]) > #dsh-wallpaper-layer::after {",
      "  background: rgba(255, 255, 255, 0.42);",
      "}",
      "#dsh-wallpaper-layer > .dsh-wp-img {",
      "  position: absolute; inset: 0; width: 100%; height: 100%; display: block;",
      "  object-fit: cover; object-position: center; opacity: 0;",
      "  transition: opacity 0.35s ease;",
      "}",
      "#dsh-wallpaper-layer > .dsh-wp-img.is-loaded { opacity: 1; }",
      "body[data-dsh-wallpaper=\"on\"] > #root {",
      "  position: relative; z-index: 1; background-color: transparent !important;",
      "}",
      "/* Structural columns become windows onto the wallpaper. */",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_frame\"],",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_centerCol\"],",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_overlayLayer\"],",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_leadingSeat\"],",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_topStrip\"],",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_bottomRow\"] {",
      "  background-color: transparent !important;",
      "}",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_frame\"] { background: transparent !important; }",
      "/* The sidebar column itself stays clear and frosted; its inner root paints",
      "   the translucent --dsw-specific-sidebar-fill token above. */",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_sidebarCol\"] {",
      "  background-image: none !important;",
      "  background-color: transparent !important;",
      "  -webkit-backdrop-filter: blur(18px) saturate(1.05); backdrop-filter: blur(18px) saturate(1.05);",
      "}",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_rightbarCol\"] {",
      "  background-color: color-mix(in srgb, var(--dsw-static-neutral-bluish-50, #f7f8fa) 60%, transparent) !important;",
      "  -webkit-backdrop-filter: blur(18px) saturate(1.05); backdrop-filter: blur(18px) saturate(1.05);",
      "}",
      "body[data-ds-dark-theme][data-dsh-wallpaper=\"on\"] [class*=\"_rightbarCol\"] {",
      "  background-color: color-mix(in srgb, var(--dsw-static-neutral-bluish-900, #171a20) 64%, transparent) !important;",
      "}",
      "/* Dialogs, drawers and settings sheets keep a nearly solid surface so forms",
      "   and long text stay readable over the wallpaper. */",
      "body[data-dsh-wallpaper=\"on\"] [role=\"dialog\"],",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_dialog\"],",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_modal\"],",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_overlay\"],",
      "body[data-dsh-wallpaper=\"on\"] [class*=\"_settings\"] {",
      "  --dsw-alias-bg-base: color-mix(in srgb, var(--dsw-static-neutral-bluish-00, #ffffff) 94%, transparent) !important;",
      "  --dsw-alias-bg-layer-1: color-mix(in srgb, var(--dsw-static-neutral-bluish-00, #ffffff) 94%, transparent) !important;",
      "  --dsw-alias-bg-layer-2: color-mix(in srgb, var(--dsw-static-neutral-bluish-00, #ffffff) 94%, transparent) !important;",
      "  --dsw-alias-bg-layer-3: color-mix(in srgb, var(--dsw-static-neutral-bluish-00, #ffffff) 94%, transparent) !important;",
      "  --dsw-alias-bg-module-platform: color-mix(in srgb, var(--dsw-static-neutral-bluish-50, #f7f8fa) 94%, transparent) !important;",
      "  --dsw-specific-sidebar-fill: color-mix(in srgb, var(--dsw-static-neutral-bluish-50, #f7f8fa) 94%, transparent) !important;",
      "}",
      "body[data-ds-dark-theme][data-dsh-wallpaper=\"on\"] [role=\"dialog\"],",
      "body[data-ds-dark-theme][data-dsh-wallpaper=\"on\"] [class*=\"_dialog\"],",
      "body[data-ds-dark-theme][data-dsh-wallpaper=\"on\"] [class*=\"_modal\"],",
      "body[data-ds-dark-theme][data-dsh-wallpaper=\"on\"] [class*=\"_overlay\"],",
      "body[data-ds-dark-theme][data-dsh-wallpaper=\"on\"] [class*=\"_settings\"] {",
      "  --dsw-alias-bg-base: color-mix(in srgb, var(--dsw-static-neutral-bluish-950, #111318) 94%, transparent) !important;",
      "  --dsw-alias-bg-layer-1: color-mix(in srgb, var(--dsw-static-neutral-bluish-875, #1c1f26) 94%, transparent) !important;",
      "  --dsw-alias-bg-layer-2: color-mix(in srgb, var(--dsw-static-neutral-bluish-850, #22262e) 94%, transparent) !important;",
      "  --dsw-alias-bg-layer-3: color-mix(in srgb, var(--dsw-static-neutral-bluish-850, #22262e) 94%, transparent) !important;",
      "  --dsw-alias-bg-module-platform: color-mix(in srgb, var(--dsw-static-neutral-bluish-875, #1c1f26) 94%, transparent) !important;",
      "  --dsw-specific-sidebar-fill: color-mix(in srgb, var(--dsw-static-neutral-bluish-900, #171a20) 94%, transparent) !important;",
      "}"
    ].join("\n");

    var PANEL_CSS = [
      ".dsh-wp-page {",
      "  --dsh-wp-card-bg: rgba(255, 255, 255, 0.80);",
      "  --dsh-wp-soft-bg: rgba(15, 23, 42, 0.045);",
      "  --dsh-wp-soft-border: rgba(15, 23, 42, 0.12);",
      "  --dsh-wp-accent: #3b6ef5;",
      "  --dsh-wp-accent-hover: #2d5ce0;",
      "  --dsh-wp-danger: #d92d20;",
      "  --dsh-wp-shadow: 0 10px 30px rgba(15, 23, 42, 0.10);",
      "}",
      "body[data-ds-dark-theme] .dsh-wp-page {",
      "  --dsh-wp-card-bg: rgba(22, 24, 30, 0.78);",
      "  --dsh-wp-soft-bg: rgba(255, 255, 255, 0.055);",
      "  --dsh-wp-soft-border: rgba(255, 255, 255, 0.13);",
      "  --dsh-wp-danger: #ff6b5e;",
      "  --dsh-wp-shadow: 0 12px 34px rgba(0, 0, 0, 0.30);",
      "}",
      ".dsh-wp-page {",
      "  box-sizing: border-box; height: 100%; flex: 1; min-height: 0; overflow-y: auto;",
      "  padding: calc(var(--dsh-frame-top-clearance, 0px) + 24px) clamp(18px, 4vw, 48px) 56px;",
      "  color: var(--dsw-alias-label-primary, #16181d);",
      "  font-family: inherit; scrollbar-gutter: stable;",
      "}",
      ".dsh-wp-page *, .dsh-wp-page *::before, .dsh-wp-page *::after { box-sizing: border-box; }",
      ".dsh-wp-container { width: 100%; max-width: 920px; margin: 0 auto; display: flex; flex-direction: column; gap: 20px; }",
      ".dsh-wp-header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; flex-wrap: wrap; padding: 18px 20px; border-radius: 16px; border: 1px solid var(--dsw-alias-border-l3, rgba(127, 127, 127, 0.26)); background: var(--dsh-wp-card-bg); box-shadow: var(--dsh-wp-shadow); -webkit-backdrop-filter: blur(18px) saturate(1.1); backdrop-filter: blur(18px) saturate(1.1); }",
      ".dsh-wp-title { margin: 0; font-size: 24px; line-height: 32px; font-weight: 600; letter-spacing: -0.01em; }",
      ".dsh-wp-subtitle { margin: 6px 0 0; max-width: 600px; font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary, rgba(60, 66, 78, 0.82)); }",
      ".dsh-wp-card { border-radius: 16px; padding: 18px 20px; border: 1px solid var(--dsw-alias-border-l3, rgba(127, 127, 127, 0.26)); background: var(--dsh-wp-card-bg); box-shadow: var(--dsh-wp-shadow); -webkit-backdrop-filter: blur(18px) saturate(1.1); backdrop-filter: blur(18px) saturate(1.1); }",
      ".dsh-wp-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; flex-wrap: wrap; }",
      ".dsh-wp-eyebrow { font-size: 12px; line-height: 18px; font-weight: 500; color: var(--dsw-alias-label-tertiary, rgba(127, 127, 127, 0.9)); }",
      ".dsh-wp-now { min-width: 0; flex: 1 1 260px; }",
      ".dsh-wp-now-name { margin-top: 2px; font-size: 16px; line-height: 24px; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".dsh-wp-hint { margin-top: 2px; font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, rgba(127, 127, 127, 0.9)); }",
      ".dsh-wp-row-title { font-size: 14px; line-height: 20px; font-weight: 600; }",
      ".dsh-wp-auto-text { flex: 1 1 260px; min-width: 0; }",
      ".dsh-wp-auto-controls { display: inline-flex; align-items: center; gap: 10px; flex: none; }",
      ".dsh-wp-divider { height: 1px; margin: 14px 0; background: var(--dsw-alias-border-l3, rgba(127, 127, 127, 0.22)); }",
      ".dsh-wp-btn { appearance: none; -webkit-appearance: none; display: inline-flex; align-items: center; justify-content: center; gap: 6px; border: 1px solid transparent; border-radius: 10px; padding: 8px 14px; font: inherit; font-size: 13px; line-height: 18px; font-weight: 500; white-space: nowrap; cursor: pointer; color: inherit; background: transparent; transition: background-color 0.15s ease, border-color 0.15s ease, opacity 0.15s ease, color 0.15s ease; }",
      ".dsh-wp-btn:disabled { opacity: 0.48; cursor: not-allowed; }",
      ".dsh-wp-btn-primary { background: var(--dsh-wp-accent); color: #ffffff; }",
      ".dsh-wp-btn-primary:hover:not(:disabled) { background: var(--dsh-wp-accent-hover); }",
      ".dsh-wp-btn-ghost { border-color: var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.34)); background: var(--dsh-wp-soft-bg); }",
      ".dsh-wp-btn-ghost:hover:not(:disabled) { background: var(--dsh-wp-soft-border); }",
      ".dsh-wp-btn-small { padding: 5px 10px; font-size: 12px; }",
      ".dsh-wp-link-btn { appearance: none; -webkit-appearance: none; border: none; background: transparent; padding: 0 2px; margin: 0; font: inherit; font-size: inherit; font-weight: 600; color: var(--dsh-wp-accent); cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }",
      ".dsh-wp-link-btn:disabled { opacity: 0.5; cursor: not-allowed; }",
      ".dsh-wp-switch { position: relative; flex: none; width: 42px; height: 24px; padding: 0; border: none; border-radius: 999px; background: rgba(127, 127, 127, 0.42); cursor: pointer; transition: background-color 0.18s ease; }",
      ".dsh-wp-switch.is-on { background: var(--dsh-wp-accent); }",
      ".dsh-wp-switch:disabled { opacity: 0.5; cursor: not-allowed; }",
      ".dsh-wp-switch-thumb { position: absolute; top: 3px; left: 3px; width: 18px; height: 18px; border-radius: 50%; background: #ffffff; box-shadow: 0 1px 3px rgba(0, 0, 0, 0.28); transition: transform 0.18s ease; }",
      ".dsh-wp-switch.is-on .dsh-wp-switch-thumb { transform: translateX(18px); }",
      ".dsh-wp-select { height: 36px; padding: 0 10px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.34)); background: var(--dsh-wp-soft-bg); color: inherit; font: inherit; font-size: 13px; cursor: pointer; }",
      ".dsh-wp-select:disabled { opacity: 0.45; cursor: not-allowed; }",
      ".dsh-wp-section-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }",
      ".dsh-wp-section-head .dsh-wp-hint { margin-top: 0; }",
      ".dsh-wp-h2 { margin: 0; font-size: 15px; line-height: 22px; font-weight: 600; }",
      ".dsh-wp-add-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 20px; }",
      ".dsh-wp-add-col { min-width: 0; display: flex; flex-direction: column; gap: 8px; }",
      ".dsh-wp-add-title { font-size: 13px; line-height: 18px; font-weight: 600; }",
      ".dsh-wp-drop { flex: 1; min-height: 126px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 14px 12px; border-radius: 12px; border: 1px dashed var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.4)); background: var(--dsh-wp-soft-bg); text-align: center; font-size: 13px; line-height: 20px; transition: border-color 0.15s ease, background-color 0.15s ease; }",
      ".dsh-wp-drop.is-dragover { border-color: var(--dsh-wp-accent); background: rgba(59, 110, 245, 0.10); }",
      ".dsh-wp-drop-icon { color: var(--dsw-alias-label-tertiary, rgba(127, 127, 127, 0.9)); }",
      ".dsh-wp-drop .dsh-wp-hint { margin-top: 0; }",
      ".dsh-wp-url-form { display: flex; align-items: center; gap: 8px; }",
      ".dsh-wp-input { flex: 1; min-width: 0; height: 36px; padding: 0 12px; border-radius: 10px; border: 1px solid var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.34)); background: var(--dsh-wp-soft-bg); color: inherit; font: inherit; font-size: 13px; outline: none; }",
      ".dsh-wp-input::placeholder { color: var(--dsw-alias-label-tertiary, rgba(127, 127, 127, 0.8)); }",
      ".dsh-wp-input:focus { border-color: var(--dsh-wp-accent); box-shadow: 0 0 0 3px rgba(59, 110, 245, 0.18); }",
      ".dsh-wp-input:disabled { opacity: 0.55; }",
      ".dsh-wp-form-errors { margin: 12px 0 0; padding: 10px 12px; border-radius: 10px; border: 1px solid color-mix(in srgb, var(--dsh-wp-danger) 35%, transparent); background: color-mix(in srgb, var(--dsh-wp-danger) 10%, transparent); color: var(--dsh-wp-danger); font-size: 12px; line-height: 18px; }",
      ".dsh-wp-form-errors ul { margin: 0; padding-left: 18px; }",
      ".dsh-wp-form-errors li { overflow-wrap: anywhere; }",
      ".dsh-wp-banner { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 12px 14px; border-radius: 12px; border: 1px solid color-mix(in srgb, var(--dsh-wp-danger) 35%, transparent); background: var(--dsh-wp-card-bg); box-shadow: var(--dsh-wp-shadow); -webkit-backdrop-filter: blur(18px) saturate(1.1); backdrop-filter: blur(18px) saturate(1.1); color: var(--dsh-wp-danger); font-size: 13px; line-height: 19px; }",
      ".dsh-wp-banner-text { min-width: 0; flex: 1 1 220px; overflow-wrap: anywhere; }",
      ".dsh-wp-banner strong { font-weight: 600; margin-right: 6px; }",
      ".dsh-wp-banner-actions { display: inline-flex; gap: 8px; flex: none; }",
      ".dsh-wp-banner .dsh-wp-btn { border-color: color-mix(in srgb, var(--dsh-wp-danger) 40%, transparent); color: inherit; background: transparent; }",
      ".dsh-wp-banner .dsh-wp-btn:hover:not(:disabled) { background: color-mix(in srgb, var(--dsh-wp-danger) 12%, transparent); }",
      ".dsh-wp-banner-info { border-color: color-mix(in srgb, var(--dsh-wp-accent) 35%, transparent); background: color-mix(in srgb, var(--dsh-wp-accent) 9%, transparent); color: var(--dsw-alias-label-primary, #16181d); }",
      ".dsh-wp-gallery-head { display: flex; align-items: baseline; gap: 8px; margin-bottom: 14px; }",
      ".dsh-wp-count { font-size: 12px; line-height: 18px; color: var(--dsw-alias-label-tertiary, rgba(127, 127, 127, 0.9)); }",
      ".dsh-wp-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(172px, 1fr)); gap: 16px; }",
      ".dsh-wp-tile { position: relative; min-width: 0; }",
      ".dsh-wp-tile.is-busy { opacity: 0.6; }",
      ".dsh-wp-tile-main { appearance: none; -webkit-appearance: none; display: flex; flex-direction: column; gap: 8px; width: 100%; padding: 0; margin: 0; border: none; background: transparent; color: inherit; font: inherit; text-align: left; cursor: pointer; border-radius: 12px; }",
      ".dsh-wp-tile-main:disabled { cursor: default; }",
      ".dsh-wp-thumb { position: relative; display: block; width: 100%; aspect-ratio: 16 / 10; border-radius: 11px; overflow: hidden; background: var(--dsh-wp-soft-bg); border: 1px solid var(--dsw-alias-border-l3, rgba(127, 127, 127, 0.24)); transition: border-color 0.15s ease, box-shadow 0.15s ease, transform 0.15s ease; }",
      ".dsh-wp-tile-main:hover:not(:disabled) .dsh-wp-thumb { transform: translateY(-1px); box-shadow: 0 8px 20px rgba(15, 23, 42, 0.16); }",
      ".dsh-wp-tile.is-active .dsh-wp-thumb { border-color: var(--dsh-wp-accent); box-shadow: 0 0 0 2px color-mix(in srgb, var(--dsh-wp-accent) 72%, transparent); }",
      ".dsh-wp-thumb img { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: cover; }",
      ".dsh-wp-thumb-fallback { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; color: var(--dsw-alias-label-tertiary, rgba(127, 127, 127, 0.9)); font-size: 12px; line-height: 16px; background: var(--dsh-wp-soft-bg); }",
      ".dsh-wp-pill { position: absolute; top: 8px; left: 8px; display: inline-flex; align-items: center; height: 20px; padding: 0 8px; border-radius: 999px; font-size: 11px; line-height: 20px; font-weight: 600; letter-spacing: 0.01em; pointer-events: none; }",
      ".dsh-wp-pill-url { background: rgba(15, 23, 42, 0.62); color: #ffffff; }",
      ".dsh-wp-pill-active { left: auto; right: 8px; background: var(--dsh-wp-accent); color: #ffffff; }",
      ".dsh-wp-tile-meta { display: flex; flex-direction: column; gap: 1px; min-width: 0; padding: 0 2px; }",
      ".dsh-wp-tile-name { font-size: 13px; line-height: 18px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".dsh-wp-tile-sub { font-size: 11px; line-height: 16px; color: var(--dsw-alias-label-tertiary, rgba(127, 127, 127, 0.9)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }",
      ".dsh-wp-tile-delete { appearance: none; -webkit-appearance: none; position: absolute; top: 8px; right: 8px; display: inline-flex; align-items: center; justify-content: center; width: 26px; height: 26px; padding: 0; margin: 0; border: none; border-radius: 8px; background: rgba(15, 23, 42, 0.62); color: #ffffff; cursor: pointer; opacity: 0; transition: opacity 0.15s ease, background-color 0.15s ease; }",
      ".dsh-wp-tile:hover .dsh-wp-tile-delete, .dsh-wp-tile:focus-within .dsh-wp-tile-delete { opacity: 1; }",
      ".dsh-wp-tile-delete:hover:not(:disabled) { background: #d92d20; }",
      ".dsh-wp-tile-delete:disabled { opacity: 0.35; cursor: not-allowed; }",
      ".dsh-wp-tile.is-active .dsh-wp-tile-delete { top: 36px; }",
      "@media (hover: none) { .dsh-wp-tile-delete { opacity: 1; } }",
      ".dsh-wp-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px; padding: 34px 16px; border-radius: 12px; border: 1px dashed var(--dsw-alias-border-l2, rgba(127, 127, 127, 0.35)); background: var(--dsh-wp-soft-bg); text-align: center; }",
      ".dsh-wp-empty-icon { color: var(--dsw-alias-label-tertiary, rgba(127, 127, 127, 0.85)); margin-bottom: 2px; }",
      ".dsh-wp-empty-title { font-size: 14px; line-height: 20px; font-weight: 600; }",
      ".dsh-wp-empty .dsh-wp-hint { margin-top: 0; }",
      ".dsh-wp-state { padding: 34px 20px; display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; }",
      ".dsh-wp-state-text { font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary, rgba(60, 66, 78, 0.82)); max-width: 460px; overflow-wrap: anywhere; }",
      "@keyframes dsh-wp-spin { to { transform: rotate(360deg); } }",
      ".dsh-wp-spinner { width: 22px; height: 22px; border-radius: 50%; border: 2px solid var(--dsh-wp-soft-border); border-top-color: var(--dsh-wp-accent); animation: dsh-wp-spin 0.8s linear infinite; }",
      ".dsh-wp-page button:focus-visible, .dsh-wp-page select:focus-visible, .dsh-wp-page input:focus-visible { outline: 2px solid var(--dsh-wp-accent); outline-offset: 2px; }",
      ".dsh-wp-input:focus-visible { outline: none; }",
      "@media (max-width: 760px) { .dsh-wp-add-grid { grid-template-columns: minmax(0, 1fr); } }",
      "@media (prefers-reduced-motion: reduce) { .dsh-wp-page *, .dsh-wp-page *::before, .dsh-wp-page *::after { transition: none !important; animation-duration: 0.01ms !important; } #dsh-wallpaper-layer > .dsh-wp-img { transition: none; } }"
    ].join("\n");

    // ---------------------------------------------------------------------
    // Controller state and helpers
    // ---------------------------------------------------------------------

    function makeInitialSnapshot() {
      return {
        status: "loading",
        items: [],
        currentId: null,
        autoRotate: false,
        intervalMinutes: DEFAULT_INTERVAL,
        currentError: null,
        actionError: "",
        rotationError: "",
        failed: {},
        pending: false
      };
    }

    var snapshot = makeInitialSnapshot();
    var listeners = new Set();
    var disposed = true;
    var layer = null;
    var imageToken = 0;
    var currentSrc = null;
    var rotationTimer = null;
    var rotationGeneration = 0;

    function updateSnapshot(patch) {
      var next = Object.assign({}, snapshot);
      var changed = false;
      for (var key in patch) {
        if (Object.prototype.hasOwnProperty.call(patch, key) && next[key] !== patch[key]) {
          next[key] = patch[key];
          changed = true;
        }
      }
      if (!changed) return;
      snapshot = next;
      listeners.forEach(function (listener) {
        try { listener(); } catch (error) { /* a broken listener must not stop others */ }
      });
    }

    function subscribe(listener) {
      listeners.add(listener);
      return function () { listeners.delete(listener); };
    }

    function errorMessage(error) {
      if (error && typeof error.message === "string" && error.message) return error.message;
      return String(error || "未知错误");
    }

    function normalizeInterval(value) {
      var number = Number(value);
      for (var i = 0; i < INTERVAL_OPTIONS.length; i += 1) {
        if (INTERVAL_OPTIONS[i].value === number) return number;
      }
      return DEFAULT_INTERVAL;
    }

    function intervalLabel(minutes) {
      for (var i = 0; i < INTERVAL_OPTIONS.length; i += 1) {
        if (INTERVAL_OPTIONS[i].value === minutes) return INTERVAL_OPTIONS[i].label;
      }
      return String(minutes) + " 分钟";
    }

    function normalizeServerState(raw) {
      var items = [];
      if (raw && Array.isArray(raw.items)) {
        for (var i = 0; i < raw.items.length; i += 1) {
          var candidate = raw.items[i];
          if (!candidate || typeof candidate.id !== "string" || typeof candidate.src !== "string") continue;
          if (candidate.type !== "local" && candidate.type !== "url") continue;
          if (!candidate.src) continue;
          items.push({
            id: candidate.id,
            type: candidate.type,
            name: typeof candidate.name === "string" && candidate.name ? candidate.name : (candidate.type === "url" ? "网络图片" : "本地图片"),
            src: candidate.src,
            addedAt: typeof candidate.addedAt === "number" ? candidate.addedAt : 0
          });
        }
      }
      var currentId = raw && typeof raw.currentId === "string" && items.some(function (item) { return item.id === raw.currentId; })
        ? raw.currentId
        : null;
      return {
        items: items,
        currentId: currentId,
        autoRotate: !!(raw && raw.autoRotate === true),
        intervalMinutes: normalizeInterval(raw && raw.intervalMinutes)
      };
    }

    async function requestJson(path, options) {
      options = options || {};
      var headers = {};
      var sourceHeaders = options.headers || {};
      Object.keys(sourceHeaders).forEach(function (key) { headers[key] = sourceHeaders[key]; });
      var init = {
        method: options.method || "GET",
        cache: "no-store",
        credentials: "same-origin",
        headers: headers
      };
      if (options.body !== undefined) {
        init.body = options.body;
        if (typeof options.body === "string" && !headers["content-type"]) {
          headers["content-type"] = "application/json";
        }
      }
      var response;
      try {
        response = await fetch(API_BASE + path, init);
      } catch (error) {
        throw new Error("无法连接到插件服务，请确认 DeepSeek Harness 正在运行");
      }
      var text = "";
      try { text = await response.text(); } catch (error) { text = ""; }
      var data = null;
      if (text) {
        try { data = JSON.parse(text); } catch (error) { data = null; }
      }
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          throw new Error("没有访问插件服务的权限，请重新打开 DeepSeek Harness");
        }
        var message = data && typeof data.error === "string" && data.error
          ? data.error
          : "请求失败（" + response.status + "）";
        throw new Error(message);
      }
      if (data === null || typeof data !== "object") {
        throw new Error("插件服务返回了无法解析的数据");
      }
      return data;
    }

    function currentItem(state) {
      var target = state || snapshot;
      for (var i = 0; i < target.items.length; i += 1) {
        if (target.items[i].id === target.currentId) return target.items[i];
      }
      return null;
    }

    // ---------------------------------------------------------------------
    // DOM: style, wallpaper layer, activation
    // ---------------------------------------------------------------------

    function clearNode(node) {
      if (!node) return;
      while (node.firstChild) node.removeChild(node.firstChild);
    }

    function installDom() {
      var staleLayer = document.getElementById(LAYER_ID);
      if (staleLayer) staleLayer.remove();
      var staleStyle = document.getElementById(STYLE_ID);
      if (staleStyle) staleStyle.remove();
      document.body.removeAttribute(BODY_ATTR);

      var style = document.createElement("style");
      style.id = STYLE_ID;
      style.textContent = BACKGROUND_CSS + "\n" + PANEL_CSS;
      document.head.appendChild(style);

      var element = document.createElement("div");
      element.id = LAYER_ID;
      element.setAttribute("aria-hidden", "true");
      document.body.prepend(element);
      layer = element;
    }

    function deactivateBackground() {
      if (document.body) document.body.removeAttribute(BODY_ATTR);
      clearNode(layer);
    }

    function markFailed(id) {
      if (disposed || !id || snapshot.failed[id]) return;
      var failed = Object.assign({}, snapshot.failed);
      failed[id] = true;
      updateSnapshot({ failed: failed });
    }

    function clearFailed(id) {
      if (disposed || !id || !snapshot.failed[id]) return;
      var failed = Object.assign({}, snapshot.failed);
      delete failed[id];
      updateSnapshot({ failed: failed });
    }

    function syncBackground(options) {
      if (disposed) return;
      var force = !!(options && options.force);
      var item = currentItem();
      var src = item ? item.src : null;
      if (!force && src === currentSrc) return;

      imageToken += 1;
      var token = imageToken;

      if (!src) {
        currentSrc = null;
        deactivateBackground();
        return;
      }

      currentSrc = src;
      if (snapshot.currentError && snapshot.currentError.id !== item.id) {
        updateSnapshot({ currentError: null });
      }

      // Load detached first so the previous wallpaper stays up until the new
      // image is ready, and so decode failures never disturb the layer.
      var loader = new Image();
      loader.decoding = "async";
      loader.alt = "";
      loader.draggable = false;
      loader.className = "dsh-wp-img";
      loader.onload = function () {
        if (disposed || token !== imageToken || !layer) return;
        clearNode(layer);
        layer.appendChild(loader);
        if (document.body) document.body.setAttribute(BODY_ATTR, "on");
        var patch = {};
        if (snapshot.currentError) patch.currentError = null;
        if (snapshot.failed[item.id]) {
          var failed = Object.assign({}, snapshot.failed);
          delete failed[item.id];
          patch.failed = failed;
        }
        if (Object.keys(patch).length > 0) updateSnapshot(patch);
        var show = function () {
          if (!disposed && token === imageToken) loader.classList.add("is-loaded");
        };
        if (typeof requestAnimationFrame === "function") requestAnimationFrame(show);
        else setTimeout(show, 16);
      };
      loader.onerror = function () {
        if (disposed || token !== imageToken) return;
        currentSrc = null;
        deactivateBackground();
        markFailed(item.id);
        updateSnapshot({
          currentError: {
            id: item.id,
            name: item.name,
            message: item.type === "url"
              ? "无法加载该网络图片，请检查图片地址或网络连接。"
              : "无法加载该本地图片文件，请重新添加或选择其它壁纸。"
          }
        });
      };
      loader.src = src;
    }

    // ---------------------------------------------------------------------
    // Auto rotation
    // ---------------------------------------------------------------------

    function resetRotationTimer() {
      rotationGeneration += 1;
      if (rotationTimer !== null) {
        clearTimeout(rotationTimer);
        rotationTimer = null;
      }
    }

    function scheduleRotation() {
      resetRotationTimer();
      if (disposed || !snapshot.autoRotate || snapshot.items.length < 2) return;
      var generation = rotationGeneration;
      var minutes = normalizeInterval(snapshot.intervalMinutes);
      rotationTimer = setTimeout(function () {
        rotationTimer = null;
        if (disposed || generation !== rotationGeneration) return;
        void rotateOnce(generation);
      }, minutes * 60 * 1000);
    }

    async function rotateOnce(generation) {
      var items = snapshot.items;
      if (disposed || generation !== rotationGeneration || items.length < 2) return;
      var index = -1;
      for (var i = 0; i < items.length; i += 1) {
        if (items[i].id === snapshot.currentId) { index = i; break; }
      }
      var next = items[(index + 1) % items.length];
      try {
        var data = await requestJson("/api/settings", {
          method: "POST",
          body: JSON.stringify({ currentId: next.id })
        });
        if (disposed || generation !== rotationGeneration) return;
        applyState(data);
      } catch (error) {
        if (disposed || generation !== rotationGeneration) return;
        updateSnapshot({ rotationError: "自动轮换失败：" + errorMessage(error) });
        scheduleRotation();
      }
    }

    function applyState(raw) {
      if (disposed) return;
      var next = normalizeServerState(raw);
      var failed = {};
      for (var i = 0; i < next.items.length; i += 1) {
        var id = next.items[i].id;
        if (snapshot.failed[id]) failed[id] = true;
      }
      var currentError = snapshot.currentError;
      if (currentError) {
        var stillCurrent = next.currentId === currentError.id && next.items.some(function (item) { return item.id === currentError.id; });
        if (!stillCurrent) currentError = null;
      }
      updateSnapshot({
        status: "ready",
        items: next.items,
        currentId: next.currentId,
        autoRotate: next.autoRotate,
        intervalMinutes: next.intervalMinutes,
        failed: failed,
        currentError: currentError,
        rotationError: ""
      });
      syncBackground();
      scheduleRotation();
    }

    async function loadInitialState() {
      if (disposed) return;
      if (snapshot.status !== "loading") updateSnapshot({ status: "loading", actionError: "" });
      try {
        var data = await requestJson("/api/state");
        if (disposed) return;
        applyState(data);
        updateSnapshot({ actionError: "" });
      } catch (error) {
        if (disposed) return;
        updateSnapshot({ status: "error", actionError: errorMessage(error) });
      }
    }

    async function refreshState() {
      if (disposed) return;
      var wasReady = snapshot.status === "ready";
      if (!wasReady) updateSnapshot({ status: "loading", actionError: "" });
      try {
        var data = await requestJson("/api/state");
        if (disposed) return;
        applyState(data);
      } catch (error) {
        if (disposed) return;
        if (!wasReady) updateSnapshot({ status: "error", actionError: errorMessage(error) });
      }
    }

    // ---------------------------------------------------------------------
    // User actions
    // ---------------------------------------------------------------------

    async function updateSettings(patch) {
      if (disposed || snapshot.pending) return;
      updateSnapshot({ pending: true, actionError: "" });
      try {
        var data = await requestJson("/api/settings", { method: "POST", body: JSON.stringify(patch) });
        if (disposed) return;
        applyState(data);
      } catch (error) {
        if (!disposed) updateSnapshot({ actionError: errorMessage(error) });
      } finally {
        if (!disposed) updateSnapshot({ pending: false });
      }
    }

    function selectItem(id) {
      if (disposed || snapshot.pending) return;
      var item = null;
      for (var i = 0; i < snapshot.items.length; i += 1) {
        if (snapshot.items[i].id === id) { item = snapshot.items[i]; break; }
      }
      if (!item) return;
      var isCurrent = snapshot.currentId === id;
      if (isCurrent && !snapshot.currentError && !snapshot.failed[id]) return;
      if (snapshot.currentError && snapshot.currentError.id !== id) updateSnapshot({ currentError: null });
      void updateSettings({ currentId: id });
    }

    function restoreDefault() {
      if (disposed || snapshot.pending) return;
      updateSnapshot({ currentError: null });
      void updateSettings({ currentId: null, autoRotate: false });
    }

    function setAutoRotate(enabled) {
      if (disposed || snapshot.pending) return;
      void updateSettings({ autoRotate: enabled });
    }

    function setIntervalMinutes(minutes) {
      if (disposed || snapshot.pending) return;
      void updateSettings({ intervalMinutes: normalizeInterval(minutes) });
    }

    async function deleteItem(id) {
      if (disposed || snapshot.pending) return;
      updateSnapshot({ pending: true, actionError: "" });
      try {
        var data = await requestJson("/api/items/" + encodeURIComponent(id), { method: "DELETE" });
        if (disposed) return;
        if (data && data.state) applyState(data.state);
      } catch (error) {
        if (!disposed) updateSnapshot({ actionError: errorMessage(error) });
      } finally {
        if (!disposed) updateSnapshot({ pending: false });
      }
    }

    function retryCurrent() {
      if (disposed) return;
      updateSnapshot({ currentError: null, actionError: "" });
      var item = currentItem();
      if (!item) return;
      // Force a fresh decode even when the same item is already selected.
      syncBackground({ force: true });
    }

    function clearActionError() {
      if (disposed) return;
      updateSnapshot({ actionError: "", rotationError: "" });
    }

    function validateLocalFile(file) {
      var name = file && typeof file.name === "string" ? file.name : "";
      var type = file && typeof file.type === "string" ? file.type.toLowerCase() : "";
      var extensionOk = /\.(jpe?g|png|webp)$/i.test(name);
      var typeOk = type === "image/jpeg" || type === "image/png" || type === "image/webp";
      if (!extensionOk && !typeOk) return "不支持的格式，仅支持 JPG / PNG / WebP";
      if (!file.size) return "文件为空";
      if (file.size > MAX_UPLOAD_BYTES) return "图片超过 " + MAX_UPLOAD_MB + " MB 限制";
      return "";
    }

    async function uploadLocalFiles(files, onProgress) {
      var list = Array.prototype.slice.call(files || []);
      if (list.length === 0) return { added: 0, errors: [] };
      var errors = [];
      var added = 0;
      var lastAddedId = null;
      var lastState = null;
      for (var i = 0; i < list.length; i += 1) {
        var file = list[i];
        var label = (file && file.name) || ("第 " + (i + 1) + " 张图片");
        var problem = validateLocalFile(file);
        if (problem) {
          errors.push(label + "：" + problem);
          continue;
        }
        if (typeof onProgress === "function") onProgress(i + 1, list.length, label);
        try {
          var buffer = await file.arrayBuffer();
          var data = await requestJson("/api/local?select=0&name=" + encodeURIComponent(file.name || "wallpaper"), {
            method: "POST",
            headers: { "content-type": file.type || "application/octet-stream" },
            body: buffer
          });
          added += 1;
          if (data && data.item && typeof data.item.id === "string") lastAddedId = data.item.id;
          if (data && data.state) lastState = data.state;
        } catch (error) {
          errors.push(label + "：" + errorMessage(error));
        }
      }
      if (added > 0 && lastAddedId) {
        try {
          var selected = await requestJson("/api/settings", {
            method: "POST",
            body: JSON.stringify({ currentId: lastAddedId })
          });
          if (!disposed) applyState(selected);
        } catch (error) {
          errors.push("图片已添加，但切换当前背景失败：" + errorMessage(error));
          if (lastState && !disposed) applyState(lastState);
        }
      }
      return { added: added, errors: errors };
    }

    async function addNetworkImage(rawUrl) {
      var text = String(rawUrl || "").trim();
      if (!text) throw new Error("请输入网络图片地址");
      var parsed;
      try {
        parsed = new URL(text);
      } catch (error) {
        throw new Error("请输入有效的图片地址（以 http:// 或 https:// 开头）");
      }
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        throw new Error("仅支持 http:// 或 https:// 开头的网络图片地址");
      }
      var data = await requestJson("/api/url", { method: "POST", body: JSON.stringify({ url: text }) });
      if (!disposed && data && data.state) applyState(data.state);
      return data;
    }

    // ---------------------------------------------------------------------
    // Lifecycle
    // ---------------------------------------------------------------------

    function startController() {
      disposed = false;
      snapshot = makeInitialSnapshot();
      listeners = new Set();
      currentSrc = null;
      rotationTimer = null;
      rotationGeneration = 0;
      imageToken = 0;
      installDom();
      void loadInitialState();
    }

    function teardown() {
      if (disposed) return;
      disposed = true;
      resetRotationTimer();
      imageToken += 1;
      currentSrc = null;
      listeners.clear();
      if (typeof document !== "undefined") {
        if (document.body) document.body.removeAttribute(BODY_ATTR);
        var currentLayer = document.getElementById(LAYER_ID);
        if (currentLayer) currentLayer.remove();
        var currentStyle = document.getElementById(STYLE_ID);
        if (currentStyle) currentStyle.remove();
      }
      layer = null;
      snapshot = makeInitialSnapshot();
    }

    // ---------------------------------------------------------------------
    // React UI
    // ---------------------------------------------------------------------

    function useWallpaperSnapshot() {
      var pair = useState(snapshot);
      var value = pair[0];
      var setValue = pair[1];
      useEffect(function () {
        function onChange() { setValue(snapshot); }
        setValue(snapshot);
        var unsubscribe = subscribe(onChange);
        if (snapshot.status !== "loading") void refreshState();
        return unsubscribe;
      }, []);
      return value;
    }

    function ImageGlyph(props) {
      var size = (props && props.size) || 18;
      return h("svg", {
        width: size, height: size, viewBox: "0 0 24 24", fill: "none",
        stroke: "currentColor", strokeWidth: 1.7, strokeLinecap: "round", strokeLinejoin: "round",
        "aria-hidden": true, focusable: "false"
      },
      h("rect", { x: 3, y: 4, width: 18, height: 16, rx: 3 }),
      h("circle", { cx: 8.5, cy: 9.5, r: 1.5 }),
      h("path", { d: "M4 17l4.5-4.5 3.5 3.5 2.5-2.5L20 18" }));
    }

    function TrashGlyph(props) {
      var size = (props && props.size) || 14;
      return h("svg", {
        width: size, height: size, viewBox: "0 0 24 24", fill: "none",
        stroke: "currentColor", strokeWidth: 1.9, strokeLinecap: "round", strokeLinejoin: "round",
        "aria-hidden": true, focusable: "false"
      },
      h("path", { d: "M4 7h16" }),
      h("path", { d: "M9 7V4.5h6V7" }),
      h("path", { d: "M6.5 7l.8 12.5h9.4L17.5 7" }),
      h("path", { d: "M10 11v5M14 11v5" }));
    }

    /** Sidebar panel glyph: the sidebar owns the row button, label and selected state. */
    function WallpaperIcon(props) {
      return h(ImageGlyph, { size: (props && props.size) || 18 });
    }

    function hostOf(src) {
      try { return new URL(src, window.location.href).hostname.replace(/^www\./, "") || "网络图片"; }
      catch (error) { return "网络图片"; }
    }

    function WallpaperPage() {
      var state = useWallpaperSnapshot();
      var inputRef = useRef(null);

      var urlPair = useState("");
      var urlValue = urlPair[0];
      var setUrlValue = urlPair[1];
      var uploadPair = useState(false);
      var uploading = uploadPair[0];
      var setUploading = uploadPair[1];
      var urlBusyPair = useState(false);
      var addingUrl = urlBusyPair[0];
      var setAddingUrl = urlBusyPair[1];
      var dragPair = useState(false);
      var dragOver = dragPair[0];
      var setDragOver = dragPair[1];
      var errorsPair = useState([]);
      var errors = errorsPair[0];
      var setErrors = errorsPair[1];
      var progressPair = useState("");
      var progress = progressPair[0];
      var setProgress = progressPair[1];

      var current = currentItem(state);
      var interactionsDisabled = state.pending || uploading || addingUrl || state.status !== "ready";
      var autoEffective = state.autoRotate && state.items.length >= 2;

      function openFilePicker() {
        if (inputRef.current) inputRef.current.click();
      }

      async function handleFiles(files) {
        var list = Array.prototype.slice.call(files || []);
        if (list.length === 0) return;
        setErrors([]);
        setUploading(true);
        setProgress("");
        var result;
        try {
          result = await uploadLocalFiles(list, function (index, total, label) {
            setProgress(total > 1 ? "正在导入 " + index + " / " + total + "：" + label : "正在导入：" + label);
          });
        } catch (error) {
          result = { added: 0, errors: [errorMessage(error)] };
          if (!disposed) updateSnapshot({ actionError: errorMessage(error) });
        } finally {
          setUploading(false);
          setProgress("");
        }
        if (result && result.errors && result.errors.length > 0) setErrors(result.errors);
      }

      function onFileInputChange(event) {
        var files = event.target.files;
        var copy = Array.prototype.slice.call(files || []);
        event.target.value = "";
        void handleFiles(copy);
      }

      function onDrop(event) {
        event.preventDefault();
        setDragOver(false);
        if (interactionsDisabled) return;
        if (event.dataTransfer && event.dataTransfer.files && event.dataTransfer.files.length > 0) {
          void handleFiles(event.dataTransfer.files);
        }
      }

      function onDragOver(event) {
        event.preventDefault();
        if (!interactionsDisabled && !dragOver) setDragOver(true);
      }

      function onDragLeave(event) {
        if (event.currentTarget === event.target || !event.currentTarget.contains(event.relatedTarget)) {
          setDragOver(false);
        }
      }

      async function onUrlSubmit(event) {
        event.preventDefault();
        if (interactionsDisabled) return;
        if (!urlValue.trim()) {
          setErrors(["请输入网络图片地址"]);
          return;
        }
        setErrors([]);
        setAddingUrl(true);
        try {
          await addNetworkImage(urlValue);
          setUrlValue("");
        } catch (error) {
          setErrors([errorMessage(error)]);
        } finally {
          setAddingUrl(false);
        }
      }

      function onSelect(item) {
        if (interactionsDisabled) return;
        selectItem(item.id);
      }

      function onDelete(item) {
        if (interactionsDisabled) return;
        void deleteItem(item.id);
      }

      function onRestore() {
        if (interactionsDisabled) return;
        restoreDefault();
      }

      function onToggleAuto() {
        if (interactionsDisabled) return;
        setAutoRotate(!state.autoRotate);
      }

      function onIntervalChange(event) {
        if (interactionsDisabled) return;
        setIntervalMinutes(Number(event.target.value));
      }

      var header = h("header", { className: "dsh-wp-header" },
        h("div", null,
          h("h1", { className: "dsh-wp-title" }, "桌面背景"),
          h("p", { className: "dsh-wp-subtitle" }, "从本地图片或网络地址中选择一张图片，作为 DeepSeek Harness 的窗口背景。切换立即生效，重启后仍会保留。")));

      if (state.status === "loading" && state.items.length === 0) {
        return h("section", { className: "dsh-wp-page", "aria-label": "桌面背景" },
          h("div", { className: "dsh-wp-container" },
            header,
            h("div", { className: "dsh-wp-card" },
              h("div", { className: "dsh-wp-state", role: "status" },
                h("div", { className: "dsh-wp-spinner", "aria-hidden": true }),
                h("div", { className: "dsh-wp-state-text" }, "正在读取壁纸列表…")))));
      }

      if (state.status === "error") {
        return h("section", { className: "dsh-wp-page", "aria-label": "桌面背景" },
          h("div", { className: "dsh-wp-container" },
            header,
            h("div", { className: "dsh-wp-card" },
              h("div", { className: "dsh-wp-state", role: "alert" },
                h("div", { className: "dsh-wp-empty-title" }, "无法读取壁纸"),
                h("div", { className: "dsh-wp-state-text" }, state.actionError || "插件服务暂时不可用，请稍后重试。"),
                h("button", { type: "button", className: "dsh-wp-btn dsh-wp-btn-primary", onClick: function () { void refreshState(); } }, "重试")))));
      }

      var currentLabel = current ? current.name : "默认背景";
      var currentHint = current
        ? (current.type === "url" ? "网络图片 · " + hostOf(current.src) : "本地图片")
        : "未设置壁纸，界面保持 DeepSeek Harness 原生外观";
      var autoHint = !state.autoRotate
        ? "默认关闭，手动点击下方壁纸进行切换"
        : (autoEffective
          ? "每 " + intervalLabel(state.intervalMinutes) + " 自动切换到下一张壁纸"
          : "至少需要 2 张壁纸才会自动轮换");

      var notices = [];
      if (state.currentError) {
        notices.push(h("div", { key: "current-error", className: "dsh-wp-banner", role: "alert" },
          h("div", { className: "dsh-wp-banner-text" },
            h("strong", null, "当前背景加载失败"),
            state.currentError.message),
          h("div", { className: "dsh-wp-banner-actions" },
            h("button", { type: "button", className: "dsh-wp-btn dsh-wp-btn-small", onClick: retryCurrent }, "重试"))));
      }
      if (state.actionError) {
        notices.push(h("div", { key: "action-error", className: "dsh-wp-banner", role: "alert" },
          h("div", { className: "dsh-wp-banner-text" }, state.actionError),
          h("div", { className: "dsh-wp-banner-actions" },
            h("button", { type: "button", className: "dsh-wp-btn dsh-wp-btn-small", onClick: clearActionError }, "关闭"))));
      }
      if (state.rotationError) {
        notices.push(h("div", { key: "rotation-error", className: "dsh-wp-banner", role: "status" },
          h("div", { className: "dsh-wp-banner-text" }, state.rotationError),
          h("div", { className: "dsh-wp-banner-actions" },
            h("button", { type: "button", className: "dsh-wp-btn dsh-wp-btn-small", onClick: clearActionError }, "关闭"))));
      }

      var settingsCard = h("div", { className: "dsh-wp-card" },
        h("div", { className: "dsh-wp-row" },
          h("div", { className: "dsh-wp-now" },
            h("div", { className: "dsh-wp-eyebrow" }, "当前背景"),
            h("div", { className: "dsh-wp-now-name", title: currentLabel }, currentLabel),
            h("div", { className: "dsh-wp-hint" }, currentHint)),
          h("button", {
            type: "button",
            className: "dsh-wp-btn dsh-wp-btn-ghost",
            disabled: interactionsDisabled || (!current && !state.autoRotate),
            title: "清除当前背景并关闭自动轮换，恢复 DSH 原生外观",
            onClick: onRestore
          }, "恢复默认")),
        h("div", { className: "dsh-wp-divider" }),
        h("div", { className: "dsh-wp-row" },
          h("div", { className: "dsh-wp-auto-text" },
            h("div", { className: "dsh-wp-row-title" }, "自动轮换"),
            h("div", { className: "dsh-wp-hint" }, autoHint)),
          h("div", { className: "dsh-wp-auto-controls" },
            h("button", {
              type: "button",
              role: "switch",
              "aria-checked": state.autoRotate ? "true" : "false",
              "aria-label": "自动轮换",
              className: "dsh-wp-switch" + (state.autoRotate ? " is-on" : ""),
              disabled: interactionsDisabled,
              onClick: onToggleAuto
            }, h("span", { className: "dsh-wp-switch-thumb", "aria-hidden": true })),
            h("select", {
              className: "dsh-wp-select",
              "aria-label": "自动轮换间隔",
              value: state.intervalMinutes,
              disabled: interactionsDisabled || !state.autoRotate,
              onChange: onIntervalChange
            }, INTERVAL_OPTIONS.map(function (option) {
              return h("option", { key: option.value, value: option.value }, option.label);
            })))));

      var addCard = h("div", { className: "dsh-wp-card" },
        h("div", { className: "dsh-wp-section-head" },
          h("h2", { className: "dsh-wp-h2" }, "添加壁纸"),
          h("span", { className: "dsh-wp-hint" }, "本地图片和网络图片会一起出现在壁纸列表中")),
        h("div", { className: "dsh-wp-add-grid" },
          h("div", { className: "dsh-wp-add-col" },
            h("div", { className: "dsh-wp-add-title" }, "本地图片"),
            h("div", {
              className: "dsh-wp-drop" + (dragOver ? " is-dragover" : ""),
              onDragOver: onDragOver,
              onDragEnter: onDragOver,
              onDragLeave: onDragLeave,
              onDrop: onDrop
            },
              h("input", {
                ref: inputRef,
                type: "file",
                accept: "image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp",
                multiple: true,
                style: { display: "none" },
                onChange: onFileInputChange
              }),
              h("span", { className: "dsh-wp-drop-icon" }, h(ImageGlyph, { size: 26 })),
              h("div", null,
                uploading ? (progress || "正在导入…") : "拖拽图片到这里，或 ",
                uploading ? null : h("button", {
                  type: "button",
                  className: "dsh-wp-link-btn",
                  disabled: interactionsDisabled,
                  onClick: openFilePicker
                }, "选择本地图片")),
              h("div", { className: "dsh-wp-hint" }, "支持 JPG / PNG / WebP，可多选，单张不超过 " + MAX_UPLOAD_MB + " MB"))),
          h("div", { className: "dsh-wp-add-col" },
            h("div", { className: "dsh-wp-add-title" }, "网络图片"),
            h("form", { className: "dsh-wp-url-form", onSubmit: onUrlSubmit },
              h("input", {
                className: "dsh-wp-input",
                type: "url",
                inputMode: "url",
                autoComplete: "off",
                spellCheck: false,
                placeholder: "https://example.com/wallpaper.jpg",
                "aria-label": "网络图片地址",
                value: urlValue,
                disabled: interactionsDisabled,
                onChange: function (event) { setUrlValue(event.target.value); }
              }),
              h("button", {
                type: "submit",
                className: "dsh-wp-btn dsh-wp-btn-primary",
                disabled: interactionsDisabled || !urlValue.trim()
              }, addingUrl ? "添加中…" : "添加")),
            h("div", { className: "dsh-wp-hint" }, "仅支持 http:// 或 https:// 地址；图片直接从网络加载，离线时无法显示"),
            errors.length > 0 ? h("div", { className: "dsh-wp-form-errors", role: "alert" },
              h("ul", null, errors.map(function (message, index) {
                return h("li", { key: index }, message);
              }))) : null)));

      var tiles = state.items.map(function (item) {
        var active = state.currentId === item.id;
        var failed = !!state.failed[item.id];
        var subtitle = item.type === "url" ? hostOf(item.src) : "本地图片";
        return h("div", {
          key: item.id,
          className: "dsh-wp-tile" + (active ? " is-active" : "") + (interactionsDisabled ? " is-busy" : "")
        },
          h("button", {
            type: "button",
            className: "dsh-wp-tile-main",
            "aria-pressed": active ? "true" : "false",
            "aria-label": (active ? "当前壁纸：" : "使用壁纸：") + item.name,
            title: item.type === "url" ? item.src : item.name,
            disabled: interactionsDisabled,
            onClick: function () { onSelect(item); }
          },
            h("span", { className: "dsh-wp-thumb" },
              failed
                ? h("span", { className: "dsh-wp-thumb-fallback" },
                    h(ImageGlyph, { size: 22 }),
                    h("span", null, "加载失败"))
                : h("img", {
                    src: item.src,
                    alt: "",
                    loading: "lazy",
                    decoding: "async",
                    draggable: false,
                    onLoad: function () { clearFailed(item.id); },
                    onError: function () { markFailed(item.id); }
                  }),
              item.type === "url" ? h("span", { className: "dsh-wp-pill dsh-wp-pill-url" }, "网络") : null,
              active ? h("span", { className: "dsh-wp-pill dsh-wp-pill-active" }, "使用中") : null),
            h("span", { className: "dsh-wp-tile-meta" },
              h("span", { className: "dsh-wp-tile-name", title: item.name }, item.name),
              h("span", { className: "dsh-wp-tile-sub", title: item.type === "url" ? item.src : item.name }, subtitle))),
          h("button", {
            type: "button",
            className: "dsh-wp-tile-delete",
            "aria-label": "删除 " + item.name,
            title: "删除",
            disabled: interactionsDisabled,
            onClick: function (event) { event.stopPropagation(); onDelete(item); }
          }, h(TrashGlyph, { size: 14 })));
      });

      var galleryCard = h("div", { className: "dsh-wp-card" },
        h("div", { className: "dsh-wp-gallery-head" },
          h("h2", { className: "dsh-wp-h2" }, "我的壁纸"),
          h("span", { className: "dsh-wp-count" }, state.items.length + " 张")),
        state.items.length === 0
          ? h("div", { className: "dsh-wp-empty" },
              h("span", { className: "dsh-wp-empty-icon" }, h(ImageGlyph, { size: 30 })),
              h("div", { className: "dsh-wp-empty-title" }, "还没有壁纸"),
              h("div", { className: "dsh-wp-hint" }, "添加一张本地图片，或粘贴一个网络图片地址开始使用。"))
          : h("div", { className: "dsh-wp-grid" }, tiles));

      return h("section", { className: "dsh-wp-page", "aria-label": "桌面背景" },
        h("div", { className: "dsh-wp-container" },
          header,
          notices,
          settingsCard,
          addCard,
          galleryCard));
    }

    // ---------------------------------------------------------------------
    // Plugin entry
    // ---------------------------------------------------------------------

    function apply(ctx) {
      ctx.effect(function () {
        startController();
        return teardown;
      }, "wallpaper-switcher: background layer");

      ctx.slots.inject("main", function () {
        return ctx.slots.register({
          name: "main",
          key: PANEL_ID
        }, WallpaperPage);
      });

      ctx.slots.inject("sidebar.panellist", function () {
        return ctx.slots.register({
          name: "sidebar.panellist",
          id: PANEL_ID,
          order: 1,
          label: function () { return "桌面背景"; }
        }, WallpaperIcon);
      });
    }

    exports.name = "wallpaper-switcher";
    exports.inject = ["slots"];
    exports.apply = apply;
    return module.exports;
  }
});
