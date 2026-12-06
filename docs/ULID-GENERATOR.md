# ULID 批量生成

在简体、繁体、英语、日语和韩语的开发实用分类里打开 ULID 批量生成。它适用于制作数据库夹具、生成联调样本，以及从日志中的 ULID 检查内嵌时间和接收顺序。现有 UUID 生成器处理 UUID v4、UUID v7 和 NanoID。时间戳转换工具可单独转换日期与 Unix 时间。

## 操作

1. 用右上角图标展开工作区。输入数量后选择「生成 ULID」。按 F2 或点击「设置」可改用固定 Unix 毫秒。固定为 `0` 时，生成记录的 UTC 为 `1970-01-01T00:00:00.000Z`。
2. 将已有 ULID 逐行粘贴到输入框，选择「解析 ULID」。输入框内可用 Ctrl/Cmd+Enter 解析，生成区内可用同一快捷键生成。选择任意结果行，查看完整 ID、时间段、随机部分、Unix 毫秒、UTC 和带该瞬间偏移的本地时间。
3. 「填入排序示例」只填入原文。解析会报告 2 次字典序下降、1 次时间戳倒退，以及第 4 行与第 3 行重复。切换到字典序升序后，原始行号为 3、4、2、1。排序报告始终依据原始输入。
4. 复制所选 ID 或整批记录，也可下载 `ulids.txt` 与 `ulids.csv`。复制列表与下载都以展示顺序为准。若复制权限受限或下载初始化失败，可从只读文本框手动复制。
5. F10 切换全屏。Esc 先关闭设置，再收起操作或退出全屏。禁用脚本时可用右上角图标浏览静态说明。清空会移除文本、记录和错误，并恢复默认生成设置。

## 算法与数据边界

- 26 位 Crockford Base32 ULID 的前 10 位存储 48 位无符号 Unix 毫秒，后 16 位存储 80 位随机部分。时间范围为 `0–281474976710655`，首字符限 `0–7`。编码、ASCII 排序及递增规则依据 [ULID 规范](https://github.com/ulid/spec#specification)。
- 每次生成 1–100 个 ULID，默认 10 个。数量及固定时间接受十进制整数字面量和两端的 ASCII 空格、制表符。固定时间的 `0` 合法。前导零、符号、小数和指数写法报错。
- 每批采样一次设备时间或采用固定时间。WebCrypto 提供首条记录的 10 字节种子，后续记录将该 80 位数逐个加一。随机源失败或增量溢出时整批生成失败。严格升序限于单批，跨批或跨设备的实际顺序可通过解析检查。
- 解析最多读取 8192 个 UTF-16 代码单元、100 个非空行。支持 CRLF、LF 和 CR，去除行两端的 ASCII 空格与制表符。空行仍计入物理行号。成功记录统一输出大写。任一非法行会使整批解析失败，原文保留。
- UTC 采用 ISO 字符串，保留毫秒和扩展年份。设备本地时间以同一 epoch 格式化，并显示时区及当时的 UTC 偏移。遇到夏令时重复时刻可按偏移区分。设备时区不能可靠格式化时使用 UTC 回退。
- TXT 和整批复制使用 LF，末尾无换行。CSV 使用 UTF-8、无 BOM、CRLF，末行有 CRLF，表头固定为 `ulid,timestamp_ms,utc_iso,randomness`。时间使用 UTC，重复项参与导出。将 ULID 和随机部分按文本导入表格软件可保留前导零和完整位数。

## 隐私与限制

输入、设置和结果保存在当前页面内存。生成、解析、排序和 Blob 导出均在浏览器本地处理。静态资源加载后可离线使用，离线首次导航依赖浏览器缓存。用户主动执行复制或下载时才访问剪贴板或发起磁盘下载。ULID 的内嵌时间可被读出，业务事件时间以其来源为准。批内顺序不能推导出全局唯一性、跨设备顺序或保密性。

## 验证记录

| 检查 | 本次结果 |
| --- | --- |
| `node --test --test-isolation=none scripts/tests/ulid-generator.test.mjs scripts/tests/ulid-generator-presentation.test.mjs` | 12 项通过 |
| `npm run check:tool-types` | 通过 |
| `node scripts/check-seo-metadata.mjs`、`node scripts/check-icons.mjs` | 通过 |
| `node scripts/editorial/build-tool-locales.mjs --check`、`node scripts/gen-search-index.mjs` | 清单通过，五语索引已生成 |
| 进程内 Astro SSR 与 Vite 客户端转换 | 五语返回 200，核对单个 h1、自指 canonical、五语 hreflang、x-default、两槽、静态参考面板结构、分类链接、收录规则和搜索条目。客户端入口转换成功 |
| `node scripts/tool-pipeline/lib/presentation.mjs` | CLI 的子进程受沙箱限制。契约单测直接调用同一注册表、schema 和 policy 校验函数并通过 |
| `node scripts/smoke-tool.mjs --slug ulid-generator --category dev` | 沙箱拒绝回环监听，单工具浏览器用例尚未执行。Chromium 启动也被沙箱拒绝 |
| `npm run tool:counts -- --write`、`npm run build`、`npm run check:browser` | 发布流水线执行。注册表为 88 个工具，开发 42、日常 27、趣味 19 |
