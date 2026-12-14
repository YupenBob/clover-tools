# 文风润色（Codex，polish）

## 输入

- 已通过机械预检的中文草稿：`.editorial/drafts/<slug>/guide.json` 的 `content`（HTML）。
- 文风标准：`.editorial/prompts/style-zh.md`。

## 任务

只改**句子级表达**，让文章读起来像人在写、信息更密。直接改写 `.editorial/drafts/<slug>/guide.json` 的 `content` 字段（不要新建文件）。

## 锁定项（一个字都不能动）

- `title` / `description` / `seoDescription` / `slug` / `faqs` / `sources` / `_meta` 各字段；
- 正文里的 `<a href>` 链接与链接文字、`<code>`、`<pre>` 代码块内容、`<table>` 全表；
- 所有数字、版本号、报错原文、`[[figure:...]]` 占位符、`<figure>` 结构；
- 每个 `evidence.json` claim 对应的断言不得删改（可以改写措辞，但事实、条件、范围不变）。

## 允许的改动

- 拆长句、合碎句、去掉「首先/其次/总之/值得注意的是」类填充词；
- 把空泛句换成具体动作或可见结果；
- 调整段落顺序（同一 H2 内），提高信息密度；
- 删除重复段落（不得删除整节）。

## 自查

改写后跑：

```bash
node scripts/editorial/tools/precheck-style.mjs --slug <slug> --draft-dir .editorial/drafts/<slug> --strict
node .editorial/tools/precheck-zh.mjs --slug <slug> --draft .editorial/drafts/<slug> --strict
```

两者都 exit 0 才算完成。最后汇报：改了多少句、删了几处填充词、CV 前后值、有没有删除任何数字/链接/代码（应为 0）。
