# dsh-antigravity

面向 **DSH / DSHSD（DeepSeek Harness Desktop Client）** 的合规 Google Antigravity 四档路由、强监督协作与实时进度监控插件。

## 核心特性

### 1. 四档路由模式（全局默认 + 严格单会话覆盖）

- **无路由（`off`）**：普通 DSH 模式，不拦截本地工具，仅按需调用 `antigravity_agent`。
- **协作模式（`collab` · 强监督 + 双签验收）**：
  - **开局必启门禁**：代码级强制每轮先启动 `antigravity_agent`（支持 `run_in_background: true` 后台并行，不阻塞前台），随后立即解锁前台本地工具。
  - **实时监视与纠偏**：在连续报错、高危命令或周期步数检查时自动拉起只读 `plan` 模式监视器，发现偏差时通过 `agent.inject(...)` 推送更优方案或硬拦截（`block`），前台可通过委派 `antigravity_agent` 或调用 `antigravity_collab_ack` 调整方案后解锁。
  - **高难度编码接管**：复杂算法、跨文件重构、疑难状态机与并发修复由 Antigravity 端到端承接。
  - **双签验收门禁**：接入 DSH 原生 `agent/turn-stopping` 钩子，必须 Antigravity 与前台双方都确认完成才结束本轮会话（内置最大返工轮次上限防死循环）。
- **工作路由（`work`）**：硬拦截本地干活工具，所有编码/文件/命令/调研任务委派给原版 Antigravity 执行；简单寒暄与结果整理可由 DSH 处理。
- **完全路由（`full`）**：每一条用户消息（含闲聊、问答、IM Bot 私聊与全部任务）均直接委派给原版 Antigravity，并在开启「原样保真输出」时忠实保留原生回复风格。

### 2. 实时流式工作进程可视化

- 基于官方 `agy --output-format stream-json` + SSE（`/dsh-antigravity/runs/stream`），在工具卡片与聊天输入框上方 Live Dock 中实时展示当前步骤、工具耗时、流式输出预览、协作监督/双签状态，并支持一键停止任务。
- 严格按 `runId` / `callId` 与 `sessionId` 1 对 1 隔离，多会话多任务并行互不串台。

### 3. 专属设置面板

位于 DSHSD **设置 → Antigravity 设置**：
1. 四档路由、协作监督与双签验收开关（巡检间隔、最大返工轮次）、所有会话自动开启（含 IM Bot）与单会话覆盖清理；
2. 默认模型（实时拉取 `agy models` + 自定义输入）、推理强度（`--effort`）、执行模式（`--mode`）、无头自动审批与终端沙箱；
3. 按会话自动续接 `conversation_id`、额外放行工具列表（`routeAllAllowTools`）、附加工作区目录（`--add-dir`）；
4. 官方 `agy` 路径覆盖、最大并发数（1–10 实时生效）、默认超时与本地 CLI/配额诊断。

## 前置条件

- Node.js >= 18
- DSH / DSHSD（`@deepseek-ai/dsh` `0.2.2+`）
- 本机已安装并登录官方 Google Antigravity CLI（`agy`）

## 安装方式

### 方式一：直接从 GitHub 安装（推荐）

在你的 DSH profile 目录（例如 `~/.dsh/profiles/web`）的 `package.json` 中添加依赖与 bundle：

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

然后在该 profile 目录下执行安装并重启 DSHSD：

```bash
npm install
```

### 方式二：通过离线安装包（`.tgz`）安装

在仓库或 Release 中获取 `dsh-antigravity-1.5.0.tgz`（或本地执行 `npm pack` 生成），在 profile 目录下安装：

```bash
npm install ./dsh-antigravity-1.5.0.tgz
```

并在该 profile 的 `package.json` 中将 `"dsh-antigravity"` 加入 `dsh.profile.bundles`，然后重启 DSHSD。

### 方式三：本地源码链接（开发调试）

```json
{
  "dependencies": {
    "dsh-antigravity": "link:/path/to/dsh-antigravity"
  }
}
```

> 运行时配置文件保存在 `~/.dsh/dsh-antigravity/state.json`（与插件源码目录分离，不会随仓库提交）。如本机 `agy` 不在系统 `PATH` 中，可通过环境变量 `AGY_PATH` 或在「设置 → Antigravity 设置」中填写可执行文件路径。

## 斜杠命令（仅作用于当前会话）

- `/agy-route`：在「无路由 → 协作模式 → 工作路由 → 完全路由」间循环切换
- `/agy-mode-off`、`/agy-mode-collab`、`/agy-mode-work`、`/agy-mode-full`、`/agy-mode-inherit`
- `/agy-status`、`/agy-models`、`/agy-usage`、`/agy-runs`

## 条款合规（Antigravity Additional Terms Section 6）

- 本插件仅调用本机未经修改的官方 `agy` CLI（`-p` / `models` / `usage`）。
- 绝不读取、提取、保存或转发任何 OAuth Token / Google 凭证，也不作为外部 Agent 循环的裸模型代理。
- 若配合 IM Bot 使用个人订阅，请仅限本人私聊白名单使用，切勿向群聊或他人共享个人额度。

## 测试与打包

```bash
# 运行完整单元测试与契约测试
npm test

# 生成可分发的 npm 安装包（dsh-antigravity-<version>.tgz）
npm pack
```

## License

MIT
