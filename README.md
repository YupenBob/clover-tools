<p align="center">
  <img src="public/clover-logo.svg" width="132" alt="CloverTools Logo">
</p>

<h1 align="center">CloverTools</h1>

<p align="center">
  精选在线工具箱 · 92 个手写工具 · 即开即用 · 无需注册
</p>

<p align="center">
  <a href="https://clovertools.cn"><strong>在线访问 clovertools.cn</strong></a> ·
  <a href="https://github.com/YupenBob/clover-tools"><strong>GitHub 仓库</strong></a>
</p>

<p align="center">
  <a href="https://clovertools.cn"><img src="https://img.shields.io/website?url=https%3A%2F%2Fclovertools.cn&label=website&color=gold&style=flat-square" alt="Website"></a>
  <a href="https://github.com/YupenBob/clover-tools"><img src="https://img.shields.io/github/stars/YupenBob/clover-tools?label=stars&color=gold&style=flat-square" alt="GitHub stars"></a>
  <a href="https://github.com/YupenBob/clover-tools"><img src="https://img.shields.io/github/last-commit/YupenBob/clover-tools?label=last%20commit&color=gold&style=flat-square" alt="Last commit"></a>
  <a href="https://astro.build"><img src="https://img.shields.io/badge/Astro-5-gold?style=flat-square&logo=astro&logoColor=white" alt="Astro 5"></a>
  <a href="https://pages.cloudflare.com"><img src="https://img.shields.io/badge/Cloudflare%20Pages-deployed-gold?style=flat-square&logo=cloudflare&logoColor=white" alt="Cloudflare Pages"></a>
  <a href="https://clovertools.cn"><img src="https://img.shields.io/badge/tools-92-gold?style=flat-square" alt="92 tools"></a>
</p>

CloverTools 是一个精品在线工具箱，覆盖「开发实用 / 日常实用 / 趣味工具」三大类共 92 个逐一手写的工具页面。多数工具在浏览器本地处理；IP 查询、HTTP 测试等联网工具会发送网络请求，处理边界见对应页面与隐私说明。打开即用，无需下载、无需注册。

新增「背单词速刷」：中考、高考、四级、六级、托福、雅思六本核心词书，共 360 个精选词。翻卡速刷，空格看释义、方向键快速判断，自动回收错词并保存本机进度；界面提供暖白与深色两套克制的阅读表面。词库整理方式、交互与边界见 [背单词速刷说明](docs/VOCAB-FLASH.md)。

新增 M3U8 视频下载器：自动跳过缺失分片，可选 MP4 / TS 普通导出，支持特大视频原格式 / MP4 边下载边保存、部分保存与刷新后缓存续传。实现、测试与限制见 [下载器说明](docs/M3U8-DOWNLOADER.md)。

新增三个趣味工具：拼豆图纸生成器、人格风格测试、创意头像生成器。五语界面、图片与答案本地处理，支持图纸用量清单、偏好分享卡片与 PNG/SVG 头像下载；需求依据和处理边界见 [趣味工具说明](docs/FUN-TOOLS.md)。

「专注航班」采用真实地理 SVG 航图、可操作的登机副票撕裂、持续掠过的分层云朵、原创 SVG 舷窗与三种光线，完整经历起飞、巡航和抵达。38 座机场可自由组合，航图提供全程、跟随和机头朝上的导航视角。登机前选择有声或安静；巡航自动隐去界面，轻触或键盘唤回。支持 1–180 分钟、暂停续航与刷新恢复、飞行日志和盖章 PNG 登机牌。实现与计时边界见 [专注航班说明](docs/FOCUS-FLIGHT.md)。

项目推进顺序与衡量方式见 [战略路线图](docs/STRATEGY.md)，配置职责、内容维护和发布检查见 [质量说明](docs/QUALITY.md)。


新增「IP 风险与纯净度查询」：逐项对照两个基础来源与可选增强来源的记录，展示字段差异、真实缺失原因和最近十条快照，不计算风险分。接口、密钥配置、隐私与验证记录见 [IP-REPUTATION.md](docs/IP-REPUTATION.md)。

## 数据面板

| 指标 | 数值 |
| --- | --- |
| 工具总数 | 92（开发实用 43 · 日常实用 28 · 趣味工具 21） |
| 工具 API | 2 个 Pages Function（IP 查询、网络校时） |
| 内容生态 | 36 篇站内指南、92 份工具深度说明；137 篇独立 CSDN 文章 + 品牌文 + 发布排期 |
| 数据处理 | 多数工具本地处理；网络工具明确说明请求边界 |
| 使用门槛 | 零注册、零安装、即开即用 |

## 特性

- **即开即用**：无需注册、无需安装，打开页面直接使用
- **隐私说明**：多数工具本地处理，网络工具说明发送对象，五语隐私/条款/联系页公开可查
- **精品手写**：每个工具页逐一手写，内置输入校验、错误提示、复制 / 清空 / 示例与 Ctrl+Enter 快捷执行，拒绝模板化
- **三分类目录**：开发实用 / 日常实用 / 趣味工具，首页搜索直达
- **设计与体验**：金色主题 + 深色模式、移动端适配、全站内联 SVG 图标（Lucide + Morphicons 状态形变，禁止 emoji 字符）
- **发布检查**：Astro 5 静态构建、SEO meta + JSON-LD + sitemap 自动生成；build 自动检查内容关联、链接、SEO、收录一致性与图标，CI 补充浏览器回归
- **全球加速**：Cloudflare Pages + CDN 托管，R2 存储大文件 / 媒体，Pages Functions 提供工具 API

## 技术架构

```mermaid
flowchart LR
  U[用户浏览器] --> CF[Cloudflare 全球 CDN]
  CF --> P[Cloudflare Pages 静态站点]
  P --> T[92 个手写工具页]
  T --> F[Pages Functions 工具 API]
  F --> R2[(Cloudflare R2 媒体存储)]
```

## 界面预览

![CloverTools 首页](docs/screenshots/home.png)

## 多语言与国际化（i18n）

- 简体中文（默认，根路径）、繁體中文（`/zh-hant/`）、English（`/en/`）、한국어（`/ko/`）与日本語（`/ja/`）五语全站支持
- 首次访问按浏览器语言自动切换到对应语言版本（localStorage 记住选择，页头可随时手动切换）
- 页头语言切换器按当前路径保持页面位置（404 页切换时回到对应语言首页）
- 页面输出语言专属 canonical 与 `og:locale`；`hreflang` 只指向真实存在且允许收录的版本。工具/分类页当前沿用简体优先收录，其他语言仍可访问，审核后通过 `config/routes.mjs` 开放
- 指南当前仅简体：首次访问不会跳转到不存在的翻译，手动切换到其他语言会进入该语言首页；繁体政策页统一使用 `/zh-hant/`
- 英文文案集中在 `src/lib/i18n/en.json`：站点文案、分类、76 个已翻译工具的名称/描述/关键词与「使用说明」
- 韩语/日语文案集中在 `src/lib/i18n/ko.json`、`ja.json`（由 `scripts/gen-ko-ja-data.mjs` 基于英文数据翻译生成）
- 繁体页面由 `scripts/gen-zhhant.mjs` 基于简体页用 `chinese-s2t` 自动生成；标记 `@shared-tool-ui` 的 FPS 等共享界面维护薄路由，批量页面翻译会跳过，文案仍共用词典
- 五语言搜索索引：`public/search-index.json`（简体）、`public/zh-hant/search-index.json`（繁体）、`public/en/search-index.json`（英文）、`public/ko/search-index.json`（韩语）与 `public/ja/search-index.json`（日语）
- 英文工具页由 `scripts/i18n-translate.mjs`（DeepSeek API 批量翻译）与 `scripts/fix-big-pages.mjs`（超长页分段翻译）生成；新增工具后补充 `en.json` 英文元信息并重新构建即可

## 项目结构

```
src/
  pages/index.astro                  # 首页：三分类目录 + 搜索
  pages/en/                          # 英文版（/en/ 路由）：首页、关于、404、分类页与全部工具页
  pages/tools/{cat}/{slug}.astro     # 工具页（cat: dev | daily | fun）
  pages/tools/[category]/index.astro # 分类页（动态路由）
  pages/404.astro                    # 404 页
  layouts/                           # BaseLayout / ToolLayout
  components/                        # 页头、页脚、工具卡片
  lib/tools.ts                       # 工具清单：驱动首页、sitemap、重定向
  lib/i18n.ts                        # 多语言助手：语言推断、路径换算、文案字典
  lib/guides.ts  lib/tool-details.ts  # 指南内容、工具深度说明与关联
  lib/legal.ts                       # 五语政策/联系文案
  pages/guides/                      # 站内指南目录与文章
  pages/robots.txt.ts                 # 从站点配置生成 robots
  lib/i18n/en.json                   # 英文数据字典（站点 / 分类 / 工具元信息 / 使用说明）
  styles/global.css                  # 设计系统：金色主题 + 深色模式
functions/api/                       # Pages Functions（工具 API：ip.ts、time.ts）
public/
  _headers  _redirects               # Pages 配置
  clover-logo.svg  og-image.jpg      # 品牌资产
legacy/                              # 旧版 CloverTools 代码归档（仅参考）
scripts/                             # 质检与生成脚本（链接、SEO、emoji、图标、sitemap、CSDN、内容流水线）
scripts/editorial/                   # 定时内容流水线：选题队列、写作门禁、截图、发布与回滚
config/                              # 站点、语言路由/收录策略、内容质量阈值
.github/workflows/quality.yml        # 构建与浏览器回归
data/                                # 内容数据（articles.json / keywords.json）
csdn/                                # CSDN 发布包（137 篇文章 + 品牌文 + 排期表）
```

## 快速开始

```bash
git clone git@github.com:YupenBob/clover-tools.git
cd clover-tools
npm install

npm run dev        # 本地开发 http://localhost:4321
npm run setup:hooks # 安装仓库提交署名 hook（新 clone 后运行一次）

提交约定：每条 commit message 最后一行带 `[clovertools]`，不建立独立 GitHub 身份；由仓库 hook 自动追加。新 clone 后运行 `npm run setup:hooks` 安装 hook。Merge/Revert 消息会跳过，message 已含标签时不会重复追加。
npm run build      # 测试、构建到 dist/，并自动检查
npm run preview    # 本地预览构建产物
npm run check      # 对现有 dist 检查内容、链接、SEO 与图标
npm run check:browser # 临时预览与真实浏览器回归
```

建议 Node 24、npm >= 10.8.2。站点域名可用 `PUBLIC_SITE_URL` 覆盖；canonical、sitemap、robots 与检查同步读取配置，示例见 `.env.example`。

## 分类导览

| 分类 | 定位 | 代表工具 |
| --- | --- | --- |
| 开发实用（37） | 编码、格式化、加解密与调试，开发日常高频刚需 | JSON 格式化与校验、JSON/XML/YAML 互转、正则测试、ULID 批量生成、Base64、哈希与加解密、JWT 解码、二维码、HTTP 测试、IP 查询 |
| 日常实用（22） | 日期、理财、换算与效率小工具，生活工作两相宜 | 背单词速刷、在线万年历、公历农历互转、世界时钟、时间戳转换、年龄计算、单位换算、人民币大写、键盘测试 |
| 趣味工具（18） | 减压、娱乐与创意小玩意，给忙碌的日常加点乐趣 | 专注航班、拼豆图纸、人格风格测试、创意头像、FPS练枪、ASCII 艺术字、点击速度测试、反应力测试、舒尔特训练、目标球追踪、抽奖、摩斯密码 |

## 添加工具（精品制作规范）

[图片转 ASCII](/tools/fun/image-to-ascii/) 支持自定义字符密度、比例校正、抖动、透明背景及纯文本和 ANSI 真彩色导出。算法、限制及验证记录见 [图片转 ASCII 文档](docs/IMAGE-TO-ASCII.md)。

[ULID 批量生成](/tools/dev/ulid-generator/) 支持同毫秒递增生成、逐行解析、原序校验和 TXT／CSV 导出。算法、数据边界和验证记录见 [ULID-GENERATOR.md](docs/ULID-GENERATOR.md)。

[色觉模拟器](/tools/fun/color-blindness/) 并排展示图片在三种色觉模型下的效果，支持同位置取色、手动 HEX 比较和本地 PNG 导出。算法、像素边界和验证记录见 [色觉模拟器文档](docs/COLOR-BLINDNESS.md)。

[WCAG 对比度检查](/tools/dev/wcag-contrast/) 核对透明文字与背景的合成色、对比度和 AA／AAA 阈值，可应用前景建议并对照三种色觉模拟。算法、限制和验证记录见 [WCAG-CONTRAST.md](docs/WCAG-CONTRAST.md)。

[JSON 转 SQL](/tools/dev/json-to-sql/) 将对象或对象数组生成三种方言的 INSERT、UPDATE 和 CREATE TABLE，提供精确数字、主键校验、嵌套策略与源位置检查。处理边界及验证记录见 [JSON-TO-SQL.md](docs/JSON-TO-SQL.md)。

[标准北京时间校时](/tools/daily/time-sync/) 是多源 HTTP 校时诊断台，提供设备偏差、两段 RTT、估计误差和最近十次历史，不能修改系统时间。算法、隐私与验证记录见 [TIME-SYNC.md](docs/TIME-SYNC.md)。

专注时间支持任务关联的番茄循环、短长休息、提前结束保存、今日与本周统计，以及本地合成环境声、浏览器通知和屏幕常亮。刷新只恢复最近检查点并暂停；五语言共用本机记录，其他标签页只读。与通用倒计时和专注航班的差异、数据口径及验证记录见 [FOCUS-TIMER.md](docs/FOCUS-TIMER.md)。

FPS练枪为 CS2 与瓦洛兰特玩家提供第一人称靶场、四把步枪、六项专项训练、环形 Bot 靶场和小球点击，支持可调浏览器转向倍率、灵敏度校准与本地成绩。急停采用左右交替的横移、停稳、首发回合；预瞄要求探头首发后回到中央安全区再换边，配有步骤指引、方向标线、失败原因和回合复盘。回掩体提示显示剩余距离及当前视角下的按键方向；慢走和蹲伏保持各自速度上限，CS2 蹲行可以实际完成返回。靶场使用分区 HUD、独立步枪造型与击发/换弹动作；小球也保留步枪与枪声。CC0 实录枪声和机械音在进入训练或试听时加载，主音量、枪声、命中音可分别调节；音效失败仍可训练。五语薄路由共用界面与训练模块，Three.js 仅在启动训练时加载。画面准备完成后需点击开始才锁定鼠标；Esc 或切出页面会释放，返回后需主动恢复。配置、参数和素材来源、近似模型边界与验证记录见 [FPS-AIM-TRAINER.md](docs/FPS-AIM-TRAINER.md)。

1. 在 `src/lib/tools.ts` 的对应分类数组里登记工具元信息（slug、名称、一句话描述、icon 语义键、关键词、tier）
2. 在 `src/lib/tool-seo/<分类>.ts` 补充该工具简体中文页面的 SEO 标题（50–60 字符，含 " - CloverTools"）与 meta description（150–160 字符），`scripts/check-seo-metadata.mjs` 会校验覆盖与长度
3. 手写页面 `src/pages/tools/{cat}/{slug}.astro`，使用 `ToolLayout`
4. 页面必须包含：输入校验与错误提示、复制 / 清空 / 示例、Ctrl+Enter 快捷执行、移动端适配、SEO meta（布局已内置 JSON-LD）
5. 图标使用 `<Icon name="…" />`（语义键见 `src/lib/icons/registry.ts`），禁止 emoji 字符
6. 需要服务端能力的工具，在 `functions/api/` 增加 Pages Function，前端 `fetch('/api/...')`
7. 若保留旧版同名工具，在 `public/_redirects` 中补充旧路径 301 到新路径
8. 提交前运行 `npm run check` 全部通过

每日自动工具流水线：每天 00:00（Asia/Shanghai）由 Codex 在独立 worktree 中按上述规范完成一个中大型工具，5 语言、单测、真实浏览器回归与独立复核全部通过后直接发布 `main`。触发、门禁、失败矩阵与首次上线步骤见 [工具生产线](docs/TOOL-PIPELINE.md)。

## 部署与运维

### Cloudflare Pages

当前 `clovertools` Pages 项目为直接上传模式，绑定 `clovertools.cn`，生产分支为 `main`。推送 main 后 GitHub Actions 自动完成构建、站点/FPS 浏览器和 HLS 媒体回归，再通过仓库 Cloudflare Secrets 上传生产版本并验收正式域名。也可在有凭据的环境使用 `wrangler pages deploy dist --project-name clovertools --branch main --commit-hash <已推送提交>` 手动发布；凭据不能提交到仓库。流程及验收记录见 [发布说明](docs/RELEASE.md)。

### Cloudflare R2（媒体存储）

```bash
wrangler r2 bucket create clovertools-media
wrangler r2 object put clovertools-media/<key> --file <path>
```

在 Pages 项目设置中绑定同名 R2 桶（变量名 `CLOVER_MEDIA`），Functions 通过 `context.env.CLOVER_MEDIA` 访问。

### Web Analytics（可选）

创建 Cloudflare Web Analytics 后，将站点级发布 token 写入环境变量 `PUBLIC_CF_BEACON_TOKEN`，构建后自动注入 beacon 脚本。

### 搜索收录与监控

1. **Google Search Console / Bing Webmaster**：DNS TXT 验证 `clovertools.cn`，提交 `https://clovertools.cn/sitemap-index.xml`
2. **主动推送**：GitHub Actions 在部署通过后、每天北京时间 09:00 自动读取线上 sitemap，向 Bing / IndexNow 提交 URL，并在配置 Google 服务账号后提交 Search Console sitemap。支持手动运行，结果保存在 Action Summary 和 artifact；IndexNow key 已随仓库生成。Google 设置与提交边界见 [搜索提交工作流](docs/SEARCH-SUBMISSION.md)。
3. **百度站长平台**：文件验证后把 `baidu_verify_*.html` 放入 `public/` 并重新部署（参考 `public/baidu-verify.example.html`）
4. **数据闭环**：以 GSC「曝光 → 点击」排序工具页，Top 20 无收录页逐批排查，每周关注覆盖率与抓取统计

## 内容生态（CSDN）

CSDN 发布包独立维护；运行 `npm run csdn:build` 生成到 `csdn/`（137 篇文章 + 品牌文 + 发布排期表，详见 `csdn/README.md`）。站内另维护 36 篇场景指南，与工具相互链接并展示参考来源；其中 20 篇配有实拍截图与流程图。
自动内容流水线的选题、质量门禁与发布流程见 [编辑与验证流程](https://clovertools.cn/editorial/) 与
[自动化内容流水线](docs/EDITORIAL-AUTOMATION.md)。

## 约定

- 默认简体中文，另有繁体、英文、韩文与日文版本，无注册引导
- 旧版 Vercel 相关代码已整体归档在 `legacy/`，仅作参考

AdSense 与 SEO 整改、广告启用条件及爬虫验证见 [整改记录](docs/ADSENSE-SEO-REMEDIATION.md)。
