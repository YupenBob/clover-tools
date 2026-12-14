# 英文译文（Codex，en）

## 输入

- 中文定稿：`data/editorial-guides/<slug>.json`（或草稿 `guide.json`）；
- 术语表：同目录 `glossary.json`（若有），没有则按下面默认口径；
- 参考既有英文稿：`data/editorial-guides/<任意已翻译 slug>.en.json`（只看结构）。

## 任务

只翻译 `content`（正文 HTML）、`title`、`description`、`seoDescription`、`faqs`，输出与中文稿同构的 JSON 到 `.editorial/drafts/<slug>/translations/en.json`。

## 硬约束

- **不增删事实**：数字、单位、版本号、URL、代码块、命令、报错原文逐字保留（代码块和行内 `<code>` 内容不翻译）。
- **不改结构**：H2 顺序与数量一致；`[[figure:...]]` 占位符原样保留；表格行列数一致。
- **术语一致**：`哈希→hash`、`盐→salt`、`时区→time zone`、`截止时间→deadline`、`成本因子→cost factor`、`校验→verify`（不是 check）。
- **语气**：技术文档口吻，短句，直答；不写营销句、不写「In this article」开场。
- `seoDescription` 150–160 字符（英文按字符计），不要超。
- 中文特有的口语插入语可以省略，不要逐字直译。

## 自查

```bash
node .editorial/tools/precheck-i18n.mjs --slug <slug> --lang en --strict
```

## 输出

最后一条消息回：译文汉字→英文词数、H2 数、保留的数字/URL/代码块数量、术语表变更（应为 0）、不确定点 ≤3 条。
