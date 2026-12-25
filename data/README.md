# 数据说明

本目录不再保存旧版经方 JSON。

运行时数据由 `lib/data/chp-entries.js` 提供，来源为：

- 《中国药典》2020 年版一部「成方制剂和单味制剂」，国家药典委员会；
- 官方在线全文：<https://ydz.chp.org.cn/>；
- 抓取脚本：`scripts/fetch-chp.mjs`；
- 解析/校准/安全分析：`scripts/gen-chp-data.py` 与 `scripts/chp/`。

每条数据至少包含：

- `functions` / `indications`：药典【功能与主治】原文（1607/1607 非空）；
- `patterns` / `specificPatterns`：证型标签（含复合证型拆出的子证型）；
- `patternIndicators`：证型画像补入的主症/兼症（心悸、头晕、脘腹冷痛、手足不温等）；
- `indicators`：方证指标（症状 id + 权重 + `src`：text/core/pattern/function）；
- `formKey`：同方不同剂型归一键，丸/片/胶囊/颗粒/口服液共用一套方证；
- `risk` / `riskReasons` / `flags`：安全分级与禁忌提示。

另有运行时辨证知识层（不随药典抓取脚本生成）：

- `lib/data/syndromes.js`：八纲维度、五脏六腑（含三焦）定位、76 个具体证型（主症/兼症、八纲归类、
  药典方证标签 `formulaPatterns`、多个候选中成药 `formulaNames`、经典方剂回退）；同一证型可以有多个
  中成药，功能与主治完全相同的由工具列表交给患者选择；
- `lib/data/classic-formulas.js`：43 首经典方剂参考库，只在具体证型没有对应中成药时使用，不参与
  1607 首药典中成药的方证排序。

改完数据后必须跑：

```bash
npm run audit   # 功能主治/证型/证型症状/指标完整性，0 错误才可提交
npm test        # 引擎与数据回归
```

抓取缓存（约 13 MB，1607 条原始 HTML）默认写入 `.research/chp-raw/`，不提交到仓库。
