# Cookie / Set-Cookie 解析器（cookie-parser）选题卡

## 用户与场景
登录态/跨域排错时看懂 Cookie 属性和 Set-Cookie 头；与 jwt-decoder 互补，不发请求。

## 核心功能
1. 解析 Cookie 请求头 → 名称/值表格；值中含 `=`、引号、空值正确处理。
2. 解析 Set-Cookie → 属性表（Expires/Max-Age/Domain/Path/Secure/HttpOnly/SameSite）并给出安全提示（缺少 Secure/HttpOnly/SameSite=None 无 Secure 等）。
3. 构造器：选属性生成合规 Set-Cookie 字符串（含 SameSite=None 必须 Secure 的校验）。
4. 复制/示例/清空；5 语言、键盘、360px、深浅色；纯前端离线；不伪造安全结论。

## 数据/文件/测试
`src/lib/cookie.ts`（解析/序列化/校验）；`src/scripts/cookie.ts`；组件；5 薄路由；集成；单测（多 Cookie、属性、过期、非法、构造校验）；浏览器用例；docs/COOKIE-PARSER.md。SEO：set-cookie 解析、cookie 属性、samesite 含义。
