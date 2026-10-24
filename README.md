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
  <img src="https://img.shields.io/badge/Supabase-PostgreSQL-3FCF8E?logo=supabase&logoColor=white" alt="Supabase" />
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

本仓库的本地发行版默认启用单用户模式：启动后自动使用固定用户，项目和 Agent 数据仍写入现有 PostgreSQL，上传文件写入 `~/.loomic/storage`。支付、订阅、Brand Kit、内部积分和营销页面的应用代码已移除，旧数据库的商业功能和多用户表通过本地迁移清理，核心项目、画布、聊天及历史消息格式保留。Skills、Canvas、Agent 和生成接口保留；真实生成、工具调用及供应商余额是否可用，取决于配置的 Provider 权限和接口。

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

```
┌─────────────┐     WebSocket / REST      ┌─────────────────┐
│   Next.js   │ ◄──────────────────────►  │  Fastify API    │
│   Frontend  │                           │  + LangGraph    │
│  (Vercel)   │                           │  Agent (Railway) │
└─────────────┘                           └────────┬────────┘
                                                   │ PGMQ
                                          ┌────────▼────────┐
                                          │    Worker(s)     │
                                          │  Image / Video   │
                                          │  Generation      │
                                          │  (Railway)       │
                                          └────────┬────────┘
                                                   │
                                          ┌────────▼────────┐
                                          │    Supabase      │
                                          │  PostgreSQL      │
                                          │  Data / PGMQ     │
                                          └─────────────────┘
```

| Component | Tech | Role |
|-----------|------|------|
| **Frontend** | Next.js 15 + React 19 + Tailwind CSS 4 | Canvas UI, chat panel, workspace |
| **API Server** | Fastify 5 + LangGraph | Agent runtime, WebSocket, REST API |
| **Worker** | Node.js poll-based consumer | Async image/video generation jobs |
| **Database** | Supabase (PostgreSQL) | Projects, agent state, job queue (PGMQ) |
| **Canvas** | Excalidraw 0.18 | Infinite canvas rendering |
| **AI** | LangChain + LangGraph | Agent orchestration, tool calling |
| **Queue** | PGMQ | Reliable async job processing |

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
| Database | PostgreSQL (Supabase) |
| Identity | Fixed local user and workspace; no login |
| Storage | Local filesystem |
| Queue | PGMQ (PostgreSQL native) |
| Payments | Removed; backup precedes database cleanup |
| Linting | Biome |
| Testing | Vitest |

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** >= 20
- **pnpm** >= 10 (`npm install -g pnpm`)
- **Docker Desktop** (for Supabase local development)
- **Supabase CLI** (`brew install supabase/tap/supabase`)
- At least one AI API key (Google or OpenAI)

### Quick Start (macOS)

**最快捷方式**：双击项目根目录的 `start.command` 文件，自动完成所有步骤。

或者按照以下步骤手动启动：

### 1. Clone & Install

```bash
git clone https://github.com/fancyboi999/Loomic.git
cd Loomic
pnpm install
```

### 2. Set Up Docker & Supabase

```bash
# 启动 Docker Desktop（如果未运行）
open -a Docker

# 启动 Supabase 本地数据库
supabase start
supabase migration up --local
```

Supabase 会在 Docker 中创建本地 PostgreSQL 实例（端口 54322）。

For an existing database, back it up and migrate Storage before applying
`20261018000003_cleanup_local_mode.sql`. This migration merges projects into one
workspace, keeps the previous local workspace's model and skill settings when
settings conflict, and removes billing, membership, Brand Kit and home seed tables.
It also closes direct database access for browser roles. Do not apply it to a shared
or hosted multi-user deployment.

**注意**：数据保存在 Docker 中。如果关闭 Docker，下次启动 `supabase start` 会自动恢复数据。

### 3. Configure Environment

```bash
cp .env.example .env.local
nano .env.local  # 填写 Supabase 和 AI Provider 配置
```

关键配置项（使用 Supabase 本地开发）：

```bash
# Supabase 本地开发配置（supabase start 后显示）
SUPABASE_URL=http://127.0.0.1:54321
SUPABASE_SERVICE_ROLE_KEY=<从 supabase status 获取>
SUPABASE_DB_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres

# 本地存储
LOOMIC_STORAGE_ROOT=~/.loomic/storage

# AI Provider（至少配置一个）
GOOGLE_API_KEY=your-google-api-key
# 或 OpenAI
OPENAI_API_KEY=your-openai-api-key
```

### 4. Start Development

```bash
# 方式 1：一键启动（推荐）
./start.command

# 方式 2：命令行启动
pnpm dev
```

访问 http://localhost:3000

### 便捷脚本

| 脚本 | 功能 |
|------|------|
| `./start.command` | 🚀 一键启动（自动检测 Docker/Supabase） |
| `./stop.command` | ⏹️ 停止所有服务（保留数据） |
| `./health-check.command` | 🏥 环境健康检查 |

**提示**：
- 启动脚本会自动启动 Docker 和 Supabase
- 停止脚本只停止服务，数据保留在 Docker 中
- 下次启动会自动恢复数据

The local distribution uses the single-user mode below. It keeps the existing
PostgreSQL/Supabase database for projects and agent state, while removing login,
billing, workspace membership, and Brand Kit from the running application.

```bash
LOOMIC_STORAGE_ROOT=~/.loomic/storage
# Optional: use the valid balance endpoint supplied by your provider
LOOMIC_CHANGE2PRO_BALANCE_URL=
```

固定用户 UUID 为 `00000000-0000-0000-0000-000000000001`，工作区 UUID 为 `00000000-0000-0000-0000-000000000002`。无需浏览器端 Supabase 配置、token 或用户 JSON 文件。API 默认仅监听 `127.0.0.1`；此发行版用于受信任的本机环境。

从旧 Storage 迁移文件时，保持 `SUPABASE_URL` 和服务端密钥指向源数据库对应的存储，然后执行：

```bash
pnpm --filter @loomic/server migrate:storage
```

命令把所有 bucket 的对象复制到 `LOOMIC_STORAGE_ROOT`，保持 bucket 和路径不变。重复执行会逐字节校验已有文件；发生冲突、下载失败或大小不符时停止，不覆盖本地文件，也不删除源对象或改写数据库记录。迁移完成后，本地运行时不需要访问 Supabase Storage。迁移另一套数据库前，应先备份该数据库及本地文件目录。

```bash
# ── Required: Supabase ──────────────────────────────────────
SUPABASE_URL=https://your-project.supabase.co
SUPABASE_SERVICE_ROLE_KEY=your-service-role-key
SUPABASE_DB_URL=postgresql://postgres:pw@db.your-project.supabase.co:5432/postgres

# ── Required: At least one AI provider ──────────────────────
LOOMIC_AGENT_MODEL=change2pro/responses:gpt-6-sol
# change2pro routes use independent keys and model lists.
# A per-connection URL overrides the shared URL when non-empty;
# an empty per-connection URL inherits the shared URL.
LOOMIC_PROVIDER_CHANGE2PRO_BASE_URL=https://api.change2pro.com

# GPT chat: OpenAI Responses protocol
LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_API_KEY=your-chat-key
# OpenAI-compatible Responses endpoint; /v1 is required by change2pro.
LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_BASE_URL=https://api.change2pro.com/v1
LOOMIC_PROVIDER_CHANGE2PRO_CHAT_RESPONSES_MODELS=codex-auto-review,gpt-5.2,gpt-5.3-codex-spark,gpt-5.4,gpt-5.5,gpt-5.6,gpt-5.6-luna,gpt-5.6-sol,gpt-5.6-terra,gpt-6-astra,gpt-6-sol

# GPT image: OpenAI Image protocol
LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_OPENAI_API_KEY=your-image-key
# OpenAI-compatible Images endpoint; /v1 is required by change2pro.
LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_OPENAI_BASE_URL=https://api.change2pro.com/v1
LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_OPENAI_MODELS=gpt-image-2,gpt-image-2.5-flare,gpt-image-2.5-sunburst

# Gemini chat: native Gemini protocol
LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI_API_KEY=your-gemini-chat-key
LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI_BASE_URL=https://api.change2pro.com
LOOMIC_PROVIDER_CHANGE2PRO_CHAT_GEMINI_MODELS=

# Gemini image: native Gemini protocol
LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_GEMINI_API_KEY=your-gemini-image-key
LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_GEMINI_BASE_URL=https://api.change2pro.com
LOOMIC_PROVIDER_CHANGE2PRO_IMAGE_GEMINI_MODELS=gemini-3-pro-image-preview,gemini-3.1-flash-image-preview

# Official Google remains supported separately:
GOOGLE_API_KEY=your-google-api-key

# ── Optional: More generation providers ─────────────────────
# REPLICATE_API_TOKEN=                          # 13+ image/video models
# METASO_API_KEY=                               # MiniMax H3 video
# METASO_API_BASE=https://metaso.cn/api/minimax/
# GOOGLE_VERTEX_PROJECT=                        # Vertex AI (service account)
# GOOGLE_VERTEX_LOCATION=global                 # global for image/LLM
# GOOGLE_VERTEX_VIDEO_LOCATION=us-central1      # us-central1 for video
# GOOGLE_APPLICATION_CREDENTIALS=               # path to SA JSON
```

> **Note**: See [Environment Variables Reference](#environment-variables-reference) for the full list.

### 4. Local Assets

首页封面、头像和示例素材已打包在 `apps/web/public/home-seeds/`，无需种子账号或示例数据库。API 启动时会确保固定用户和工作区存在。

从旧版本升级时，先运行 `pnpm --filter @loomic/server migrate:storage`，再应用数据库清理迁移。脚本会校验已有文件且保留源对象。

### 5. Start Development

```bash
pnpm dev
```

This starts Web, API, and Worker simultaneously:

| Service | URL | Description |
|---------|-----|-------------|
| Web | http://localhost:3000 | Next.js frontend |
| API Server | http://localhost:3001 | Fastify API + WebSocket |
| Worker | — | Background job processor |

Open http://localhost:3000 and start creating!

When starting the API manually, open a second terminal and run:

```bash
pnpm dev:worker
```

Confirm the terminal contains `[worker:<id>] Started` before testing image or video generation. The API process does not start an extra Worker automatically.

模型选择器会从 API 服务端读取已启用且有 Key 的模型，不会向浏览器返回任何 API Key。修改 `.env.local` 后需要重启服务。填写供应商 Key 后，可以先查看模型：

```bash
pnpm probe:providers
```

确认结果后使用 `pnpm probe:providers -- --write` 将供应商返回的模型 ID 写回 `.env.local`。

### macOS 一键启动

项目根目录提供了 `start.command`，可以在 Finder 中双击启动完整开发环境。

首次使用前，请先完成依赖和环境配置：

```bash
pnpm install
cp .env.example .env.local
```

然后编辑 `.env.local`，填写 Supabase 配置以及至少一个 AI Provider 的 API Key。配置完成后双击 `start.command`，它会依次检查依赖和环境变量，自动清理 3000/3001 端口，然后启动 Web、API 和 Worker，并在 Web 就绪后自动打开 `http://localhost:3000`。

启动日志会显示在同一个 Terminal 窗口中。按 `Ctrl+C` 或关闭该窗口可以停止本次启动的全部服务。

启动文件不会自动安装依赖或创建环境文件。它只会清理 Loomic 要使用的 3000（Web）和 3001（API）端口，不会处理其他端口；清理失败时会显示 PID 和命令并停止启动。如果提示环境变量缺失，请根据错误信息补充 `.env.local`。

不使用一键启动文件时，也可以分别执行：

```bash
pnpm --filter @loomic/web dev       # 仅前端
pnpm --filter @loomic/server dev:server # 仅 API
pnpm dev:worker                       # 独立 Worker
```

---

## ☁️ Deployment

### Frontend → Vercel

```bash
# Connect your repo to Vercel, then set:
# Build Command:   pnpm --filter @loomic/shared build && pnpm --filter @loomic/web build
# Output Directory: apps/web/out
# Environment Variables: NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, NEXT_PUBLIC_SERVER_BASE_URL
```

### Backend → Railway

The backend runs as two services from a single Docker image, differentiated by `SERVICE_MODE`:

**API Service:**
```bash
SERVICE_MODE=api
LOOMIC_SERVER_PORT=3001
```

**Worker Service:**
```bash
SERVICE_MODE=worker
WORKER_ID=railway-w1
```

Both services share the same environment variables (Supabase, AI keys, etc.).

The `Dockerfile` at `apps/server/Dockerfile` handles the multi-stage build.

### Database → Supabase

```bash
# Apply all migrations
supabase db push

# Generate TypeScript types from the local migrated database
supabase gen types typescript --local --schema public,langgraph > packages/shared/src/supabase/database.ts
```

---

## ⚡ Worker Scaling

Each worker polls PGMQ and processes jobs concurrently. PGMQ guarantees exactly-once delivery.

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
| `WORKER_POLL_INTERVAL_MS` | `2000` | Queue poll interval (ms) |
| `WORKER_ID` | random | Worker instance identifier |

On Railway, scale by adding more worker service replicas.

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
│       │   │   ├── jobs/       #     PGMQ job queue & executors
│       │   │   ├── canvas/     #     Canvas CRUD
│       │   │   ├── chat/       #     Chat threads & messages
│       │   │   └── uploads/    #     Local files and Storage migration
│       │   ├── http/           #   REST route handlers
│       │   ├── ws/             #   WebSocket handlers
│       │   ├── config/         #   Environment config loader
│       │   └── queue/          #   PGMQ client
│       └── Dockerfile          #   Multi-stage Docker build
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
├── supabase/
│   └── migrations/             # Database migrations (18 files)
│
├── .env.example                # Environment template
├── turbo.json                  # Turborepo config
├── pnpm-workspace.yaml         # pnpm workspace definition
└── package.json                # Root scripts
```

---

## 🔐 Environment Variables Reference

### Required

| Variable | Description |
|----------|-------------|
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service role key (server-only) |
| `SUPABASE_DB_URL` | PostgreSQL connection string (for PGMQ) |
| `LOOMIC_STORAGE_ROOT` | Local asset directory (default `~/.loomic/storage`) |
| `LOOMIC_CHANGE2PRO_BALANCE_URL` | Optional change2pro balance endpoint |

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
| `LOOMIC_SKILLS_ROOT` | `../../skills` | Path to skills directory |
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
