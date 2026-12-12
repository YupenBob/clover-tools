# 色觉模拟器

色觉模拟器面向检查界面截图、设计稿和图表的设计师、前端开发者和内容制作者。在两张同比例图中标注 A、B，同步查看原色、模拟色及两组亮度比值。手动 HEX 适用于直接比较两种颜色。图片取色板适用于提取主色，WCAG 对比度检查用于核对文字与背景，色板生成器用于探索新配色。

## 操作和范例

从右上角打开工作台，选择、拖入本地图片或试用示例。选择模拟类型后，在任一侧点击取色，或按处理后的像素坐标填写 X、Y 并提交。完成 A 后自动选择 B。可在图片和手动 HEX 之间切换，分别保留当前访问中的取色点和色值。按 Esc 收起工作台，再展开可继续操作。F2 打开底色设置，F10 进入全视口摘要，Ctrl 或 Cmd + Enter 重算，坐标表单内优先提交坐标。

- 输入 `#FF0000` 和 `#00FF00`，绿色盲模拟会显示 `#A39000` 和 `#EFD63A`。亮度对比由 `2.91:1` 变为 `2.19:1`。
- 在示例最右侧的半透明红色带取色，白底原色为 `#FF7F7F`，黑底原色为 `#800000`。切换主题时仍按设置中的底色运算。

## 像素与算法

- 静态 PNG、JPEG 和 WebP 由浏览器解码为方向校正后的 sRGB。解码前按文件字节检查类型、动画和尺寸，解码后复核尺寸。上限为 16 MiB、单边 8192 px 和总计 16,000,000 像素。
- 按 `min(1, 2048 / 长边, √(2,000,000 / 像素数))` 等比缩放，每边向下取整且至少保留 1 px。坐标以处理图的左上角 `(0, 0)` 为起点。两张图用相同像素坐标。
- 在编码 sRGB 空间中按 alpha 与白底或黑底合成并量化。以同一组有效像素预览、取色和导出。缩放后边缘的像素可能因浏览器解码和插值略有差异。
- 对有效的 8 位 sRGB 做线性化，按矩阵行计算 RGB，再钳位、编码和量化回 8 位。使用 Machado、Oliveira 和 Fernandes 的强度 1.0 矩阵，三种模式的结果与站内 WCAG 对比度检查一致。 [Machado 等人的论文](https://profs.ic.uff.br/~laffernandes/content/publications/journal/2009_tvcg_15%286%29/machado_oliveira_fernandes-tvcg-15%286%29-2009-corrected.pdf)
- 相对亮度比以 (较亮亮度 + 0.05) 除以 (较暗亮度 + 0.05)。按原始数值分到小于 3、3 至小于 4.5、至少 4.5 三档，显示两位小数，临界进位标为 `<3.00:1` 或 `<4.50:1`。模拟图读数适用于两点配色对照。文字与背景合规核对使用 WCAG 对比度检查。模型近似个人感知，医学诊断需要专业检查。 [WCAG 2.2 对比度条款](https://www.w3.org/TR/WCAG22/#contrast-minimum)

## 导出与隐私

先点击「准备 PNG」，再点击出现的下载链接。模拟图为处理后的 `W × H`，并排图为 `(2W + 8) × H`。中间 8 px 为中性灰，左侧是原图，右侧是模拟图。手动色卡为 `256 × 128`，左右两半分别为 A、B。PNG 只写入处理后的像素，省略取色标记、界面文字、源文件名和源元数据。

图片、色值、坐标、设置与结果留在页面内存。首次打开需要取得站点资源，资源加载后工具可离线使用。清空或刷新重置会话，切换来源、模式、底色或导出类型时撤销旧下载地址。下载文件和用户主动复制到剪贴板的值由用户管理。

## 验证记录

| 命令或检查 | 结果 |
| --- | --- |
| `node --test scripts/tests/color-blindness.test.mjs scripts/tests/presentation-contract.test.mjs` | 通过。逐文件执行确认 9 项纯逻辑断言用例和 11 项契约用例通过。 |
| `npm run check:tool-types` | 通过。 |
| `node scripts/gen-search-index.mjs`、`node scripts/editorial/build-tool-locales.mjs` | 已生成五语索引和路由清单，新增工具覆盖五种语言。 |
| `node scripts/check-content.mjs`、`node scripts/check-seo-metadata.mjs`、`node scripts/check-icons.mjs` | 通过。简体标题 52 个字符，描述 156 个字符。 |
| Astro 编译器与独立 SSR 渲染 | 共享组件及五条薄路由通过编译。五语 SSR 响应均为 200，确认初始状态、唯一标题、canonical 和六条语言链接。 |
| `npm run build`、`node scripts/smoke-tool.mjs --slug color-blindness --category fun`、`npm run check:browser` | 待 Lead 验收。当前 Builder 沙箱拒绝本地端口监听和 Chromium 启动。五语 HTTP、实际下载、移动端、全屏及 CSP 结果待验证。 |

README 的工具入口已补齐。工具注册表现为 42／28／20，共 90 个。README 中的计数由发布流水线统一生成。

## 改动清单

| 范围 | 路径 |
| --- | --- |
| 页面 | `src/pages/{,zh-hant/,en/,ko/,ja/}tools/fun/color-blindness.astro` |
| 工作台 | `src/components/ColorBlindness.astro`、`src/styles/color-blindness.css` |
| 纯逻辑与共享文案 | `src/lib/color-blindness.ts`、`src/lib/color-blindness-i18n.ts` |
| 客户端 | `src/scripts/color-blindness.ts`、`src/scripts/color-blindness-files.ts` |
| 契约和测试 | `data/tool-presentation/color-blindness.json`、`scripts/tests/color-blindness.test.mjs`、`scripts/lib/tool-cases/color-blindness.mjs`、`tsconfig.tools.json` |
| 登记和五语内容 | `src/lib/tools.ts`、`src/lib/tool-seo/fun.ts`、`src/lib/tool-content.ts`、`src/lib/tool-details.ts`、`src/lib/i18n/{en,ko,ja}.json` |
| 搜索和语言清单 | `scripts/gen-search-index.mjs`、`public/{,zh-hant/,en/,ko/,ja/}search-index.json`、`data/i18n-tool-pages.json` |
| 文档 | `README.md`、`docs/COLOR-BLINDNESS.md` |
