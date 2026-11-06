<p align="center">
  <img src="apps/web/public/logo.svg" alt="Loomic Logo" width="80" />
</p>

<h1 align="center">
  Loomic
</h1>

<p align="center">
  Open-source alternative to <b>Lovart</b> / <b>CapCut Video Studio</b> / <b>Canva AI</b><br/>
  Canvas-based AI creative workspace — no timeline, no templates, just talk.
</p>

<p align="center">
  <img width="900" src="docs/images/base-image.png" alt="Loomic" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Next.js-15-black?logo=next.js" alt="Next.js" />
  <img src="https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white" alt="React" />
  <img src="https://img.shields.io/badge/TypeScript-5.7-3178C6?logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white" alt="Tailwind CSS" />
  <img src="https://img.shields.io/badge/Fastify-5-000000?logo=fastify" alt="Fastify" />
  <img src="https://img.shields.io/badge/LangGraph-1.2-1C3C3C?logo=langchain&logoColor=white" alt="LangGraph" />
  <img src="https://img.shields.io/badge/Storage-SQLite-3FCF8E" alt="SQLite Storage" />
  <img src="https://img.shields.io/badge/Excalidraw-Canvas-6965DB?logo=excalidraw&logoColor=white" alt="Excalidraw" />
  <img src="https://img.shields.io/badge/Turborepo-Monorepo-EF4444?logo=turborepo&logoColor=white" alt="Turborepo" />
  <img src="https://img.shields.io/badge/pnpm-10-F69220?logo=pnpm&logoColor=white" alt="pnpm" />
</p>

<p align="center">
  <img width="900" src="docs/images/home-image.png" alt="Loomic Workspace" />
</p>

---

## 💡 Loomic 是什么

CapCut 刚推出了 Video Studio——基于画布的 AI 视频制作空间，Lovart 做的是 AI 设计 Agent，Canva 也在往 AI 方向猛推。这类产品的共同点：闭源、数据不在你手里、定价你说了不算。

Loomic 做的是同一件事，但完全开源。你在无限画布上跟 AI 对话，它直接生成图片、视频，摆好位置，调好样式。不需要时间轴，不需要模板，不需要学 prompt 工程。说"把左边那张换成暖色调"，AI 就懂了。

从构思、角色设定、故事板、场景生成、细节打磨到导出——整个创作流程在一个画布上完成。底层是 LangGraph 驱动的 Agent，接了 Google Gemini / Vertex AI / OpenAI / Replicate 十几个模型（包括 Veo 3.1、Kling、Seedance、Sora 等），图片视频都能生。

开源，可以自己部署，数据全在你手里。

本仓库是纯本地单用户发行版：无需 Docker、Supabase 或 PostgreSQL。用户、项目、画布、聊天、任务、技能、Agent 状态、Provider 设置及媒体默认保存在项目 `data/` 中。启动后自动使用固定用户；生成图片、视频及模型对话仍需要自行配置外部 AI Provider。

<p align="center">
  <img width="900" src="docs/images/canvas-image.png" alt="Loomic Canvas" />
</p>

---

## ✨ Features

🗣️ **对话式画布设计**
- 在无限画布上和 AI 对话，直接生成、编辑、排版
- 多轮对话迭代，说"把左边那张图换成暖色调"就行
- Agent 看得懂画布上下文，知道你在说哪个元素

🖼️ **图片生成（15+ 模型）**
- Google Imagen 4 / Gemini Image / Vertex AI
- OpenAI DALL-E 3 / GPT Image
- Replicate: Flux Kontext, SDXL, Recraft, Seedream...
- 填自己的 API Key，按需组合

🎬 **视频生成**
- Google Veo 3.1 / 3.0 / 2.0（文生视频、图生视频）
- Replicate: Kling, Seedance, Wan, Sora, Hailuo...
- 支持原生音频生成

🎨 **无限画布**
- 基于 Excalidraw，自由拖拽、缩放、分层
- AI 生成的素材直接落在画布上，不用手动导入
- 导出、截图、分享

💰 **供应商余额**
- 查询 change2pro 平台余额，保留小数精度
- 无配置或查询失败时显示暂不可用
- 充值链接直接打开外部平台

🧩 **可扩展技能系统**
- Markdown 定义 workspace 技能
- 按项目扩展 Agent 能力

---

## 🏗️ Architecture

```text
Next.js Web (127.0.0.1:3000)
          ↕ REST / WebSocket
Fastify API (127.0.0.1:3001) + LangGraph
          ↕                     ↕
     SQLite 数据与媒体 ←→ Image / Video Worker
          data/（项目内，跨进程锁 + 原子写入 + 事务恢复）
```

| Component | Tech | Role |
|-----------|------|------|
| Frontend | Next.js 15 + React 19 + Excalidraw | 画布、聊天、工作区 |
| API | Fastify 5 + LangGraph | Agent、WebSocket、REST |
| Worker | Node.js + 本地持久化队列 | 图片/视频异步任务 |
| Persistence | better-sqlite3 + WAL + proper-lockfile | 项目、聊天、技能、任务及 Agent 状态 |
| Media | 项目内文件系统 | 上传和生成的图片/视频 |

---

## 🛠️ Tech Stack

| Layer | Technology |
|-------|-----------|
| Monorepo | Turborepo + pnpm |
| Frontend | Next.js 15 (App Router), React 19, Tailwind CSS 4 |
| Canvas | Excalidraw |
| Backend | Node.js, Fastify 5, TypeScript |
| AI Framework | LangChain 1.2, LangGraph 1.2 |
| LLM Providers | OpenAI, Google Gemini, Google Vertex AI |
| Image Generation | Imagen, DALL-E, Replicate (13+ models) |
| Video Generation | Google Veo 3.x, Replicate (Kling, Sora, Seedance, etc.), Metaso MiniMax H3 |
| Data | SQLite (WAL), JSON configuration |
| Identity | Fixed local user and workspace; no login |
| Storage | Local filesystem |
| Queue | SQLite queue with atomic visibility leases |
| Payments | Removed |
| Linting | Biome |
| Testing | Vitest |

---

## 🚀 Getting Started

### 准备与启动

需要 Node.js **22+** 和 pnpm（项目声明 `10.26.2`）。在项目根目录执行：

```bash
pnpm install
cp .env.example .env.local
# 在 .env.local 中填写自己的 Provider 配置和 API Key
pnpm dev
```

macOS 可双击 `start.command`；Windows 可双击 `start.bat`。启动器检查依赖与 Provider 配置并启动 Web、API 和 Worker。打开 `http://localhost:3000`，无需登录。macOS 启动脚本会处理 3000/3001 端口占用，运行前请确认端口属于本项目。

Windows PowerShell 若拦截 `pnpm.ps1`，使用 `pnpm.cmd`；首次配置可用 `Copy-Item .env.example .env.local`。启动、迁移和原生依赖排查见 [Windows 使用说明](docs/windows.md)。本地 Web 支持 `localhost`、`127.0.0.1` 和 `[::1]` 的同协议、同端口访问。

```bash
pnpm health          # 检查环境、SQLite 和服务状态
pnpm typecheck
pnpm test
pnpm build
```

停止使用 Ctrl+C、`stop.command` 或 `stop.bat`。停止不会删除数据，Worker 会等待正在执行的任务；强制结束后未确认的任务在可见性租约到期后重新领取。

API、Worker 和 Agent 结构化日志写入 `apps/server/logs/pipeline-YYYY-MM-DD.log`；可通过 `LOOMIC_LOG_FILE` 指定其他文件（相对项目根目录，指定后需自行轮转）。运行失败事件的 `error.details.errorCode` 与 `agent_runs.error_code` 可区分网络、供应商 5xx、超时和取消。

### 数据与备份

默认 `LOOMIC_DATA_ROOT=./data`，相对路径始终以项目根目录为基准：

```text
data/
├── loomic.db                             # 项目、画布、聊天、队列、Agent 记忆与去重检查点
├── loomic.db-wal / loomic.db-shm          # SQLite 运行时文件，不能单独删除
├── provider_connections.json             # 供应商配置（继续保留为文件）
├── storage/                              # 原始媒体与按内容哈希保存的图片
├── agent-files/                          # Agent 沙盒文件
└── trash/                                # 软删除备份
```

首次启动自动创建用户/工作区并安装仓库内置技能，后续启动保留已有编辑和禁用状态。API 与 Worker 使用 SQLite WAL；查询通过索引、字段投影与分页读取，写入保留业务校验和画布版本冲突检查。队列通过原子事务领取租约，文件移动有可恢复日志。

**备份前先停止 Web、API 和 Worker，再复制整个 `data/` 目录**，恢复时也先停止服务。此目录包含密钥、聊天和媒体，已被 Git 忽略，请妥善保管。不要在服务运行时手工编辑数据库或只恢复一个有关联的文件。旧安装先运行 `pnpm migrate:sqlite`；操作步骤、验收与回退见 [SQLite 存储说明](docs/architecture/sqlite-storage.md)。

### 从旧版本导入（仅迁移时需要数据库）

正常启动不读取 `SUPABASE_*`。可选命令 `pnpm migrate:supabase` 只用于一次性导入；需要旧版的 `SUPABASE_DB_URL`、`SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY` 和旧媒体路径 `LOOMIC_STORAGE_ROOT`。先停止旧版所有写入者，将旧配置保存在私有环境文件中，然后从 `apps/server/` 执行：

```bash
LOOMIC_DATA_ROOT=/absolute/path/Loomic/data-import node --env-file=/absolute/path/legacy.env --import tsx scripts/migrate-supabase-data.ts
```

`LOOMIC_DATA_ROOT` 相对项目根目录解析，建议直接使用绝对目标路径。导入目标必须为空，命令拒绝覆盖已有记录或内容不同的媒体。导入会保存源快照、复制媒体，并保留旧数据库和原文件。确认迁移后将根目录 `.env.local` 的 `LOOMIC_DATA_ROOT` 指向目标，移除 `SUPABASE_*` 再启动。PostgreSQL 相关包仅为这个显式迁移命令保留在开发依赖中。

---

## ⚡ Worker Scaling

每个 Worker 从项目内队列领取任务，并发数由环境变量控制。文件锁防止重复领取同一有效租约；宕机后可重领，属于至少一次处理。外部生成服务可能在崩溃/重试时重复调用。所有 Worker 必须使用同一个 `LOOMIC_DATA_ROOT`。

```bash
# Local: start multiple workers
pnpm --filter @loomic/server dev:workers:2   # 2 workers (6 concurrent jobs)
pnpm --filter @loomic/server dev:workers:3   # 3 workers (9 concurrent jobs)
```

| Variable | Default | Description |
|----------|---------|-------------|
| `WORKER_CONCURRENCY` | `3` | Jobs per worker instance |
| `WORKER_IMAGE_CONCURRENCY` | `3` | Image generation slots |
| `WORKER_VIDEO_CONCURRENCY` | `2` | Video generation slots |
| `WORKER_POLL_INTERVAL_MS` | `5000` | Queue poll interval (ms) |
| `WORKER_ID` | random | Worker instance identifier |

本发行版面向单机使用；通常一个 Worker 已足够。

---

## 📂 Project Structure

```
Loomic/
├── apps/
│   ├── web/                    # Next.js 15 frontend
│   │   ├── src/
│   │   │   ├── app/            #   App Router pages (workspace, canvas)
│   │   │   ├── components/     #   React components (canvas, chat, provider balance)
│   │   │   ├── hooks/          #   Custom React hooks
│   │   │   └── lib/            #   Client utilities & API helpers
│   │   └── public/             #   Static assets
│   │
│   └── server/                 # Fastify API + Worker
│       ├── src/
│       │   ├── agent/          #   LangGraph agent, tools, prompts
│       │   ├── generation/     #   Image & video generation providers
│       │   │   └── providers/  #     Google, OpenAI, Replicate, Vertex AI, Volces
│       │   ├── features/       #   Domain services
│       │   │   ├── jobs/       #     Local job queue & executors
│       │   │   ├── canvas/     #     Canvas CRUD
│       │   │   ├── chat/       #     Chat threads & messages
│       │   │   └── uploads/    #     Local files and Storage migration
│       │   ├── http/           #   REST route handlers
│       │   ├── ws/             #   WebSocket handlers
│       │   ├── config/         #   Environment config loader
│       │   └── queue/          #   File queue client
│       └── scripts/            #   Explicit legacy import utilities
│
├── packages/
│   ├── shared/                 # Shared types and contracts
│   ├── config/                 # Shared configuration
│   └── ui/                     # Shared UI components
│
├── skills/                     # Extensible workspace skills
│   ├── canvas-design/          #   Canvas design guidance
│   └── json-image-prompt/      #   Image prompt templates
│
├── data/                       # SQLite, configuration and media (gitignored)
│
├── .env.example                # Environment template
├── turbo.json                  # Turborepo config
├── pnpm-workspace.yaml         # pnpm workspace definition
└── package.json                # Root scripts
```

---

## 🔐 Environment Variables Reference

### 本地路径（可选）

| Variable | Default | Description |
|----------|---------|-------------|
| `LOOMIC_DATA_ROOT` | `./data` | 项目数据目录 |
| `LOOMIC_STORAGE_ROOT` | `<dataRoot>/storage` | 媒体目录；通常无需覆盖 |
| `LOOMIC_AGENT_FILES_ROOT` | `<dataRoot>/workspace` | Agent 工作目录 |
| `LOOMIC_SKILLS_ROOT` | `./skills` | 仓库内置技能 |
| `LOOMIC_CHANGE2PRO_BALANCE_URL` | — | 可选 Provider 余额接口 |

### AI Providers (at least one required)

| Variable | Description |
|----------|-------------|
| `LOOMIC_AGENT_MODEL` | Agent LLM route and model (e.g., `change2pro/responses:gpt-6-sol`) |
| `LOOMIC_PROVIDER_CHANGE2PRO_*` | Independent change2pro chat/image connection URLs, keys, protocols and model lists |
| `GOOGLE_API_KEY` | Google AI API key (Gemini + Imagen + Veo) |
| `REPLICATE_API_TOKEN` | Replicate API token (13+ models) |
| `METASO_API_KEY` | Metaso API key (MiniMax H3 video) |
| `METASO_API_BASE` | Optional Metaso H3 V2 base URL (default: `https://metaso.cn/api/minimax/`) |

### Google Vertex AI (optional)

| Variable | Description |
|----------|-------------|
| `GOOGLE_APPLICATION_CREDENTIALS` | Path to service account JSON |
| `GOOGLE_VERTEX_PROJECT` | GCP project ID |
| `GOOGLE_VERTEX_LOCATION` | Region for image/LLM (`global`) |
| `GOOGLE_VERTEX_VIDEO_LOCATION` | Region for video (`us-central1`) |

### Server & Worker

| Variable | Default | Description |
|----------|---------|-------------|
| `LOOMIC_SERVER_PORT` | `3001` | API server port |
| `LOOMIC_WEB_ORIGIN` | `http://localhost:3000` | Frontend origin (CORS) |
| `LOOMIC_AGENT_BACKEND_MODE` | `state` | Agent persistence (`state` or `filesystem`) |
| `LOOMIC_SKILLS_ROOT` | `./skills` | Path to skills directory |
| `WORKER_CONCURRENCY` | `3` | Jobs per worker |
| `WORKER_IMAGE_CONCURRENCY` | `3` | Image generation slots |
| `WORKER_VIDEO_CONCURRENCY` | `2` | Video generation slots |
| `GOOGLE_FONTS_API_KEY` | — | Google Fonts API |

---

## 🤖 Supported Models

### Image Generation

| Provider | Models |
|----------|--------|
| Google (API Key) | Imagen 4, Gemini 2.5 Flash Image, Gemini 3 Pro Image |
| Google (Vertex AI) | Gemini 3 Pro Image, Gemini 3.1 Flash Image, Gemini 2.5 Flash Image |
| OpenAI | DALL-E 3, GPT Image 1.5 |
| Replicate | Flux Kontext Pro/Max, SDXL, Recraft V3, Seedream, and more |

### Video Generation

| Provider | Models |
|----------|--------|
| Google (API Key) | Veo 3.1, Veo 3.1 Fast, Veo 3.1 Lite, Veo 3.0, Veo 2.0 |
| Google (Vertex AI) | Veo 3.1, Veo 3.1 Fast, Veo 3.1 Lite, Veo 3.0, Veo 2.0 |
| Replicate | Kling V3, Seedance 1.5, Wan 2.6, Sora 2, Hailuo 2.3, and more |
| Metaso | MiniMax H3（文生视频、首帧/首尾帧，4–15 秒，768P/2K） |

本地版不进行 Loomic 积分扣减；模型价格元数据仅供参考，实际费用与余额以供应商账单为准。

### LLM (Agent)

| Provider | Models |
|----------|--------|
| Google | Gemini 2.5 Flash, Gemini 2.5 Pro, Gemini 3 Flash |
| OpenAI | GPT-4o, GPT-4o-mini, or any OpenAI-compatible endpoint |

---

## 🤝 Contributing

Contributions welcome!

1. Fork the repo
2. Create a feature branch (`git checkout -b feat/amazing-feature`)
3. Commit your changes
4. Push to the branch (`git push origin feat/amazing-feature`)
5. Open a Pull Request

---

## 📄 License

[MIT](LICENSE)

---

<p align="center">
  Built with ☕ and curiosity.
</p>
