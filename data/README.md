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
  药典方证标签 `formulaPatterns`、完整候选 `formulaNames`、经典方剂回退）；同一证型可以有多个
  中成药，功能与主治完全相同的由工具列表交给患者选择；
- `lib/data/syndrome-formulas.js`：**由 1607 首药典中成药反查生成的证型索引**。包含 76 个目录证型、
  106 个药典证型原词（`PHARMACOPOEIA_LABEL_FORMULAS`）、空证型经典方回退表（`SYNDROME_CLASSIC_FALLBACK`）。
  生成逻辑：药典原文证型词 → 目录证型（别名归并）；复合证型按 `scripts/syndrome-label-map.mjs`
  拆入子证型（如肝肾阴虚 → 肝阴虚 + 肾阴虚；气血两虚 → 气虚 + 血虚）；未归入目录的证型原词
  保留为独立药典证型行。**1607/1607 首中成药全部入索引**：其中 1473 首可归入 76 个目录证型，
  其余 134 首只落在药典证型原词行（如风湿、少阳、表虚等），不为了凑目录证型硬塞；
- 同义词行合并：药典原词（如肝阴不足）若与某个目录证型同义，原词行合并该目录证型的完整候选；
  复合证型行不向上合并；《中国药典》2020 年版一部 1607 首未收载的一贯煎颗粒、慢肝养阴胶囊
  不混入药典索引，经典方一贯煎见 `lib/data/classic-formulas.js`；
- `data/formula-syndrome-map.csv`：1607 首逐药对照（药品名、剂型、途径、风险、科别、药典证型、
  归入目录证型、功能主治原文）；
- `data/syndrome-formulas.md`：证型 → 中成药的人读版清单；
- `lib/data/classic-formulas.js`：43 首经典方剂参考库，只在具体证型没有对应中成药时使用，不参与
  1607 首药典中成药的方证排序。

改完数据后必须跑：

```bash
node scripts/gen-syndrome-index.mjs   # 重新生成证型 → 中成药索引与两份清单
npm run audit                         # 数据完整性 + 证型索引两道审计，0 错误才可提交
npm test                              # 引擎与数据回归
```

证型索引审计会检查：1607 首药典中成药是否全部入索引、76 个目录证型是否都有候选或经典方回退、
复合证型是否传递拆分、是否存在只剩局部给药候选的全身证型、单品种证型是否在人工核对清单中。

抓取缓存（约 13 MB，1607 条原始 HTML）默认写入 `.research/chp-raw/`，不提交到仓库。
