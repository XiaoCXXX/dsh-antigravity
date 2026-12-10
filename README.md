# dsh-antigravity

> **Terms-compliant Google Antigravity integration for [DeepSeek Harness (`@deepseek-ai/dsh`)](https://github.com/deepseek-ai/deepseek-harness)** — featuring **4-tier per-session routing**, **code-enforced dual-agent supervised collaboration** (mandatory kickoff gate, live watchdog intervention, bidirectional agent debate & consensus, dual sign-off completion gate), **real-time `stream-json` + SSE progress monitoring**, and a **native Settings UI** for `dsh web` and DSH desktop clients.

面向 **DeepSeek Harness（`@deepseek-ai/dsh` / `dsh web` 及各类 DSH 桌面端）** 的合规 Google Antigravity 插件：支持**四档单会话/全局路由**、**代码级强监督双 Agent 协作**（开局必启门禁、后台监视防蠢事、主模型 ↔ Antigravity 双向辩论达成共识、双签验收闭环）、**实时流式工作进程监控**与**原生主题专属设置页**。

---

## Why `dsh-antigravity`?（为什么选择它）

| 痛点 / 对比项 | 第三方逆向 / OAuth 代理方案 | `dsh-antigravity` |
|---|---|---|
| **账号安全与条款合规** | 提取 OAuth Token / 充当裸模型代理，**高封号风险** | **100% 遵循 Section 6**：仅拉起本机未修改的官方 `agy` CLI（`-p` / `models` / `usage`），零凭证读取、零代理转发 |
| **协作深度** | 只能简单单次调工具，主模型经常偷懒单干或改坏代码 | **代码级宿主门禁**：开局必启 + 只读监视器纠偏拦截 + **双向讨论达成共识** + **双签验收通过才结束本轮** |
| **过程可见性** | 黑盒等待，不知道后台在干什么，多任务易串台 | 基于 `stream-json` + SSE 实时渲染步骤/耗时/流式输出，按 `runId`/`callId`/`sessionId` 严格 1 对 1 隔离 |
| **安装与适配** | 需要编译或改动宿主源码 | **零构建开箱即用**，标准 `dsh.manifestVersion: 1` 插件，直接适配官方 `dsh web` 明暗原生主题 |

---

## 核心特性（v1.6.0）

### 1. 四档路由模式（全局默认 + 严格单会话独立覆盖）

在任意会话输入框右侧点击 **`AGY · 无路由 / 协作模式 / 工作路由 / 完全路由`** 即可为**当前会话单独切换**（互不干扰），或在「设置 → Antigravity 设置」中配置全局与 IM Bot 默认策略：

- **无路由（`off`）**：普通 DSH 模式，不拦截本地工具，仅按需调用 `antigravity_agent`。
- **协作模式（`collab` · 强监督 + 双向讨论 + 双签验收）**：
  - **开局必启门禁（`tools/pre-execute`）**：每轮新任务开始时锁定前台本地干活工具，强制先调用 `antigravity_agent`（支持 `run_in_background: true` 毫秒返回，与前台真正并行推进），启动后立刻解锁本地工具。
  - **实时监视与防蠢事拦截（`tools/post-execute` + `agent.inject`）**：在检测到高危命令（如 `rm -rf`、`git reset --hard`、`git push --force`）、连续报错踩坑或达到周期巡检步数时，后台拉起只读 `plan` 模式监视器审查轨迹；发现偏差立刻推送更优方案（`advise`）或硬拦截（`block`）。
  - **主模型 ↔ Antigravity 双向讨论与共识协商（`antigravity_collab_discuss`）**：遇到技术分歧、监视拦截或双签驳回时，DSH 主模型可携带代码/日志依据发起多轮平等讨论（轮次上限可配，防死循环）：
    - 达成 `consensus`：自动记录共识并解锁拦截，后续监视与双签均尊重该共识；
    - 需继续探讨 `continue`：返回反驳论据与折中方案继续协商；
    - 属产品取舍 `escalate_user`：交给 `ask_user_question` 请用户拍板。
  - **高难度编码任务接管**：复杂算法、跨文件重构、疑难并发/状态机与复杂 UI 实现由 `antigravity_agent`（`accept-edits`）端到端承接。
  - **双签验收门禁（`agent/turn-stopping`）**：前台准备结束本轮回答时自动触发 Antigravity 独立复核——**必须双方都确认任务真正完成，本轮会话才结束**；驳回则自动续跑本轮直到双签通过（内置最大轮次保护与 CLI 异常安全放行）。
- **工作路由（`work`）**：硬拦截本地干活工具，所有编码/文件/命令/调研等实质性工作均委派给官方 Antigravity；简单寒暄与汇报由 DSH 处理。
- **完全路由（`full`）**：每一条用户消息（含闲聊、问答、IM Bot 私聊与全部任务）均路由给官方 Antigravity，并在开启「原样保真输出」时忠实保留原生回复风格。

```mermaid
flowchart LR
  U[用户任务] --> G1{开局必启门禁}
  G1 -->|启动 antigravity_agent| P[前台 DSH 与 AGY 并行推进]
  P -->|连续报错 / 高危命令 / 周期步数| W[只读 AGY 监视器]
  W -->|ok| P
  W -->|advise / block| I[agent.inject 纠偏或硬拦截]
  I -->|有分歧| D[antigravity_collab_discuss 双端辩论]
  D -->|达成共识 自动解锁| P
  D -->|产品取舍| Q[ask_user_question 请用户拍板]
  P -->|前台认为完成| S{agent/turn-stopping 双签验收}
  S -->|rejected 注入缺陷| P
  S -->|approved 双方确认| DONE[结束本轮会话]
```

### 2. 实时工作进程监控 & 原生专属设置页

- **实时工具卡片 & Live Dock**：接入官方 `agy --output-format stream-json` 与 SSE（`/dsh-antigravity/runs/stream`），实时展示当前执行步骤、工具调用耗时、流式输出预览、协作监督/讨论/双签状态，支持一键停止进程树。
- **专属控制台（设置 → Antigravity 设置）**：集中管理四档路由、协作监督与双签/讨论轮次上限、默认模型（实时拉取 `agy models`）、推理强度（`--effort`）、执行模式（`--mode`）、会话 `conversation_id` 自动续接、额外放行工具白名单、附加目录（`--add-dir`）、最大并发与实时配额诊断。

---

## 前置条件

- Node.js >= 18
- [DeepSeek Harness (`@deepseek-ai/dsh`)](https://github.com/deepseek-ai/deepseek-harness) `0.2.2+`（支持官方 `dsh web` 及各类 DSH 桌面端）
- 本机已安装并登录官方 Google Antigravity CLI（`agy`）

---

## 安装方式

### 方式一：直接从 GitHub 安装（推荐）

在你的 DSH profile 目录（如 `~/.dsh/profiles/web`）的 `package.json` 中添加依赖并启用 bundle：

```json
{
  "dependencies": {
    "dsh-antigravity": "github:XiaoCXXX/dsh-antigravity"
  },
  "dsh": {
    "profile": {
      "bundles": [
        "dsh-antigravity"
      ]
    }
  }
}
```

在该 profile 目录运行安装并重启 DSH：

```bash
npm install
```

### 方式二：通过 Release 离线包（`.tgz`）安装

从 [Releases](https://github.com/XiaoCXXX/dsh-antigravity/releases) 下载 `dsh-antigravity-1.6.0.tgz`，在 profile 目录执行：

```bash
npm install ./dsh-antigravity-1.6.0.tgz
```

并在该 profile 的 `package.json` 的 `dsh.profile.bundles` 中加入 `"dsh-antigravity"`，重启 DSH 即可生效。

### 方式三：本地源码开发链接

```json
{
  "dependencies": {
    "dsh-antigravity": "link:/path/to/dsh-antigravity"
  }
}
```

> 运行时配置持久化保存在 `~/.dsh/dsh-antigravity/state.json`（与插件目录分离）。若本机 `agy` 不在系统 `PATH` 中，可设置环境变量 `AGY_PATH` 或在「设置 → Antigravity 设置」中填写可执行文件路径。

---

## 提供的工具与斜杠命令

### Agent 工具
- `antigravity_agent`：端到端委派任务给本地官方 `agy`（支持 `run_in_background: true` 真并行与 `mode: "plan" | "accept-edits"`）
- `antigravity_collab_discuss`：协作模式下主模型与 Antigravity 的双向技术讨论与共识协商
- `antigravity_collab_ack`：响应监视器拦截并提交调整后的执行计划以解锁本地工具
- `antigravity_models` / `antigravity_usage`：查询当前账号可用模型与配额余量

### 斜杠命令（仅作用于当前会话）
- `/agy-route`：在 `off → collab → work → full` 间循环切换
- `/agy-mode-off`、`/agy-mode-collab`、`/agy-mode-work`、`/agy-mode-full`、`/agy-mode-inherit`
- `/agy-status`、`/agy-models`、`/agy-usage`、`/agy-runs`

---

## 合规与安全声明（Antigravity Additional Terms Section 6）

- 本插件仅拉起用户本机已合法安装并登录的未修改官方 `agy` CLI（`-p` / `models` / `usage`）。
- 绝不读取、提取、保存或代理任何 OAuth Token / Google 凭证，也不作为外部 Agent 循环的裸模型代理。
- 如配合 IM Bot 使用个人订阅，请务必限制为**仅限本人私聊白名单**，切勿向群聊或他人共享个人订阅额度。

## 测试与打包

```bash
npm test
npm pack
```

## License

MIT
