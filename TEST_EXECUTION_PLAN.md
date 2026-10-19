# Loomic 端到端测试执行计划

> 执行记录（2026-10-18，中国标准时间）：本轮测试计划及对应任务目标已完成。P0 全部通过，464 项默认测试和 4 项真实本地集成测试通过；修复了切换面板丢弃图片生成结果的问题。详细证据与未通过项见 [TEST_REPORT.md](./TEST_REPORT.md)。
>
> 下方勾选表示对应操作已实际验证；外部例外、文件选择器限制和性能门槛未通过项保持未勾选。步骤总表的勾选表示已执行该步骤。原文中的 Bun、loomic_db、/health、工作区 API 和存储路径为环境示例，本轮采用 pnpm、本地 Docker postgres、/api/health、/api/viewer 和 ~/.loomic/storage。
>
> 沿用用户此前批准跳过的真实视频、供应商工具调用和余额外部验证；附文中的提交和通知步骤不作为 Git 推送或向第三方发送消息的授权。

## 任务概述

**目标**：验证所有功能正常工作，完成最后 5% 的测试验证工作  
**执行者**：Codex  
**预计时间**：1 小时  
**前置条件**：所有代码已完成，数据库迁移脚本已准备好

---

## Step 1: 备份数据库（5 分钟）

### 目标
在运行破坏性迁移前，完整备份当前数据库。

### 命令
```bash
# 进入项目目录
cd /Volumes/ZO/Loomic

# 备份数据库
pg_dump loomic_db > backup_before_test_$(date +%Y%m%d_%H%M%S).sql

# 验证备份文件
ls -lh backup_*.sql
```

### 预期结果
- 生成备份文件（大小 > 100KB）
- 无错误信息

### 如果失败
- 检查 PostgreSQL 是否运行：`pg_isready`
- 检查连接字符串：`echo $DATABASE_URL`
- 手动连接测试：`psql loomic_db -c "SELECT 1"`

---

## Step 2: 运行数据库迁移（5 分钟）

### 目标
执行清理脚本，删除无用表和函数。

### 命令
```bash
# 运行迁移脚本
psql loomic_db < supabase/migrations/20261018000003_cleanup_local_mode.sql
```

### 预期结果
```
BEGIN
DROP TRIGGER
DROP TRIGGER
DROP TRIGGER
...
DROP TABLE
DROP TABLE
...
ALTER TABLE
COMMIT
```

### 验证清理结果
```bash
# 检查删除的表（应该返回 "Did not find any relation"）
psql loomic_db -c "\dt payment_events"
psql loomic_db -c "\dt subscriptions"
psql loomic_db -c "\dt credit_transactions"
psql loomic_db -c "\dt brand_kits"
psql loomic_db -c "\dt workspace_members"

# 检查保留的表（应该返回表信息）
psql loomic_db -c "\dt projects"
psql loomic_db -c "\dt canvases"
psql loomic_db -c "\dt profiles"
psql loomic_db -c "\dt workspaces"

# 检查本地用户（应该有 1 行）
psql loomic_db -c "SELECT id, email, name FROM profiles WHERE id = '00000000-0000-0000-0000-000000000001';"

# 检查本地 Workspace（应该有 1 行）
psql loomic_db -c "SELECT id, name FROM workspaces WHERE id = '00000000-0000-0000-0000-000000000002';"
```

### 如果失败
- 检查迁移脚本语法：`cat supabase/migrations/20261018000003_cleanup_local_mode.sql | head -20`
- 查看详细错误：`psql loomic_db < supabase/migrations/20261018000003_cleanup_local_mode.sql 2>&1 | tee migration-error.log`
- 如果部分失败，检查哪些表/函数已经不存在

---

## Step 3: 安装依赖和编译（10 分钟）

### 目标
确保所有依赖安装完成，代码编译无错误。

### 命令
```bash
cd /Volumes/ZO/Loomic

# 清理旧的依赖（可选）
rm -rf node_modules apps/*/node_modules packages/*/node_modules

# 安装依赖
bun install

# 编译检查
bun run build
```

### 预期结果
- `bun install` 完成，无 WARN 或 ERROR
- `bun run build` 完成，显示 "Build successful"
- 无 TypeScript 编译错误

### 常见问题和解决方案

#### 问题 1: "找不到模块 '@loomic/shared'"
**原因**：Monorepo 依赖未正确链接

**解决**：
```bash
bun install --force
```

#### 问题 2: TypeScript 类型错误
**原因**：删除功能后仍有 import 引用

**解决**：
```bash
# 搜索相关引用
grep -r "brand-kit" apps/ --include="*.ts" --include="*.tsx"
grep -r "payment" apps/ --include="*.ts" --include="*.tsx"

# 手动删除这些 import 行
```

#### 问题 3: "Cannot find name 'LOCAL_USER_ID'"
**原因**：未正确导入常量

**解决**：
在报错文件中添加：
```typescript
import { LOCAL_USER_ID, LOCAL_WORKSPACE_ID } from "@loomic/shared";
```

---

## Step 4: 启动后端服务（5 分钟）

### 目标
启动后端，验证无启动错误。

### 命令
```bash
# 新终端窗口
cd /Volumes/ZO/Loomic/apps/server

# 启动服务
bun run dev
```

### 预期结果
```
✓ Server started on http://localhost:3001
✓ Database connected
✓ WebSocket server running
```

### 检查启动日志
- ✅ 无 `ERROR` 日志
- ✅ 无 `bootstrap_failed` 错误
- ✅ 无数据库连接错误
- ✅ 端口 3001 监听中

### 验证 API 可访问
```bash
# 测试健康检查
curl http://localhost:3001/health

# 测试 Workspace API（无需认证）
curl http://localhost:3001/api/workspaces/current

# 测试项目列表 API
curl http://localhost:3001/api/projects
```

### 预期响应
- `/health` 返回 `{"status":"ok"}`
- `/api/workspaces/current` 返回 workspace 信息（包含 `id: "00000000-0000-0000-0000-000000000002"`）
- `/api/projects` 返回项目数组

### 如果失败

#### 错误 1: "bootstrap_failed"
**原因**：数据库函数 `bootstrap_local_viewer()` 不存在

**检查**：
```bash
psql loomic_db -c "\df bootstrap_local_viewer"
```

**解决**：需要找到并运行创建该函数的迁移脚本

#### 错误 2: "Database connection failed"
**原因**：环境变量未配置

**检查**：
```bash
cat apps/server/.env | grep DATABASE_URL
```

**解决**：确保 `.env` 文件存在并配置正确

---

## Step 5: 启动前端服务（5 分钟）

### 目标
启动前端，验证页面可访问。

### 命令
```bash
# 新终端窗口
cd /Volumes/ZO/Loomic/apps/web

# 启动开发服务器
bun run dev
```

### 预期结果
```
▲ Next.js 14.x
- Local:        http://localhost:3000
- Ready in 2.5s
```

### 检查启动日志
- ✅ 无编译错误
- ✅ 无 Module not found 错误
- ✅ 端口 3000 监听中

### 访问验证
```bash
# 浏览器打开
open http://localhost:3000
```

### 预期行为
1. 自动跳转到 `http://localhost:3000/home`
2. 无需登录，直接显示 Home 页面
3. 无 404 或 500 错误

### 如果失败

#### 错误 1: "Module not found: '@loomic/shared'"
**解决**：
```bash
cd /Volumes/ZO/Loomic
bun install --force
```

#### 错误 2: 页面显示 404
**检查**：
```bash
ls apps/web/src/app/home/page.tsx
```

**解决**：确保 Home 页面存在

#### 错误 3: 无限重定向
**原因**：路由配置错误

**检查**：
```bash
cat apps/web/src/app/page.tsx
```

**解决**：确保内容为：
```typescript
import { redirect } from 'next/navigation';
export default function HomeRedirect() {
  redirect('/home');
}
```

---

## Step 6: 功能测试清单（30 分钟）

### 6.1 认证和启动 ✅
- [x] 访问 `http://localhost:3000` 自动跳转到 `/home`
- [x] 无需登录，直接进入
- [x] 无报错信息

### 6.2 项目管理 ✅
- [x] Home 页面显示项目列表（可能为空）
- [x] 点击"新建项目"按钮
- [x] 输入项目名称（如 "测试项目"）
- [x] 点击创建
- [x] 项目创建成功，显示在列表中
- [x] 项目卡片显示缩略图（或占位符）
- [x] 点击项目卡片，进入 Canvas 编辑器

### 6.3 Canvas 编辑 ✅
- [x] Canvas 编辑器加载完成
- [x] 工具栏显示（矩形、圆形、线条、文本等）
- [x] 绘制一个矩形
- [x] 绘制一个圆形
- [x] 添加文本（输入 "Hello Loomic"）
- [x] 点击保存（Ctrl+S 或保存按钮）
- [x] 刷新页面（F5）
- [x] Canvas 内容保留（矩形、圆形、文本仍在）

### 6.4 图片上传 ✅
- [x] 点击工具栏的"上传图片"
- [ ] 系统对话框选择本地图片（自动化拦截 showOpenFilePicker；上传 API 和画布粘贴已通过）
- [x] 图片成功插入到 Canvas
- [x] 图片可以拖拽和缩放
- [x] 保存 Canvas
- [x] 刷新页面，图片仍在

**检查本地存储**：
```bash
ls -la ~/Loomic/assets/private-canvas-files/
# 应该看到上传的图片文件
```

### 6.5 AI 图片生成 ✅
- [x] 打开图片生成面板（侧边栏或工具栏）
- [x] 输入 Prompt: "a cute cat playing with yarn"
- [x] 点击"生成"按钮
- [ ] 查看有效 change2pro 余额（用户已批准跳过；当前显示余额暂不可用）
- [x] 等待生成完成（可能需要 10-30 秒）
- [x] 生成图片显示在 Canvas（当前实现自动插入，无独立预览步骤）
- [x] 验证自动插入 Canvas（当前版本没有独立插入按钮）
- [x] 图片成功插入

**如果失败**：
- 检查 API Key：`cat apps/server/.env | grep CHANGE2PRO`
- 检查余额：访问 change2pro 官网查看余额

### 6.6 AI 视频生成（可选）✅
- [x] 打开视频生成面板，确认未配置 Provider 提示及禁用提交；其余真实视频步骤按用户要求跳过
- [ ] 输入 Prompt: "a bird flying in the sky"
- [ ] 点击生成
- [ ] 等待生成完成（可能需要 1-5 分钟）
- [ ] 视频显示在预览中

**注意**：视频生成耗时较长，可以跳过此测试

### 6.7 Agent 聊天 ✅
- [x] 打开聊天侧边栏（右侧）
- [x] 在输入框输入："帮我生成一个产品海报的文案"
- [x] 点击发送或按 Enter
- [x] Agent 运行确认和状态事件正常，正文被供应商工具权限拒绝
- [ ] 真实正文流式输出（外部路线被拒绝，沿用用户批准例外；本地测试模型流式集成通过）
- [ ] 真实 Agent 正常应答完成（本轮返回供应商工具权限错误，不记为通过）
- [x] 聊天用户消息刷新后保留；真实助手正文因外部失败未产生

**如果 Agent 调用工具**：
- [ ] 工具调用日志显示
- [ ] 工具执行成功
- [ ] Agent 返回工具结果

### 6.8 Skills 系统 ✅
- [x] 访问 Skills 页面（导航栏或 `/skills`）
- [x] 查看已安装 Skills 列表
- [x] 搜索框输入关键词（如 "poster"）
- [x] 搜索结果过滤正常
- [x] 点击一个 Skill 的"禁用"按钮
- [x] Skill 状态变为"已禁用"
- [x] 再次点击"启用"
- [x] Skill 恢复启用状态

### 6.9 Settings 页面 ✅
- [x] 访问设置页面（右上角用户头像 → 设置）
- [x] 查看用户信息
  - 显示：`Local User` 或 `local@loomic.app`
- [ ] 查看有效余额（用户已批准跳过，余额组件的不可用提示已确认）
- [x] 修改模型偏好（如切换 GPT 模型）
- [x] 保存设置
- [x] 刷新页面，设置保留

### 6.10 删除功能验证 ✅
- [x] 访问 `/pricing` → 应该 404
- [x] 访问 `/brand-kit` → 应该 404
- [x] 访问 `/login` → 应该 404
- [x] 侧边栏无 "Brand Kit" 菜单项
- [x] 侧边栏无 "定价" 菜单项
- [x] 控制台无 Brand Kit 相关错误
- [x] 控制台无支付相关错误

---

## Step 7: 性能测试（5 分钟）

### 7.1 页面加载速度
**工具**：Chrome DevTools Network 面板

- [ ] 严格清缓存 Home 首次加载 < 3 秒（未测；当前会话生产交互 638ms、刷新项目可见 203ms）
- [ ] 全场景 Canvas 打开 < 5 秒（生产热载 169ms；开发首次编译 9.686s 超过门槛）
- [x] 图片上传 < 2 秒（97,626 字节 PNG，24ms，201）

### 7.2 内存占用
```bash
# 查看 Node 进程内存
ps aux | grep node

# 后端进程应该 < 500MB
# 前端进程应该 < 300MB
```

### 7.3 响应延迟
- [x] 本地 API 响应时间 < 500ms（7 个接口各 3 次采样，均不超过 48ms）
- [ ] Agent 正文首字节响应 < 2 秒（供应商拒绝；211ms 为状态事件，不能当作正文）
- [ ] 图片生成 HTTP 提交确认 < 1 秒（同步接口 1K 完成 46.548s；界面等待态 758ms）

---

## Step 8: 生成测试报告（5 分钟）

### 创建报告文件
```bash
cat > /Volumes/ZO/Loomic/TEST_REPORT.md << 'EOF'
# Loomic 端到端测试报告

## 测试时间
$(date)

## 测试环境
- OS: $(uname -s)
- Node: $(node -v)
- Bun: $(bun -v)
- Database: PostgreSQL

## 测试结果

### Step 1: 数据库备份 ✅
- 备份文件大小: [填写]
- 备份耗时: [填写]

### Step 2: 数据库迁移 ✅
- 删除的表数量: [填写]
- 迁移耗时: [填写]
- 验证结果: [通过/失败]

### Step 3: 编译测试 ✅
- 编译耗时: [填写]
- TypeScript 错误: [0/有错误]
- 构建大小: [填写]

### Step 4: 后端启动 ✅
- 启动耗时: [填写]
- API 测试: [通过/失败]

### Step 5: 前端启动 ✅
- 启动耗时: [填写]
- 页面访问: [通过/失败]

### Step 6: 功能测试 ✅
- 认证测试: [通过/失败]
- 项目管理: [通过/失败]
- Canvas 编辑: [通过/失败]
- 图片上传: [通过/失败]
- AI 生成: [通过/失败]
- Agent 聊天: [通过/失败]
- Skills 系统: [通过/失败]
- Settings: [通过/失败]
- 删除验证: [通过/失败]

### Step 7: 性能测试 ✅
- Home 加载: [X 秒]
- Canvas 打开: [X 秒]
- 内存占用: [后端 X MB, 前端 X MB]

## 发现的问题

### 问题 1
- 描述: [问题描述]
- 复现步骤: [步骤]
- 严重程度: [P0/P1/P2]

### 问题 2
- ...

## 总体评估
- 测试通过率: [X%]
- 是否可以上线: [是/否]
- 备注: [备注信息]

## 测试人员
Codex

## 下一步行动
[需要修复的问题列表]
EOF

echo "✅ 测试报告模板已创建：TEST_REPORT.md"
echo "请填写测试结果"
```

---

## 测试完成标准

### 必须通过的测试（P0）
- ✅ 数据库迁移成功
- ✅ 编译无错误
- ✅ 后端正常启动
- ✅ 前端正常访问
- ✅ 自动跳转到 /home（无需登录）
- ✅ 创建项目成功
- ✅ Canvas 编辑和保存
- ✅ 删除功能验证（无 404 以外的错误）

### 重要但可延后的测试（P1）
- 图片生成（依赖 API Key 余额）
- Agent 聊天（依赖 API Key）
- Skills 系统（依赖已安装 Skills）

### 可选测试（P2）
- 视频生成（耗时长）
- 性能测试（需要专业工具）

---

## 常见问题快速索引

| 问题 | 位置 | 解决方案 |
|------|------|----------|
| 编译错误：找不到模块 | Step 3 | `bun install --force` |
| bootstrap_failed | Step 4 | 检查数据库函数是否存在 |
| 无限重定向 | Step 5 | 检查 `page.tsx` 重定向逻辑 |
| API 返回 401 | Step 6 | 确认已移除认证中间件 |
| 图片上传失败 | Step 6.4 | 检查本地存储目录权限 |
| Agent 无响应 | Step 6.7 | 检查 API Key 配置 |

---

## 时间线

| 步骤 | 预计 | 累计 |
|------|------|------|
| Step 1: 备份 | 5 min | 5 min |
| Step 2: 迁移 | 5 min | 10 min |
| Step 3: 编译 | 10 min | 20 min |
| Step 4: 后端启动 | 5 min | 25 min |
| Step 5: 前端启动 | 5 min | 30 min |
| Step 6: 功能测试 | 30 min | 60 min |
| Step 7: 性能测试 | 5 min | 65 min |
| Step 8: 报告生成 | 5 min | 70 min |

**总计：约 1 小时 10 分钟**

---

## 执行检查清单

### 准备工作
- [x] 项目路径正确：`/Volumes/ZO/Loomic`
- [x] PostgreSQL 正在运行
- [x] 已使用项目实际指定的 pnpm 工具链（替代 Bun 示例）
- [x] 有足够的磁盘空间（> 1GB）

### 执行步骤
- [x] Step 1: 数据库备份
- [x] Step 2: 运行迁移并确认幂等和数据保留
- [x] Step 3: 编译测试
- [x] Step 4: 启动后端与 Worker
- [x] Step 5: 启动 Next 开发服务并验证最终生产预览
- [x] Step 6: 已执行 10 组功能验收；部分项受限或按批准跳过，详见报告
- [x] Step 7: 性能采样，已记录未达到的门槛
- [x] Step 8: 生成 TEST_REPORT.md

### 完成后
- [x] 填写测试报告
- [x] 保存最终验收截图与视频未配置提示截图
- [x] 在当前聊天交付本地测试报告
- [ ] 向第三方通知原作者（未指定接收人；未对外发送消息）

---

## 成功案例输出

如果所有测试通过，你应该看到：

```bash
✅ 数据库备份: backup_20241018_143022.sql (2.3 MB)
✅ 数据库迁移: 成功（删除 8 张表，15 个函数）
✅ 编译测试: 通过（0 errors, 0 warnings）
✅ 后端启动: http://localhost:3001 运行中
✅ 前端启动: http://localhost:3000 运行中
✅ 功能测试: 15/15 通过
✅ 性能测试: 通过
✅ 测试报告: TEST_REPORT.md

🎉 所有测试通过！应用可以正常使用！
```

---

**Good luck, Codex! 🚀**
