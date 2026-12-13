# 站点图标生成

工具 slug 为 `favicon-generator`。五语页面共用同一工作台、构图规则和导出协议。图片格式转换用于导出单张目标格式，图片压缩针对文件体积，二维码与条形码生成以文本为输入。站点图标生成从同一原图制作六种尺寸，提供逐尺寸预览和与文件名对应的 HTML 链接。

## 操作

1. 移动鼠标、点按右上角入口，或用 Tab 聚焦入口并按 Enter 展开。可选择或拖入一张静态图片，也可载入 64 × 48 px 的双色 PNG 示例。
2. 按需设置透明或纯色背景、0–50% 圆角、0–25% 安全边距。默认背景透明、圆角 0%、边距 10%。应用后点击生成图标，或按 Ctrl/Cmd + Enter。
3. 核对小图预览和逐尺寸放大提示。下载 PNG 后，把文件放在站点根目录，将清单粘贴到 HTML 的 `head`。部署在子路径时调整 `href`。
4. F2 打开或退出设置，F10 切换摘要全屏，Esc 关闭当前层。收起后可继续使用当前结果。清空会移除选图和结果并恢复默认设置。

## 导出协议

| 尺寸 | 文件名 | HTML `rel` |
| --- | --- | --- |
| 16 × 16 | `favicon-16x16.png` | `icon` |
| 32 × 32 | `favicon-32x32.png` | `icon` |
| 48 × 48 | `favicon-48x48.png` | `icon` |
| 180 × 180 | `apple-touch-icon.png` | `apple-touch-icon` |
| 192 × 192 | `icon-192x192.png` | `icon` |
| 512 × 512 | `icon-512x512.png` | `icon` |

清单是六行按尺寸升序排列的纯文本，使用 LF 换行。普通图标包含 `type="image/png"`，180 px 行为 `<link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png">`。192 和 512 px 文件可用于自己的 Web App Manifest。需要 ICO、ZIP 或 Manifest 文件时，可单独制作。

原图按比例完整放入安全区并居中，安全边距向上取整，绘制宽高向下取整且至少为 1 px。圆角裁切应用于整张成品，角外保持透明。16、32、48 px 按原尺寸预览，其余显示缩略图。六张输出通过 PNG 类型、签名和 IHDR 尺寸检查后才公开预览和下载。

点击下载全部会在一次操作中依次向浏览器请求六次下载。浏览器可能拦截部分下载，界面仅确认请求；缺少的文件可逐个下载。剪贴板不可用时，页面会选中完整清单以便手动复制。

## 输入与数据边界

- 位图按文件内容识别静态 PNG、JPG 和 WebP。文件至多 16 MiB，单边 1–8192 px，像素总数至多 1600 万。解码前后均检查尺寸，构图使用浏览器应用方向后的像素。动画和截断容器会被拒绝。
- SVG 限 UTF-8、256 KiB、2,000 个元素与 32 层。尺寸使用成对的无单位或 px 宽高，或在两者都省略时使用合法的 `viewBox`。支持静态几何形状、组、描边、填充和同文件内的线性或径向渐变。文字需先转为路径。SVG 经白名单重建后仅作为脱离页面的图像解码，原始文件和元数据不会作为输出。脚本、事件、CSS、外部资源和动画不在导入范围内。
- 原图、设置和结果保留在当前页面内存。换图、清空或应用不同设置会使旧批次失效；过期的解码和编码只能释放其资源。刷新会移除本页数据，剪贴板和下载目录中的副本由用户管理。工具无需上传或新增网络请求，导出保留画面中的内容。

## 验证记录

| 检查 | 本次结果 |
| --- | --- |
| `node --test scripts/tests/favicon-generator.test.mjs` | 通过。另用 `--test-isolation=none` 确认八组测试均通过。 |
| `npm run check:tool-types` | 通过。 |
| `node scripts/gen-search-index.mjs`、`node scripts/editorial/build-tool-locales.mjs --check` | 五份搜索索引有对应词条，语言清单为 91 项。 |
| `node scripts/check-content.mjs`、`node scripts/check-seo-metadata.mjs`、`node scripts/check-icons.mjs` | 通过。展示契约也通过仓库验证器。 |
| 临时目录渲染五个 Astro 路由 | 在临时配置启用 Vite 的 `preserveSymlinks` 以解析共用依赖。五份 HTML、脚本产物及 sitemap 已生成。核对了五语 `lang`、canonical、hreflang、SSR 摘要、静态帮助标记和搜索索引。 |
| `node scripts/smoke-tool.mjs --slug favicon-generator --category dev` | 预览服务绑定端口时收到 `EPERM`，浏览器用例尚未执行。直接启动 Chromium 也受到沙箱限制。 |
| `git diff --check` | 通过。 |

全站构建和浏览器回归由发布流水线执行。注册表计数为开发 43、日常 28、趣味 20，README 计数由流水线写入。

## 本次变更文件

- 页面为 `src/pages/{,zh-hant/,en/,ko/,ja/}tools/dev/favicon-generator.astro`，共享界面为 `src/components/FaviconGenerator.astro` 和 `src/styles/favicon-generator.css`。
- 核心逻辑与文案为 `src/lib/favicon-generator.ts` 和 `src/lib/favicon-generator-i18n.ts`，浏览器脚本为 `src/scripts/favicon-generator.ts` 和 `src/scripts/favicon-generator-svg.ts`。
- 注册、内容和 SEO 对应 `src/lib/tools.ts`、`src/lib/tool-content.ts`、`src/lib/tool-details.ts`、`src/lib/tool-seo/dev.ts` 与 `src/lib/i18n/{en,ko,ja}.json`。
- 集成对应 `data/tool-presentation/favicon-generator.json`、`data/i18n-tool-pages.json`、`scripts/gen-search-index.mjs`、`public/{,zh-hant/,en/,ko/,ja/}search-index.json` 与 `tsconfig.tools.json`。
- 测试与文档为 `scripts/tests/favicon-generator.test.mjs`、`scripts/lib/tool-cases/favicon-generator.mjs` 和本页。
