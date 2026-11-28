# WCAG 对比度检查

在前景和背景中输入带井号的 HEX、RGB、HSL 或 `transparent`，比值会即时更新。右上角图标或 Ctrl/Cmd + Enter 展开工作区。颜色转换用于改写色值格式，色板生成器用于构思配色，本工具用于核对一组已选定的文字和背景。支持五种站点语言。

1. 展开工作区查看普通和大字号文字的四项 WCAG 2.2 判定、有效色值、相对亮度和文字预览。原生取色器确认后更新对应色值并保留 Alpha。
2. 按 F2 打开设置，填写半透明背景背后的不透明底色，并选择 16 px 常规、24 px 常规或 19 px 粗体。字号影响预览和建议的 AA 目标。
3. 应用达标前景或切换色觉模拟。可单独复制原始前景、背景，或复制逐行 CSS 变量。需要底色时，CSS 变量另含 `--contrast-base`。剪贴板写入失败时，可选择并手动复制同一份文本。按 Esc 收起工作区，F10 切换全屏。

默认前景 `#777777` 在白底上显示 `4.48:1`，仅通过大字号 AA。改用 `#767676` 得到 `4.54:1`。双层 Alpha 示例把两个 50% 黑色叠在白底上，得到 `2.62:1`。黑白示例得到 `21.00:1`。

## 算法与标准

- 背景先叠在底色上，再将前景叠在有效背景上。对不透明承接面，编码 sRGB 通道按 `source × alpha + backdrop × (1 − alpha)` 合成。不透明背景独立参与计算，全透明前景得到 `1.00:1`。[W3C Source-over 合成](https://www.w3.org/TR/compositing-1/#simplealphacompositing)
- 合成后将 sRGB 各通道线性化并加权求相对亮度。对比度为 `(较高亮度 + 0.05) / (较低亮度 + 0.05)`。普通文字 AA 和 AAA 阈值分别为 4.5 和 7，大字号分别为 3 和 4.5。判定使用原始比值，显示值如果进位到实际未达的阈值，则带小于号。[相对亮度](https://www.w3.org/WAI/WCAG22/Understanding/relative-luminance.html) · [AA 与大字号](https://www.w3.org/WAI/WCAG22/Understanding/contrast-minimum.html) · [AAA](https://www.w3.org/WAI/WCAG22/Understanding/contrast-enhanced.html)
- 前景建议在原 HSL 明度两侧按每 0.1 个百分点搜索，保留色相、饱和度和 Alpha。每侧重新解析候选 CSS 值，根据合成后的比值选择最近的达标点。色值长度上限同样适用于候选 CSS。[W3C HSL 到 sRGB 转换](https://www.w3.org/TR/css-color-4/#hsl-to-rgb)
- 模拟使用 Machado 等人 2009 年模型在强度 1.0 下的三套矩阵。它们作用于有效颜色的线性 sRGB 通道。矩阵输出裁剪并重新编码为 8 位显示色。判定、建议和复制始终基于原色。[作者论文](https://profs.ic.uff.br/~laffernandes/content/publications/journal/2009_tvcg_15%286%29/machado_oliveira_fernandes-tvcg-15%286%29-2009-corrected.pdf) · [W3C sRGB 传递函数](https://www.w3.org/Graphics/Color/srgb)

## 边界与隐私

工具最多接受 128 个 UTF-16 代码单元，输入限于指定语法及通道范围。透明背景需要有效的不透明底色。判定适用于指定的 sRGB 纯色文字与背景，渐变、背景图、文字渲染和整页无障碍合规需另行核对。文字大字号一般至少为 18 pt 常规或 14 pt 粗体，中日韩文字可按等效字号判断。色觉模拟供比较配色，实际感知因人而异。

计算、颜色、建议与设置只在当前浏览器内存中使用，刷新恢复默认值。页面资源加载后工具运算可离线进行。工具没有服务端接口，仅在用户执行复制时向系统剪贴板写入内容。

## Builder 验证记录

| 实际检查 | 结果 |
| --- | --- |
| `node --test --test-isolation=none scripts/tests/wcag-contrast.test.mjs` | 11 项通过，覆盖解析、数值边界、合成、回填、模拟、保留 Alpha 取色和 CSS 导出。 |
| `npm run check:tool-types` | 通过。 |
| `node scripts/gen-search-index.mjs`、`node scripts/editorial/build-tool-locales.mjs` | 生成五份搜索索引和路由清单。`build-tool-locales.mjs --check` 复核通过。 |
| `npm run tool:counts` | 登记 85 项，开发 40 项、日常 27 项、趣味 18 项。README 计数由流水线更新。 |
| 仓库主视图 schema 与 policy 验证器、`node scripts/check-icons.mjs` | 通过。 |
| 临时 Astro 容器进程内渲染五语路由 | 五个渲染响应均为 200。检查了首帧状态、`4.48:1`、`aria-busy`、单个 h1、canonical、语言替代链接和单语言字典。对渲染后的 HTML 检查了六态和静态回退的首帧 CSS 选择器。 |
| `npm run check` | 首页数据、流量快照、内容、SEO 元数据、语言清单和指南检查通过。链接检查止于缺少 `dist`。 |
| `node scripts/smoke-tool.mjs --slug wcag-contrast --category dev --artifacts /tmp/clover-wcag-smoke` | 本地监听返回 `EPERM`。单独启动 Chromium 也被环境限制，未取得浏览器截图。真实五语浏览器流程、生产 CSP、移动端和离线交互结果待验收。 |
