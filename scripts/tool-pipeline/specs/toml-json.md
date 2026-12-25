# TOML / JSON 互转（toml-json）选题卡

## 用户与场景
改 Cargo.toml / pyproject.toml 或把配置转给前端时，需要一个不联网、能定位错误的双向转换器。

## 核心功能
1. TOML → JSON：表、数组表、内联表、布尔/整数/浮点/日期时间/多行字符串、注释忽略。
2. JSON → TOML：基础类型、嵌套对象、对象数组；不支持的结构给明确提示。
3. 双向输出可复制/下载；非法输入显示行号与原因并禁用输出。
4. 5 语言、键盘、360px、深浅色；纯前端离线；示例。

## 数据/文件/测试
`src/lib/toml.ts`（解析/序列化/错误定位）；`src/scripts/toml-json.ts`；组件；5 薄路由；集成；单测（各类型/数组表/非法输入/往返）；浏览器用例；docs/TOML-JSON.md。SEO：toml 转 json、toml 解析、json 转 toml。
