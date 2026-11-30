# HTTP 状态码参考

[HTTP 状态码参考](/tools/dev/http-status/) 用于查阅协议定义、定位日志中的错误以及复制响应示例和状态码链接。[HTTP 接口测试](/tools/dev/http-tester/) 可构造请求并观察实际响应和耗时。参考工作区有五语入口和同语言的实测工具链接。

## 数据范围

- 首版固定 63 个状态码，覆盖 100–103、200–208、226、300–308、400–418、421–426、428、429、431、451、500–508 和 510–511。
- 102、305 和 510 是历史条目。306、402 和 418 是保留或未使用的条目，其中 402 保留供未来使用，418 接受 `teapot` 别名。306 和 418 的 IANA 名称为 `(Unused)`，主视图摘要按展示格式写作 `Unused`。临时登记项、厂商自定义码及未分配编号在本版显示为未收录。
- 方法目录覆盖 GET、HEAD、POST、PUT、PATCH、DELETE、OPTIONS、CONNECT 和 TRACE。字段目录固定 25 项。字段的查找忽略大小写，展示和复制保持约定拼写。

采用首版检查时 IANA 公开注册表的快照。状态码表标示更新于 2025-09-15，方法表更新于 2026-06-17，字段表更新于 2026-11-02。数据随站点发布更新。技术名称、URL 和示例值由共享协议记录提供，四份手写自然语言词典提供查找词和说明。繁体中文转换自然语言并替换台湾术语。 [IANA 状态码](https://www.iana.org/assignments/http-status-codes) [IANA 方法](https://www.iana.org/assignments/http-methods) [IANA 字段](https://www.iana.org/assignments/http-fields)

核心语义取自 RFC 9110，缓存细则取自 RFC 9111。扩展状态引用 RFC 2518、3229、4918、5842、6585、7725、8297、8470、2295 和 2774。PATCH 与 Accept-Patch 采用 RFC 5789，Link 采用 RFC 8288。每条记录链接到其具体规范。 [RFC 9110](https://www.rfc-editor.org/rfc/rfc9110.html) [RFC 9111](https://www.rfc-editor.org/rfc/rfc9111.html) [RFC 4918 §21.4](https://www.rfc-editor.org/rfc/rfc4918.html#section-21.4)

## 缓存、重试与示例

- 启发式缓存涉及 RFC 9110 的名单与 RFC 7725 的 451。方法、显式指令及共享缓存对鉴权请求的限制仍适用。304 的元数据用于更新已有应答。428、429、431 和 511 禁止存储。 [RFC 9110 §15.1](https://www.rfc-editor.org/rfc/rfc9110.html#section-15.1) [RFC 9111 §3](https://www.rfc-editor.org/rfc/rfc9111.html#section-3) [RFC 6585](https://www.rfc-editor.org/rfc/rfc6585.html) [RFC 7725 §3](https://www.rfc-editor.org/rfc/rfc7725.html#section-3)
- 429 代表限流，503 代表服务暂时不可用。若有适用的 Retry-After，读取秒数或 HTTP 日期，并确认请求可安全重复。非幂等请求要先核对应用约定或确认原请求的执行结果。425 的重试应在 TLS early data 之外发送。 [RFC 9110 §9.2.2](https://www.rfc-editor.org/rfc/rfc9110.html#section-9.2.2) [RFC 9110 §10.2.3](https://www.rfc-editor.org/rfc/rfc9110.html#section-10.2.3) [RFC 8470 §5.2](https://www.rfc-editor.org/rfc/rfc8470.html#section-5.2)
- HTTP/1.1 教学片段为本站编写，使用虚构路径和 `example.com`。页面与剪贴板使用 LF。103、204 和 304 无正文，206 示范五个字节的单范围响应，208 出现在 207 的 DAV:propstat 中，226 的头部片段省略二进制增量。Date 和 Retry-After 的日期固定为 GMT 文本。条目含义和协议要求由规范定义，场景、常见原因和排查建议用于辅助定位。 [RFC 8297 §2](https://www.rfc-editor.org/rfc/rfc8297.html#section-2) [RFC 5842 §7.1](https://www.rfc-editor.org/rfc/rfc5842.html#section-7.1) [RFC 3229 §10.4.1](https://www.rfc-editor.org/rfc/rfc3229.html#section-10.4.1)

## 操作与隐私

展开图标或 Ctrl/Cmd+K 打开查询。Enter 或 Ctrl/Cmd+Enter 确认首项，F2 切换设置，F10 切换安静全屏，Esc 返回。当前目录的搜索词、类别和选择保留在页面内存。复制响应和条目链接由用户触发，剪贴板不可用时可从选中的文本框手动复制。浏览器拒绝全屏时使用页内全视口。禁用脚本时可通过原生锚点查看六个状态码和方法、字段速查。

查询操作在当前浏览器完成，无 API、应用日志或持久存储。确认状态码后地址片段仅包含它的三位编号，复制链接会去掉查询参数。初次导航和静态资源由站点供应，加载后可离线切换目录、查找及阅读示例。首次离线导航取决于浏览器是否已有缓存。来源与相关工具链接由用户主动导航。

## 验证命令

```sh
node scripts/tool-pipeline/update-tool-counts.mjs --write
node scripts/gen-search-index.mjs
node scripts/editorial/build-tool-locales.mjs
node --test scripts/tests/http-status.test.mjs
npm run check:tool-types
npm run build
node scripts/smoke-tool.mjs --slug http-status --category dev
npm run check:browser
git diff --check
```

Builder 已验证计数、五语搜索索引、路由清单、展示契约、SEO 元数据、图标和工具类型检查。10 项纯逻辑测试通过，本环境需用 `NODE_DISABLE_COMPILE_CACHE=1` 运行默认 Node 测试隔离，或用 `--test-isolation=none`。五语 Astro 容器渲染返回 200，核对了 SSR 摘要、静态入口、单一 `h1`、canonical、五语 `hreflang` 和简体 `x-default`。

单工具 smoke 试跑时沙箱以 `listen EPERM` 阻止了本地预览，浏览器状态、截图和 CSP 仍待验证。生产构建和全站浏览器回归由 Lead 执行。
