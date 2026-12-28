// dsh-zhongchengyao host half
//
// 中医中成药问诊插件：把「问诊 → 辨证 → 药典证据核查 → 用药建议」做成可执行的状态机。
// 依赖全部内联，不 import @deepseek-ai/* —— 插件装进 profile 后没有那套依赖。

import { registerZhongchengyaoTools } from './tools.js'
import { PROMPT, POINTER } from './prompt.js'

/** Cordis 插件名，必须与 cordis.patch.yml 中的行名一致。 */
export const name = 'dsh-zhongchengyao'

/**
 * Cordis 4 的 `inject` 只接受「服务名数组」；写成 { required, optional } 会让 fiber
 * 永远停在 pending。必需：工具注册表、系统提示词；可选：userQuestions、skills。
 */
export const inject = ['tools', 'systemPrompt']

/** 运行时技能名：用户可用 `/zhongchengyao` 直接唤起。 */
export const SKILL_NAME = 'zhongchengyao'

/** 提示词段落名与顺序（100–199 是工具指引区）。 */
export const SECTION = { name: 'zhongchengyao:workflow', order: 120 }

/**
 * 插件配置（写在 profile 的 cordis.patch.yml 里，不随仓库发布）。
 *
 * @property {string} [overridePhrase] 额外医师口令：内置口令随插件发布（任何电脑生效），
 *   这里配的口令同样有效，两者都接受；模型在 zhongchengyao_prescribe 里带上口令才会放行，
 *   内置口令下 blocked 品种（含毒性/特殊管理成分或注射剂）也可在确认对症后强制给出。
 * @property {boolean} [allowCombine] 是否允许联合用药，默认 false（中成药不建议自行叠加）。
 */
export function apply(ctx, config = {}) {
  ctx.systemPrompt.section({
    name: SECTION.name,
    order: SECTION.order,
    text: POINTER
  })
  registerZhongchengyaoTools(ctx, config)

  const skills = typeof ctx.get === 'function' ? ctx.get('skills') : ctx.skills
  if (skills !== undefined && typeof skills.register === 'function') {
    ctx.effect(() =>
      skills.register({
        name: SKILL_NAME,
        description: '中医中成药接诊：先八纲辨证，再五脏六腑（含三焦）辨证，具体证型确定后才找对应中成药；一个证型可对应多个品种，再按症状细分，同一首方不同剂型按同一种药合并统计（不选剂型），给患者展示前 8 名候选，只有不同方剂功能主治完全相同时列表由患者选择；医师口令生效时 blocked/注射剂也可进入候选并由医师强制给出；无对应中成药时回退经典方剂。含药典证据核查（PubMed + 中文期刊 dsh-tcm-lit）、确认后给出用药建议、复诊先核对用法并按「效不更方」守方、严重不良反应转下一轮问诊、/zhongchengyao 后直接跟自然语言或 JSON 预填病历（自动解析姓名/性别/年龄/主诉/症状，无需先转 JSON）与 final_data 回传。用户提到中医、中成药、身体不适、想开药时使用。',
        whenToUse: '中医问诊、中成药选择、中成药用药咨询、症状自查',
        source: 'runtime',
        content: PROMPT,
        invocation: { modelInvocable: true, userInvocable: true }
      })
    )
  }
}

export { registerZhongchengyaoTools }
