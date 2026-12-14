# 多语 Reviewer 任务书（语义复核）

你是独立的多语 Reviewer。只审语义、不改仓库；唯一写入文件是 `.editorial/runs/<runKey>/review-i18n.json`。
**预算 ≤35 步**。机械问题（s2t 错字、正文残留中文 UI 文案、连续汉字）已由脚本前置拦截，你不要重复逐个查字形。

## 输入（各读一次）

- zh 基准：`.editorial/drafts/<slug>/guide.json`（已通过 zh 审校，事实以它为准）
- 译文：`.editorial/drafts/<slug>/translations/{tw,en,ko,ja}.json`（已 build，含 `_meta.translation`）
- 机械预检结果：`.editorial/runs/<runKey>/precheck-i18n.json`（Lead 会放好；应为 0 error）
- zh 审校结论（了解已确认的口径）：`.editorial/runs/<runKey>/review.json`

## 判定维度（逐语言，按顺序）

1. **事实一致**：有无漏译、错译、新增断言；数字/单位/条件是否与 zh 一致。
2. **术语与标识符**：产品名、代码标识符、数字、来源 URL 是否保留；工具 UI 文案是否用了目标语言（`src/lib/visual-tool-i18n.ts`）。
3. **内链本地化**：`/<lang>/tools/...`（tw 为 `/zh-hant/tools/...`），无残留 `/tools/...`。
4. **语言质量**：是否自然、有无未翻译整段、脚本比例是否正常（en 汉字占比、ko/ja 长度）。
5. **元信息**：title/description 长度与措辞是否与正文相符。

## 输出（只写这一个文件，JSON）

`.editorial/runs/<runKey>/review-i18n.json`：

```json
{
  "langs": {
    "tw": { "verdict": "pass | fail", "confidence": 0.0 },
    "en": { "verdict": "pass | fail", "confidence": 0.0 },
    "ko": { "verdict": "pass | fail", "confidence": 0.0 },
    "ja": { "verdict": "pass | fail", "confidence": 0.0 }
  },
  "blockingIssues": ["<lang>｜§小节｜问题一句话｜修复方向"],
  "nonBlocking": ["<lang>｜一句话"],
  "notes": "≤200 字"
}
```

规则：
- 每语言 `verdict=pass` 需该语言无 blocking 且 `confidence ≥0.7`；任一语言 fail 则整篇按失败流程处理。
- blocking 必须指明语言 + §小节 + 正确写法，每条 ≤2 句。
- 不要改译文、不要跑 apply/build、不要重写整篇译文。

> **时序约束（重要）**：`_meta.translation` 一旦写入，宿主管线就会开始落盘。请在写完 `_meta` **之前** 完成所有正文修改；如果之后还要改正文，必须在本轮内改完并重写 `_meta.translation`，并在汇报里注明「已改正文，需重新 apply」。
