# 历史短剧台词与史料核对台

短剧编辑从本地字幕中整理任职、到访和器物使用的线索。戏剧情景保留原字幕并标为演绎。历史说明引用可定位的史料，争议和未核对片段保留在编辑台账。

## 安装与验收

项目使用 Node.js 22 和锁定的 TypeScript 开发依赖。编译后的工具可离线运行。已准备依赖时执行：

```sh
npm test
npm run acceptance
npm start -- --help
```

`npm run acceptance` 用完全虚构的年号、人物和史料运行实际命令，检查文献引文、两个核对岗位和暂扣判定。输入样例由 `tests/fixture.ts` 定义，完整文件往返见 `tests/acceptance.ts`。

## 编辑流程

```sh
npm start -- import work.json --out desk.json
npm start -- dispatch desk.json research-plan.json --out research-sheet.json
npm start -- receive desk.json research-sheet.json research-answer.json --out first-reviewed.json
npm start -- dispatch first-reviewed.json advisor-plan.json --out advisor-sheet.json
npm start -- receive first-reviewed.json advisor-sheet.json advisor-answer.json --out fully-reviewed.json
npm start -- publish fully-reviewed.json publication-plan.json --out history-notes.json
```

作品含场景、字幕、人物实体、纪年、文献和文献引证。场景内字幕以毫秒定位，时间不能重叠。正文坐标为 JavaScript UTF-16 半开区间，引文必须逐字匹配。`tests/fixture.ts` 中的格式可作为输入范本。

核对计划以 `kind` 指定 `researcher` 或 `advisor`，另填唯一 `ticket`。回单填相同的 `ticket` 和核对单的 `fingerprint`，填写 `reviewer` 和 `answers`。每条回答含 `assertion`、`disposition` 和 `note`。两级审阅由不同人员作出，复核单仅列初核已通过的关系。

发布计划示例为 `{"release":"first","mode":"companion","scene":"annotation"}`。单独发布戏剧字幕可使用 `mode: "drama"`。输出路径若已有不同内容，命令会退出并保留原文件。可去掉 `--out` 在终端查看 JSON。退出码 2 表示输入或状态校验未通过。

## 发布记录更正

已发出的说明链接无法收回，编辑可为发布记录录入更正，读者拿旧日期和字幕位置回查时，能看到当时读到的一句、后来的处理和目前版本。

```sh
npm start -- register desk.json null.json record.json --out register.json   # 首次登记用 null 占位
npm start -- correct desk.json register.json null.json fix.json --out corrections.json
npm start -- correct desk.json register.json corrections.json next.json --out corrections-2.json
npm start -- notice register.json corrections-2.json lookup.json     # 读者回查
npm start -- trace register.json corrections-2.json lookup.json      # 编辑追踪
```

更正内容示例：`{"id":"c1","day":"2026-03-04","kind":"suspend","target":{"release":"r2","scene":"annotation","cue":"visit"},"effective":"2026-03-03","state":"approved","reviewer":"editor-lin","note":"引证来源待核"}`。

- `kind` 支持三种：`suspend` 整条暂扣；`recite` 沿用正文改引证（`claims` 逐条给出新文献位置）；`rewrite` 用新字幕替换部分说法（`cues` 可拆成两条、可迁到新场景，`continues` 写明新旧事实的接续范围）。
- `effective` 必须是登记册中已登记的发布日期，且不早于目标版本发布日期；跨两个先后版本时由此指明从哪个发布日期开始有效。
- 录入时以台账指纹、发布内容摘要和登记字幕哈希逐级核对，快照确为当年发布内容；新引证必须逐字落在已登记文献原文内。
- 替换更正按人物、动作、年份和陈述性质检查新旧事实是否真的接续：明示否定、仍有争议的转述和无法唯一确认的对应分开列入复核（`trace` 可见），一条旧事实对应多条新事实按无法唯一确认处理。
- 漏写 `continues` 的替换更正显示"待编辑补齐"，回查路径不会擅自跳到无关段落。
- 同一字幕坐标在同一发布日期已有另一条更正时，新更正不套用，冲突登记进台账；内容完全相同的更正可幂等重放。
- 读者页（`notice`）只含已批准内容：曾公开的原句和引用出处、已批准的新说明和它的文献位置；内部质疑草稿（`state:"draft"`）与复核明细不公开。一处字幕被撤下不影响同篇其他字幕的展示。
- 回查条件示例：`{"day":"2026-03-01","scene":"annotation","cue":"visit"}`，按该日期实际生效的版本处理；早于首个版本的查询报错。

`npm run acceptance` 的更正场景用四个发布日期演示：两个旧链接指向同篇说明、临时撤下、改引证后重新发布、一条字幕迁到新场景、待编辑补齐和冲突登记。

## 编辑回查

| 命令 | 用途 |
| --- | --- |
| queue、scene、brief | 查当前核对事项、原句和同年出处 |
| library、docket、timeline、concordance | 定位文献片段并查明被哪些字幕引用 |
| compare、align、source-delta、impact | 对读字幕和史料版本，定位可能受影响的关系 |
| reader、subtitles、broadcast、cast-diff | 生成观众说明、字幕及比对播出版时间 |
| register、release-history | 登记历史说明发布摘要并按版本对照 |
| correct、notice、trace | 录入发布记录更正，按旧日期回查读者页，编辑追踪接续与冲突 |
| measure、gate、regression | 按已检查的人工标注范围核对提取效果 |
| reconcile | 合并两份已核对的同一台账并报告回单冲突 |

词语识别适用于本项目已登记的关系、纪年和别名。面对缺少证据或暂时无法解析的关系，编辑可查看疑点和原文，再决定如何补充材料。
