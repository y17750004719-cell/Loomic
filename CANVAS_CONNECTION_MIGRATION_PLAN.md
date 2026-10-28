# Loomic 画布连接数据迁移执行计划

## 📋 背景说明

**当前状态**：
- ✅ 代码改造已完成（画布级存储）
- ✅ 所有测试通过（761 个测试）
- ❌ 生产数据库中的旧画布仍是元素级存储

**迁移目标**：
- 将生产数据库中的所有旧格式画布转换为新格式
- 保证数据零丢失
- 最小化对用户的影响

**数据格式对比**：

```typescript
// 旧格式（元素级）
{
  elements: [
    {
      id: "element-1",
      customData: {
        connections: [...]  // ⬅️ 连接存在元素内部
      }
    }
  ]
}

// 新格式（画布级）
{
  elements: [
    {
      id: "element-1",
      customData: {}  // ✅ 已清空
    }
  ],
  connections: [...]  // ✅ 连接在顶层
}
```

---

## 🎯 迁移策略

### 迁移方式：批量数据库更新

**核心脚本**：[apps/server/scripts/migrate-connections-to-canvas-level.ts](apps/server/scripts/migrate-connections-to-canvas-level.ts)

**迁移逻辑**：
1. 查询所有画布记录
2. 检查 `content.connections` 是否存在（已迁移则跳过）
3. 从 `elements[].customData.connections` 提取连接
4. 更新为新格式：
   - 清理 `customData.connections`
   - 添加顶层 `content.connections` 数组
5. 写回数据库

**安全机制**：
- ✅ Dry-run 模式（不写数据库）
- ✅ 单个画布测试
- ✅ 自动跳过已迁移的画布
- ✅ 失败计数和详细日志

---

## 📦 迁移准备工作

### Phase 0: 环境准备（30分钟）

#### 0.1 确认迁移脚本可用

```bash
cd /Volumes/ZO/Loomic

# 确认脚本存在
ls -lh apps/server/scripts/migrate-connections-to-canvas-level.ts

# 确认命令已注册
grep "migrate:connections" package.json
```

**预期输出**：
```json
{
  "scripts": {
    "migrate:connections": "tsx apps/server/scripts/migrate-connections-to-canvas-level.ts"
  }
}
```

#### 0.2 确认数据库连接

```bash
# 检查环境变量
echo $NEXT_PUBLIC_SUPABASE_URL
echo $SUPABASE_SERVICE_ROLE_KEY

# 如果为空，从 .env 文件加载
cat .env | grep SUPABASE
```

**验证清单**：
- [ ] `NEXT_PUBLIC_SUPABASE_URL` 已设置
- [ ] `SUPABASE_SERVICE_ROLE_KEY` 已设置
- [ ] 有数据库管理员权限

#### 0.3 统计待迁移数据量

```bash
# 连接到 Supabase 数据库（使用 psql 或 Supabase Studio）
# 执行以下 SQL 查询

-- 统计总画布数
SELECT COUNT(*) as total_canvases FROM canvases;

-- 统计已迁移的画布（有顶层 connections）
SELECT COUNT(*) as migrated
FROM canvases
WHERE content->'connections' IS NOT NULL;

-- 统计待迁移的画布
SELECT COUNT(*) as need_migration
FROM canvases
WHERE content->'connections' IS NULL;

-- 查看待迁移画布的详情（前 10 个）
SELECT
  id,
  name,
  created_at,
  jsonb_array_length(content->'elements') as element_count
FROM canvases
WHERE content->'connections' IS NULL
LIMIT 10;
```

**记录结果**：
```
总画布数：_______
已迁移：_______
待迁移：_______
```

---

## 🔬 Phase 1: Dry-run 测试（1小时）

### 目标：验证迁移脚本在真实数据上的行为

### 1.1 全量 Dry-run

```bash
cd /Volumes/ZO/Loomic

# 设置 dry-run 环境变量
export MIGRATE_CONNECTIONS_DRY_RUN=true

# 执行迁移（不会写数据库）
pnpm migrate:connections
```

**预期输出示例**：
```
Canvas canvas-001 already has top-level connections
Would migrate canvas canvas-002: 5 connections
Would migrate canvas canvas-003: 0 connections
Would migrate canvas canvas-004: 3 connections
{"status":"complete","dryRun":true,"migrated":3,"skipped":1,"failed":0}
```

**验证清单**：
- [ ] 输出中 `"failed": 0`（无失败）
- [ ] `"migrated"` 数量与待迁移数量一致
- [ ] 没有异常错误信息
- [ ] 输出 JSON 格式正确

### 1.2 分析 Dry-run 结果

**检查点**：
1. **迁移数量是否正确**？
   - `migrated` 应该等于 Phase 0.3 中的"待迁移"数量

2. **是否有失败的画布**？
   - 如果 `failed > 0`，查看日志中的错误信息
   - 记录失败的 canvas ID

3. **连接数量是否合理**？
   - 如果某个画布显示 `0 connections`，检查是否确实没有连接
   - 如果某个画布显示大量连接（如 >100），抽查验证

### 1.3 处理异常情况

**如果有失败的画布**：

```bash
# 查看失败画布的详细日志
# （从上一步的输出中找到失败的 canvas ID）

# 单独测试失败的画布
export CANVAS_ID=<失败的canvas-id>
export MIGRATE_CONNECTIONS_DRY_RUN=true
pnpm migrate:connections
```

**可能的失败原因**：
- `content` 字段格式异常（null、非对象）
- `elements` 字段格式异常
- `customData` 结构损坏

**处理方式**：
1. 记录异常画布的 ID
2. 在 Supabase Studio 中手动检查数据
3. 必要时联系开发人员修复脚本

---

## 🧪 Phase 2: 单个画布测试（30分钟）

### 目标：在一个真实画布上执行完整的迁移流程

### 2.1 选择测试画布

**选择标准**：
- 有实际的连接数据（connections > 0）
- 不是关键业务画布（万一出错影响小）
- 可以手动验证结果

```sql
-- 在 Supabase Studio 中查询
SELECT id, name, project_id,
       jsonb_array_length(content->'elements') as elements,
       (
         SELECT COUNT(*)
         FROM jsonb_array_elements(content->'elements') AS elem
         WHERE elem->'customData'->'connections' IS NOT NULL
       ) as has_connections
FROM canvases
WHERE content->'connections' IS NULL
AND jsonb_array_length(content->'elements') > 0
LIMIT 10;
```

**记录选中的画布**：
```
测试 Canvas ID: _______________________
Canvas 名称: _______________________
元素数量: _______________________
预期连接数: _______________________
```

### 2.2 备份测试画布

```sql
-- 在 Supabase Studio 中执行
-- 创建备份表（如果不存在）
CREATE TABLE IF NOT EXISTS canvases_backup (
  id UUID PRIMARY KEY,
  content JSONB,
  backup_at TIMESTAMP DEFAULT NOW()
);

-- 备份测试画布
INSERT INTO canvases_backup (id, content)
SELECT id, content
FROM canvases
WHERE id = '<测试canvas-id>';
```

**验证备份**：
```sql
SELECT id, backup_at FROM canvases_backup WHERE id = '<测试canvas-id>';
```

### 2.3 执行单个画布迁移

```bash
cd /Volumes/ZO/Loomic

# 取消 dry-run 模式，设置 canvas ID
unset MIGRATE_CONNECTIONS_DRY_RUN
export CANVAS_ID=<测试canvas-id>

# 执行迁移
pnpm migrate:connections
```

**预期输出**：
```
Migrated canvas <测试canvas-id>: 5 connections
{"status":"complete","dryRun":false,"migrated":1,"skipped":0,"failed":0}
```

### 2.4 验证迁移结果

#### 验证 1：数据库检查

```sql
-- 检查顶层 connections 是否存在
SELECT
  id,
  jsonb_array_length(content->'connections') as connection_count,
  content->'connections' as connections
FROM canvases
WHERE id = '<测试canvas-id>';
```

**预期**：
- `connection_count` > 0
- `connections` 是一个数组

#### 验证 2：元素级 connections 是否清理

```sql
-- 检查 elements 中的 customData.connections 是否已移除
SELECT
  elem->>'id' as element_id,
  elem->'customData'->'connections' as old_connections
FROM canvases,
     jsonb_array_elements(content->'elements') AS elem
WHERE canvases.id = '<测试canvas-id>'
AND elem->'customData'->'connections' IS NOT NULL;
```

**预期**：
- 返回 0 行（所有元素的 customData.connections 已清理）

#### 验证 3：前端功能测试

```bash
# 启动开发服务器（如果未运行）
pnpm dev

# 在浏览器中打开测试画布
# http://localhost:3000/canvas/<测试canvas-id>
```

**手动测试清单**：
- [ ] 画布正常加载
- [ ] 元素正常显示
- [ ] 连接线正确渲染
- [ ] 可以创建新连接
- [ ] 可以删除连接
- [ ] 保存后刷新，连接依然存在

### 2.5 回滚测试（如果测试失败）

```sql
-- 从备份恢复
UPDATE canvases
SET content = canvases_backup.content
FROM canvases_backup
WHERE canvases.id = canvases_backup.id
AND canvases.id = '<测试canvas-id>';

-- 验证回滚
SELECT
  content->'connections' as connections
FROM canvases
WHERE id = '<测试canvas-id>';
```

**预期**：
- `connections` 为 null（恢复到旧格式）

---

## 🚀 Phase 3: 生产环境迁移（2-4小时）

### 目标：迁移所有生产画布

### 3.1 迁移前准备

#### 3.1.1 完整数据库备份

```bash
# 使用 Supabase CLI 备份
supabase db dump --db-url="postgresql://..." > backup_$(date +%Y%m%d_%H%M%S).sql

# 或使用 pg_dump（如果有直接访问权限）
pg_dump -h <host> -U <user> -d <database> -F c -f loomic_backup_$(date +%Y%m%d_%H%M%S).dump
```

**验证备份**：
```bash
# 检查备份文件大小（应该 > 1MB）
ls -lh backup_*.sql
```

**记录备份信息**：
```
备份文件名: _______________________
备份时间: _______________________
文件大小: _______________________
```

#### 3.1.2 通知用户（可选）

如果有活跃用户，建议发送通知：

```
【系统维护通知】
我们将在 <时间> 进行数据格式升级，预计耗时 30 分钟。
期间画布功能可能短暂不可用，您的数据不会丢失。
感谢您的理解。
```

#### 3.1.3 选择迁移时间窗口

**建议时间**：
- 凌晨 2:00 - 5:00（用户访问量最低）
- 周中（避免周末，工作日更容易获得技术支持）

### 3.2 执行全量迁移

```bash
cd /Volumes/ZO/Loomic

# 确认环境变量
echo "Supabase URL: $NEXT_PUBLIC_SUPABASE_URL"
echo "Service Role Key: ${SUPABASE_SERVICE_ROLE_KEY:0:10}..."

# 取消所有限制，执行全量迁移
unset CANVAS_ID
unset MIGRATE_CONNECTIONS_DRY_RUN

# 执行迁移（重定向输出到日志文件）
pnpm migrate:connections 2>&1 | tee migration_$(date +%Y%m%d_%H%M%S).log
```

**预期输出**：
```
Canvas canvas-001 already has top-level connections
Migrated canvas canvas-002: 5 connections
Migrated canvas canvas-003: 0 connections
Migrated canvas canvas-004: 3 connections
...
{"status":"complete","dryRun":false,"migrated":150,"skipped":20,"failed":0}
```

**监控进度**：
- 大约每秒处理 1-2 个画布
- 如果数据库有 100 个画布，预计 1-2 分钟完成
- 如果超过 1000 个画布，预计 10-20 分钟

### 3.3 处理迁移异常

**如果脚本中途失败**：

1. **不要重新运行完整迁移**（会重复处理已迁移的画布）
2. **检查日志文件**，找到失败的位置
3. **查看错误信息**

```bash
# 查看日志文件
cat migration_*.log | grep -i error
cat migration_*.log | grep -i failed
```

4. **如果是网络/数据库连接问题**：
   - 等待几分钟后重试
   - 脚本会自动跳过已迁移的画布

5. **如果是数据格式问题**：
   - 记录失败的 canvas ID
   - 单独处理这些画布

```bash
# 查看失败画布的数据
# 在 Supabase Studio 中执行
SELECT id, name, content
FROM canvases
WHERE id = '<失败的canvas-id>';
```

### 3.4 验证迁移完整性

#### 验证 1：统计检查

```sql
-- 迁移后统计
SELECT
  COUNT(*) as total,
  COUNT(CASE WHEN content->'connections' IS NOT NULL THEN 1 END) as migrated,
  COUNT(CASE WHEN content->'connections' IS NULL THEN 1 END) as not_migrated
FROM canvases;
```

**预期**：
- `not_migrated` 应该为 0 或接近 0

#### 验证 2：随机抽查

```sql
-- 随机抽取 10 个画布检查
SELECT
  id,
  name,
  jsonb_array_length(content->'connections') as connection_count,
  (
    SELECT COUNT(*)
    FROM jsonb_array_elements(content->'elements') AS elem
    WHERE elem->'customData'->'connections' IS NOT NULL
  ) as old_connections_remaining
FROM canvases
WHERE content->'connections' IS NOT NULL
ORDER BY RANDOM()
LIMIT 10;
```

**预期**：
- `old_connections_remaining` 全部为 0

#### 验证 3：用户验收测试

**测试账号检查清单**：
- [ ] 登录系统
- [ ] 打开一个有连接的旧画布
- [ ] 验证连接线正确显示
- [ ] 创建新连接
- [ ] 删除连接
- [ ] 保存并刷新
- [ ] 验证更改持久化

---

## 🔄 Phase 4: 迁移后处理（30分钟）

### 4.1 清理备份数据（可选）

```sql
-- 如果创建了临时备份表，可以清理
-- ⚠️ 建议保留至少 7 天

-- 查看备份表大小
SELECT
  COUNT(*) as backup_count,
  pg_size_pretty(pg_total_relation_size('canvases_backup')) as table_size
FROM canvases_backup;

-- 7 天后删除（可选）
-- DROP TABLE canvases_backup;
```

### 4.2 更新文档

**更新以下文档**：
- [ ] [CANVAS_CONNECTION_REFACTOR_PLAN.md](CANVAS_CONNECTION_REFACTOR_PLAN.md) 标记 Phase 6 完成
- [ ] 项目 README.md 添加迁移完成记录
- [ ] 内部文档标注新数据格式

### 4.3 监控指标

**监控以下指标（7天）**：
- 画布加载错误率
- 连接创建/删除失败率
- 用户反馈的异常报告

```bash
# 检查错误日志（示例）
# 根据实际日志系统调整命令

tail -f /var/log/loomic/error.log | grep -i connection
```

---

## ⚠️ 回滚计划

### 何时需要回滚？

- 迁移后发现大量功能异常
- 用户报告严重的数据丢失
- 发现关键的连接验证逻辑错误

### 回滚步骤

#### 步骤 1：停止写入

```bash
# 如果需要，临时禁用画布编辑功能
# （在应用层设置维护模式）
```

#### 步骤 2：恢复数据库

```bash
# 从备份恢复
psql -h <host> -U <user> -d <database> < backup_<timestamp>.sql

# 或使用 pg_restore（如果备份是 .dump 格式）
pg_restore -h <host> -U <user> -d <database> backup_<timestamp>.dump
```

#### 步骤 3：回滚代码

```bash
# 回滚到迁移前的代码版本
git log --oneline | head -20  # 找到迁移前的 commit

git revert <迁移相关的commit-hash>
git push origin main
```

#### 步骤 4：重新部署

```bash
# 重新部署应用
# 根据实际部署流程执行
```

#### 步骤 5：验证回滚

- [ ] 旧画布正常加载
- [ ] 连接功能正常工作
- [ ] 无数据丢失

---

## 📊 迁移检查清单

### 迁移前

- [ ] 已完成 Phase 0：环境准备
- [ ] 已统计待迁移数据量
- [ ] 已执行 Dry-run 测试（Phase 1）
- [ ] 已完成单个画布测试（Phase 2）
- [ ] 已创建完整数据库备份
- [ ] 已选择合适的迁移时间窗口
- [ ] 已通知相关人员

### 迁移中

- [ ] 迁移脚本正在运行
- [ ] 监控输出日志
- [ ] 记录任何异常信息

### 迁移后

- [ ] 迁移脚本执行成功（`failed: 0`）
- [ ] 已执行数据库统计验证
- [ ] 已执行随机抽查验证
- [ ] 已完成用户验收测试
- [ ] 已更新相关文档
- [ ] 已设置监控指标

---

## 📝 迁移记录模板

```markdown
# 画布连接数据迁移记录

**执行人员**：_______________________
**执行时间**：_______________________

## 迁移前状态
- 总画布数：_______
- 待迁移数：_______
- 备份文件：_______

## 迁移过程
- 开始时间：_______
- 结束时间：_______
- 耗时：_______

## 迁移结果
- 成功迁移：_______ 个画布
- 跳过（已迁移）：_______ 个画布
- 失败：_______ 个画布
- 失败画布 ID：_______________________

## 验证结果
- [ ] 数据库统计通过
- [ ] 随机抽查通过
- [ ] 用户验收测试通过

## 异常情况
_______________________

## 备注
_______________________
```

---

## 🎯 成功标准

迁移成功的判断标准：

1. ✅ **数据完整性**：
   - 所有画布的连接数据成功迁移
   - 无数据丢失
   - 连接关系保持不变

2. ✅ **功能正常**：
   - 旧画布正常加载
   - 连接线正确显示
   - 连接创建/删除功能正常

3. ✅ **性能稳定**：
   - 画布加载速度无明显下降
   - 无新增错误日志

4. ✅ **零用户影响**：
   - 无用户报告数据丢失
   - 无功能异常投诉

---

## 📞 应急联系

**遇到问题时的处理流程**：

1. **立即停止迁移**（如果仍在进行中）
2. **记录问题现象和错误日志**
3. **评估是否需要回滚**
4. **联系技术负责人**

**技术负责人**：
- 姓名：_______________________
- 联系方式：_______________________

---

## 🚀 快速执行指南

如果你已经熟悉流程，可以按照以下步骤快速执行：

```bash
# 1. 准备
cd /Volumes/ZO/Loomic
export NEXT_PUBLIC_SUPABASE_URL="your-url"
export SUPABASE_SERVICE_ROLE_KEY="your-key"

# 2. Dry-run 测试
export MIGRATE_CONNECTIONS_DRY_RUN=true
pnpm migrate:connections

# 3. 备份数据库
supabase db dump > backup_$(date +%Y%m%d_%H%M%S).sql

# 4. 单个画布测试
unset MIGRATE_CONNECTIONS_DRY_RUN
export CANVAS_ID=<test-canvas-id>
pnpm migrate:connections

# 5. 验证测试画布
# 在浏览器中打开测试画布，检查功能

# 6. 全量迁移
unset CANVAS_ID
pnpm migrate:connections 2>&1 | tee migration_$(date +%Y%m%d_%H%M%S).log

# 7. 验证
# 执行 SQL 统计查询，随机抽查画布
```

---

**计划创建时间**：2026-10-26
**预计执行时间**：4-5 小时（包含准备和验证）
**风险等级**：中（有完整备份和回滚方案）
**负责人**：codex
