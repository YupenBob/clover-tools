# MIME 类型参考（mime-types）选题卡

## 用户与场景
查扩展名 ↔ MIME、压缩/字符集、浏览器行为；离线参考，与 http-tester 不同。

## 核心功能
1. 双向搜索：扩展名/MIME/关键词；分类（文本/图片/音视频/字体/压缩/应用）。
2. 详情：MIME、扩展名、是否压缩、字符集、常见用途、Content-Type 示例、注意事项。
3. 复制、深链、键盘、5 语言、360px、深浅色。
4. 静态数据；不联网。

## 数据/文件/测试
`src/lib/mime-types.ts` 数据 + 查询；`src/scripts/mime-types.ts`；组件；5 薄路由；集成；单测（双向/未知/分类）；浏览器用例；docs/MIME-TYPES.md。SEO：MIME 类型、Content-Type、扩展名对照。

## 验收硬性要求（2026-12-02 门禁复盘）
- **无 JS 静态回退必须纯 CSS 可用**：禁用 JS 时，首屏 primary 要能直接看到；点击/聚焦 exit 后静态参考面板（`static`）必须通过 `:target` 或 `:checked` 等纯 CSS 切换显示，并在关闭后回到 firstLoad，全程不依赖 hydration。
- 浏览器用例的 `no-js` 分支会实际点击并断言面板出现；若静态面板只在 JS 就绪后才显示，会被 browser 门禁判失败。
- primary 首屏同样要隐藏站点外壳（面包屑、`.tool-hero` h1、说明、页脚），用内联 critical CSS + `body:has(…)` 实现（参见 image-compress 写法）。
