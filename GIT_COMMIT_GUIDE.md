# Git 提交和推送指南

## 📊 修改概览

**分支**：`main`  
**修改文件**：200 个文件  
**代码变更**：+2,135 / -18,210 行（净减少 16,075 行）  
**修改类型**：大型重构（移除支付/积分/认证系统，本地化存储）

---

## 🎯 提交策略

由于这是一个大型重构，我们有两种提交策略：

### 方案 A：单次提交（推荐）✅

**优点**：
- 保持功能的原子性（所有删除的功能是相互依赖的）
- 便于回滚（一次回滚恢复所有）
- 提交历史清晰

**缺点**：
- 单次 commit 变更较大
- Code Review 可能需要更长时间

### 方案 B：分阶段提交

**优点**：
- 每个 commit 更小，更易审查
- 可以选择性回滚某个阶段

**缺点**：
- 中间状态可能不可运行
- 需要更多时间组织提交

**建议**：由于这是**本地单用户项目**，推荐**方案 A**（单次提交）

---

## 📋 方案 A：单次提交（详细步骤）

### Step 1: 检查当前状态

```bash
# 查看所有修改文件
git status

# 查看修改统计
git diff --stat

# 查看关键文件修改
git diff --name-only | grep -E "(migration|constants|app\.ts)"
```

### Step 2: 暂存所有修改

```bash
# 暂存所有修改（包括删除的文件）
git add -A

# 验证暂存状态
git status
```

**预期输出**：
```
On branch main
Changes to be committed:
  (use "git restore --staged <file>..." to unstage)
	modified:   .env.example
	modified:   README.md
	deleted:    apps/server/src/features/brand-kit/brand-kit-service.ts
	deleted:    apps/server/src/features/credits/credit-service.ts
	deleted:    apps/server/src/features/payments/payment-service.ts
	... (共 200 个文件)
```

### Step 3: 创建提交

```bash
git commit -m "refactor(root): simplify to local single-user mode

Remove cloud-based features for local single-user deployment:
- Remove payment system (LemonSqueezy integration, subscriptions)
- Remove credit system (balances, transactions, daily claims, watermarks)
- Remove authentication (login/register pages, Supabase Auth)
- Remove Brand Kit feature (assets, management UI)
- Remove workspace membership (single workspace mode)
- Migrate to local file storage (~/Loomic/assets/private-canvas-files/)
- Add multi-provider abstraction (change2pro as default)
- Use fixed user/workspace IDs (local constants)
- Clean up database (drop 12 tables, 15+ functions, 3 triggers)

Breaking Changes:
- All authentication removed: direct access to /home
- Payment/credit APIs removed
- Brand Kit APIs removed
- Local storage replaces Supabase Storage

Code Changes:
- 200 files changed: +2,135 / -18,210 lines (net -16,075)
- Database migrations: 20261018000002, 20261018000003
- Tests: 468/468 passing (including 4 local integration tests)

Fixes:
- fix(web): retain generated images after closing panel
  Prevents discarding paid generation results when user switches panels

Testing:
- P0 features verified (projects, canvas, image generation, skills)
- Data migration verified (11 tables, 100% retention)
- Local storage verified (upload/download/persistence)

References:
- Planning: SIMPLIFY_PLAN.md
- Testing: TEST_REPORT.md, FINAL_ACCEPTANCE_REPORT.md
- Migrations: supabase/migrations/20261018000003_cleanup_local_mode.sql

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Step 4: 验证提交

```bash
# 查看最新提交
git log -1

# 查看提交的文件列表
git show --name-status HEAD | head -50

# 查看提交统计
git show --stat HEAD
```

### Step 5: 推送到 GitHub

```bash
# 推送到 main 分支
git push origin main

# 如果遇到"non-fast-forward"错误（远程有新提交）
git pull --rebase origin main
git push origin main
```

---

## 📋 方案 B：分阶段提交（可选）

如果你希望更细粒度的提交历史，可以按以下阶段提交：

### Phase 1: 删除支付和积分系统

```bash
# 暂存支付相关删除
git add apps/server/src/features/payments/
git add apps/server/src/features/credits/
git add apps/server/src/http/credits.ts
git add apps/web/src/app/pricing/

git commit -m "refactor(server,web): remove payment and credit systems

- Remove LemonSqueezy integration
- Remove credit balances, transactions, daily claims
- Remove pricing page and payment UI
- Delete 12 database tables
- Delete 15+ database functions

Breaking Change: All payment/credit APIs removed

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Phase 2: 删除认证系统

```bash
# 暂存认证相关删除
git add apps/server/src/app.ts
git add apps/server/src/http/basic-routes.ts
git add apps/web/src/app/\(auth\)/
git add packages/shared/src/constants.ts

git commit -m "refactor(server,web): remove authentication system

- Remove login/register pages
- Remove Supabase Auth integration
- Remove authentication middleware
- Use fixed local user/workspace IDs
- Auto-bootstrap local user on startup

Breaking Change: Direct access to /home without login

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Phase 3: 删除 Brand Kit

```bash
# 暂存 Brand Kit 删除
git add apps/server/src/features/brand-kit/
git add apps/server/src/http/brand-kits.ts
git add apps/server/src/agent/tools/brand-kit.ts
git add apps/web/src/app/brand-kit/

git commit -m "refactor(server,web): remove Brand Kit feature

- Delete brand-kit service and storage
- Remove brand-kit UI pages
- Remove @ mention integration for brand assets
- Drop brand_kits and brand_kit_assets tables

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Phase 4: 迁移到本地存储

```bash
# 暂存本地存储实现
git add apps/server/src/features/uploads/
git add apps/server/src/generation/
git add apps/server/scripts/migrate-to-local-storage.ts

git commit -m "feat(server): migrate to local file storage

- Implement local file system storage (~\/Loomic/assets/)
- Add multi-provider abstraction (ImageProvider/VideoProvider)
- Integrate change2pro as default provider
- Add migration script from Supabase Storage

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### Phase 5: 数据库清理和测试

```bash
# 暂存数据库迁移和测试
git add supabase/migrations/20261018000003_cleanup_local_mode.sql
git add apps/web/test/generator-panels.test.tsx
git add apps/web/src/hooks/use-image-generator-panel.ts
git add "*.md"

git commit -m "refactor(db,test): cleanup database and add tests

Database:
- Drop 12 unused tables
- Drop 15+ unused functions
- Drop 3 unused triggers
- Remove workspace_members, payment_events, etc.

Testing:
- Add generator panel tests (468/468 passing)
- Fix: retain generated images after closing panel
- Add local integration tests (4 new tests)

Documentation:
- Add SIMPLIFY_PLAN.md
- Add TEST_REPORT.md
- Add FINAL_ACCEPTANCE_REPORT.md

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### 推送所有提交

```bash
git push origin main
```

---

## 🔍 提交前检查清单

在推送前，请确认以下事项：

### ✅ 编译测试
```bash
pnpm install --frozen-lockfile
pnpm build --force
pnpm typecheck --force
```

**预期**：无错误

### ✅ 单元测试
```bash
pnpm test:workspace
pnpm test:packages --force
```

**预期**：468/468 通过

### ✅ 数据库备份
```bash
ls -lh /Users/noplan02/.loomic/backups/before-test-execution-*.dump
```

**预期**：存在备份文件（约 1.14 GB）

### ✅ 本地存储
```bash
ls -lh ~/Loomic/assets/private-canvas-files/
```

**预期**：目录存在，权限为 `700`

### ✅ 文档完整性
```bash
ls -1 *.md
```

**预期**：包含以下文档：
- `SIMPLIFY_PLAN.md`
- `COMPLETION_REPORT.md`
- `REMAINING_TASKS.md`
- `FINAL_CHECK_REPORT.md`
- `TEST_EXECUTION_PLAN.md`
- `TEST_REPORT.md`
- `FINAL_ACCEPTANCE_REPORT.md`
- `GIT_COMMIT_GUIDE.md`（本文档）

---

## 🚨 常见问题

### Q1: 提交时遇到 "non-fast-forward" 错误

**原因**：远程分支有新的提交

**解决方案**：
```bash
# 方案 1: Rebase（推荐，保持线性历史）
git pull --rebase origin main
git push origin main

# 方案 2: Merge（保留分支历史）
git pull origin main
git push origin main

# 方案 3: 强制推送（⚠️ 危险，仅限个人分支）
git push --force-with-lease origin main
```

### Q2: 提交后发现遗漏文件

**解决方案**：
```bash
# 添加遗漏的文件
git add <forgotten-files>

# 修改最近一次提交
git commit --amend --no-edit

# 强制推送（如果已推送）
git push --force-with-lease origin main
```

### Q3: 提交信息写错了

**解决方案**：
```bash
# 修改最近一次提交信息
git commit --amend

# 在编辑器中修改提交信息，保存退出

# 强制推送（如果已推送）
git push --force-with-lease origin main
```

### Q4: 需要回滚提交

**解决方案**：
```bash
# 方案 1: Revert（创建新提交撤销）
git revert HEAD
git push origin main

# 方案 2: Reset（删除提交，⚠️ 危险）
git reset --hard HEAD~1
git push --force-with-lease origin main
```

---

## 📊 推送后验证

### 在 GitHub 上验证

1. 访问仓库页面：https://github.com/<your-username>/Loomic
2. 检查最新提交：
   - 提交信息正确
   - 文件变更数量正确（200 个文件）
   - 代码变更统计正确（+2,135 / -18,210）
3. 检查 Actions（如果有 CI）：
   - 构建通过
   - 测试通过

### 克隆验证（可选）

```bash
# 在另一个目录克隆
cd /tmp
git clone https://github.com/<your-username>/Loomic.git loomic-verify
cd loomic-verify

# 验证编译
pnpm install
pnpm build

# 验证测试
pnpm test:workspace
pnpm test:packages
```

---

## 🎯 推荐的完整流程

```bash
# 1. 最终检查
pnpm build --force
pnpm typecheck --force
pnpm test:workspace
pnpm test:packages --force

# 2. 查看修改
git status
git diff --stat

# 3. 暂存所有修改
git add -A

# 4. 创建提交（方案 A：单次提交）
git commit -m "refactor(root): simplify to local single-user mode

Remove cloud-based features for local single-user deployment:
- Remove payment system (LemonSqueezy integration, subscriptions)
- Remove credit system (balances, transactions, daily claims, watermarks)
- Remove authentication (login/register pages, Supabase Auth)
- Remove Brand Kit feature (assets, management UI)
- Remove workspace membership (single workspace mode)
- Migrate to local file storage (~/Loomic/assets/private-canvas-files/)
- Add multi-provider abstraction (change2pro as default)
- Use fixed user/workspace IDs (local constants)
- Clean up database (drop 12 tables, 15+ functions, 3 triggers)

Breaking Changes:
- All authentication removed: direct access to /home
- Payment/credit APIs removed
- Brand Kit APIs removed
- Local storage replaces Supabase Storage

Code Changes:
- 200 files changed: +2,135 / -18,210 lines (net -16,075)
- Database migrations: 20261018000002, 20261018000003
- Tests: 468/468 passing (including 4 local integration tests)

Fixes:
- fix(web): retain generated images after closing panel
  Prevents discarding paid generation results when user switches panels

Testing:
- P0 features verified (projects, canvas, image generation, skills)
- Data migration verified (11 tables, 100% retention)
- Local storage verified (upload/download/persistence)

References:
- Planning: SIMPLIFY_PLAN.md
- Testing: TEST_REPORT.md, FINAL_ACCEPTANCE_REPORT.md
- Migrations: supabase/migrations/20261018000003_cleanup_local_mode.sql

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"

# 5. 验证提交
git log -1
git show --stat HEAD

# 6. 推送到 GitHub
git push origin main

# 7. 在 GitHub 上验证
# 访问 https://github.com/<your-username>/Loomic
# 检查提交是否正确显示
```

---

## 📝 提交信息模板（备用）

如果你需要更简洁的提交信息，可以使用以下模板：

### 简短版（单行）
```bash
git commit -m "refactor(root): simplify to local single-user mode (remove auth/payment/credits/brand-kit, migrate to local storage)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

### 中等版（多行）
```bash
git commit -m "refactor(root): simplify to local single-user mode

- Remove authentication, payment, credit, and brand-kit systems
- Migrate to local file storage (~\/Loomic/assets/)
- Use fixed user/workspace IDs for local mode
- Clean up database (drop 12 tables, 15+ functions)

Breaking Changes: auth/payment/credit/brand-kit APIs removed

Tests: 468/468 passing
Files: 200 changed (+2,135 / -18,210 lines)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

---

## 🎉 完成！

推送成功后，你的 GitHub 仓库将包含：

✅ **净减少 16,075 行代码**  
✅ **468 项测试全部通过**  
✅ **完整的迁移文档**  
✅ **数据库备份和迁移脚本**  
✅ **本地存储实现**  

---

**创建时间**：2026-10-18  
**创建者**：Claude Opus 5.5  
**项目**：Loomic v2.0（本地单用户模式）
