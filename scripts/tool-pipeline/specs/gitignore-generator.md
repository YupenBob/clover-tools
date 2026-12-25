# .gitignore 生成器（gitignore-generator）选题卡

## 用户与场景
新建项目逐条拼 .gitignore 容易漏（依赖、构建产物、IDE、系统文件）；站内无该类工具。

## 核心功能
1. 多选模板：Node/Python/Java/Go/Rust/React/Next/Vue、macOS/Windows/Linux、VS Code/JetBrains。
2. 合并去重、按组加注释、保留用户自定义行；重复/冲突提示。
3. 预览可编辑、复制、下载 `.gitignore`；示例项目。
4. 5 语言、键盘、360px、深浅色；纯前端离线。

## 数据/文件/测试
`src/lib/gitignore.ts`（模板数据 + 合并去重）；`src/scripts/gitignore.ts`；组件；5 薄路由；集成；单测（合并/去重/空选/自定义行）；浏览器用例（选择/复制/下载/360px/深色/CSP）；docs/GITIGNORE-GENERATOR.md。SEO：gitignore 生成器、.gitignore 模板。
