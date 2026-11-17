# ZHENZHEN

ZHENZHEN 在设置侧边栏中只有一个内置入口。填写一个 API Key，获取模型后分别启用聊天、图片和视频；保存时模型按类别写入各自连接。

| 能力 | 连接 | 请求方式 |
| --- | --- | --- |
| 聊天 | `ZHENZHEN/z-chat` | `POST /v1/chat/completions`，支持流式输出和标准工具调用 |
| 图片 / GIF | `ZHENZHEN/z-image` | `POST /v1/image/generations`，异步查询 |
| 视频 | `ZHENZHEN/z-video` | `POST /v1/videos`，`GET /v1/videos/{id}` 异步查询 |

供应商地址固定为 `https://api.seedance.nz/v1`。图片和视频的异步开关固定开启，不能切换为同步。聊天中的视觉、推理和结构化输出能力取决于实际模型与供应商支持，集成不额外宣称所有模型均支持。

## 图片参数边界

ZHENZHEN 图片模型能力、参数校验和生成设置由专属模块维护，以供应商文档为准；通用 OpenAI / Gemini 连接继续使用各自规则。图片高级选项使用 `providerOptions.zhenzhen`，包括质量、背景、压缩、复杂度、内容审核和 GIF 帧参数。GPT Image 2.6 支持 `xhigh` / `max` 质量，Sunburst / Flare 的静态图支持复杂度；Nano Banana 不接收这些 GPT 专属字段。

比例、分辨率、质量、尺寸换算、格式、GIF 参数与参考图数量均由 ZHENZHEN 模块负责。公共 HTTP / Agent 入口只做结构校验，再按供应商分派业务校验；不会先套用通用 OpenAI / Gemini 的枚举或默认值。应用为 ZHENZHEN 单独设置静态图 2K / high、GIF auto 的默认值（仅支持 1K 的 Nano Banana Flash / Lite 默认 1K）。GPT 模型最多 16 张参考图，Nano Banana 最多 14 张，G v2.5 Lowprice 最多 15 张；Nano Banana 2 可选 0.5K。

前端“指定尺寸”使用 `providerOptions.zhenzhen.size`，支持供应商原生的 auto、比例或精确像素（GIF 只接受 auto 或像素）；精确像素优先于比例和分辨率。选择比例或分辨率时清除指定尺寸，切换至自定义供应商时清除 ZHENZHEN 参数。前端预览和服务端请求使用同一套 ZHENZHEN 尺寸规则，旧固定尺寸保持兼容。当前界面的格式仍为 PNG / JPEG / WebP，支持的 2.6 型号另提供 GIF，SVG 没有在此次拆分中扩展。

独立模块：

- `packages/shared/src/providers/zhenzhen-image.ts`：模型能力、默认值、比例、尺寸与兼容迁移。
- `apps/server/src/providers/zhenzhen/zhenzhen-image-options.ts`：独立请求校验与 GIF 拼帧规则。
- `apps/server/src/providers/zhenzhen/zhenzhen-adapter.ts`：供应商请求构造与异步查询。
- `apps/web/src/providers/zhenzhen/`：设置项、选项清理与展示。

旧画布和已入队 ZHENZHEN 任务中的 `providerOptions.openai` 会在读取时转换为 `zhenzhen`，自定义供应商不进行此转换。任务队列、配置存储、资产保存和画布写入仍共用原有流程。当前仍为单个结果，尚未扩展 SVG、多图输出和蒙版 / 标注编辑。

## 聊天与视频使用

启用聊天并保存模型后，在聊天模型选择器选择 `ZHENZHEN/z-chat:...`。包含斜杠的原始模型 ID 会完整发送给供应商，例如 `deepseek/deepseek-v4.1-flash`，不会转发到 DeepSeek 官方。

启用视频并保存模型后，可在画布视频面板选择模型，或让 Agent 调用 `generate_video`。Agent 工具支持参考图片和参考视频 URL；本地素材会先上传到供应商的 `/v1/files/upload`。画布面板沿用首尾帧和连接图片输入。

本轮视频模型范围：

- `zhenzhen-video-gk-v15`：6–30 秒，480p / 720p，最多 7 张图片。
- `zhenzhen-video-v31-fast`：固定 8 秒，最多 3 张图片；3 张使用 reference 模式。
- `zhenzhen-video-v31-quality`：固定 8 秒，最多 2 张图片。
- `zhenzhen-video-v31-lite`：固定 8 秒，仅文字输入。
- `zhenzhen-video-g-omni-flash`：自动时长，720p，最多 16 张图片，可传一个参考视频。
- `zhenzhen-video-g-omni-flash-lowprice` 和 `zhenzhen-video-g-omni-1.1-flash-lowprice`：4 / 6 / 8 / 10 秒，图片数量为 0 / 1 / 3；参考视频模式省略时长。
- `zhenzhen-video-g-omni-1.2-flash-lowprice`：3–15 秒，360p / 720p / 1080p / 4k，最多 10 张图片。
- `kling-v4-flash`：3–20 秒，720p，最多 10 张图片；当前工具支持一个参考视频。
- `minimax-h3-ow-t2v`、`minimax-h3-ow-i2v`、`minimax-h3-ow-r2v` 及其 `-fast` 版本：5 / 10 / 15 秒，480p / 720p / 1080p（720p 映射供应商 768P），最多 9 张图片；三种命名均支持纯文字、参考图和参考视频，素材可选。当前工具支持一个参考视频，不接入音频输入或音频控制。

其他 MiniMax、Wan 的专用视频端点和音频 / 音乐 / 3D 功能不在本轮范围。模型获取会展示供应商目录，视频生成选择器只提供以上已接入的模型。

## 配置与恢复

启动时会补充缺失的 `z-chat` 和 `z-video`，默认关闭并复用原有密钥；原 `z-image` ID、模型列表和启用状态保持不变。迁移前备份为数据目录中的 `provider_connections.json.before-zhenzhen-chat-video`。密钥保存在私有 `.env`，不会写入 JSON；在任一内置连接更新或清除密钥会同步至三类连接，清除时同时禁用。

视频任务先保存供应商任务编号，再查询进度。服务重启会继续查询已有任务；供应商完成后先保存结果地址，再下载、保存资源并插入画布。下载或保存失败后的重试复用同一结果，不重新提交付费生成。画布按本地任务编号去重。

若提交已开始但因断网或崩溃未能保存供应商任务编号，系统会停止自动提交，避免重复扣费；请先在供应商控制台确认状态。结果直链有有效期，应及时完成下载。Agent 等待结束后任务仍可在后台继续，聊天记录会同步最终结果。

参考：[ZHENZHEN API 文档](https://api.seedance.nz/docs/)、[模型与请求格式](https://api.seedance.nz/docs/llms.txt)。
