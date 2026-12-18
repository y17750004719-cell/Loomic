# Rich Text Input 手动测试清单

## 基础功能
- [ ] 输入纯文本
- [ ] 多行文本（Shift+Enter）
- [ ] Backspace 删除文字
- [ ] Delete 键删除文字
- [ ] 粘贴纯文本
- [ ] 粘贴富文本（应转为纯文本）
- [ ] 全选文字（Ctrl+A）
- [ ] 全选后删除
- [ ] 空编辑器显示 placeholder

## Mention 功能
- [ ] 输入 @ 触发 mention picker
- [ ] 选择 mention 插入
- [ ] Backspace 删除 mention pill
- [ ] Delete 键删除 mention pill
- [ ] 多个 mention 并存
- [ ] @ 在行首触发
- [ ] @ 在空格后触发
- [ ] @ 在文字中间不触发（如 email@example.com）
- [ ] Mention pill 不可编辑
- [ ] 点击 mention pill 可聚焦

## Skill 功能
- [ ] 输入 / 触发 skill picker
- [ ] 选择 skill 插入
- [ ] Backspace 删除 skill pill
- [ ] Delete 键删除 skill pill
- [ ] / 在行首触发
- [ ] / 在空格后触发
- [ ] Skill pill 显示图标
- [ ] Skill pill 不可编辑

## Image 附件
- [ ] 上传图片自动插入
- [ ] 图片上传中显示 spinner
- [ ] 图片上传失败显示重试按钮
- [ ] 点击重试按钮
- [ ] 点击 × 删除图片
- [ ] Backspace 删除图片
- [ ] Delete 键删除图片
- [ ] 多个图片附件并存
- [ ] 图片缩略图正确显示
- [ ] 图片加载失败显示占位符

## Canvas 引用
- [ ] Canvas 选中图片自动插入
- [ ] Canvas 选中多个图片
- [ ] 用户手动删除后不再自动插入（suppressed）
- [ ] Canvas 取消选中自动移除引用
- [ ] 多个 canvas 图片同时引用
- [ ] Canvas 图片有预览缩略图

## 输入法支持
- [ ] 中文拼音输入（输入过程中不触发 @/）
- [ ] 中文拼音输入完成后触发 @/
- [ ] 日文输入
- [ ] 韩文输入
- [ ] 输入法期间 mention picker 不显示

## Undo/Redo (重点测试)
- [ ] Ctrl+Z 撤销文字输入
- [ ] Ctrl+Z 撤销文字删除
- [ ] Ctrl+Z 撤销 mention 插入
- [ ] Ctrl+Z 撤销 mention 删除
- [ ] Ctrl+Z 撤销 skill 插入
- [ ] Ctrl+Z 撤销 skill 删除
- [ ] Ctrl+Z 撤销图片插入
- [ ] Ctrl+Z 撤销图片删除
- [ ] Ctrl+Y 重做所有操作
- [ ] 多次 Undo/Redo mention 数据完整 ⭐
- [ ] Undo 后 mention 的 fileUrl 保留 ⭐
- [ ] Undo 后 skill 的 skillName 保留 ⭐

## 光标与选区
- [ ] 点击编辑器聚焦
- [ ] Tab 键聚焦到 mention pill
- [ ] Tab 键在 pills 间切换
- [ ] 光标在 mention 前
- [ ] 光标在 mention 后
- [ ] 选中部分文字删除
- [ ] 选中文字 + mention pill 一起删除
- [ ] 光标位置在 onChange 后保持

## 边缘情况
- [ ] 快速连续输入不丢字
- [ ] 输入超长文本（1000+ 字符）
- [ ] 插入大量 mention（20+）
- [ ] 插入大量图片（10+）
- [ ] @ 后立即按 Backspace
- [ ] / 后立即按 Backspace
- [ ] @ 后输入空格（取消 trigger）
- [ ] 空编辑器 Backspace
- [ ] 只有 mention pill，Backspace 删除
- [ ] 复制粘贴包含 mention 的内容
- [ ] 拖拽文字（应禁止或转为纯文本）

## 性能测试
- [ ] 输入延迟 < 50ms
- [ ] mention trigger 检测 < 10ms
- [ ] 插入 mention 操作 < 20ms
- [ ] 插入 100 个字符流畅
- [ ] 编辑器不阻塞 UI 线程

## 浏览器兼容性
- [ ] Chrome 测试通过
- [ ] Firefox 测试通过
- [ ] Safari 测试通过
- [ ] Edge 测试通过

## 回归测试（修复后验证）
- [ ] 移除 value prop 后功能正常 ⭐
- [ ] initialValue 首次渲染生效 ⭐
- [ ] Undo/Redo mention 数据不丢失 ⭐
- [ ] 所有现有功能零改变 ⭐

---

## 测试记录

**测试日期**: _______________  
**测试人员**: _______________  
**分支**: `fix/rich-text-input-p0-issues`

**失败项目**:
1. 
2. 
3. 

**备注**:
