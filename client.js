window.__ModuleLoader__.load({
  id: "dsh-antigravity",
  factory: (require) => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });

    const React = require("react");
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const name = "dsh-antigravity";
    const inject = ["slots", "locale"];
    const NS = "settings.dsh-antigravity";
    const EVENT_NAME = "dsh-antigravity:state-changed";

    const zh = {
      nav: "Antigravity 设置",
      title: "Google Antigravity 专属设置",
      subtitle: "集中管理 Antigravity 三档路由、所有会话默认生效策略（含 IM Bot）、模型与执行参数、放行工具及本地官方 `agy` 诊断。",
      sectionRouting: "路由档位与全局会话策略",
      modeOff: "无路由",
      modeCollab: "协作模式",
      modeWork: "工作路由",
      modeFull: "完全路由",
      modeOffDesc: "普通 DSH 模式：不拦截本地工具，仅在你或模型主动调用 `antigravity_agent` 时触发。",
      modeCollabDesc: "强监督协作模式：开局必须先启动 Antigravity，Antigravity 全程监视前台（发现干蠢事时拦截并提供改善建议/更优方案）、承接所有高难度编码任务，且必须 Antigravity 与前台双方都确认完成（双签验收）才结束本轮会话。",
      modeWorkDesc: "工作路由：硬拦截本地干活工具，所有编码/文件/命令/调研等实质性工作均委派给原版 Antigravity；简单寒暄与结果整理可由 DSH 处理。",
      modeFullDesc: "完全路由：说话风格本身也是工作的一部分——每一条用户消息（含闲聊、问答、讨论、IM Bot 私聊与全部任务）均直接路由给原版 Antigravity，并保留其原生回复风格。",
      collabStyleLabel: "协作模式分工策略",
      collabBalanced: "均衡协作（监督纠偏 + 高难度编码接管）",
      collabAgyArchitect: "Antigravity 架构监督 + 高难度核心攻关",
      collabAgyCoder: "Antigravity 主力编码（accept-edits）+ DSH 测试与集成验收",
      collabStartFirstTitle: "开局强制先启动 Antigravity（防止 DSH 偷偷自己干）",
      collabStartFirstDesc: "开启后，协作模式每轮开局会锁定前台本地干活工具，必须先调用 `antigravity_agent` 启动协作（可后台并行）后才解锁本地工具。",
      collabWatchdogTitle: "启用 Antigravity 监视前台（拦截蠢事 + 主动提供更优方案）",
      collabWatchdogDesc: "检测到连续报错、高危操作或达到检查步数间隔时，后台自动触发只读 Antigravity 监视审查；发现偏差可硬拦截并提供改善建议或更优方案。",
      collabWatchdogIntervalLabel: "监视巡检间隔（每 N 次前台工具调用，2–15）",
      collabDualSignoffTitle: "启用双签验收（须 Antigravity 与前台都认为完成才结束本轮）",
      collabDualSignoffDesc: "前台准备结束本轮回答时自动交由 Antigravity 独立复核；未通过则自动续跑本轮并把缺陷与建议交给前台继续修复。",
      collabMaxSignoffLabel: "最大双签返工轮次（1–5，防死循环）",
      collabMaxDiscussLabel: "最大双端讨论轮次（1–5，分歧协商上限）",
      collabDockBlocked: "🛑 Antigravity 已拦截前台操作",
      collabDockReviewing: "⚖️ Antigravity 正在双签验收本轮结果…",
      collabDockRejected: "⚠️ 双签验收未通过，前台正在按 Antigravity 意见修复",
      collabDockApproved: "✅ Antigravity 与前台已双签确认任务完成",
      collabDockWatching: "👁️ Antigravity 监视器正在审查前台操作…",
      collabDockDiscussing: "💬 DSH 与 Antigravity 正在讨论方案分歧…",
      collabDockConsensus: "🤝 双方已达成共识，按一致方案继续推进",
      applyAllTitle: "所有会话自动开启此模式（含 IM Bot 自动创建的会话）",
      applyAllDesc: "开启后，无论是现有会话还是 IM Bot 自动新建的会话，都会自动套用上方选定的路由档位，无需手动逐个开启；关闭则仅对聊天栏里单独覆盖的会话生效。",
      applyAllOn: "全局生效（含 IM Bot）",
      applyAllOff: "仅单会话覆盖",
      verbatimTitle: "完全路由原样保真输出（保留 Gemini / Antigravity 原生说话风格）",
      verbatimDesc: "开启后，在「完全路由」模式下禁止 DSH 对 Antigravity 的回复做二次改写、压缩或添加多余前缀，直接忠实输出正文。",
      clearOverrides: "清除单会话覆盖（{count}）",
      complianceTitle: "条款合规与 IM Bot 安全提醒（Section 6）",
      complianceBody: "本插件仅拉起本地未修改的官方 `agy` CLI（零 OAuth 抓取、不做裸模型代理）。若开启全局路由并接入 IM Bot，请务必仅限你本人私聊白名单使用，切勿向群聊或他人共享个人 Antigravity 订阅额度。",
      sectionModel: "模型、推理强度与执行权限",
      modelLabel: "默认 Antigravity 模型",
      modelDefault: "跟随 agy 默认模型",
      modelCustomPlaceholder: "或手动输入模型 ID（留空使用下拉选择）",
      effortLabel: "默认推理强度（--effort）",
      effortDefault: "跟随模型默认",
      execModeLabel: "默认执行模式（--mode）",
      execAcceptEdits: "accept-edits（允许读写与编辑文件）",
      execPlan: "plan（仅只读分析与规划，不改文件）",
      execAuto: "auto（自动模式，依赖系统沙箱）",
      execDefault: "default（官方 CLI 默认）",
      autoApproveLabel: "无头模式自动审批工具权限（--dangerously-skip-permissions）",
      autoApproveHint: "无头 CLI 下必须开启，否则即便是 `plan` 只读模式执行只读检查命令也会被静默拒绝并中止会话。",
      sandboxLabel: "启用官方终端沙箱（--sandbox）",
      sandboxHint: "需要操作系统支持终端沙箱环境；若本机 Windows 版本不支持请保持关闭。",
      sectionContext: "会话上下文、放行工具与附加目录",
      autoReuseLabel: "按 DSH 会话自动续接 Antigravity conversation_id",
      autoReuseHint: "开启后，同一桌面对话或 IM 私聊会话的多轮追问会自动延续同一个 Antigravity 上下文。",
      clearSessions: "清空会话绑定（{count}）",
      allowToolsLabel: "路由模式下额外放行的 DSH 本地工具（逗号或换行分隔）",
      allowToolsHint: "工作路由 / 完全路由默认放行：{defaults}。可在此追加自定义工具名（如 wa_group_admin、gemini_image）。",
      addDirsLabel: "默认附加工作区目录（--add-dir，每行一个绝对路径）",
      addDirsHint: "每次调用 `agy` 时自动附带这些目录的访问权限。",
      sectionCliCfg: "CLI 路径、并发与超时",
      agyPathLabel: "官方 agy 可执行文件路径（留空自动探测）",
      agyPathPlaceholder: "例如 C:\\path\\to\\agy.exe 或 /usr/local/bin/agy",
      maxConcurrentLabel: "最大并发任务数（1–10，实时生效）",
      timeoutLabel: "默认单次超时（秒，10–3600）",
      saveBtn: "保存更改",
      resetBtn: "恢复默认设置",
      sectionDiag: "本地官方 agy 状态与配额",
      cliReady: "已就绪",
      cliMissing: "未检测到 agy",
      refresh: "刷新状态",
      refreshModels: "刷新模型",
      loading: "读取中…",
      saving: "保存中…",
      saved: "已保存并实时生效",
      errorPrefix: "操作失败：",
      quotaEmpty: "暂无配额数据",
      metaStateFile: "配置文件：",
      metaProvider: "原生 Subagent Provider：",
      pillOff: "AGY · 无路由",
      pillCollab: "AGY · 协作模式",
      pillWork: "AGY · 工作路由",
      pillFull: "AGY · 完全路由",
      menuSessionHeader: "当前会话路由（仅作用于本会话）",
      menuInherit: "跟随全局（当前：{mode}）",
      menuNoSessionHint: "尚未创建会话，发送首条消息后即可单独调整本会话路由。当前将继承全局设置（{mode}）。",
      menuGlobalFooter: "仅作用于当前会话，不影响其他会话。修改全部会话与 IM Bot 默认档位请前往「设置 → Antigravity 设置」。",
      tagGlobal: "跟随全局",
      tagSession: "仅本会话",
      runQueued: "排队中",
      runRunning: "执行中",
      runSuccess: "已完成",
      runError: "失败",
      runAborted: "已取消",
      runTimeout: "已超时",
      runStop: "停止",
      runStopping: "中止中…",
      runStepsLabel: "工作步骤（{count}）",
      runShowSteps: "展开步骤",
      runHideSteps: "收起步骤",
      runStreamLabel: "实时输出预览",
      runResultLabel: "返回结果",
      runShowResult: "展开结果",
      runHideResult: "收起结果",
      runEmptySteps: "等待 Antigravity 报告首个步骤…",
      runMonitorTitle: "实时工作进程（全部会话）",
      runMonitorEmpty: "当前没有运行中或最近的 Antigravity 任务。",
    };

    const en = {
      nav: "Antigravity",
      title: "Google Antigravity Settings",
      subtitle: "Configure 3-tier Antigravity routing, global all-sessions mode (including IM Bot auto-created sessions), model/runtime options, allowlists, and local `agy` diagnostics.",
      sectionRouting: "Routing Tier & Global Session Scope",
      modeOff: "Off",
      modeCollab: "Collab",
      modeWork: "Work Routing",
      modeFull: "Full Routing",
      modeOffDesc: "Normal DSH mode: local tools stay enabled; `antigravity_agent` is called only on demand.",
      modeCollabDesc: "Supervised collaboration mode: requires starting Antigravity first each turn, monitors foreground actions (blocking foolish mistakes and delivering better plans), handles all high-difficulty coding tasks, and requires dual sign-off from both Antigravity and foreground before ending a turn.",
      modeWorkDesc: "Work routing: hard-denies local do-work tools and routes all coding/file/shell/research work to official Antigravity; DSH may still handle casual greetings and summaries.",
      modeFullDesc: "Full routing: speaking style is part of the work — every user message (casual chat, Q&A, IM Bot DMs, and all tasks) routes straight to official Antigravity preserving its native voice.",
      collabStyleLabel: "Collaboration Strategy",
      collabBalanced: "Balanced (watchdog supervision + high-difficulty coding)",
      collabAgyArchitect: "Antigravity Architect Supervisor + Core Hard Tasks",
      collabAgyCoder: "Antigravity Lead Coder (accept-edits) + DSH Test & Verify",
      collabStartFirstTitle: "Require starting Antigravity first each turn",
      collabStartFirstDesc: "Locks foreground local do-work tools at turn start until `antigravity_agent` is launched (can run in background for parallel work).",
      collabWatchdogTitle: "Enable Antigravity foreground watchdog (block mistakes + suggest better plans)",
      collabWatchdogDesc: "Automatically runs read-only Antigravity reviews on repeated errors, risky commands, or every N foreground tool steps; can block and steer foreground.",
      collabWatchdogIntervalLabel: "Watchdog check interval (foreground tool steps, 2–15)",
      collabDualSignoffTitle: "Require dual sign-off (both Antigravity and foreground must approve completion)",
      collabDualSignoffDesc: "Before a turn ends, Antigravity independently reviews the work; rejections automatically keep the turn open with concrete fixes.",
      collabMaxSignoffLabel: "Max dual sign-off rounds (1–5, loop guard)",
      collabMaxDiscussLabel: "Max agent discussion rounds (1–5, debate cap)",
      collabDockBlocked: "🛑 Antigravity blocked foreground action",
      collabDockReviewing: "⚖️ Antigravity is running dual sign-off review…",
      collabDockRejected: "⚠️ Dual sign-off rejected — foreground fixing issues",
      collabDockApproved: "✅ Dual sign-off approved by Antigravity & foreground",
      collabDockWatching: "👁️ Antigravity watchdog is reviewing foreground…",
      collabDockDiscussing: "💬 DSH & Antigravity are discussing a disagreement…",
      collabDockConsensus: "🤝 Consensus reached — continuing with agreed plan",
      applyAllTitle: "Enable automatically for all sessions (including IM Bot auto-created sessions)",
      applyAllDesc: "When ON, all existing sessions and new sessions created automatically by IM Bot inherit the selected routing tier without manual toggling. When OFF, only sessions overridden in the composer bar use routing.",
      applyAllOn: "All Sessions (incl. IM Bot)",
      applyAllOff: "Per-Session Only",
      verbatimTitle: "Preserve Antigravity / Gemini response verbatim in Full Routing",
      verbatimDesc: "When ON in Full Routing mode, instructs DSH to output Antigravity's response faithfully without rewriting, paraphrasing, or adding wrapper prefixes.",
      clearOverrides: "Clear per-session overrides ({count})",
      complianceTitle: "Compliance & IM Bot Safety (Section 6)",
      complianceBody: "Spawns only the unmodified local official `agy` CLI (no OAuth scraping, no raw model proxy). For IM Bot usage, strictly restrict to your own personal DM whitelist — never share individual subscriptions in group chats.",
      sectionModel: "Model, Reasoning Effort & Execution",
      modelLabel: "Default Antigravity Model",
      modelDefault: "Use agy CLI default",
      modelCustomPlaceholder: "Or enter custom model ID",
      effortLabel: "Default Reasoning Effort (--effort)",
      effortDefault: "Model default",
      execModeLabel: "Default Execution Mode (--mode)",
      execAcceptEdits: "accept-edits (allow file edits)",
      execPlan: "plan (read-only analysis & planning)",
      execAuto: "auto (OS sandbox dependent)",
      execDefault: "default (CLI default)",
      autoApproveLabel: "Auto-approve tool permissions in headless mode (--dangerously-skip-permissions)",
      autoApproveHint: "Required in headless `-p` runs; without it even read-only inspection commands in `plan` mode are soft-denied and cancelled.",
      sandboxLabel: "Enable official terminal sandbox (--sandbox)",
      sandboxHint: "Requires OS sandbox support; keep off if unsupported on this OS build.",
      sectionContext: "Session Continuity, Tool Allowlist & Extra Directories",
      autoReuseLabel: "Auto-reuse Antigravity conversation_id per DSH session",
      autoReuseHint: "Follow-up turns in the same desktop chat or IM Bot session seamlessly continue the same Antigravity conversation.",
      clearSessions: "Reset session bindings ({count})",
      allowToolsLabel: "Extra allowed DSH tools during Work / Full routing (comma or newline separated)",
      allowToolsHint: "Built-in allowlist: {defaults}. Add extra local tool names here if needed.",
      addDirsLabel: "Default extra workspace directories (--add-dir, one absolute path per line)",
      addDirsHint: "Passed automatically via `--add-dir` on every `agy` run.",
      sectionCliCfg: "CLI Binary, Concurrency & Timeout",
      agyPathLabel: "Official agy executable path (blank = auto-detect)",
      agyPathPlaceholder: "e.g. C:\\path\\to\\agy.exe or /usr/local/bin/agy",
      maxConcurrentLabel: "Max concurrent runs (1–10, live)",
      timeoutLabel: "Default timeout (seconds, 10–3600)",
      saveBtn: "Save changes",
      resetBtn: "Reset defaults",
      sectionDiag: "Local Official agy Status & Quota",
      cliReady: "Ready",
      cliMissing: "agy not found",
      refresh: "Refresh",
      refreshModels: "Refresh models",
      loading: "Loading…",
      saving: "Saving…",
      saved: "Saved & applied live",
      errorPrefix: "Error: ",
      quotaEmpty: "No quota rows available",
      metaStateFile: "State file: ",
      metaProvider: "Native SubagentProvider: ",
      pillOff: "AGY · Off",
      pillCollab: "AGY · Collab",
      pillWork: "AGY · Work",
      pillFull: "AGY · Full",
      menuSessionHeader: "This Session Routing (session-only)",
      menuInherit: "Follow global (currently: {mode})",
      menuNoSessionHint: "No session ID yet. Send the first message to override this session individually; it currently inherits global ({mode}).",
      menuGlobalFooter: "Affects this session only — other sessions are untouched. Change global / IM Bot defaults in Settings → Antigravity.",
      tagGlobal: "Global",
      tagSession: "Session",
      runQueued: "Queued",
      runRunning: "Running",
      runSuccess: "Done",
      runError: "Error",
      runAborted: "Aborted",
      runTimeout: "Timed out",
      runStop: "Stop",
      runStopping: "Stopping…",
      runStepsLabel: "Steps ({count})",
      runShowSteps: "Show steps",
      runHideSteps: "Hide steps",
      runStreamLabel: "Live output preview",
      runResultLabel: "Final output",
      runShowResult: "Show output",
      runHideResult: "Hide output",
      runEmptySteps: "Waiting for Antigravity to report first step…",
      runMonitorTitle: "Live Runs (All Sessions)",
      runMonitorEmpty: "No active or recent Antigravity runs.",
    };

    const STYLES = `
      .dsh-agy-wrap { display: flex; flex-direction: column; gap: 14px; padding: 4px 2px 24px; color: var(--dsw-alias-label-primary, inherit); font-size: 13px; }
      .dsh-agy-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
      .dsh-agy-title { margin: 0; font-size: 16px; font-weight: 600; color: var(--dsw-alias-label-primary, inherit); }
      .dsh-agy-sub { margin: 4px 0 0; color: var(--dsw-alias-label-secondary, inherit); font-size: 12px; line-height: 1.5; }
      .dsh-agy-card { border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.24)); border-radius: var(--dsw-radius-md, 10px); padding: 14px; background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-settings-card-fill, transparent)); color: var(--dsw-alias-label-primary, inherit); display: flex; flex-direction: column; gap: 11px; }
      .dsh-agy-card.mode-collab { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 52%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 8%, var(--dsw-alias-bg-layer-1, transparent)); }
      .dsh-agy-card.mode-work { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 52%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 8%, var(--dsw-alias-bg-layer-1, transparent)); }
      .dsh-agy-card.mode-full { border-color: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 55%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 9%, var(--dsw-alias-bg-layer-1, transparent)); }
      .dsh-agy-card.warn { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 48%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 8%, var(--dsw-alias-bg-layer-1, transparent)); }
      .dsh-agy-card.warn > strong { color: var(--dsw-alias-state-warn-label, var(--dsw-alias-state-warn-primary, inherit)); }
      .dsh-agy-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
      .dsh-agy-grid2 { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 10px; }
      .dsh-agy-seg { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; padding: 4px; border-radius: var(--dsw-radius-md, 9px); background: var(--dsw-alias-bg-module-platform, var(--dsw-alias-bg-layer-3, rgba(128,128,128,0.12))); border: 1px solid var(--dsw-alias-border-l1, transparent); }
      .dsh-agy-seg-btn { border: 1px solid transparent; border-radius: var(--dsw-radius-sm, 7px); padding: 8px 8px; background: transparent; color: var(--dsw-alias-label-secondary, inherit); font-size: 12px; font-weight: 500; cursor: pointer; transition: all 0.14s ease; }
      .dsh-agy-seg-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.14)); color: var(--dsw-alias-label-primary, inherit); }
      .dsh-agy-seg-btn.active-off { background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base, Canvas)); border-color: var(--dsw-alias-border-l3, var(--dsw-alias-border-l2, rgba(128,128,128,0.35))); color: var(--dsw-alias-label-primary, CanvasText); font-weight: 600; box-shadow: 0 1px 2px rgba(0,0,0,0.06); }
      .dsh-agy-seg-btn.active-collab { background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 16%, var(--dsw-alias-bg-layer-1, transparent)); border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 60%, transparent); color: var(--dsw-alias-state-business-primary, #3b82f6); font-weight: 600; }
      .dsh-agy-seg-btn.active-work { background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 16%, var(--dsw-alias-bg-layer-1, transparent)); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 60%, transparent); color: var(--dsw-alias-state-success-primary, #10b981); font-weight: 600; }
      .dsh-agy-seg-btn.active-full { background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 16%, var(--dsw-alias-bg-layer-1, transparent)); border-color: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 60%, transparent); color: var(--dsw-alias-state-done-primary, #7c3aed); font-weight: 600; }
      .dsh-agy-badge { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.3)); color: var(--dsw-alias-label-secondary, inherit); background: var(--dsw-alias-bg-module-platform, transparent); }
      .dsh-agy-badge.collab { color: var(--dsw-alias-state-business-primary, #3b82f6); border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 52%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 12%, transparent); }
      .dsh-agy-badge.on { color: var(--dsw-alias-state-success-primary, #10b981); border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 50%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 12%, transparent); }
      .dsh-agy-badge.full { color: var(--dsw-alias-state-done-primary, #7c3aed); border-color: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 55%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 14%, transparent); }
      .dsh-agy-dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; display: inline-block; }
      .dsh-agy-switch { position: relative; width: 42px; height: 22px; border-radius: 999px; border: none; cursor: pointer; padding: 0; flex-shrink: 0; background: var(--dsw-alias-state-idle-primary, rgba(128,128,128,0.38)); transition: background 0.16s ease; }
      .dsh-agy-switch.on { background: var(--dsw-alias-state-success-primary, #10b981); }
      .dsh-agy-switch:disabled { opacity: 0.55; cursor: wait; }
      .dsh-agy-knob { position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: var(--dsw-alias-label-on-color, #fff); transition: transform 0.16s ease; box-shadow: 0 1px 3px rgba(0,0,0,0.25); }
      .dsh-agy-switch.on .dsh-agy-knob { transform: translateX(20px); }
      .dsh-agy-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
      .dsh-agy-label { font-size: 12px; font-weight: 500; color: var(--dsw-alias-label-primary, inherit); }
      .dsh-agy-hint { font-size: 11px; color: var(--dsw-alias-label-secondary, inherit); line-height: 1.45; }
      .dsh-agy-input, .dsh-agy-select, .dsh-agy-textarea { padding: 6px 9px; border-radius: var(--dsw-radius-sm, 7px); border: 1px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2, rgba(128,128,128,0.32))); background: var(--dsw-alias-bg-base, var(--dsw-alias-bg-layer-1, Canvas)); color: var(--dsw-alias-label-primary, CanvasText); font-size: 12px; min-width: 0; width: 100%; box-sizing: border-box; }
      .dsh-agy-input::placeholder, .dsh-agy-textarea::placeholder { color: var(--dsw-alias-label-caption, var(--dsw-alias-label-tertiary, inherit)); }
      .dsh-agy-input:focus, .dsh-agy-select:focus, .dsh-agy-textarea:focus { outline: none; border-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
      .dsh-agy-select option { background: var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, Canvas)); color: var(--dsw-alias-label-primary, CanvasText); }
      .dsh-agy-textarea { min-height: 62px; resize: vertical; font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 11.5px; }
      .dsh-agy-btn { padding: 5px 10px; border-radius: var(--dsw-radius-sm, 7px); border: 1px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2, rgba(128,128,128,0.32))); background: transparent; color: var(--dsw-alias-label-primary, inherit); font-size: 12px; cursor: pointer; white-space: nowrap; transition: background-color 0.14s ease, border-color 0.14s ease; }
      .dsh-agy-btn:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.12)); }
      .dsh-agy-btn.primary { border-color: transparent; background: var(--dsw-alias-button-primary-fill, var(--dsw-alias-brand-primary)); color: var(--dsw-alias-label-primary-foreground, var(--dsw-alias-bg-base, Canvas)); font-weight: 500; }
      .dsh-agy-btn.primary:hover:not(:disabled) { background: var(--dsw-alias-button-primary-hover, var(--dsw-alias-brand-primary)); }
      .dsh-agy-btn:disabled { opacity: 0.5; cursor: not-allowed; }
      .dsh-agy-check { display: flex; align-items: flex-start; gap: 8px; cursor: pointer; }
      .dsh-agy-check input { margin-top: 2px; accent-color: var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)); }
      .dsh-agy-mono { font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); font-size: 11px; word-break: break-all; color: var(--dsw-alias-label-secondary, inherit); }
      .dsh-agy-err { color: var(--dsw-alias-state-error-primary, #ef4444); font-size: 12px; }
      .dsh-agy-ok { color: var(--dsw-alias-state-success-primary, #10b981); font-size: 11.5px; }
      .dsh-agy-quota-row { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 12px; padding: 4px 0; border-top: 1px dashed var(--dsw-alias-border-l2, rgba(128,128,128,0.2)); color: var(--dsw-alias-label-primary, inherit); }
      .dsh-agy-pill-wrap { position: relative; display: inline-flex; align-items: center; }
      .dsh-agy-pill { display: inline-flex; align-items: center; gap: 5px; height: 26px; padding: 0 9px; border-radius: 999px; border: 1px solid var(--dsw-alias-border-l3, var(--dsw-alias-border-l2, rgba(128,128,128,0.32))); background: transparent; color: var(--dsw-alias-label-secondary, inherit); font-size: 11.5px; font-weight: 500; cursor: pointer; white-space: nowrap; transition: all 0.15s ease; }
      .dsh-agy-pill:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.12)); color: var(--dsw-alias-label-primary, inherit); }
      .dsh-agy-pill.mode-collab { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 60%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-business-primary, #3b82f6) 14%, transparent); color: var(--dsw-alias-state-business-primary, #3b82f6); font-weight: 600; }
      .dsh-agy-pill.mode-work { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 60%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 14%, transparent); color: var(--dsw-alias-state-success-primary, #10b981); font-weight: 600; }
      .dsh-agy-pill.mode-full { border-color: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 65%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 15%, transparent); color: var(--dsw-alias-state-done-primary, #7c3aed); font-weight: 600; }
      .dsh-agy-pill:disabled { opacity: 0.55; cursor: wait; }
      .dsh-agy-pop { position: absolute; right: 0; bottom: calc(100% + 6px); z-index: 9999; width: 248px; padding: 10px; border-radius: var(--dsw-radius-md, 10px); border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.28)); background: var(--dsw-alias-button-floating-fill, var(--dsw-alias-bg-layer-2, var(--dsw-alias-bg-base, Canvas))); color: var(--dsw-alias-label-primary, CanvasText); box-shadow: var(--dsw-elevation-prominent, var(--dsw-shadow-lv3, 0 10px 28px rgba(0,0,0,0.18))); display: flex; flex-direction: column; gap: 8px; font-size: 12px; }
      .dsh-agy-pop-hdr { font-size: 11px; font-weight: 600; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit)); }
      .dsh-agy-pop-list { display: flex; flex-direction: column; gap: 3px; }
      .dsh-agy-pop-item { display: flex; align-items: center; justify-content: space-between; width: 100%; text-align: left; padding: 5px 8px; border-radius: var(--dsw-radius-sm, 6px); border: 1px solid transparent; background: transparent; color: var(--dsw-alias-label-primary, inherit); font-size: 12px; cursor: pointer; transition: background-color 0.12s ease; }
      .dsh-agy-pop-item:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.14)); }
      .dsh-agy-pop-item.active { border-color: color-mix(in srgb, var(--dsw-alias-state-business-primary, var(--dsw-alias-brand-primary)) 45%, transparent); background: var(--dsw-alias-interactive-bg-active, color-mix(in srgb, var(--dsw-alias-state-business-primary, #4176e6) 14%, transparent)); color: var(--dsw-alias-label-primary, inherit); font-weight: 600; }
      .dsh-agy-pop-sep { height: 1px; background: var(--dsw-alias-border-l2, rgba(128,128,128,0.2)); margin: 2px 0; }
      @keyframes dsh-agy-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.4; transform: scale(0.82); } }
      .dsh-agy-pulse { width: 8px; height: 8px; border-radius: 50%; background: var(--dsw-alias-state-business-primary, #7c3aed); display: inline-block; flex-shrink: 0; animation: dsh-agy-pulse 1.2s ease-in-out infinite; }
      .dsh-agy-tv { border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.24)); border-radius: var(--dsw-radius-md, 10px); background: var(--dsw-alias-bg-layer-1, transparent); color: var(--dsw-alias-label-primary, inherit); padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; font-size: 12px; margin: 4px 0; }
      .dsh-agy-tv.live { border-color: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 55%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 6%, var(--dsw-alias-bg-layer-1, transparent)); }
      .dsh-agy-tv.err { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 50%, transparent); }
      .dsh-agy-tv-hdr { display: flex; align-items: center; justify-content: space-between; gap: 8px; flex-wrap: wrap; }
      .dsh-agy-tv-title { display: flex; align-items: center; gap: 7px; font-weight: 600; min-width: 0; flex: 1; }
      .dsh-agy-tv-title-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      .dsh-agy-tv-cur { font-size: 12px; color: var(--dsw-alias-label-secondary, inherit); display: flex; align-items: center; gap: 6px; padding: 5px 8px; border-radius: var(--dsw-radius-sm, 6px); background: var(--dsw-alias-bg-module-platform, rgba(128,128,128,0.08)); }
      .dsh-agy-steps { display: flex; flex-direction: column; gap: 4px; max-height: 220px; overflow-y: auto; padding: 6px 8px; border-radius: var(--dsw-radius-sm, 6px); border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.18)); background: var(--dsw-alias-bg-base, transparent); }
      .dsh-agy-step { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; font-size: 11.5px; line-height: 1.45; }
      .dsh-agy-step-left { display: flex; align-items: flex-start; gap: 6px; min-width: 0; flex: 1; }
      .dsh-agy-step-sum { font-family: var(--ds-font-family-code, ui-monospace, SFMono-Regular, Menlo, Consolas, monospace); word-break: break-word; color: var(--dsw-alias-label-primary, inherit); }
      .dsh-agy-step-dur { flex-shrink: 0; font-size: 11px; color: var(--dsw-alias-label-tertiary, var(--dsw-alias-label-secondary, inherit)); }
      .dsh-agy-stream { max-height: 180px; overflow-y: auto; padding: 8px 10px; border-radius: var(--dsw-radius-sm, 6px); border: 1px solid var(--dsw-alias-border-l1, rgba(128,128,128,0.18)); background: var(--dsw-alias-bg-base, transparent); white-space: pre-wrap; word-break: break-word; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-primary, inherit); }
      .dsh-agy-dock { width: 100%; border: 1px solid color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 50%, transparent); border-radius: var(--dsw-radius-md, 10px); background: color-mix(in srgb, var(--dsw-alias-state-done-primary, #7c3aed) 7%, var(--dsw-alias-bg-layer-1, transparent)); padding: 8px 10px; display: flex; flex-direction: column; gap: 6px; font-size: 12px; color: var(--dsw-alias-label-primary, inherit); box-sizing: border-box; }
      .dsh-agy-collab-bar { display: flex; align-items: flex-start; justify-content: space-between; gap: 8px; padding: 6px 8px; border-radius: var(--dsw-radius-sm, 6px); border: 1px solid var(--dsw-alias-border-l2, rgba(128,128,128,0.24)); background: var(--dsw-alias-bg-module-platform, transparent); color: var(--dsw-alias-label-primary, inherit); font-size: 11.5px; line-height: 1.45; }
      .dsh-agy-collab-bar.blocked { border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 52%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 9%, var(--dsw-alias-bg-layer-1, transparent)); }
      .dsh-agy-collab-bar.warn { border-color: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 52%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-warn-primary, #f59e0b) 9%, var(--dsw-alias-bg-layer-1, transparent)); }
      .dsh-agy-collab-bar.ok { border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 50%, transparent); background: color-mix(in srgb, var(--dsw-alias-state-success-primary, #10b981) 9%, var(--dsw-alias-bg-layer-1, transparent)); }
      .dsh-agy-btn-sm { padding: 2px 8px; border-radius: var(--dsw-radius-sm, 6px); border: 1px solid var(--dsw-alias-border-l3, rgba(128,128,128,0.32)); background: transparent; color: var(--dsw-alias-label-primary, inherit); font-size: 11px; cursor: pointer; white-space: nowrap; }
      .dsh-agy-btn-sm:hover:not(:disabled) { background: var(--dsw-alias-interactive-bg-hover, rgba(128,128,128,0.12)); }
      .dsh-agy-btn-sm.danger { color: var(--dsw-alias-state-error-primary, #ef4444); border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary, #ef4444) 45%, transparent); }
    `;

    function apiUrl(path) {
      try {
        return new URL(path, window.location.origin).toString();
      } catch {
        return path;
      }
    }

    async function fetchJson(path, init) {
      const res = await fetch(apiUrl(path), Object.assign({ cache: "no-store", credentials: "same-origin" }, init || {}));
      const text = await res.text();
      let data = null;
      try {
        data = text ? JSON.parse(text) : null;
      } catch {
        throw new Error(res.status + " non-json response");
      }
      if (!res.ok) {
        throw new Error((data && (data.error || data.message)) || res.status + " " + res.statusText);
      }
      return data;
    }

    function broadcastState(payload) {
      try {
        window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: payload }));
      } catch {
        /* ignore */
      }
    }

    function formatTemplate(template, vars) {
      let out = String(template || "");
      if (!vars) return out;
      for (const [k, v] of Object.entries(vars)) {
        out = out.replace("{" + k + "}", String(v));
      }
      return out;
    }

    function parseListText(text) {
      return String(text || "")
        .split(/[\r\n,]+/)
        .map((s) => s.trim())
        .filter(Boolean);
    }

    function computeEffectiveMode(st, sessionId) {
      if (!st) return { mode: "off", source: "global" };
      const overrides = st.sessionOverrides || {};
      if (sessionId && Object.prototype.hasOwnProperty.call(overrides, sessionId)) {
        return { mode: overrides[sessionId], source: "session" };
      }
      return { mode: st.applyToAllSessions ? st.routingMode || "off" : "off", source: "global" };
    }

    // Shared singleton store for real-time Antigravity run + collab status streaming via SSE
    const runsStore = {
      runs: new Map(),
      collab: {},
      listeners: new Set(),
      es: null,
      reconnectTimer: null,
      pollTimer: null,
      started: false,
      snapshot() {
        return {
          runs: Array.from(this.runs.values()).sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0)),
          collab: Object.assign({}, this.collab),
        };
      },
      notify() {
        const snap = this.snapshot();
        for (const fn of this.listeners) {
          try {
            fn(snap);
          } catch {
            /* ignore */
          }
        }
      },
      upsert(run) {
        if (!run || !run.runId) return;
        this.runs.set(run.runId, run);
        this.notify();
      },
      upsertCollab(snap) {
        if (!snap || !snap.sessionId) return;
        this.collab = Object.assign({}, this.collab, { [snap.sessionId]: snap });
        this.notify();
      },
      replaceAll(list, collabMap) {
        if (Array.isArray(list)) {
          this.runs.clear();
          for (const r of list) {
            if (r && r.runId) this.runs.set(r.runId, r);
          }
        }
        if (collabMap && typeof collabMap === "object") {
          this.collab = Object.assign({}, collabMap);
        }
        this.notify();
      },
      async fetchOnce() {
        try {
          const data = await fetchJson("/dsh-antigravity/runs");
          if (data) this.replaceAll(data.runs, data.collab);
        } catch {
          /* ignore */
        }
      },
      connectSse() {
        if (typeof EventSource === "undefined" || this.es) return;
        try {
          const es = new EventSource(apiUrl("/dsh-antigravity/runs/stream"));
          this.es = es;
          es.addEventListener("snapshot", (ev) => {
            try {
              const data = JSON.parse(ev.data);
              if (data) this.replaceAll(data.runs, data.collab);
            } catch {
              /* ignore */
            }
          });
          es.addEventListener("run", (ev) => {
            try {
              const run = JSON.parse(ev.data);
              this.upsert(run);
            } catch {
              /* ignore */
            }
          });
          es.addEventListener("collab", (ev) => {
            try {
              const snap = JSON.parse(ev.data);
              this.upsertCollab(snap);
            } catch {
              /* ignore */
            }
          });
          es.onerror = () => {
            try {
              es.close();
            } catch {
              /* ignore */
            }
            if (this.es === es) this.es = null;
            if (this.listeners.size > 0 && !this.reconnectTimer) {
              this.reconnectTimer = setTimeout(() => {
                this.reconnectTimer = null;
                if (this.listeners.size > 0) this.connectSse();
              }, 2500);
            }
          };
        } catch {
          this.es = null;
        }
      },
      start() {
        if (this.started) return;
        this.started = true;
        this.fetchOnce();
        if (typeof EventSource !== "undefined") {
          this.connectSse();
        } else {
          this.pollTimer = setInterval(() => this.fetchOnce(), 2000);
        }
      },
      stopIfIdle() {
        if (this.listeners.size > 0) return;
        this.started = false;
        if (this.es) {
          try {
            this.es.close();
          } catch {
            /* ignore */
          }
          this.es = null;
        }
        if (this.reconnectTimer) {
          clearTimeout(this.reconnectTimer);
          this.reconnectTimer = null;
        }
        if (this.pollTimer) {
          clearInterval(this.pollTimer);
          this.pollTimer = null;
        }
      },
      subscribe(fn) {
        this.listeners.add(fn);
        this.start();
        fn(this.snapshot());
        return () => {
          this.listeners.delete(fn);
          this.stopIfIdle();
        };
      },
    };

    function useAntigravityRuns() {
      const [snap, setSnap] = useState(() => runsStore.snapshot());
      const [, setTick] = useState(0);

      useEffect(() => runsStore.subscribe(setSnap), []);

      const runs = snap.runs || [];
      const collabBySession = snap.collab || {};
      const hasActive = runs.some((r) => r.status === "queued" || r.status === "running");
      useEffect(() => {
        if (!hasActive) return undefined;
        const iv = setInterval(() => setTick((n) => (n + 1) % 100000), 1000);
        return () => clearInterval(iv);
      }, [hasActive]);

      const cancelRun = useCallback(async (runId) => {
        if (!runId) return;
        try {
          const data = await fetchJson("/dsh-antigravity/runs/cancel", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ runId }),
          });
          if (data && data.run) runsStore.upsert(data.run);
        } catch {
          /* ignore */
        }
      }, []);

      return { runs, collabBySession, cancelRun };
    }

    function formatElapsed(run) {
      if (!run) return "0s";
      if (run.finishedAt) {
        return (Math.round((Number(run.durationSeconds) || 0) * 10) / 10) + "s";
      }
      const sec = Math.max(0, Math.round(((Date.now() - (run.startedAt || Date.now())) / 1000) * 10) / 10);
      return sec.toFixed(sec < 10 ? 1 : 0) + "s";
    }

    function statusLabelOf(status, t) {
      if (status === "queued") return t("runQueued");
      if (status === "running") return t("runRunning");
      if (status === "success") return t("runSuccess");
      if (status === "aborted") return t("runAborted");
      if (status === "timeout") return t("runTimeout");
      return t("runError");
    }

    function stepIconOf(step) {
      if (step.state === "ACTIVE") return "⏳";
      if (step.state === "ERROR") return "❌";
      return step.type === "response" ? "💭" : "✅";
    }

    function renderStepsList(steps, t) {
      if (!steps || steps.length === 0) {
        return h("div", { className: "dsh-agy-hint" }, t("runEmptySteps"));
      }
      return h(
        "div",
        { className: "dsh-agy-steps" },
        steps.map((s, idx) =>
          h(
            "div",
            { key: (s.stepIndex ?? idx) + "-" + idx, className: "dsh-agy-step" },
            h(
              "div",
              { className: "dsh-agy-step-left" },
              h("span", { "aria-hidden": "true" }, stepIconOf(s)),
              h(
                "div",
                { style: { minWidth: 0, flex: 1 } },
                h("div", { className: "dsh-agy-step-sum" }, s.summary || s.toolName),
                s.error ? h("div", { className: "dsh-agy-err", style: { fontSize: "11px" } }, s.error) : null
              )
            ),
            s.durationSeconds !== null && s.durationSeconds !== undefined
              ? h("span", { className: "dsh-agy-step-dur" }, s.durationSeconds + "s")
              : null
          )
        )
      );
    }

    function extractBlockText(block) {
      if (!block || typeof block !== "object") return "";
      const content = block.content || (block.result && block.result.content);
      if (typeof content === "string") return content;
      if (Array.isArray(content)) {
        return content
          .map((p) => (p && typeof p === "object" && typeof p.text === "string" ? p.text : ""))
          .filter(Boolean)
          .join("\n");
      }
      return "";
    }

    function parseArgsSafe(argsRaw) {
      if (!argsRaw || typeof argsRaw !== "string") return {};
      try {
        const parsed = JSON.parse(argsRaw);
        return parsed && typeof parsed === "object" ? parsed : {};
      } catch {
        return {};
      }
    }

    function resolveBlockCallId(props, block, settled) {
      if (props && typeof props.callId === "string" && props.callId) return props.callId;
      if (block && typeof block.callId === "string" && block.callId) return block.callId;
      if (block && block.call && typeof block.call.callId === "string" && block.call.callId) return block.call.callId;
      if (settled && block && block.call && typeof block.call.id === "string" && block.call.id) return block.call.id;
      if (!settled && block && typeof block.id === "string" && block.id) return block.id;
      return "";
    }

    function AntigravityToolView(props) {
      const { block } = props || {};
      const t = (props && props.t) || ((k) => k);
      const { runs, cancelRun } = useAntigravityRuns();
      const settled = (props && props.phase === "result") || Boolean(block && "kind" in block);
      const [showSteps, setShowSteps] = useState(!settled);
      const [showResult, setShowResult] = useState(false);
      const [stopping, setStopping] = useState(false);

      useEffect(() => {
        if (!settled) setShowSteps(true);
      }, [settled]);

      if (!block) return null;

      const callId = resolveBlockCallId(props, block, settled);
      const argsRaw = (settled ? block.call && block.call.argsRaw : "argsRaw" in block ? block.argsRaw : "") || "";
      const parsedArgs = parseArgsSafe(argsRaw);
      const meta = block.meta && typeof block.meta === "object" ? block.meta : {};

      // Strictly bind 1-to-1 by meta.runId or callId — NEVER fall back to an unrelated run!
      const metaRunId = typeof meta.runId === "string" ? meta.runId : "";
      const matchedRun =
        (metaRunId ? runs.find((r) => r.runId === metaRunId) : null) ||
        (callId ? runs.find((r) => r.callId === callId) : null) ||
        null;

      const startedInBg = settled && String(meta.status || "").toUpperCase() === "STARTED_BACKGROUND";
      const isActive =
        !settled ||
        (matchedRun
          ? matchedRun.status === "running" || matchedRun.status === "queued"
          : startedInBg);
      const status = matchedRun
        ? matchedRun.status
        : settled
          ? startedInBg
            ? "running"
            : block.isError || String(meta.status || "").toUpperCase() === "ERROR"
              ? "error"
              : "success"
          : props && props.phase === "preparing"
            ? "queued"
            : "running";

      const title =
        (matchedRun && matchedRun.description) ||
        meta.description ||
        parsedArgs.description ||
        (matchedRun && matchedRun.promptPreview) ||
        (typeof parsedArgs.prompt === "string" ? parsedArgs.prompt.slice(0, 80) : "Antigravity Agent");
      const modelLabel = (matchedRun && matchedRun.model) || meta.model || parsedArgs.model || "default";
      const elapsed = matchedRun
        ? formatElapsed(matchedRun)
        : typeof meta.durationSeconds === "number"
          ? meta.durationSeconds + "s"
          : "";
      const steps = matchedRun ? matchedRun.steps || [] : [];
      const streamPreview = matchedRun ? matchedRun.responsePreview || "" : "";
      const settledText = settled ? extractBlockText(block) : "";

      return h(
        "div",
        {
          className:
            "dsh-agy-tv" +
            (isActive ? " live" : status === "error" || status === "timeout" ? " err" : ""),
        },
        h(
          "div",
          { className: "dsh-agy-tv-hdr" },
          h(
            "div",
            { className: "dsh-agy-tv-title" },
            isActive
              ? h("span", { className: "dsh-agy-pulse", "aria-hidden": "true" })
              : h("span", { "aria-hidden": "true" }, status === "success" ? "✅" : status === "aborted" ? "⏹" : "⚠️"),
            h("span", { className: "dsh-agy-tv-title-text", title }, "Antigravity · " + title)
          ),
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "6px", flexWrap: "wrap" } },
            h(
              "span",
              { className: "dsh-agy-badge" + (isActive ? " full" : status === "success" ? " on" : "") },
              statusLabelOf(status, t) + (elapsed ? " · " + elapsed : "")
            ),
            h("span", { className: "dsh-agy-badge" }, modelLabel),
            steps.length > 0
              ? h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-agy-btn-sm",
                    onClick: () => setShowSteps((v) => !v),
                  },
                  (showSteps ? t("runHideSteps") : t("runShowSteps")) + " (" + steps.length + ")"
                )
              : null,
            settled && settledText
              ? h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-agy-btn-sm",
                    onClick: () => setShowResult((v) => !v),
                  },
                  showResult ? t("runHideResult") : t("runShowResult")
                )
              : null,
            isActive && matchedRun
              ? h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-agy-btn-sm danger",
                    disabled: stopping,
                    onClick: () => {
                      setStopping(true);
                      cancelRun(matchedRun.runId).finally(() => setStopping(false));
                    },
                  },
                  stopping ? t("runStopping") : t("runStop")
                )
              : null
          )
        ),

        // Current live step banner
        matchedRun && (isActive || status !== "success")
          ? h("div", { className: "dsh-agy-tv-cur" }, matchedRun.currentStep)
          : null,

        // Steps timeline
        showSteps && (isActive || steps.length > 0) ? renderStepsList(steps, t) : null,

        // Live streaming text preview while running
        isActive && streamPreview
          ? h(
              "div",
              { style: { display: "flex", flexDirection: "column", gap: "4px" } },
              h("div", { className: "dsh-agy-hint" }, t("runStreamLabel")),
              h("div", { className: "dsh-agy-stream" }, streamPreview)
            )
          : null,

        // Optional settled final text preview
        settled && showResult && settledText
          ? h("div", { className: "dsh-agy-stream" }, settledText)
          : null
      );
    }

    function AntigravityLiveDock(props) {
      const t = (props && props.t) || ((k) => k);
      const sessionId = typeof (props && props.sessionId) === "string" ? props.sessionId : "";
      const { runs, collabBySession, cancelRun } = useAntigravityRuns();
      const [expandedMap, setExpandedMap] = useState({});

      if (!sessionId) return null;

      // Strict per-session filter: only show runs owned by THIS exact sessionId
      const activeRuns = runs.filter(
        (r) => (r.status === "running" || r.status === "queued") && r.sessionId === sessionId
      );

      const collab = collabBySession && collabBySession[sessionId] ? collabBySession[sessionId] : null;
      let collabBanner = null;
      if (collab) {
        if (collab.discussInFlight) {
          collabBanner = {
            cls: "warn",
            title: t("collabDockDiscussing"),
            detail: collab.discussTopic || "",
          };
        } else if (collab.pendingIntervention && collab.pendingIntervention.severity === "block") {
          collabBanner = {
            cls: "blocked",
            title: t("collabDockBlocked"),
            detail: collab.pendingIntervention.summary || collab.pendingIntervention.reason || "",
          };
        } else if (collab.signoff && collab.signoff.inFlight) {
          collabBanner = {
            cls: "warn",
            title: t("collabDockReviewing"),
            detail: "",
          };
        } else if (collab.watchdogInFlight) {
          collabBanner = {
            cls: "",
            title: t("collabDockWatching"),
            detail: "",
          };
        } else if (collab.signoff && collab.signoff.status === "rejected") {
          collabBanner = {
            cls: "warn",
            title: t("collabDockRejected") + " (#" + (collab.signoff.roundsUsed || 1) + ")",
            detail: collab.signoff.lastSummary || "",
          };
        } else if (collab.signoff && collab.signoff.approved && Date.now() - (collab.updatedAt || 0) < 20000) {
          collabBanner = {
            cls: "ok",
            title: t("collabDockApproved"),
            detail: collab.signoff.lastSummary || "",
          };
        } else if (collab.activeConsensus && Date.now() - (collab.activeConsensus.ts || 0) < 20000) {
          collabBanner = {
            cls: "ok",
            title: t("collabDockConsensus"),
            detail: collab.activeConsensus.agreedPlan || collab.activeConsensus.topic || "",
          };
        }
      }

      if (activeRuns.length === 0 && !collabBanner) return null;

      const toggleExpanded = (runId) => {
        setExpandedMap((prev) => Object.assign({}, prev, { [runId]: !prev[runId] }));
      };

      return h(
        "div",
        { className: "dsh-agy-dock" },
        collabBanner
          ? h(
              "div",
              { className: "dsh-agy-collab-bar" + (collabBanner.cls ? " " + collabBanner.cls : "") },
              h(
                "div",
                { style: { display: "flex", flexDirection: "column", gap: "2px", minWidth: 0, flex: 1 } },
                h("strong", null, collabBanner.title),
                collabBanner.detail ? h("div", { className: "dsh-agy-hint" }, collabBanner.detail) : null
              )
            )
          : null,
        activeRuns.map((run) => {
          const isExpanded = Boolean(expandedMap[run.runId]);
          return h(
            "div",
            { key: run.runId, style: { display: "flex", flexDirection: "column", gap: "6px" } },
            h(
              "div",
              { className: "dsh-agy-tv-hdr" },
              h(
                "div",
                { className: "dsh-agy-tv-title" },
                h("span", { className: "dsh-agy-pulse", "aria-hidden": "true" }),
                h(
                  "span",
                  { className: "dsh-agy-tv-title-text", title: run.currentStep },
                  "Antigravity (" + formatElapsed(run) + ") · " + run.currentStep
                )
              ),
              h(
                "div",
                { style: { display: "flex", alignItems: "center", gap: "6px" } },
                h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-agy-btn-sm",
                    onClick: () => toggleExpanded(run.runId),
                  },
                  (isExpanded ? t("runHideSteps") : t("runShowSteps")) + " (" + (run.steps ? run.steps.length : 0) + ")"
                ),
                h(
                  "button",
                  {
                    type: "button",
                    className: "dsh-agy-btn-sm danger",
                    onClick: () => cancelRun(run.runId),
                  },
                  t("runStop")
                )
              )
            ),
            isExpanded ? renderStepsList(run.steps || [], t) : null,
            isExpanded && run.responsePreview
              ? h("div", { className: "dsh-agy-stream" }, run.responsePreview)
              : null
          );
        })
      );
    }

    function AntigravityQuickToggle(props) {
      const t = props.t || ((k) => k);
      const sessionId = typeof props.sessionId === "string" ? props.sessionId : "";
      const [state, setState] = useState(null);
      const [available, setAvailable] = useState(true);
      const [busy, setBusy] = useState(false);
      const [open, setOpen] = useState(false);
      const wrapRef = useRef(null);

      const load = useCallback(async () => {
        try {
          const data = await fetchJson("/dsh-antigravity/state");
          if (data && data.state) setState(data.state);
          if (data && data.cli) setAvailable(Boolean(data.cli.available));
        } catch {
          /* keep last known */
        }
      }, []);

      useEffect(() => {
        load();
        const onSync = (ev) => {
          const d = ev && ev.detail;
          if (d && d.state) setState(d.state);
          if (d && d.cli) setAvailable(Boolean(d.cli.available));
        };
        window.addEventListener(EVENT_NAME, onSync);
        return () => window.removeEventListener(EVENT_NAME, onSync);
      }, [load]);

      useEffect(() => {
        if (!open) return undefined;
        const onDocClick = (ev) => {
          if (wrapRef.current && !wrapRef.current.contains(ev.target)) {
            setOpen(false);
          }
        };
        document.addEventListener("mousedown", onDocClick);
        return () => document.removeEventListener("mousedown", onDocClick);
      }, [open]);

      const postSessionOverride = async (mode) => {
        if (busy || !sessionId) return;
        setBusy(true);
        try {
          const data = await fetchJson("/dsh-antigravity/session-override", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ sessionId, mode }),
          });
          if (data && data.state) setState(data.state);
          broadcastState(data);
          setOpen(false);
        } catch {
          /* ignore */
        } finally {
          setBusy(false);
        }
      };

      const eff = computeEffectiveMode(state, sessionId);
      const modeNameOf = (m) =>
        m === "full" ? t("modeFull") : m === "work" ? t("modeWork") : m === "collab" ? t("modeCollab") : t("modeOff");
      const pillLabel =
        eff.mode === "full"
          ? t("pillFull")
          : eff.mode === "work"
            ? t("pillWork")
            : eff.mode === "collab"
              ? t("pillCollab")
              : t("pillOff");
      const globalEffectiveMode = state && state.applyToAllSessions ? state.routingMode || "off" : "off";
      const hasSessionOverride = Boolean(
        sessionId && state && state.sessionOverrides && Object.prototype.hasOwnProperty.call(state.sessionOverrides, sessionId)
      );

      return h(
        "div",
        { ref: wrapRef, className: "dsh-agy-pill-wrap" },
        h(
          "button",
          {
            type: "button",
            className: "dsh-agy-pill" + (eff.mode !== "off" ? " mode-" + eff.mode : ""),
            disabled: busy || !available,
            title: !available
              ? t("cliMissing")
              : pillLabel + "（" + (eff.source === "session" ? t("tagSession") : t("tagGlobal")) + "）",
            onClick: () => setOpen((v) => !v),
          },
          h("span", { className: "dsh-agy-dot", "aria-hidden": "true" }),
          pillLabel
        ),
        open
          ? h(
              "div",
              { className: "dsh-agy-pop" },
              h("div", { className: "dsh-agy-pop-hdr" }, t("menuSessionHeader")),
              sessionId
                ? h(
                    "div",
                    { className: "dsh-agy-pop-list" },
                    [
                      {
                        id: "inherit",
                        label: formatTemplate(t("menuInherit"), { mode: modeNameOf(globalEffectiveMode) }),
                        active: !hasSessionOverride,
                      },
                      { id: "off", label: t("modeOff"), active: hasSessionOverride && eff.mode === "off" },
                      { id: "collab", label: t("modeCollab"), active: hasSessionOverride && eff.mode === "collab" },
                      { id: "work", label: t("modeWork"), active: hasSessionOverride && eff.mode === "work" },
                      { id: "full", label: t("modeFull"), active: hasSessionOverride && eff.mode === "full" },
                    ].map((opt) =>
                      h(
                        "button",
                        {
                          key: "s-" + opt.id,
                          type: "button",
                          className: "dsh-agy-pop-item" + (opt.active ? " active" : ""),
                          disabled: busy,
                          onClick: () => postSessionOverride(opt.id),
                        },
                        h("span", null, opt.label),
                        opt.active ? h("span", null, "✓") : null
                      )
                    )
                  )
                : h(
                    "div",
                    { className: "dsh-agy-hint" },
                    formatTemplate(t("menuNoSessionHint"), { mode: modeNameOf(globalEffectiveMode) })
                  ),
              h("div", { className: "dsh-agy-pop-sep" }),
              h("div", { className: "dsh-agy-hint" }, t("menuGlobalFooter"))
            )
          : null
      );
    }

    function AntigravitySettingsSection(props) {
      const t = props.t || ((k) => k);
      const { runs: liveRuns, cancelRun } = useAntigravityRuns();
      const [state, setState] = useState({
        routingMode: "off",
        applyToAllSessions: true,
        preserveResponseVerbatim: true,
        collabStyle: "balanced",
        collabRequireStartFirst: true,
        collabWatchdogEnabled: true,
        collabWatchdogInterval: 4,
        collabRequireDualSignoff: true,
        collabMaxSignoffRounds: 3,
        collabMaxDiscussRounds: 3,
        agyPath: "",
        defaultModel: "",
        defaultEffort: "",
        defaultMode: "accept-edits",
        autoApprove: true,
        sandbox: false,
        defaultTimeoutSeconds: 600,
        maxConcurrent: 3,
        autoReuseConversation: true,
        routeAllAllowTools: [],
        extraAddDirs: [],
        sessionConversationCount: 0,
        sessionOverrideCount: 0,
      });
      const [cli, setCli] = useState({ available: false, binary: "", version: "" });
      const [metaCfg, setMetaCfg] = useState({ providerName: "antigravity", stateFile: "", defaultAllowTools: [] });
      const [models, setModels] = useState([]);
      const [usageRows, setUsageRows] = useState([]);

      // Draft inputs for text/number fields
      const [draftAgyPath, setDraftAgyPath] = useState("");
      const [draftCustomModel, setDraftCustomModel] = useState("");
      const [draftAllowTools, setDraftAllowTools] = useState("");
      const [draftAddDirs, setDraftAddDirs] = useState("");
      const [draftMaxConcurrent, setDraftMaxConcurrent] = useState("3");
      const [draftTimeout, setDraftTimeout] = useState("600");

      const [loading, setLoading] = useState(true);
      const [saving, setSaving] = useState(false);
      const [error, setError] = useState("");
      const [notice, setNotice] = useState("");

      const hydrateDrafts = useCallback((st) => {
        if (!st) return;
        setDraftAgyPath(st.agyPath || "");
        setDraftCustomModel(st.defaultModel || "");
        setDraftAllowTools((st.routeAllAllowTools || []).join("\n"));
        setDraftAddDirs((st.extraAddDirs || []).join("\n"));
        setDraftMaxConcurrent(String(st.maxConcurrent ?? 3));
        setDraftTimeout(String(st.defaultTimeoutSeconds ?? 600));
      }, []);

      const refreshAll = useCallback(
        async (forceModels) => {
          setLoading(true);
          setError("");
          try {
            const stData = await fetchJson("/dsh-antigravity/state");
            if (stData && stData.state) {
              setState(stData.state);
              hydrateDrafts(stData.state);
            }
            if (stData && stData.cli) setCli(stData.cli);
            if (stData && stData.config) setMetaCfg(stData.config);
            broadcastState(stData);

            if (stData && stData.cli && stData.cli.available) {
              const [mData, uData] = await Promise.all([
                fetchJson("/dsh-antigravity/models" + (forceModels ? "?refresh=1" : "")).catch(() => null),
                fetchJson("/dsh-antigravity/usage").catch(() => null),
              ]);
              if (mData && Array.isArray(mData.models)) setModels(mData.models);
              if (uData && Array.isArray(uData.rows)) setUsageRows(uData.rows);
            }
          } catch (err) {
            setError(t("errorPrefix") + (err && err.message ? err.message : String(err)));
          } finally {
            setLoading(false);
          }
        },
        [t, hydrateDrafts]
      );

      useEffect(() => {
        refreshAll(false);
        const onSync = (ev) => {
          const d = ev && ev.detail;
          if (d && d.state) {
            setState(d.state);
            hydrateDrafts(d.state);
          }
          if (d && d.cli) setCli(d.cli);
        };
        window.addEventListener(EVENT_NAME, onSync);
        return () => window.removeEventListener(EVENT_NAME, onSync);
      }, [refreshAll, hydrateDrafts]);

      const patchState = async (patch) => {
        setSaving(true);
        setError("");
        setNotice("");
        try {
          const data = await fetchJson("/dsh-antigravity/state", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(patch),
          });
          if (data && data.state) {
            setState(data.state);
            hydrateDrafts(data.state);
          }
          if (data && data.cli) setCli(data.cli);
          broadcastState(data);
          setNotice(t("saved"));
        } catch (err) {
          setError(t("errorPrefix") + (err && err.message ? err.message : String(err)));
        } finally {
          setSaving(false);
        }
      };

      const postAction = async (path) => {
        setSaving(true);
        setError("");
        setNotice("");
        try {
          const data = await fetchJson(path, { method: "POST" });
          if (data && data.state) {
            setState(data.state);
            hydrateDrafts(data.state);
          }
          if (data && data.cli) setCli(data.cli);
          broadcastState(data);
          setNotice(t("saved"));
        } catch (err) {
          setError(t("errorPrefix") + (err && err.message ? err.message : String(err)));
        } finally {
          setSaving(false);
        }
      };

      const routingMode = state.routingMode || "off";
      const routingDesc =
        routingMode === "full"
          ? t("modeFullDesc")
          : routingMode === "work"
            ? t("modeWorkDesc")
            : routingMode === "collab"
              ? t("modeCollabDesc")
              : t("modeOffDesc");
      const cardAccentClass =
        state.applyToAllSessions && routingMode === "full"
          ? " mode-full"
          : state.applyToAllSessions && routingMode === "work"
            ? " mode-work"
            : state.applyToAllSessions && routingMode === "collab"
              ? " mode-collab"
              : "";

      const modelOptionKnown = models.some((m) => m.id === (state.defaultModel || ""));

      return h(
        "div",
        { className: "dsh-agy-wrap" },
        h(
          "div",
          { className: "dsh-agy-head" },
          h(
            "div",
            null,
            h("h3", { className: "dsh-agy-title" }, t("title")),
            h("p", { className: "dsh-agy-sub" }, t("subtitle"))
          ),
          h(
            "div",
            { style: { display: "flex", alignItems: "center", gap: "8px" } },
            saving
              ? h("span", { className: "dsh-agy-hint" }, t("saving"))
              : notice
                ? h("span", { className: "dsh-agy-ok" }, notice)
                : null,
            h(
              "button",
              {
                type: "button",
                className: "dsh-agy-btn",
                disabled: loading,
                onClick: () => refreshAll(true),
              },
              loading ? t("loading") : t("refresh")
            )
          )
        ),

        error ? h("div", { className: "dsh-agy-err" }, error) : null,

        // Card 1: 3-tier Routing Mode & Apply to All Sessions (IM Bot)
        h(
          "div",
          { className: "dsh-agy-card" + cardAccentClass },
          h(
            "div",
            { className: "dsh-agy-row" },
            h("strong", { style: { fontSize: "13.5px" } }, t("sectionRouting")),
            h(
              "span",
              {
                className:
                  "dsh-agy-badge" +
                  (state.applyToAllSessions && routingMode === "full"
                    ? " full"
                    : state.applyToAllSessions && routingMode === "work"
                      ? " on"
                      : state.applyToAllSessions && routingMode === "collab"
                        ? " collab"
                        : ""),
              },
              h("span", { className: "dsh-agy-dot", "aria-hidden": "true" }),
              state.applyToAllSessions ? t("applyAllOn") : t("applyAllOff")
            )
          ),

          // Segmented 4-tier selector
          h(
            "div",
            { className: "dsh-agy-seg", role: "radiogroup", "aria-label": t("sectionRouting") },
            [
              { id: "off", label: t("modeOff") },
              { id: "collab", label: t("modeCollab") },
              { id: "work", label: t("modeWork") },
              { id: "full", label: t("modeFull") },
            ].map((item) =>
              h(
                "button",
                {
                  key: item.id,
                  type: "button",
                  role: "radio",
                  "aria-checked": routingMode === item.id,
                  className: "dsh-agy-seg-btn" + (routingMode === item.id ? " active-" + item.id : ""),
                  disabled: saving,
                  onClick: () => patchState({ routingMode: item.id }),
                },
                item.label
              )
            )
          ),

          h("div", { className: "dsh-agy-hint" }, routingDesc),

          // Collaboration strategy selector
          h(
            "div",
            { className: "dsh-agy-field" },
            h("label", { className: "dsh-agy-label" }, t("collabStyleLabel")),
            h(
              "select",
              {
                className: "dsh-agy-select",
                value: state.collabStyle || "balanced",
                disabled: saving,
                onChange: (e) => patchState({ collabStyle: e.target.value }),
              },
              h("option", { value: "balanced" }, t("collabBalanced")),
              h("option", { value: "agy-architect" }, t("collabAgyArchitect")),
              h("option", { value: "agy-coder" }, t("collabAgyCoder"))
            )
          ),

          // Supervised collab controls: mandatory startup gate, watchdog, dual sign-off
          h(
            "div",
            { style: { display: "flex", flexDirection: "column", gap: "8px", paddingTop: "4px" } },
            h(
              "label",
              { className: "dsh-agy-check" },
              h("input", {
                type: "checkbox",
                checked: state.collabRequireStartFirst !== false,
                disabled: saving,
                onChange: (e) => patchState({ collabRequireStartFirst: e.target.checked }),
              }),
              h(
                "div",
                null,
                h("div", { className: "dsh-agy-label" }, t("collabStartFirstTitle")),
                h("div", { className: "dsh-agy-hint" }, t("collabStartFirstDesc"))
              )
            ),
            h(
              "label",
              { className: "dsh-agy-check" },
              h("input", {
                type: "checkbox",
                checked: state.collabWatchdogEnabled !== false,
                disabled: saving,
                onChange: (e) => patchState({ collabWatchdogEnabled: e.target.checked }),
              }),
              h(
                "div",
                null,
                h("div", { className: "dsh-agy-label" }, t("collabWatchdogTitle")),
                h("div", { className: "dsh-agy-hint" }, t("collabWatchdogDesc"))
              )
            ),
            h(
              "label",
              { className: "dsh-agy-check" },
              h("input", {
                type: "checkbox",
                checked: state.collabRequireDualSignoff !== false,
                disabled: saving,
                onChange: (e) => patchState({ collabRequireDualSignoff: e.target.checked }),
              }),
              h(
                "div",
                null,
                h("div", { className: "dsh-agy-label" }, t("collabDualSignoffTitle")),
                h("div", { className: "dsh-agy-hint" }, t("collabDualSignoffDesc"))
              )
            ),
            h(
              "div",
              { className: "dsh-agy-grid2" },
              h(
                "div",
                { className: "dsh-agy-field" },
                h("label", { className: "dsh-agy-label" }, t("collabWatchdogIntervalLabel")),
                h(
                  "select",
                  {
                    className: "dsh-agy-select",
                    value: String(state.collabWatchdogInterval ?? 4),
                    disabled: saving || state.collabWatchdogEnabled === false,
                    onChange: (e) => patchState({ collabWatchdogInterval: Number(e.target.value) }),
                  },
                  [2, 3, 4, 5, 6, 8, 10, 12, 15].map((n) => h("option", { key: n, value: String(n) }, String(n)))
                )
              ),
              h(
                "div",
                { className: "dsh-agy-field" },
                h("label", { className: "dsh-agy-label" }, t("collabMaxSignoffLabel")),
                h(
                  "select",
                  {
                    className: "dsh-agy-select",
                    value: String(state.collabMaxSignoffRounds ?? 3),
                    disabled: saving || state.collabRequireDualSignoff === false,
                    onChange: (e) => patchState({ collabMaxSignoffRounds: Number(e.target.value) }),
                  },
                  [1, 2, 3, 4, 5].map((n) => h("option", { key: n, value: String(n) }, String(n)))
                )
              ),
              h(
                "div",
                { className: "dsh-agy-field" },
                h("label", { className: "dsh-agy-label" }, t("collabMaxDiscussLabel")),
                h(
                  "select",
                  {
                    className: "dsh-agy-select",
                    value: String(state.collabMaxDiscussRounds ?? 3),
                    disabled: saving,
                    onChange: (e) => patchState({ collabMaxDiscussRounds: Number(e.target.value) }),
                  },
                  [1, 2, 3, 4, 5].map((n) => h("option", { key: n, value: String(n) }, String(n)))
                )
              )
            )
          ),

          // Apply to all sessions switch (essential for IM Bot auto-created sessions)
          h(
            "div",
            { className: "dsh-agy-row", style: { paddingTop: "6px", borderTop: "1px dashed var(--dsw-alias-border-l2, rgba(128,128,128,0.22))" } },
            h(
              "div",
              { style: { flex: 1, minWidth: "200px" } },
              h("div", { className: "dsh-agy-label" }, t("applyAllTitle")),
              h("div", { className: "dsh-agy-hint" }, t("applyAllDesc"))
            ),
            h(
              "button",
              {
                type: "button",
                role: "switch",
                "aria-checked": Boolean(state.applyToAllSessions),
                "aria-label": t("applyAllTitle"),
                className: "dsh-agy-switch" + (state.applyToAllSessions ? " on" : ""),
                disabled: saving,
                onClick: () => patchState({ applyToAllSessions: !state.applyToAllSessions }),
              },
              h("span", { className: "dsh-agy-knob" })
            )
          ),

          // Preserve verbatim response toggle
          h(
            "div",
            { className: "dsh-agy-row" },
            h(
              "label",
              { className: "dsh-agy-check", style: { flex: 1 } },
              h("input", {
                type: "checkbox",
                checked: Boolean(state.preserveResponseVerbatim),
                disabled: saving,
                onChange: (e) => patchState({ preserveResponseVerbatim: e.target.checked }),
              }),
              h(
                "div",
                null,
                h("div", { className: "dsh-agy-label" }, t("verbatimTitle")),
                h("div", { className: "dsh-agy-hint" }, t("verbatimDesc"))
              )
            ),
            h(
              "button",
              {
                type: "button",
                className: "dsh-agy-btn",
                disabled: saving || !state.sessionOverrideCount,
                onClick: () => postAction("/dsh-antigravity/session-overrides/clear"),
              },
              formatTemplate(t("clearOverrides"), { count: state.sessionOverrideCount || 0 })
            )
          )
        ),

        // Compliance card
        h(
          "div",
          { className: "dsh-agy-card warn" },
          h("strong", { style: { fontSize: "12px" } }, t("complianceTitle")),
          h("div", { className: "dsh-agy-hint" }, t("complianceBody"))
        ),

        // Card 2: Model, Effort & Execution Mode
        h(
          "div",
          { className: "dsh-agy-card" },
          h("strong", { style: { fontSize: "13px" } }, t("sectionModel")),

          h(
            "div",
            { className: "dsh-agy-field" },
            h("label", { className: "dsh-agy-label" }, t("modelLabel")),
            h(
              "div",
              { className: "dsh-agy-row" },
              h(
                "select",
                {
                  className: "dsh-agy-select",
                  style: { flex: 1 },
                  value: modelOptionKnown ? state.defaultModel || "" : "",
                  disabled: saving,
                  onChange: (e) => patchState({ defaultModel: e.target.value }),
                },
                h("option", { value: "" }, t("modelDefault")),
                models.map((m) => h("option", { key: m.id, value: m.id }, m.id + " — " + m.name))
              ),
              h(
                "button",
                {
                  type: "button",
                  className: "dsh-agy-btn",
                  disabled: loading,
                  onClick: () => refreshAll(true),
                },
                t("refreshModels")
              )
            ),
            h(
              "div",
              { className: "dsh-agy-row" },
              h("input", {
                type: "text",
                className: "dsh-agy-input",
                style: { flex: 1 },
                placeholder: t("modelCustomPlaceholder"),
                value: draftCustomModel,
                onChange: (e) => setDraftCustomModel(e.target.value),
              }),
              h(
                "button",
                {
                  type: "button",
                  className: "dsh-agy-btn",
                  disabled: saving || draftCustomModel.trim() === (state.defaultModel || ""),
                  onClick: () => patchState({ defaultModel: draftCustomModel.trim() }),
                },
                t("saveBtn")
              )
            )
          ),

          h(
            "div",
            { className: "dsh-agy-grid2" },
            h(
              "div",
              { className: "dsh-agy-field" },
              h("label", { className: "dsh-agy-label" }, t("effortLabel")),
              h(
                "select",
                {
                  className: "dsh-agy-select",
                  value: state.defaultEffort || "",
                  disabled: saving,
                  onChange: (e) => patchState({ defaultEffort: e.target.value }),
                },
                h("option", { value: "" }, t("effortDefault")),
                h("option", { value: "low" }, "low"),
                h("option", { value: "medium" }, "medium"),
                h("option", { value: "high" }, "high"),
                h("option", { value: "xhigh" }, "xhigh"),
                h("option", { value: "max" }, "max")
              )
            ),
            h(
              "div",
              { className: "dsh-agy-field" },
              h("label", { className: "dsh-agy-label" }, t("execModeLabel")),
              h(
                "select",
                {
                  className: "dsh-agy-select",
                  value: state.defaultMode || "accept-edits",
                  disabled: saving,
                  onChange: (e) => patchState({ defaultMode: e.target.value }),
                },
                h("option", { value: "accept-edits" }, t("execAcceptEdits")),
                h("option", { value: "plan" }, t("execPlan")),
                h("option", { value: "auto" }, t("execAuto")),
                h("option", { value: "default" }, t("execDefault"))
              )
            )
          ),

          h(
            "label",
            { className: "dsh-agy-check" },
            h("input", {
              type: "checkbox",
              checked: Boolean(state.autoApprove),
              disabled: saving,
              onChange: (e) => patchState({ autoApprove: e.target.checked }),
            }),
            h(
              "div",
              null,
              h("div", { className: "dsh-agy-label" }, t("autoApproveLabel")),
              h("div", { className: "dsh-agy-hint" }, t("autoApproveHint"))
            )
          ),

          h(
            "label",
            { className: "dsh-agy-check" },
            h("input", {
              type: "checkbox",
              checked: Boolean(state.sandbox),
              disabled: saving,
              onChange: (e) => patchState({ sandbox: e.target.checked }),
            }),
            h(
              "div",
              null,
              h("div", { className: "dsh-agy-label" }, t("sandboxLabel")),
              h("div", { className: "dsh-agy-hint" }, t("sandboxHint"))
            )
          )
        ),

        // Card 3: Session Continuity, Allowlist & Extra Directories
        h(
          "div",
          { className: "dsh-agy-card" },
          h("strong", { style: { fontSize: "13px" } }, t("sectionContext")),

          h(
            "div",
            { className: "dsh-agy-row" },
            h(
              "label",
              { className: "dsh-agy-check", style: { flex: 1 } },
              h("input", {
                type: "checkbox",
                checked: Boolean(state.autoReuseConversation),
                disabled: saving,
                onChange: (e) => patchState({ autoReuseConversation: e.target.checked }),
              }),
              h(
                "div",
                null,
                h("div", { className: "dsh-agy-label" }, t("autoReuseLabel")),
                h("div", { className: "dsh-agy-hint" }, t("autoReuseHint"))
              )
            ),
            h(
              "button",
              {
                type: "button",
                className: "dsh-agy-btn",
                disabled: saving || !state.sessionConversationCount,
                onClick: () => postAction("/dsh-antigravity/sessions/clear"),
              },
              formatTemplate(t("clearSessions"), { count: state.sessionConversationCount || 0 })
            )
          ),

          h(
            "div",
            { className: "dsh-agy-field" },
            h("label", { className: "dsh-agy-label" }, t("allowToolsLabel")),
            h("textarea", {
              className: "dsh-agy-textarea",
              value: draftAllowTools,
              onChange: (e) => setDraftAllowTools(e.target.value),
            }),
            h(
              "div",
              { className: "dsh-agy-hint" },
              formatTemplate(t("allowToolsHint"), {
                defaults: (metaCfg.defaultAllowTools || []).join(", "),
              })
            )
          ),

          h(
            "div",
            { className: "dsh-agy-field" },
            h("label", { className: "dsh-agy-label" }, t("addDirsLabel")),
            h("textarea", {
              className: "dsh-agy-textarea",
              value: draftAddDirs,
              onChange: (e) => setDraftAddDirs(e.target.value),
            }),
            h("div", { className: "dsh-agy-hint" }, t("addDirsHint"))
          ),

          h(
            "div",
            { className: "dsh-agy-row", style: { justifyContent: "flex-end" } },
            h(
              "button",
              {
                type: "button",
                className: "dsh-agy-btn primary",
                disabled: saving,
                onClick: () =>
                  patchState({
                    routeAllAllowTools: parseListText(draftAllowTools),
                    extraAddDirs: parseListText(draftAddDirs),
                  }),
              },
              t("saveBtn")
            )
          )
        ),

        // Card 4: CLI Path, Concurrency & Timeout
        h(
          "div",
          { className: "dsh-agy-card" },
          h("strong", { style: { fontSize: "13px" } }, t("sectionCliCfg")),

          h(
            "div",
            { className: "dsh-agy-field" },
            h("label", { className: "dsh-agy-label" }, t("agyPathLabel")),
            h("input", {
              type: "text",
              className: "dsh-agy-input",
              placeholder: t("agyPathPlaceholder"),
              value: draftAgyPath,
              onChange: (e) => setDraftAgyPath(e.target.value),
            })
          ),

          h(
            "div",
            { className: "dsh-agy-grid2" },
            h(
              "div",
              { className: "dsh-agy-field" },
              h("label", { className: "dsh-agy-label" }, t("maxConcurrentLabel")),
              h("input", {
                type: "number",
                min: 1,
                max: 10,
                className: "dsh-agy-input",
                value: draftMaxConcurrent,
                onChange: (e) => setDraftMaxConcurrent(e.target.value),
              })
            ),
            h(
              "div",
              { className: "dsh-agy-field" },
              h("label", { className: "dsh-agy-label" }, t("timeoutLabel")),
              h("input", {
                type: "number",
                min: 10,
                max: 3600,
                className: "dsh-agy-input",
                value: draftTimeout,
                onChange: (e) => setDraftTimeout(e.target.value),
              })
            )
          ),

          h(
            "div",
            { className: "dsh-agy-row" },
            h(
              "button",
              {
                type: "button",
                className: "dsh-agy-btn",
                disabled: saving,
                onClick: () => postAction("/dsh-antigravity/reset"),
              },
              t("resetBtn")
            ),
            h(
              "button",
              {
                type: "button",
                className: "dsh-agy-btn primary",
                disabled: saving,
                onClick: () =>
                  patchState({
                    agyPath: draftAgyPath.trim(),
                    maxConcurrent: Number(draftMaxConcurrent),
                    defaultTimeoutSeconds: Number(draftTimeout),
                  }),
              },
              t("saveBtn")
            )
          ),

          h(
            "div",
            { className: "dsh-agy-mono" },
            t("metaProvider") + (metaCfg.providerName || "antigravity") + "\n" + t("metaStateFile") + (metaCfg.stateFile || "")
          )
        ),

        // Card 5: Live CLI Diagnostics & Quota
        h(
          "div",
          { className: "dsh-agy-card" },
          h(
            "div",
            { className: "dsh-agy-row" },
            h("strong", { style: { fontSize: "13px" } }, t("sectionDiag")),
            h(
              "span",
              { className: "dsh-agy-badge" + (cli.available ? " on" : "") },
              h("span", { className: "dsh-agy-dot", "aria-hidden": "true" }),
              cli.available ? t("cliReady") + (cli.version ? " · v" + cli.version : "") : t("cliMissing")
            )
          ),
          cli.binary ? h("div", { className: "dsh-agy-mono" }, cli.binary) : null,
          usageRows.length > 0
            ? h(
                "div",
                null,
                usageRows.map((row, idx) =>
                  h(
                    "div",
                    { key: idx, className: "dsh-agy-quota-row" },
                    h("span", null, row.group + " · " + row.window),
                    h("strong", null, row.remaining)
                  )
                )
              )
            : h("div", { className: "dsh-agy-hint" }, t("quotaEmpty"))
        ),

        // Card 6: Live runs monitor across all sessions
        h(
          "div",
          { className: "dsh-agy-card" },
          h("strong", { style: { fontSize: "13px" } }, t("runMonitorTitle")),
          liveRuns.length === 0
            ? h("div", { className: "dsh-agy-hint" }, t("runMonitorEmpty"))
            : h(
                "div",
                { style: { display: "flex", flexDirection: "column", gap: "8px" } },
                liveRuns.slice(0, 6).map((r) => {
                  const active = r.status === "running" || r.status === "queued";
                  return h(
                    "div",
                    { key: r.runId, className: "dsh-agy-tv" + (active ? " live" : "") },
                    h(
                      "div",
                      { className: "dsh-agy-tv-hdr" },
                      h(
                        "div",
                        { className: "dsh-agy-tv-title" },
                        active ? h("span", { className: "dsh-agy-pulse", "aria-hidden": "true" }) : null,
                        h("span", { className: "dsh-agy-tv-title-text" }, r.description || r.promptPreview || r.runId)
                      ),
                      h(
                        "div",
                        { style: { display: "flex", alignItems: "center", gap: "6px" } },
                        h(
                          "span",
                          { className: "dsh-agy-badge" + (active ? " full" : r.status === "success" ? " on" : "") },
                          statusLabelOf(r.status, t) + " · " + formatElapsed(r)
                        ),
                        active
                          ? h(
                              "button",
                              {
                                type: "button",
                                className: "dsh-agy-btn-sm danger",
                                onClick: () => cancelRun(r.runId),
                              },
                              t("runStop")
                            )
                          : null
                      )
                    ),
                    h("div", { className: "dsh-agy-hint" }, r.currentStep)
                  );
                })
              )
        )
      );
    }

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-antigravity: dictionaries");
      ctx.effect(() => {
        if (typeof document === "undefined") return () => {};
        const style = document.createElement("style");
        style.setAttribute("data-plugin", "dsh-antigravity");
        style.textContent = STYLES;
        document.head.appendChild(style);
        return () => style.remove();
      }, "dsh-antigravity: styles");

      const t = ctx.locale.bind(NS);

      ctx.slots.inject("settings.section", () =>
        ctx.slots.register(
          {
            name: "settings.section",
            id: "antigravity-router",
            order: 92,
            label: () => t("nav"),
            inject: () => ({ t }),
          },
          AntigravitySettingsSection
        )
      );

      ctx.slots.inject("conversation.input.right", () =>
        ctx.slots.register(
          {
            name: "conversation.input.right",
            id: "antigravity-route-toggle",
            order: 15,
            locale: NS,
            inject: (sessionId) => ({ sessionId, t }),
          },
          AntigravityQuickToggle
        )
      );

      ctx.slots.inject("tool.call.toolview", () =>
        ctx.slots.register(
          {
            name: "tool.call.toolview",
            key: "antigravity_agent",
            locale: NS,
            inject: (sessionId) => ({ sessionId, t }),
          },
          AntigravityToolView
        )
      );

      ctx.slots.inject("tool.call.toolview", () =>
        ctx.slots.register(
          {
            name: "tool.call.toolview",
            key: "antigravity_collab_discuss",
            locale: NS,
            inject: (sessionId) => ({ sessionId, t }),
          },
          AntigravityToolView
        )
      );

      ctx.slots.inject("conversation.composer.dock", () =>
        ctx.slots.register(
          {
            name: "conversation.composer.dock",
            id: "antigravity-live-dock",
            order: 5,
            locale: NS,
            inject: (sessionId) => ({ sessionId, t }),
          },
          AntigravityLiveDock
        )
      );
    }

    exports.name = name;
    exports.inject = inject;
    exports.apply = apply;
    return module.exports;
  },
});
