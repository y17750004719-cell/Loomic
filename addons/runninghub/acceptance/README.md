# RunningHub AI 应用验收

2026-11-21，工作区 `/Users/noplan02/orca/workspaces/Loomic/runninghub-ai-app`，分支 `runninghub-ai-app`，计划基线 `9c97f43`。

## 真实请求

- Flux Kontext `1937084629516193794`。现有插件凭证通过账号检查与应用预览。图片、提示词、模型 2 个选项和比例 14 个选项解析正常。V2 上传返回 `openapi/<文件名>.png` token 与下载地址。应用提交接受字符串 `webappId`，回执 `2124090096855769090` 也是字符串。V2 查询由 `RUNNING` 转为 `FAILED`，错误 `805`。旧 `/task/openapi/outputs` 同样返回 HTTP 200 / `805`。`data.failedReason` 指向 `RH_ComfyFluxKontext` 的验证错误，没有命中 `LoadImage`、文件不存在或余额不足标记。已结束任务的取消请求被上游拒绝，错误 `817`。没有重复提交此任务。
- 扩图 `1876619397124022274`。预览得到 `IMAGE`、`INT`（1–4）、`LIST`、`FLOAT`（0.01–8，步长 0.01）。隔离 API、执行器、素材存储和画布结果回填逻辑实际接入真实上游。远端任务 `2124092282851516418` 成功，V2 token 被应用接受，V2 查询返回 PNG，插件下载并保存了 1216 × 2112 图片。隔离本地任务 `00d53032-02c1-41a2-bb6a-f6c2af3a4b78`，回填并选中素材 `f5745566-9472-4ebe-bf3d-7ba0d88fa129`。同幂等键两次调用本地提交端点返回同一个本地任务，远端只提交一次。
- 单图抠图 `1872943787809886210` 仅做真实预览。扩图已验证上传、生成和回填，因此没有额外付费提交。Flux 的 `805` 没有证据支持切换上传 API。

实时脚本会提交一个真实扩图任务并消耗额度。它通过现有插件配置在进程内使用凭证，数据写到新建的临时目录。只需复核已经生成的记录时，无需运行脚本。

```sh
RUNNINGHUB_LIVE_CONFIG=/Volumes/ZO/Loomic/data RUNNINGHUB_LIVE_WEBAPP=1876619397124022274 \
  pnpm --filter @loomic/addon-runninghub test acceptance/live-smoke.test.ts
```

## 基线命令

- `pnpm` 未在系统 PATH。使用 `corepack enable --install-directory /tmp/loomic-rh-bin pnpm`，把该目录放在 PATH 前端，版本 10.26.2。
- `pnpm --filter @loomic/addon-runninghub test` 首次在干净工作区无法解析 `@loomic/shared` 构建产物。执行 `pnpm --filter @loomic/shared build` 后，基线 2 个文件 8 个测试通过。
- `pnpm test:workspace` 基线 41/41 通过。
- `pnpm typecheck` 基线 4/4 通过，此次命中 Turbo 缓存。最终另用隔离缓存执行。

## 浏览器验收

在独立端口启动以 Mock RunningHub 为上游的 Loomic。纯浏览器环境下 `apps/web/src/lib/env.ts` 的间接环境变量查找使宿主请求回退到已占用的 `localhost:3001`，初次只读设置加载失败。独立代理把 Web 静态 JS 回退 URL 改为 `127.0.0.1:43001`，并用 `connect-src` 限制目的地。代理下浏览器成功读取 `/api/viewer`、`/api/provider-settings`、`/api/runninghub/definitions`；隔离 API 日志记录目标端口 `43001`。已用 Orca 实际打开设置页，配置 Mock 连接，导入官方格式应用链接，预览图片、下拉、文本、数值、布尔控件。已保存预览中修改的模型默认值。

## 实施后自动化

| 命令 | 结果 |
| --- | --- |
| `pnpm --filter @loomic/addon-runninghub test` | 11 个通过，1 个需要显式启用的真实测试跳过。 |
| `pnpm test:workspace` | 41/41 通过。 |
| `pnpm typecheck` | 4/4 通过。使用 `TURBO_CACHE_DIR="$PWD/.turbo/cache"` 的首次完整执行 0 缓存命中。 |

初次类型检查发现画布版本切换新增的两个校验函数缺少导入，已修复。首次实施后工作区测试发现真实验收脚本对宿主测试基础设施的引用被识别成运行时依赖，现已放入默认跳过的 `live-smoke.test.ts`，遵循现有测试边界。

浏览器已保存应用及同号旧格式工作流。应用节点加载保存的 `Max` 默认值，修改比例为 `16:9`，通过「从画布选择」接线并提交。Mock 正在运行时请求取消，上游返回 `817`。浏览器同时显示「RunningHub 未接受取消请求，任务仍会继续查询。」和「生成中」。Mock 后续返回成功，画布显示生成结果和「RunningHub 未接受取消请求，任务已完成。」本地验收任务 `2a87aece-4e17-4746-9b7c-6369e0fac7a7`。运行中拒绝和拒绝后继续回填由隔离 Mock 覆盖，真实运行中成功取消见下文。

切换到同号的旧格式定义「旧工作流验收」后，应用连线被移除，画布提示重新连接。用「从画布选择」接入素材并启动，Mock 工作流走原生提交端点，任务 `0b2e7527-7ad2-41e9-80f4-f4571de48d82` 成功。刷新画布后仍显示旧工作流连线和生成图片，隔离画布 API 的输出列表保留了应用和工作流两个任务。自动化还验证无来源字段的旧定义与旧任务、重启后继续下载、保存版本冲突、跨定义归档隔离、拒绝访问其他工作区的图片、上游失败和提交回执丢失时禁止重复提交。

### 重现隔离浏览器验收

在独立工作区完成 `pnpm install --frozen-lockfile` 和 `pnpm --filter @loomic/shared build`。运行 `node scripts/generate-addons.mjs`。在两个终端分别启动隔离 API 和 worker，采用同一个新建临时目录作为 `LOOMIC_DATA_ROOT`。

```sh
cd apps/server
LOOMIC_DATA_ROOT=/tmp/loomic-rh-ui-fresh LOOMIC_SERVER_PORT=43001 LOOMIC_WEB_ORIGIN=http://localhost:43000 \
  node --import tsx --import ../../addons/runninghub/acceptance/mock-upstream.ts src/server.ts
# 在第二个终端执行同样的命令，将 src/server.ts 改为 src/worker.ts。
```

启动 Web 及隔离代理，各用一个终端。

```sh
cd apps/web
NEXT_PUBLIC_SERVER_BASE_URL=http://127.0.0.1:43001 \
  node node_modules/next/dist/bin/next dev -H 127.0.0.1 -p 43002
# 在仓库根目录的另一个终端运行：
node addons/runninghub/acceptance/isolated-web.mjs
```

只打开 `http://localhost:43000/settings?tab=providers`。填写虚构的 `fixture-key` 并保存，在 RunningHub 中以两种来源分别导入 `1937084629516193794`，工作流选中 `LoadImage` 和 `CLIPTextEncode` 字段。创建项目，上传一张测试 PNG，添加 RunningHub 节点并选择 AI 应用，通过「上传图像 → 从画布选择」接到素材，在选项里修改比例并启动。生成中请求取消，Mock 会拒绝并在之后的轮询返回 PNG。切换到同号工作流，重新接线，运行并刷新，验证历史输出仍在。

### 脱敏浏览器证据

```text
隔离 Fastify: OPTIONS /api/runninghub/definitions host 127.0.0.1:43001 → 204
隔离 Fastify: GET /api/runninghub/definitions host 127.0.0.1:43001 → 200
应用运行中: RunningHub 未接受取消请求，任务仍会继续查询。
应用运行中: 生成中
应用完成: RunningHub 未接受取消请求，任务已完成。
应用完成: image "生成结果"
切换为工作流: 字段已更改，请重新连接受影响的输入。
工作流完成: 工作流 · 旧工作流验收
刷新后: Edge from d6a1a4a4-1199-4ad0-b726-b32d747772b0 to 6d5a07d0-e6a7-4f50-9624-8bc99307594a
刷新后: image "生成结果"
```

## 真实运行中取消

先查询了本轮已有任务。Flux `2124090096855769090` 为 `FAILED`，扩图 `2124092282851516418` 为 `SUCCESS`。使用同一张合成测试图，在另一个隔离数据目录发起了一次扩图 `1876619397124022274`。远端任务回执 `2124096907306565634`。确认 V2 状态为 `RUNNING` 后，立即通过 Loomic 的 `/api/jobs/2fb21984-43d5-45a8-8620-fc10d60f82fd/cancel` 请求取消，本地维持 `running`，远端取消端点返回 HTTP 200 / `code: 0`。

随后 V2 查询返回 HTTP 200、空状态和 `1004`（任务不存在），旧 `/task/openapi/status` 与 `/task/openapi/outputs` 都返回 `807`。首轮脚本因此遇到「无法识别的任务状态」。插件现在仅在 AI 应用已有远端成功取消回执、后续查询为空且为 `1004` 时确认取消。复用同一个隔离本地任务和已保存的回执，仅重新调用 V2 查询，最终本地状态为 `canceled`，提示「远端已确认取消。」。没有为复验重新提交，也没有再次发起取消。集成测试覆盖已收到取消回执后的 `1004`，以及取消被拒时相同查询结果不会把任务标成已取消。

要重现一次真实取消，在上面的真实 smoke 命令前添加 `RUNNINGHUB_LIVE_CANCEL=1`。测试需要在实际运行窗口内观察到 `RUNNING` 或 `QUEUED` 才请求取消，单次执行最多提交一个任务。
