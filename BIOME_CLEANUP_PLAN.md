# Biome 格式告警清理执行计划

> 创建时间：2026-10-18  
> 状态：清理与验证完成；提交暂缓（详见执行记录）  
> 负责人：Codex  
> 预计工时：1-2 小时

---

## 📋 执行概览

| 阶段 | 任务 | 预计时间 | 风险 |
|------|------|---------|------|
| Phase 1 | 配置修复 | 5 分钟 | 低 |
| Phase 2 | 自动格式化 | 10 分钟 | 低 |
| Phase 3 | 手动 Lint 修复 | 40-80 分钟 | 中 |
| Phase 4 | 验证与提交 | 10-15 分钟 | 低 |

**总工时**: 65-110 分钟（约 1-2 小时）

---

## 🎯 清理目标

### 当前状态
- **总错误**: 825 个
  - Coverage 文件: 796 个（96%，配置问题）
  - 源码格式: 18 个（自动修复）
  - 源码 Lint: 11 个（需手动）

### 目标状态
- **总错误**: 0 个
- **CI 状态**: ✅ Biome check 通过
- **代码风格**: 完全统一

---

## 📊 问题详细分析

### 1. 配置问题（796 个错误）

**问题**: `biome.json` 未忽略 coverage 目录

**影响文件**:
- `apps/server/coverage/` - 生成的 HTML 报告（434 个 `noVar` 错误）
- `apps/web/coverage/` - 生成的 HTML 报告（362 个错误）

**解决方案**: 添加 `"**/coverage/**"` 到 ignore 列表

---

### 2. 格式问题（18 个错误）

#### 需要格式化的文件（14 个）

**Server (1 个)**:
- `apps/server/src/lib/path-utils.ts`

**Web (13 个)**:
- `apps/web/src/components/canvas-image-picker.tsx`
- `apps/web/src/components/chat-input.tsx`
- `apps/web/src/components/chat-message.tsx`
- `apps/web/src/components/chat/agent-status-bar.tsx`
- `apps/web/src/components/chat/mention-pill.tsx`
- `apps/web/src/components/chat/message-list.tsx`
- `apps/web/src/components/image-inline-block.tsx`
- `apps/web/src/components/rich-text-dom.ts`
- `apps/web/src/hooks/use-contenteditable.ts`
- `apps/web/src/hooks/use-drag-and-drop.ts`
- `apps/web/src/hooks/use-image-attachments.ts`
- `apps/web/src/hooks/use-image-model-preference.ts`
- `apps/web/src/hooks/use-mention-trigger.ts`

#### 需要排序 import 的文件（4 个）

- `apps/web/src/components/chat-input.tsx`
- `apps/web/src/components/chat/mention-pill.tsx`
- `apps/web/src/hooks/use-contenteditable.ts`
- `apps/web/src/hooks/use-drag-and-drop.ts`

**问题类型**: 缩进、空格、换行符不一致

**解决方案**: 自动修复（`biome format --write`）

---

### 3. Lint 问题（11 个错误）

#### 3.1 类型安全（6 个）

##### `noNonNullAssertion` - 4 个错误
**问题**: 使用 `!` 非空断言，不安全

**影响文件**（需逐个检查）:
- 可能在 `chat-input.tsx`, `message-list.tsx` 等

**示例**:
```typescript
// ❌ 错误
const element = document.getElementById('foo')!;

// ✅ 修复
const element = document.getElementById('foo');
if (!element) throw new Error('Element not found');
```

##### `noConfusingVoidType` - 2 个错误
**问题**: `void` 类型使用混乱

**示例**:
```typescript
// ❌ 错误
type Callback = () => void | Promise<void>;

// ✅ 修复
type Callback = () => void | Promise<unknown>;
```

#### 3.2 无障碍（3 个）

##### `noNoninteractiveTabindex` - 1 个错误
**问题**: 非交互元素设置了 `tabIndex`

**示例**:
```tsx
// ❌ 错误
<div tabIndex={0}>Text</div>

// ✅ 修复方案 1: 使用语义化标签
<button>Text</button>

// ✅ 修复方案 2: 添加 role
<div role="button" tabIndex={0}>Text</div>
```

##### `useFocusableInteractive` - 1 个错误
**问题**: 可聚焦元素缺少交互处理

##### `useButtonType` - 1 个错误
**问题**: `<button>` 缺少 `type` 属性

**示例**:
```tsx
// ❌ 错误
<button onClick={...}>Click</button>

// ✅ 修复
<button type="button" onClick={...}>Click</button>
```

#### 3.3 代码质量（2 个）

##### `noArrayIndexKey` - 1 个错误
**问题**: React 列表使用数组索引作为 key

**示例**:
```tsx
// ❌ 错误
{items.map((item, index) => <div key={index}>{item}</div>)}

// ✅ 修复
{items.map((item) => <div key={item.id}>{item}</div>)}
```

##### `useTemplate` - 1 个错误
**问题**: 字符串拼接应使用模板字符串

**示例**:
```typescript
// ❌ 错误
const msg = 'Hello ' + name + '!';

// ✅ 修复
const msg = `Hello ${name}!`;
```

---

## 🛠️ 执行步骤

### Phase 1: 配置修复（5 分钟）

#### Step 1.1: 修改 biome.json

```bash
# 编辑配置文件
code biome.json  # 或使用其他编辑器
```

**修改内容**:
```json
{
  "files": {
    "ignore": [
      "**/node_modules/**",
      "**/.turbo/**",
      "**/.next/**",
      "**/dist/**",
      "**/out/**",
      "**/coverage/**",  // 👈 新增这行
      "packages/shared/src/supabase/database.ts"
    ]
  }
}
```

#### Step 1.2: 验证配置生效

```bash
# 检查错误数量
npx @biomejs/biome check --reporter=summary . 2>&1 | grep "Found"

# 预期输出: Found 29 errors. (从 825 降到 29)
```

**验收标准**:
- ✅ 错误数从 825 降到 29
- ✅ coverage 文件不再出现在错误列表

---

### Phase 2: 自动格式化（10 分钟）

#### Step 2.1: 格式化源码

```bash
# 格式化所有源码（安全操作，只改格式）
npx @biomejs/biome format --write apps/web/src apps/server/src

# 预期输出: Formatted 18 files
```

#### Step 2.2: 自动修复安全的 Lint 问题

```bash
# 尝试自动修复（只会修复安全的规则）
npx @biomejs/biome check --write apps/web/src apps/server/src

# 注意: 不要使用 --unsafe，避免破坏性修改
```

#### Step 2.3: 验证剩余错误

```bash
# 检查还剩多少错误
npx @biomejs/biome check --reporter=summary apps/web/src apps/server/src

# 预期输出: Found 11 errors. (只剩需要手动修复的)
```

**验收标准**:
- ✅ 格式问题全部消除（18 个文件）
- ✅ 只剩 11 个需手动修复的 Lint 错误
- ✅ `git diff` 显示的改动只涉及空格、换行、import 顺序

---

### Phase 3: 手动 Lint 修复（40-80 分钟）

#### Step 3.1: 获取详细错误报告

```bash
# 生成详细报告，保存到文件
npx @biomejs/biome check apps/web/src apps/server/src > biome-errors.txt 2>&1

# 查看报告
cat biome-errors.txt
```

#### Step 3.2: 按优先级修复

##### 3.2.1 修复类型安全问题（P0，20-30 分钟）

**任务 1: noNonNullAssertion（4 个错误）**

```bash
# 搜索所有 ! 断言
grep -rn "!" apps/web/src/components/chat-input.tsx \
              apps/web/src/components/chat/message-list.tsx \
              --include="*.tsx" --include="*.ts"
```

**修复策略**:
1. 定位每个 `!` 断言
2. 评估是否真的不可能为 null
3. 添加显式检查或使用可选链

**示例修复**:
```typescript
// 文件: apps/web/src/components/chat-input.tsx (假设)

// ❌ 修复前
const editorRef = useRef<HTMLDivElement>(null);
const focus = () => {
  editorRef.current!.focus();  // 👈 找到这个
};

// ✅ 修复后
const focus = () => {
  editorRef.current?.focus();  // 使用可选链
};
// 或
const focus = () => {
  if (!editorRef.current) return;
  editorRef.current.focus();
};
```

**验证**:
```bash
npx @biomejs/biome check apps/web/src --reporter=summary | grep noNonNullAssertion
# 预期: 0 errors
```

---

**任务 2: noConfusingVoidType（2 个错误）**

**定位**:
```bash
# 搜索 void 类型定义
grep -rn "void" apps/web/src apps/server/src \
  --include="*.tsx" --include="*.ts" | grep -E ":\s*void"
```

**修复策略**:
```typescript
// 常见场景 1: 回调函数类型
type Callback = () => void | Promise<void>;  // ❌
type Callback = () => void | Promise<unknown>;  // ✅

// 常见场景 2: 联合类型
type Result = string | void;  // ❌
type Result = string | undefined;  // ✅
```

---

##### 3.2.2 修复无障碍问题（P1，10-20 分钟）

**任务 3: useButtonType（1 个错误）**

```bash
# 搜索没有 type 的 button
grep -rn "<button" apps/web/src --include="*.tsx" | grep -v 'type='
```

**修复**:
```tsx
// 找到后逐个添加 type="button"
<button type="button" onClick={handleClick}>
  Click me
</button>
```

---

**任务 4: noNoninteractiveTabindex（1 个错误）**

**定位**:
```bash
grep -rn "tabIndex" apps/web/src --include="*.tsx"
```

**修复策略**:
1. 检查是否应该用 `<button>` 代替 `<div>`
2. 如果必须用 div，添加 `role="button"` 和键盘事件

```tsx
// ❌ 修复前
<div tabIndex={0} onClick={handleClick}>
  Clickable
</div>

// ✅ 修复方案 1: 使用语义化标签
<button type="button" onClick={handleClick}>
  Clickable
</button>

// ✅ 修复方案 2: 添加完整的无障碍支持
<div
  role="button"
  tabIndex={0}
  onClick={handleClick}
  onKeyDown={(e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      handleClick();
    }
  }}
>
  Clickable
</div>
```

---

**任务 5: useFocusableInteractive（1 个错误）**

类似 `noNoninteractiveTabindex`，确保可聚焦元素有交互处理。

---

##### 3.2.3 修复代码质量问题（P2，10-20 分钟）

**任务 6: noArrayIndexKey（1 个错误）**

```bash
# 搜索 key={index} 或 key={i}
grep -rn "key={.*index" apps/web/src --include="*.tsx"
grep -rn "key={i}" apps/web/src --include="*.tsx"
```

**修复**:
```tsx
// ❌ 修复前
{items.map((item, index) => (
  <div key={index}>{item.name}</div>
))}

// ✅ 修复后 - 使用唯一标识符
{items.map((item) => (
  <div key={item.id}>{item.name}</div>
))}

// ✅ 如果真的没有 id，使用内容作为 key
{items.map((item) => (
  <div key={item.name}>{item.name}</div>
))}
```

---

**任务 7: useTemplate（1 个错误）**

```bash
# 搜索字符串拼接
grep -rn "'+\|+ '" apps/web/src apps/server/src --include="*.ts" --include="*.tsx"
```

**修复**:
```typescript
// ❌ 修复前
const message = 'User ' + userName + ' logged in';

// ✅ 修复后
const message = `User ${userName} logged in`;
```

---

#### Step 3.3: 每次修复后验证

```bash
# 修复一类问题后立即验证
npx @biomejs/biome check apps/web/src apps/server/src --reporter=summary

# 观察错误数递减: 11 → 9 → 7 → ...
```

---

### Phase 4: 验证与提交（10-15 分钟）

#### Step 4.1: 最终验证

```bash
# 1. Biome 检查通过
npx @biomejs/biome check .
# 预期输出: Checked XXX files. No errors found. ✅

# 2. TypeScript 类型检查
pnpm typecheck
# 预期输出: No errors ✅

# 3. 所有测试通过
pnpm test
# 预期输出: All tests passed ✅

# 4. Git diff 检查（无尾随空格、CRLF 等）
git diff --check
# 预期输出: 无输出 ✅
```

#### Step 4.2: 查看改动范围

```bash
# 统计改动文件数
git status --short | wc -l

# 查看每个文件的改动
git diff --stat

# 预期: 约 20-25 个文件，主要是格式和小幅改动
```

#### Step 4.3: 提交改动

```bash
# 分阶段提交

# Commit 1: 配置修复
git add biome.json
git commit -m "chore(lint): ignore coverage directory in Biome config

- Add **/coverage/** to Biome ignore list
- Eliminates 796 false-positive errors from generated HTML reports

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"

# Commit 2: 自动格式化
git add -u apps/web/src apps/server/src
git commit -m "style: auto-format 18 files with Biome

- Fix indentation and spacing inconsistencies
- Organize imports in 4 files
- No behavior changes, format only

Files affected:
- apps/server/src/lib/path-utils.ts
- apps/web/src/components/*.tsx (13 files)
- apps/web/src/hooks/*.ts (4 files)

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"

# Commit 3: Lint 修复
git add -u apps/web/src apps/server/src
git commit -m "fix(lint): resolve 11 Biome lint errors

Type safety:
- Replace 4 non-null assertions with optional chaining
- Fix 2 confusing void types

Accessibility:
- Add button type attributes
- Fix non-interactive tabindex usage
- Add keyboard event handlers

Code quality:
- Replace array index keys with unique identifiers
- Convert string concatenation to template literals

All tests and type checks pass.

Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>"
```

#### Step 4.4: 推送与 PR（可选）

```bash
# 创建分支（如果在 main 上）
git checkout -b chore/biome-cleanup

# 推送
git push -u origin chore/biome-cleanup

# 创建 PR
gh pr create --title "chore: clean up all Biome lint and format warnings" \
  --body "## 修改内容
- 修复 Biome 配置，忽略 coverage 目录
- 自动格式化 18 个源码文件
- 手动修复 11 个 Lint 错误（类型安全、无障碍、代码质量）

## 测试
- ✅ Biome check 通过（0 错误）
- ✅ TypeScript 类型检查通过
- ✅ 所有测试通过
- ✅ git diff --check 通过

## 风险
低风险：主要是格式改动和小幅代码改进，无行为变更。

🤖 Generated with [Claude Code](https://claude.com/claude-code)"
```

---

## ✅ 验收标准

### 必须满足的条件

- [x] `npx @biomejs/biome check .` 返回 0 错误
- [x] `pnpm typecheck` 通过
- [x] `pnpm test` 所有测试通过（3 个集成测试按项目配置跳过）
- [x] `git diff --check` 无输出
- [ ] 所有改动已提交；当前工作区含既有未提交改动，提交暂缓以避免混入

### 质量检查

- [x] 没有新增 `// @ts-ignore` 或 `// biome-ignore` 绕过检查
- [x] mention pill 通过原生按钮支持键盘聚焦；`userEvent.tab()` 回归测试通过
- [x] 所有本次 Biome 类型安全诊断均已修复
- [x] 本次清理涉及 24 个源码/测试文件（不含本计划记录）

---

## 📝 执行记录

### 执行日志

```
执行人：Codex
开始时间：2026-10-18（本次会话）
结束时间：2026-10-18 10:31 CST
实际工时：约 12 分钟

Phase 1 完成时间：2026-10-18
  - 错误数：825 → 55；796 个 coverage 误报已排除 ✅

Phase 2 完成时间：2026-10-18
  - Biome 自动格式化/排序：23 个文件
  - 错误数：55 → 23（剩余为实际 lint 诊断）✅

Phase 3 完成时间：2026-10-18
  - 修复当前工作区实际报告的 23 项 lint 诊断，无 lint/ts-ignore 抑制
  - 错误数：23 → 0 ✅

Phase 4 完成时间：2026-10-18
  - Biome：检查 444 个文件，0 错误 ✅
  - TypeScript：5 个 workspace package 全部通过 ✅
  - 测试：workspace 35、server 260、web 158 项通过；server 3 个集成测试跳过 ✅
  - 键盘焦点：web 定向测试 23 项通过；浏览器 Accessibility Inspector 未运行
  - Commit 数：0（工作区已有 181 项修改/未跟踪状态；未提交以免混入用户改动）
  - 备份分支：`backup/before-biome-cleanup`（指向执行前 HEAD）
  - PR：未创建（可选步骤）
```

### 遇到的问题

```
问题 1：执行前计划的 lint 数为 11，实际忽略 coverage 后仍有 23 项。
解决方案：基于当前工作区完整诊断逐项修复，最终仓库级检查为 0 错误。

问题 2：工作区原有大量未提交/未跟踪文件，改动与本次清理交叠。
解决方案：保留所有工作区内容，不提交混合改动；待工作区整理后再提交本次清理。
```

---

## 🔗 参考资料

### Biome 文档
- [Biome Configuration](https://biomejs.dev/reference/configuration/)
- [Linter Rules](https://biomejs.dev/linter/rules/)
- [Formatter](https://biomejs.dev/formatter/)

### 相关规则文档
- [noNonNullAssertion](https://biomejs.dev/linter/rules/no-non-null-assertion/)
- [noConfusingVoidType](https://biomejs.dev/linter/rules/no-confusing-void-type/)
- [useButtonType](https://biomejs.dev/linter/rules/use-button-type/)
- [noArrayIndexKey](https://biomejs.dev/linter/rules/no-array-index-key/)

### 项目规范
- [CLAUDE.md](/Volumes/ZO/Loomic/.claude/CLAUDE.md) - 项目开发规范
- [CODE_QUALITY_FIX_PLAN.md](/Volumes/ZO/Loomic/CODE_QUALITY_FIX_PLAN.md) - 代码质量修复计划

---

## 💡 注意事项

### ⚠️ 修复前必读

1. **创建备份分支**
   ```bash
   git checkout -b backup/before-biome-cleanup
   git checkout main  # 或你的工作分支
   ```

2. **逐步验证**
   - 每完成一类修复后立即运行 `pnpm test`
   - 如果测试失败，立即回滚该文件

3. **不确定的修复**
   - 如果某个 Lint 错误的修复方案不明确
   - 先添加 `// biome-ignore` 注释跳过
   - 在 PR 中标注需要 Review

4. **无障碍问题**
   - 必须手动测试键盘导航
   - 使用浏览器 Accessibility Inspector 验证

### 🚫 禁止的操作

- ❌ 不要使用 `--unsafe` 标志（除非明确知道后果）
- ❌ 不要使用 `// @ts-ignore` 绕过类型检查
- ❌ 不要一次性修复所有文件后再测试（应逐步验证）
- ❌ 不要修改 `packages/shared/src/supabase/database.ts`（已在 ignore 中）

---

## 📞 需要帮助？

如果在执行过程中遇到问题：

1. **查看 Biome 详细输出**
   ```bash
   npx @biomejs/biome check <file> --verbose
   ```

2. **检查规则文档**
   - 每个规则都有详细文档和示例

3. **回滚单个文件**
   ```bash
   git checkout -- <file>
   ```

4. **暂存当前进度**
   ```bash
   git stash save "WIP: Biome cleanup - Phase X"
   ```
