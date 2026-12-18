# 图片转 ASCII

工具地址为 `/tools/fun/image-to-ascii/`，另有繁体、英文、韩文和日文页面。右上角入口展开本地图片选择、拖放、几何示例、参数及导出操作。F2 打开或关闭设置，F10 进入全屏，Escape 返回原视图，Ctrl/Cmd + Enter 重新转换。

与 [ASCII 艺术字](/tools/fun/ascii-art/) 的 FIGlet、中文像素字和图片模式相比，本工具集中处理单张静态图片，提供连续列数、字符宽高比、自定义 ASCII 密度序列、有序抖动、透明区域合成和精确的纯文本及 ANSI 导出。

## 参数与算法

| 参数 | 范围 | 默认 |
| --- | --- | --- |
| 期望列数 | 8–200，整数 | 80 |
| 字符宽高比 | 0.30–0.80，步长 0.05 | 0.50 |
| 字符集 | 经典、密集、自定义 | 经典 |
| 亮度 | -100%–100%，步长 5% | 0% |
| 对比度 | 0%–200%，步长 5% | 100% |
| 反色、抖动、ANSI 彩色 | 开关 | 关 |
| 透明背景 | 白、黑 | 白 |

字符从密集到稀疏排列。经典序列含 10 个字符，密集序列含 41 个字符，均以空格结束。自定义序列接受 2–95 个互不重复的可打印 ASCII 字符，首尾空格原样保留。

图片方向由浏览器解码校正，原图宽高为 W、H。设列数 C、字符宽高比 A，行数为 `max(1, round(C * H / W * A))`。超过 160 行时按比例缩减列数并向下取整，至少一列；行数固定为 160。每个结果最多 32,000 个字符单元。

图片在内存 Canvas 中等比降采样，然后再绘制为实际列数及行数的两倍。每个字符单元使用四个 RGBA 像素，与选定背景进行 Alpha 合成后取 RGB 平均值。亮度采用 `0.299R + 0.587G + 0.114B`，调整为 `(L - 127.5) * contrast / 100 + 127.5 + brightness * 255 / 100` 后限制在 0–255。反色将亮度替换为 255 减去亮度。无抖动时对字符集索引四舍五入，有序抖动时按行列循环使用固定 Bayer 矩阵：

| 0 | 8 | 2 | 10 |
|---:|---:|---:|---:|
| 12 | 4 | 14 | 6 |
| 3 | 11 | 1 | 9 |
| 15 | 7 | 13 | 5 |

抖动将 `(T + 0.5) / 16` 加到归一化索引后向下取整并钳位。ANSI 使用上述合成 RGB 的整数色值，相邻同色字符合并输出，使用 ESC[38;2;R;G;Bm，每行以 ESC[0m 重置。亮度、反色、对比度和抖动仅改变字符密度。

纯文本和 ANSI 文件分别命名为 `image-to-ascii.txt` 与 `image-to-ascii-ansi.txt`。两者均为 UTF-8 无 BOM、LF 换行，保留每个字符位置，末尾无需额外换行。

## 边界与隐私

- 单张静态 JPEG、PNG、WebP；真实容器检测拒绝动画、损坏文件及其他格式。文件最大 16 MiB，原始单边最大 8192 px、总像素最大 1600 万。
- 中间 Canvas 单边最大 2048 px、总像素最大 200 万，采样网格最大 400 × 320 px。仅采样尺寸变化时重新读取像素。
- 图片与转换版本独立，过期解码、预览不会提交。清空、替换及卸载释放旧图片和下载 URL。数值或字符集不合法时移除当前结果并禁用导出。
- 所有图像处理、示例与导出均在当前浏览器内完成，无工具网络请求、服务端接口、密钥或持久化。明确操作复制或下载时才导出内容。
- 浏览器拒绝剪贴板时提供只读文本供手动复制；拒绝全屏时使用页内全视口。Canvas 不可用时提供降级状态和详细提示。禁用 JavaScript 时通过静态 CSS 参考面板查看说明。
- 字符画仅是视觉近似；浏览器缩放插值、终端字体、行高、背景及 ANSI 真彩色支持能力会影响显示。

## 验证记录

Builder 实际运行了以下命令。

- `npm run check:tool-types`，通过。
- `node --test scripts/tests/image-to-ascii*.test.mjs`，通过，包含 11 项算法测试和 5 项契约及集成测试。
- `node scripts/check-seo-metadata.mjs` 与 `node scripts/check-content.mjs`，通过，注册表共 92 个工具。
- `node scripts/editorial/build-tool-locales.mjs` 与 `node scripts/gen-search-index.mjs`，生成五语页面清单及搜索索引。
- `node --check scripts/lib/tool-cases/image-to-ascii.mjs`、`node scripts/check-icons.mjs`，通过。
- `npm run test`，四项类型检查通过；58 个测试文件中 54 个通过，4 个既有测试文件因本环境拒绝 spawnSync 或端口监听（EPERM）失败，分别为 daily-tools、functions-http、git-hooks、tool-pipeline。
- `node scripts/check-emoji.mjs` 需要 dist，当前未构建。
- `node scripts/tool-pipeline/update-tool-counts.mjs --check` 检测到 README 的旧计数 91；按 Builder 限制，由流水线确定性更新到 92。

浏览器回归位于 `scripts/lib/tool-cases/image-to-ascii.mjs`。工作区首次启动 Astro 开发服务器时，现有 node_modules 缓存目录为只读；将 Vite 缓存指向临时目录后，环境拒绝监听本地端口（EPERM）。因此当前未验证真实浏览器中的五语路由、实际剪贴板和下载、CSP、触摸布局及离线行为。Lead 按流水线执行生产构建、`node scripts/smoke-tool.mjs --category fun --slug image-to-ascii`、`npm run check:browser` 和 `npm run check`，并通过确定性计数脚本更新 README。
