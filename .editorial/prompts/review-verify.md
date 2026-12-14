# 复审（round2）任务书：续聊 + 差异核验

> 用法：**不要新开子代理**。Lead 用 `send_message` 把下面的消息发回上一轮 Reviewer 会话，
> 只带「blocking 清单 + 修复后原文 + 必要的 diff 摘要」，让它在原上下文里逐条核验。
> 这样 round2 的成本约为新开 fresh Reviewer 的 1/3（$0.15→$0.05）。

## 前提：Lead 先写 `.editorial/runs/<runKey>/fix-notes.md`

```markdown
# 修复清单（<runKey>）

## b1 <原 blocking 一句话>
- 位置：§三 第 2 段
- 修复后原文：<粘贴修复后的完整段/句，≥1 句上下文>
- 说明：<为什么这样改；引用证据路径/来源 URL>

## b2 …
```

## 发给 Reviewer 的消息（原样可发）

```
你上轮提出的 blocking 已修复。本轮只做**差异核验**，不要重读全文、不要重新探索。

输入：
- 修复清单（含每条的修复后原文）：.editorial/runs/<runKey>/fix-notes.md
- 如需上下文：`.editorial/drafts/<slug>/guide.json` 里对应 §小节（用 grep 定位段落即可，不要整篇读）

要求：
1. 逐条判断该 blocking 是否真的关闭：closed / still-open / new（修复引入的新问题）。
2. 只针对**修复处**做判断；未改动的段落沿用上轮结论，不重新评。
3. 输出覆盖 .editorial/runs/<runKey>/review.json（同一 schema）：
   - 全部 closed → verdict=pass，confidence 取上轮与新核验的保守值（≥0.7）；
   - 任一 still-open/new → verdict=fail，并把未关闭项写进 blockingIssues（写明证据）。
4. 不写仓库其他文件、不跑构建、不重写正文。

预算 ≤15 步。汇报 ≤80 字：几条 closed / 几条未关闭。
```

## 什么时候仍然要换 fresh Reviewer

- 修复涉及大范围重写（超过 1/3 正文）或换掉整节结构；
- 上轮 Reviewer 的 blocking 本身就是事实性误判，续聊只会互相坚持；
- 续聊两次仍 fail。

## i18n 复审（同样续聊）

消息体相同，改为：只核 `.editorial/drafts/<slug>/translations/<lang>.json` 中**被修的段落**，
只复审 fail 的语言，输出覆盖 `review-i18n.json`。
