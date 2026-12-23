# Changelog

## 0.6.0

本轮参考 `dsh-zhongzhong` 在 `dsh-zhongchengyao` 上线后的调整，只迁移与中成药接诊相关、可复用的部分：

- feat(followup): **复诊先核对是否按方服用**。`zhongchengyao_followup` 新增 `fu_usage` 问题与
  `adherence` / `usage` 参数；未按说明或说不清时先纠正用法、暂不换药（`status=usage`），不把
  不良反应或疗效不佳直接归因于品种不对证。复诊里已采集的副作用表现会映射成症状并入病历。
- feat(revisit): **严重不良反应停药后开启下一轮问诊**。严重不良反应分支返回 `reconsult=true`、
  `next_stage="revisit"`；`zhongchengyao_consult` 新增 `stage="revisit"`，沿用旧病历，只补问
  原有症状是否加重（`rv_worse`）、有无新不适（`rv_new`）、哪些指标有变化（`rv_signs`）；
  只有「有变化」的指标才重新采集，舌象/脉象按新值替换而不是新旧叠加。复诊问题记入
  `askedQuestions`，再次进入不重复。
- feat(prefill): 支持 `/zhongchengyao` 后附 JSON 预填病历。新增 `seedAskedQuestions` 与
  `pendingQuestionsFor`，按病历已填字段、`asked` 选项、`askedQuestions` 题目跳过已采集内容；
  整张卡没有可问项时直接跳过。该能力也保留 `repeat:true` 的显式重问。
- feat(final_data): 所有带 `case` 入参的工具返回附 `final_data`（完整归一化病历，含 bagang /
  organs / syndromes / syndrome / askedQuestions / worsened 等内部状态），并在模型可见输出末尾
  追加「最终数据（输入格式）」JSON 代码块，供外部采集系统回传与下一轮复现。
- feat(age): 年龄改为**直接填写周岁**（`parseAge` 支持 `43`、`43岁`、`四十三`、`十八周岁`，
  超出 1–120 不采纳），旧年龄段答案仍兼容用于旧会话/红旗判断。
- fix(discuss): 与首选分差 <4% 的并列首选不再被误判为「应换药」，避免双候选里的另一首被患者
  质疑时错误改判。
- test: 新增年龄、复诊用法、严重不良反应转下一轮、JSON 预填补问、final_data、并列首选质疑等
  回归测试；全量 91 项通过。

未迁移的项目：`dsh-zhongzhong` 的方后加减/原书方论全文/方族 boost/张锡纯方剂量体系等，
这些依赖其专用方剂数据，不适用于中成药药典方。

## 0.5.0

- feat(flow): **问诊顺序改为「八纲 → 五脏六腑（含三焦）→ 具体证型」**。`zhongchengyao_consult` 的阶段变为
  `intake → bagang → zangfu → zangfu2 → signs → special`；八纲未完成时，`zangfu` 返回 `need_stage`；
  脏腑定位未完成时，`zangfu2` 返回 `need_stage`。脏腑选项覆盖心、肝、脾、肺、肾、胆、胃、小肠、
  大肠、膀胱、三焦，并支持「全身 / 说不清」走全身证型。
- feat(syndrome): 新增 `lib/data/syndromes.js`（76 个具体证型）与 `lib/engine/syndrome.js`：
  每个证型带八纲归类、脏腑归属、主症/兼症、药典方证标签（`formulaPatterns`）与经典方剂回退。
  `zhongchengyao_differentiate` 先定证型、再检索中成药；证型未定时只返回证型问题，不找药。
- feat(match): `rankFormulas` 在病历已有 `syndrome` 时只保留药典方证标签对应的品种；
  `formulaMatchesSyndrome` 做证型—方证标签匹配；`zhongchengyao_evidence` 在证型对应时把
  「具体证型与药典方证标签相符」作为支持依据。
- feat(classic): **无对应中成药时回退经典方剂**。新增 `zhongchengyao_classic` 和
  `lib/data/classic-formulas.js`（43 首经典方，现代常用成人量）；`differentiate` 无品种时返回
  `status:"classic"`，经典方工具做红旗/妊娠/基础病/合并用药核对、患者确认后生成汤剂处方参考。
  经典方在妊娠期一律拦截，且明确标注「非中成药、非药典制剂」，不得冒充药典依据。
- feat(safety): `zhongchengyao_prescribe` 在病历已有具体证型时拒绝不对证的品种；对应证型无中成药时
  返回经典方回退。病案导出支持经典方剂。复诊仍按中成药「效不更方」处理；经典方不套用中成药减量规则。
- docs/ui: 提示词、技能描述、README、客户端卡片加入八纲/脏腑阶段与经典方剂回退；
  客户端新增 `zhongchengyao_classic` 卡片。测试覆盖八纲—脏腑—证型—中成药/经典方全链路。

## 0.4.0

- fix(data): **1607 首中成药的功能主治、证型、证型症状全部入库**。旧数据有 343 首
  `patterns=[]`、6 首【功能与主治】被抽成空，证型相关的症状（心悸、头晕、面色萎黄、
  脘腹冷痛、手足不温等）没有进入指标，导致「人参养荣丸与理中丸反复问同一套问题仍分不开」。
  现在审计门槛为：每首必须有非空 `functions`/`indications`/`patterns`/`specificPatterns`/
  `patternIndicators`，且至少 2 条方证指标、至少 1 条来自功能主治原文、至少 1 条来自证型画像。
- feat(data): 新增 `scripts/chp/patterns.py` 证型知识层：95 个证型画像（主症/兼症）、
  证型别名归一、复合证型拆解、功能词兜底；冷门证型用全库共现统计补画像，保证
  「每个证型都有对应症状」。新增 `patternIndicators` 字段，明确哪些症状来自证型画像。
- feat(data): 同一首方不同剂型（丸/片/胶囊/颗粒/口服液…）合并为同一 `formKey`，
  共用一套方证；排序时同方剂型只保留一个代表，避免「六味地黄胶囊比六味地黄丸更像六味地黄」。
- fix(engine): 主症层不再「按数组顺序取前 3 个」——多个症状同权重时理中丸会取到
  「胸满」而丢掉「脘腹冷痛」。改为取最高权重档全部主症一起算。
- fix(engine): 原文指标与证型画像指标分开评分（`coverage` vs `profileRatio`）；
  新增症状 IDF 辨识度加权；新增数据完整度小额权重；核心品种仍不额外加分。
- fix(engine): 鉴别问题改为「对比度」算法，只问能区分首选/次选的症状；近义症状
  （流清涕≈鼻塞流涕）不重复问；问尽仍分不开时按双候选处理，不再循环同一批问题。
- feat(tool): `diffRounds` 记入病历，跨多次调用累计追问轮次；追问卡片会写明
  「为了区分 A 和 B」。`zhongchengyao_consult` 新增 `completedStages`：已完成的问诊阶段
  再次调用会跳过（传 `repeat: true` 才重问），避免反复问同一套问诊。
- feat(audit): 新增 `npm run audit`（`scripts/audit-data.mjs`），把数据完整性变成可执行门槛；
  新增 `test/data-completeness.test.mjs` 回归测试（含人参养荣丸/理中丸双向拉开分数、
  只问区分点、问尽不循环）。全量 64 项测试通过。


## 0.3.0

- feat: **医师口令内置**：口令随插件发布（`lib/tools.js` 的 `BUILTIN_OVERRIDE_PHRASE`），任何电脑生效；部署方另配的 `overridePhrase` 同样有效，两者都接受。
- feat: **blocked 品种可强制给出**：内置口令下，`risk=blocked`（注射剂、含毒性/特殊管理成分）不再一律拒绝——确认「对症」后可强制给出建议，建议单与用药警示标注「医师强制开出高风险品种」，保留患者确认、风险告知与不良反应监测提示；无口令时仍拦截。
- docs: 提示词补充 blocked 品种的强制流程；README 安全分级表更新；口令不写进 README/病案。
- test: 新增 blocked 品种强制开出的端到端测试；全量 55 项通过。

## 0.2.0

- feat: **复诊守方（效不更方）**：新增 `zhongchengyao_followup`。吃了 1–2 天有效、又有点不适时先问清「已吃几天 / 疗效 / 不适轻重与表现」，再判定：
  - 有效 + 不适无/轻微 → **守方**：品种与用法用量都不变，按药典用法服完疗程（默认 3 天）；
  - 有效 + 不适中等（能忍）→ **减量 / 改服法**（饭后、分次、减半量），品种不换、不叠加其他中成药；
  - 1–2 天无变化 → **守方观察**到疗程满（药力未及），疗程满仍无效才换药；
  - 疗程满无效 → **换药**，并先评估现状（妊娠、肝肾功能、出血、基础病与正在用的西药）会不会让新品种造成更重的不良反应；
  - 不适严重 / 可疑过敏 / 症状加重 / 危险信号 → **停药就医**，不用换药掩盖。
- feat: `lib/engine/followup.js` 新增中成药复诊引擎（`decideFollowup` / `assessState` / `reducePlan`）；缺信息时弹选项卡片，无提问界面降级为 `manual` 清单。
- docs: 提示词增加「复诊先守方，再谈换药」一节与硬性禁令（不得因患者想换药而换药）；README 补复诊处理表；客户端卡片新增「复诊 · 守方」。
- test: 新增 `test/followup.test.mjs`（13 项）；全量 54 项通过。

## 0.1.0

- **从 dsh-jingfang 迁移骨架**：保留「问诊 → 辨证 → 证据核查 → 确认 → 出方」状态机、
  错误降级、`jsonSafe` 出口防护、四阶段卡片与病案导出；数据层、处方层、提示词、客户端
  全部改为中成药。
- **数据层换成《中国药典》2020 年版一部**：抓取「成方制剂和单味制剂」1607 条，抽取
  药典页码、处方（投料量）、功能与主治、用法与用量、注意、规格、贮藏、剂型/途径。
- **92 首核心中成药人工校准**：感冒、咳嗽、脾胃、心脑、神志、妇科、骨伤、泌尿、五官、
  儿科等常见证型，含适应证指标、证型标签、相反见症与禁忌。
- **安全分级**：167 首注射剂/含毒性药材/含西药成分品种标为 `blocked`，不进入自动推荐；
  麻黄、甘草、附子、活血药、含糖、含乙醇、妊娠/儿童/肝肾功能等逐条提示。
- **新增 6 段问诊**：`symptoms3`（疼痛/五官/皮肤/妇科/小便）与 `special`（基础病/正在
  用药/过敏史/加重因素），为中西药联用与特殊人群核对服务。
- **证据层改版**：药典原文为硬门槛，PubMed 与 dsh-tcm-lit 中文期刊为旁证；不再引用
  《伤寒论》《金匮要略》，不再折算「1 两 = 3 克」。
- **处方笺改为用药建议**：药典用法用量原文、处方投料量（明确非单次用量）、规格、注意、
  相互作用、疗程与免责声明；默认不联合用药。
- **双候选**：首选/次选分差 <4% 且均 >70% 时分别给出两首用药建议，患者二选一，不得同服。
- **测试**：引擎 17 项、端到端 5 项、客户端 6 项、文献 9 项、JSON 无损 4 项，共 41 项全部通过。
- **自动推荐范围**：除 167 首 blocked 外，其余 1440 首全部生成/补齐至少 2 条方证指标并参与统一排序；核心 92 首不再额外加分，扩展品种不再降权。
- **数据再生成脚本**：`scripts/fetch-chp.mjs` + `scripts/gen-chp-data.py`，可从药典官网
  重新抓取并生成 `lib/data/chp-entries.js`。
