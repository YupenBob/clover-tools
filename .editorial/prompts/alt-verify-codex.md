# 截图 alt/caption 复核（Codex，看图）

## 输入

- 草稿目录 `.editorial/drafts/<slug>/`：`captures.json`（图集登记：file/width/height/alt/caption/sha256）与 `images/*.jpg`。
- 用例脚本 `scripts/editorial/cases/<slug>.mjs` 里的 `ALT_*` / `CAPTION_*` 常量（当前正文实际使用值）。

## 任务

逐张看图，核对 alt/caption 是否**只描述可见像素**，返回严格 JSON（不要前言后语）：

```json
{
  "images": [
    {
      "file": "<slug>-<name>.jpg",
      "sha256": "<原值，原样回填>",
      "alt": "改写后的 alt（只描述可见像素：区域、第一行文字、下方数字、单位、按钮）",
      "caption": "改写后的图注（与 alt 一致，不写推论、不解释数字含义）",
      "mismatches": ["alt 写了「进度条 62%」，图里看不到百分比"]
    }
  ],
  "notes": ["不确定点，最多 3 条"]
}
```

## 规则

- **只写图里有的**：区域位置、可见文字、数字、单位、按钮状态、颜色（绿/红/灰）。
- 不写推论（「说明配置成功」）、不写看不见的东西（「后台已写入」）、不引用页面里没有的数字。
- 图里有截断、错字、遮挡，写进 `mismatches`，并给出改写后的稳妥描述（只描述能确认的部分）。
- `sha256` 必须原样回填输入里的值（Lead 用它确认建议对应的是哪张图）。
- 若某张图无法判断，把 `alt`/`caption` 原样返回、`mismatches` 写原因，不要编。

## 输出

- 一个 JSON 文件写到 `.editorial/runs/<runKey>/alt-suggestions.json`（由 Lead 保存）；
- 最后一条消息只回 `done`。
