// 辨证知识层：八纲 → 五脏六腑（含三焦）→ 具体证型 → 对应中成药 / 经典方剂
//
// 设计要点：
//   · 先定八纲（阴阳/表里/寒热/虚实），再把病位落到心、肝、脾、肺、肾、
//     胆、胃、小肠、大肠、膀胱、三焦；
//   · 每个具体证型给出「主症（key）+ 兼症（support）」、药典方证标签
//     （formulaPatterns）与多个候选中成药（formulaNames）。一个证型可对应多个
//     中成药，具体用哪个再按症状细分；功能主治完全相同的列表交给患者选择；
//     一个候选都没有时，才由 zhongchengyao_classic 走经典方剂；
//   · 证型症状全部使用现有 symptom id，便于与药典方证指标统一打分。

import { labelOf } from './symptoms.js'
import { SYNDROME_FORMULAS, SYNDROME_CLASSIC_FALLBACK } from './syndrome-formulas.js'

export const BAGANG_DIMENSIONS = [
  {
    id: 'yinYang',
    label: '阴阳',
    question: '先辨阴阳：整体更接近哪一类？',
    options: [
      { id: 'yin', label: '偏阴虚（手足心热、盗汗、口干、舌红少苔）' },
      { id: 'yang', label: '偏阳虚（畏寒肢冷、精神不振、小便清长）' },
      { id: 'both', label: '阴阳两虚（既怕冷又怕热、腰膝酸软）' },
      { id: 'neutral', label: '不明显 / 不确定' }
    ]
  },
  {
    id: 'exteriorInterior',
    label: '表里',
    question: '再辨表里：病位偏表还是偏里？',
    options: [
      { id: 'exterior', label: '表证（起病急，恶寒发热、头痛、鼻塞、脉浮）' },
      { id: 'interior', label: '里证（病在脏腑，以里症为主）' },
      { id: 'half', label: '半表半里（寒热往来、口苦、胸胁不舒）' },
      { id: 'both', label: '表里同病（既有表证又有里证）' },
      { id: 'neutral', label: '不清楚 / 不确定' }
    ]
  },
  {
    id: 'coldHeat',
    label: '寒热',
    question: '再辨寒热：整体偏寒还是偏热？',
    options: [
      { id: 'cold', label: '寒证（怕冷喜暖、冷痛、痰白清稀、便溏、舌淡）' },
      { id: 'heat', label: '热证（发热口渴、咽痛、痰黄、尿黄、舌红）' },
      { id: 'mixed', label: '寒热错杂（上热下寒、外寒里热等）' },
      { id: 'neutral', label: '不明显 / 不确定' }
    ]
  },
  {
    id: 'deficiencyExcess',
    label: '虚实',
    question: '再辨虚实：整体偏虚还是偏实？',
    options: [
      { id: 'deficiency', label: '虚证（乏力、气短、自汗、食欲差、舌淡脉弱）' },
      { id: 'excess', label: '实证（胀满疼痛、痰多、便秘、瘀血、舌苔厚）' },
      { id: 'mixed', label: '虚实夹杂（既有乏力又有胀满/痰瘀等）' },
      { id: 'neutral', label: '不明显 / 不确定' }
    ]
  }
]

/** 五脏 + 六腑（含三焦）；general 用于全身性辨证。 */
export const ORGANS = [
  { id: 'heart', name: '心', cues: '心悸、失眠、胸闷、口舌生疮' },
  { id: 'liver', name: '肝', cues: '胁肋胀痛、情志不舒、头晕目涩、月经不调' },
  { id: 'spleen', name: '脾', cues: '食欲差、腹胀、便溏、乏力、水肿' },
  { id: 'lung', name: '肺', cues: '咳嗽、痰多、气喘、鼻塞、咽痛' },
  { id: 'kidney', name: '肾', cues: '腰膝酸软、耳鸣、夜尿多、遗精、水肿' },
  { id: 'gallbladder', name: '胆', cues: '口苦、胁痛、惊悸、黄疸' },
  { id: 'stomach', name: '胃', cues: '胃脘胀痛、恶心、反酸、食欲异常' },
  { id: 'small_intestine', name: '小肠', cues: '腹痛、小便短赤、口舌生疮' },
  { id: 'large_intestine', name: '大肠', cues: '便秘、腹泻、腹痛、便下黏液' },
  { id: 'bladder', name: '膀胱', cues: '尿频、尿急、尿痛、小便不利' },
  { id: 'sanjiao', name: '三焦', cues: '水肿、小便不利、胸闷腹胀、水液代谢失常' },
  { id: 'general', name: '全身 / 说不清', cues: '说不清具体脏腑，按全身证候辨证' }
]

const ORGAN_IDS = new Set(ORGANS.map((o) => o.id))

/**
 * 具体证型目录。
 * bagang 取值：yy=yin|yang|both|neutral；ei=exterior|interior|half|both|neutral；
 * ch=cold|heat|mixed|neutral；de=deficiency|excess|mixed|neutral。
 * formulaPatterns 是药典方证里可直接对应的标签；formulaNames 是同一证型的多个中成药候选
 * （可含不同剂型/品种）；两者都为空才走 classic 经典方剂回退。
 */
export const SYNDROMES = [
  // ── 心 ────────────────────────────────────────────────
  {
    id: 'xin_qi_xu', name: '心气虚', organs: ['heart'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['palpitation', 'short_breath', 'fatigue'], support: ['spontaneous_sweat', 'chest_oppression'],
    formulaPatterns: ['心气不足'], primary: true, classic: '桂枝甘草汤'
  },
  {
    id: 'xin_yang_xu', name: '心阳虚', organs: ['heart'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['palpitation', 'chill_body', 'cold_limbs', 'chest_oppression'], support: ['short_breath', 'fatigue', 'edema'],
    formulaPatterns: [], formulaNames: ["心荣口服液", "参桂胶囊", "益心丸"], primary: true, classic: '桂枝甘草汤'
  },
  {
    id: 'xin_xue_xu', name: '心血虚', organs: ['heart'], bagang: { yy: 'yin', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['palpitation', 'insomnia', 'dreamy_sleep', 'pale_complexion'], support: ['dizziness', 'forgetfulness'],
    formulaPatterns: [], formulaNames: ["四物合剂", "四物颗粒"], primary: true, classic: '四物汤'
  },
  {
    id: 'xin_yin_xu', name: '心阴虚', organs: ['heart'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['palpitation', 'insomnia', 'night_sweat', 'dry_mouth'], support: ['hot_palms', 'forgetfulness'],
    formulaPatterns: ['心阴亏虚'], primary: true, classic: '酸枣仁汤'
  },
  {
    id: 'xin_huo', name: '心火亢盛', organs: ['heart'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['mouth_ulcer', 'irritability', 'insomnia'], support: ['palpitation', 'dark_urine', 'thirst'],
    formulaPatterns: ['心火'], primary: true, classic: '导赤散'
  },
  {
    id: 'xin_xue_yu', name: '心血瘀阻', organs: ['heart'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['chest_pain', 'chest_oppression', 'palpitation', 'stabbing_pain'], support: ['numbness', 'dark_urine'],
    formulaPatterns: [], formulaNames: ["血府逐瘀口服液", "血府逐瘀丸", "血府逐瘀胶囊"], primary: true, classic: '血府逐瘀汤'
  },
  {
    id: 'tan_meng_xin_shen', name: '痰蒙心神', organs: ['heart'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['delirium', 'phlegm_much', 'stroke'], support: ['dizziness', 'chest_oppression', 'spasm'],
    formulaPatterns: ['痰迷心窍'], primary: true, classic: '温胆汤'
  },
  {
    id: 'xin_shen_bu_jiao', name: '心肾不交', organs: ['heart', 'kidney'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['insomnia', 'palpitation', 'back_ache'], support: ['night_sweat', 'dry_mouth', 'forgetfulness'],
    formulaPatterns: ['心肾不交'], composite: true, classic: '黄连阿胶汤'
  },
  {
    id: 'xin_pi_liang_xu', name: '心脾两虚', organs: ['heart', 'spleen'], bagang: { yy: 'yin', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['palpitation', 'insomnia', 'poor_appetite', 'fatigue'], support: ['forgetfulness', 'dizziness', 'pale_complexion', 'loose_stool'],
    formulaPatterns: ['心脾两虚'], composite: true, classic: '归脾汤'
  },
  {
    id: 'xin_shen_yang_xu', name: '心肾阳虚', organs: ['heart', 'kidney'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['palpitation', 'cold_limbs', 'edema', 'clear_urine'], support: ['short_breath', 'fatigue', 'back_ache'],
    formulaPatterns: [], formulaNames: ["参附强心丸", "济生肾气丸", "桂附地黄丸", "桂附地黄胶囊", "桂附地黄口服液"], composite: true, classic: '真武汤'
  },

  // ── 肝 ────────────────────────────────────────────────
  {
    id: 'gan_qi_yu_jie', name: '肝气郁结', organs: ['liver'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['hypochondriac', 'irritability', 'depression'], support: ['breast_distention', 'belching', 'distending_pain'],
    formulaPatterns: ['肝郁'], primary: true, classic: '四逆散'
  },
  {
    id: 'gan_huo', name: '肝火上炎', organs: ['liver'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['eye_red', 'bitter_mouth', 'headache'], support: ['irritability', 'dizziness', 'tinnitus'],
    formulaPatterns: ['肝火'], primary: true, classic: '龙胆泻肝汤'
  },
  {
    id: 'gan_xue_xu', name: '肝血虚', organs: ['liver'], bagang: { yy: 'yin', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['dizziness', 'blurred_vision', 'eye_dry', 'pale_complexion'], support: ['insomnia', 'numbness', 'menstruation_light'],
    formulaPatterns: [], formulaNames: ["四物合剂", "四物颗粒"], primary: true, classic: '四物汤'
  },
  {
    id: 'gan_yin_xu', name: '肝阴虚', organs: ['liver'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['dizziness', 'eye_dry', 'hypochondriac', 'night_sweat'], support: ['blurred_vision', 'dry_mouth', 'hot_palms'],
    formulaPatterns: ['肝阴不足'], primary: true, classic: '一贯煎'
  },
  {
    id: 'gan_yang_shang_kang', name: '肝阳上亢', organs: ['liver'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'mixed' },
    key: ['dizziness', 'headache', 'irritability'], support: ['face_red', 'tinnitus', 'insomnia'],
    formulaPatterns: ['肝阳上亢'], primary: true, classic: '镇肝熄风汤'
  },
  {
    id: 'gan_feng', name: '肝风内动', organs: ['liver'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['spasm', 'dizziness', 'headache'], support: ['numbness', 'tinnitus', 'irritability'],
    formulaPatterns: ['肝风'], primary: true, classic: '镇肝熄风汤'
  },
  {
    id: 'han_zhi_gan_mai', name: '寒滞肝脉', organs: ['liver'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'excess' },
    key: ['lower_abdomen', 'cold_pain', 'cold_limbs', 'menstrual_dark'], support: ['menstrual_clots', 'back_ache'],
    formulaPatterns: [], formulaNames: ["少腹逐瘀丸", "艾附暖宫丸", "茴香橘核丸"], primary: true, classic: '当归四逆汤'
  },
  {
    id: 'gan_dan_shi_re', name: '肝胆湿热', organs: ['liver', 'gallbladder'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['hypochondriac', 'bitter_mouth', 'jaundice'], support: ['dark_urine', 'nausea', 'poor_appetite'],
    formulaPatterns: ['肝胆湿热'], primary: true, classic: '龙胆泻肝汤'
  },
  {
    id: 'gan_yu_pi_xu', name: '肝郁脾虚', organs: ['liver', 'spleen'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'mixed' },
    key: ['hypochondriac', 'poor_appetite', 'fatigue'], support: ['loose_stool', 'irritability', 'dizziness'],
    formulaPatterns: ['肝郁脾虚'], composite: true, classic: '逍遥散'
  },
  {
    id: 'gan_shen_yin_xu', name: '肝肾阴虚', organs: ['liver', 'kidney'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['dizziness', 'tinnitus', 'eye_dry'], support: ['blurred_vision', 'back_ache', 'night_sweat'],
    formulaPatterns: ['肝肾阴虚'], composite: true, classic: '六味地黄丸'
  },

  // ── 脾 ────────────────────────────────────────────────
  {
    id: 'pi_qi_xu', name: '脾气虚', organs: ['spleen'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['poor_appetite', 'loose_stool', 'fatigue'], support: ['abdominal_fullness', 'dizziness', 'edema'],
    formulaPatterns: ['脾虚'], primary: true, classic: '六君子汤'
  },
  {
    id: 'pi_yang_xu', name: '脾阳虚', organs: ['spleen'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['poor_appetite', 'loose_stool', 'cold_limbs', 'abdominal_fullness'], support: ['fatigue', 'edema', 'cold_pain'],
    formulaPatterns: ['脾胃虚寒'], primary: true, classic: '理中丸（汤）'
  },
  {
    id: 'pi_xu_qi_xian', name: '脾虚气陷', organs: ['spleen'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['prolapse', 'fatigue', 'short_breath'], support: ['abdominal_fullness', 'poor_appetite', 'dizziness'],
    formulaPatterns: ['中气下陷'], primary: true, classic: '补中益气汤'
  },
  {
    id: 'pi_bu_tong_xue', name: '脾不统血', organs: ['spleen'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['bleeding', 'fatigue', 'short_breath'], support: ['pale_complexion', 'dizziness', 'poor_appetite'],
    formulaPatterns: [], formulaNames: ["归脾丸", "归脾丸（浓缩丸）", "归脾合剂", "归脾颗粒"], primary: true, classic: '黄土汤'
  },
  {
    id: 'han_shi_kun_pi', name: '寒湿困脾', organs: ['spleen'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'excess' },
    key: ['poor_appetite', 'abdominal_fullness', 'heavy_body', 'loose_stool'], support: ['nausea', 'edema', 'dizziness'],
    formulaPatterns: ['寒湿'], primary: true, classic: '平胃散'
  },
  {
    id: 'shi_re_yun_pi', name: '湿热蕴脾', organs: ['spleen'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['heavy_body', 'poor_appetite', 'dark_urine', 'loose_stool'], support: ['bitter_mouth', 'jaundice', 'nausea'],
    formulaPatterns: ['湿热'], primary: true, classic: '茵陈蒿汤'
  },
  {
    id: 'pi_shen_yang_xu', name: '脾肾阳虚', organs: ['spleen', 'kidney'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['cold_limbs', 'loose_stool', 'back_ache', 'edema'], support: ['fatigue', 'poor_appetite', 'frequent_urine'],
    formulaPatterns: [], formulaNames: ["四神丸", "四神片", "理中丸"], composite: true, classic: '理中丸（汤）'
  },
  {
    id: 'pi_wei_xu_han', name: '脾胃虚寒', organs: ['spleen', 'stomach'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['epigastric_pain', 'cold_pain', 'vomiting'], support: ['diarrhea', 'cold_limbs', 'poor_appetite'],
    formulaPatterns: ['脾胃虚寒'], composite: true, classic: '理中丸（汤）'
  },

  // ── 肺 ────────────────────────────────────────────────
  {
    id: 'fei_qi_xu', name: '肺气虚', organs: ['lung'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['cough', 'short_breath', 'spontaneous_sweat'], support: ['fatigue', 'nasal', 'aversion_wind'],
    formulaPatterns: ['肺气虚'], primary: true, classic: '玉屏风散'
  },
  {
    id: 'fei_yin_xu', name: '肺阴虚', organs: ['lung'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['cough_dry', 'dry_mouth', 'sore_throat'], support: ['night_sweat', 'hoarseness', 'thirst'],
    formulaPatterns: [], formulaNames: ["二冬膏", "养阴清肺丸", "养阴清肺口服液", "养阴清肺膏", "百合固金丸", "百合固金口服液", "百合固金片", "百合固金颗粒"], primary: true, classic: '麦门冬汤'
  },
  {
    id: 'feng_han_fan_fei', name: '风寒犯肺', organs: ['lung'], bagang: { yy: 'neutral', ei: 'exterior', ch: 'cold', de: 'excess' },
    key: ['cough', 'white_sputum', 'nasal_clear', 'aversion_cold'], support: ['fever', 'no_sweat', 'headache'],
    formulaPatterns: ['风寒'], primary: true, classic: '麻黄汤'
  },
  {
    id: 'feng_re_fan_fei', name: '风热犯肺', organs: ['lung'], bagang: { yy: 'neutral', ei: 'exterior', ch: 'heat', de: 'excess' },
    key: ['fever', 'sore_throat', 'nasal_yellow', 'yellow_sputum'], support: ['cough', 'dry_mouth', 'thirst'],
    formulaPatterns: ['风热'], primary: true, classic: '麻黄杏仁甘草石膏汤'
  },
  {
    id: 'zao_xie_fan_fei', name: '燥邪犯肺', organs: ['lung'], bagang: { yy: 'yin', ei: 'exterior', ch: 'heat', de: 'excess' },
    key: ['cough_dry', 'dry_mouth', 'sore_throat'], support: ['skin_dry', 'thirst', 'nasal'],
    formulaPatterns: ['燥邪', '肺燥'], primary: true, classic: '麦门冬汤'
  },
  {
    id: 'tan_shi_zu_fei', name: '痰湿阻肺', organs: ['lung'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['cough', 'phlegm_much', 'white_sputum'], support: ['chest_oppression', 'heavy_body', 'dizziness'],
    formulaPatterns: ['痰湿'], primary: true, classic: '温胆汤'
  },
  {
    id: 'tan_re_yong_fei', name: '痰热壅肺', organs: ['lung'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['cough', 'yellow_sputum', 'phlegm_much'], support: ['chest_oppression', 'fever', 'wheezing'],
    formulaPatterns: ['痰热', '痰热壅肺'], primary: true, classic: '小陷胸汤'
  },
  {
    id: 'shui_han_she_fei', name: '水寒射肺', organs: ['lung'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'excess' },
    key: ['cough', 'white_sputum', 'wheezing', 'chill_body'], support: ['edema', 'no_sweat', 'short_breath'],
    formulaPatterns: [], formulaNames: ["小青龙合剂", "小青龙颗粒"], primary: true, classic: '小青龙汤'
  },
  {
    id: 'fei_shen_liang_xu', name: '肺肾两虚', organs: ['lung', 'kidney'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['wheezing', 'short_breath', 'back_ache'], support: ['cold_limbs', 'fatigue', 'cough'],
    formulaPatterns: ['肺肾两虚'], composite: true, classic: '六味地黄丸'
  },

  // ── 肾 ────────────────────────────────────────────────
  {
    id: 'shen_yang_xu', name: '肾阳虚', organs: ['kidney'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['cold_limbs', 'back_ache', 'clear_urine'], support: ['impotence', 'edema', 'frequent_urine', 'fatigue'],
    formulaPatterns: ['肾阳不足', '肾阳虚'], primary: true, classic: '肾气丸'
  },
  {
    id: 'shen_yin_xu', name: '肾阴虚', organs: ['kidney'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['back_ache', 'night_sweat', 'hot_palms', 'tinnitus'], support: ['dry_mouth', 'dizziness', 'waist_sore'],
    formulaPatterns: ['肾阴亏损'], primary: true, classic: '六味地黄丸'
  },
  {
    id: 'shen_jing_bu_zu', name: '肾精不足', organs: ['kidney'], bagang: { yy: 'yin', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['back_ache', 'knee_sore', 'tinnitus', 'forgetfulness', 'hair_loss'], support: ['dizziness', 'waist_sore', 'weight_loss'],
    formulaPatterns: [], formulaNames: ["补肾益精丸", "五子衍宗丸", "五子衍宗片"], primary: true, classic: '左归饮'
  },
  {
    id: 'shen_qi_bu_gu', name: '肾气不固', organs: ['kidney'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['frequent_urine', 'enuresis', 'spermatorrhea', 'premature_ejaculation'], support: ['back_ache', 'fatigue', 'clear_urine'],
    formulaPatterns: [], formulaNames: ["缩泉丸", "缩泉胶囊", "锁阳固精丸"], primary: true, classic: '桂枝加龙骨牡蛎汤'
  },
  {
    id: 'shen_bu_na_qi', name: '肾不纳气', organs: ['kidney', 'lung'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['wheezing', 'short_breath', 'back_ache'], support: ['cold_limbs', 'fatigue', 'orthopnea'],
    formulaPatterns: ['肾不纳气'], primary: true, classic: '肾气丸'
  },
  {
    id: 'shen_xu_shui_fan', name: '肾虚水泛', organs: ['kidney'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'mixed' },
    key: ['edema', 'difficult_urine', 'heavy_body', 'cold_limbs'], support: ['palpitation', 'dizziness', 'loose_stool'],
    formulaPatterns: [], formulaNames: ["济生肾气丸", "桂附地黄丸", "桂附地黄胶囊", "桂附地黄口服液"], primary: true, classic: '真武汤'
  },
  {
    id: 'pang_guang_shi_re', name: '膀胱湿热', organs: ['bladder'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['urinary_pain', 'urinary_urgency', 'dark_urine'], support: ['fever', 'frequent_urine', 'difficult_urine'],
    formulaPatterns: ['膀胱湿热'], primary: true, classic: '猪苓汤'
  },
  {
    id: 'pang_guang_xu_han', name: '膀胱虚寒', organs: ['bladder'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['frequent_urine', 'clear_urine', 'enuresis'], support: ['back_ache', 'cold_limbs', 'urinary_urgency'],
    formulaPatterns: [], formulaNames: ["缩泉丸", "缩泉胶囊", "桂附地黄丸", "桂附地黄胶囊", "桂附地黄口服液"], primary: true, classic: '肾气丸'
  },

  // ── 胆 / 胃 ────────────────────────────────────────────
  {
    id: 'dan_yu_tan_rao', name: '胆郁痰扰', organs: ['gallbladder'], bagang: { yy: 'neutral', ei: 'interior', ch: 'mixed', de: 'mixed' },
    key: ['chest_oppression', 'anxiety', 'nausea', 'bitter_mouth'], support: ['insomnia', 'dizziness', 'palpitation'],
    formulaPatterns: [], primary: true, classic: '温胆汤'
  },
  {
    id: 'wei_qi_xu', name: '胃气虚', organs: ['stomach'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['poor_appetite', 'epigastric_distention', 'fatigue'], support: ['belching', 'loose_stool', 'nausea'],
    formulaPatterns: [], formulaNames: ["六君子丸", "四君子丸", "四君子颗粒", "香砂六君丸"], primary: true, classic: '六君子汤'
  },
  {
    id: 'wei_yang_xu', name: '胃阳虚', organs: ['stomach'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['epigastric_pain', 'cold_pain', 'vomiting'], support: ['poor_appetite', 'saliva', 'cold_limbs'],
    formulaPatterns: ['胃寒', '脾胃虚寒'], primary: true, classic: '理中丸（汤）'
  },
  {
    id: 'wei_yin_xu', name: '胃阴虚', organs: ['stomach'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['epigastric_pain', 'dry_mouth', 'poor_appetite'], support: ['thirst', 'constipation', 'dull_pain'],
    formulaPatterns: ['胃阴不足'], primary: true, classic: '麦门冬汤'
  },
  {
    id: 'wei_huo', name: '胃火炽盛', organs: ['stomach'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['epigastric_pain', 'burning_pain', 'acid_reflux', 'bad_breath'], support: ['dry_mouth', 'thirst', 'constipation'],
    formulaPatterns: ['胃热'], primary: true, classic: '泻心汤'
  },
  {
    id: 'han_zhi_wei_wan', name: '寒滞胃脘', organs: ['stomach'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'excess' },
    key: ['epigastric_pain', 'cold_pain', 'vomiting'], support: ['poor_appetite', 'saliva', 'cold_limbs'],
    formulaPatterns: ['胃寒'], primary: true, classic: '理中丸（汤）'
  },
  {
    id: 'shi_zhi_wei_wan', name: '食滞胃脘', organs: ['stomach'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['food_stagnation', 'belching', 'abdominal_fullness'], support: ['acid_reflux', 'nausea', 'poor_appetite'],
    formulaPatterns: ['食积'], primary: true, classic: '保和丸'
  },
  {
    id: 'gan_wei_bu_he', name: '肝胃不和', organs: ['liver', 'stomach'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'mixed' },
    key: ['epigastric_pain', 'distending_pain', 'hypochondriac'], support: ['belching', 'acid_reflux', 'irritability'],
    formulaPatterns: ['肝胃不和'], composite: true, classic: '四逆散'
  },

  // ── 小肠 / 大肠 / 三焦 ────────────────────────────────
  {
    id: 'xiao_chang_shi_re', name: '小肠实热', organs: ['small_intestine'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['mouth_ulcer', 'dark_urine', 'urinary_pain', 'irritability'], support: ['insomnia', 'thirst', 'urinary_urgency'],
    formulaPatterns: [], formulaNames: ["导赤丸"], primary: true, classic: '导赤散'
  },
  {
    id: 'da_chang_shi_re', name: '大肠湿热', organs: ['large_intestine'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['diarrhea', 'mucus_stool', 'abdominal_pain', 'dark_urine'], support: ['fever', 'thirst', 'urinary_urgency'],
    formulaPatterns: [], formulaNames: ["葛根芩连丸", "葛根芩连片", "香连丸", "香连片"], primary: true, classic: '葛根黄芩黄连汤'
  },
  {
    id: 'da_chang_xu_han', name: '大肠虚寒', organs: ['large_intestine'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['diarrhea', 'loose_stool', 'cold_pain', 'cold_limbs'], support: ['abdominal_pain', 'poor_appetite', 'fatigue'],
    formulaPatterns: [], formulaNames: ["理中丸", "附子理中丸", "附子理中片", "四神丸", "四神片"], primary: true, classic: '理中丸（汤）'
  },
  {
    id: 'chang_zao', name: '肠燥津伤', organs: ['large_intestine'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['constipation', 'hard_stool', 'dry_mouth'], support: ['thirst', 'hemorrhoid', 'abdominal_pain'],
    formulaPatterns: ['肠燥'], primary: true, classic: '麻子仁丸'
  },
  {
    id: 'san_jiao_qi_hua', name: '三焦气化不利', organs: ['sanjiao'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'mixed' },
    key: ['edema', 'difficult_urine', 'heavy_body'], support: ['abdominal_fullness', 'dizziness', 'nausea'],
    formulaPatterns: [], formulaNames: ["五苓胶囊", "五苓散", "济生肾气丸"], primary: true, classic: '五苓散'
  },
  {
    id: 'san_jiao_shi_re', name: '三焦湿热', organs: ['sanjiao'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['heavy_body', 'poor_appetite', 'dark_urine', 'chest_oppression'], support: ['nausea', 'fever', 'loose_stool'],
    formulaPatterns: [], formulaNames: ["甘露消毒丸"], primary: true, classic: '三仁汤'
  },
  {
    id: 'san_jiao_shui_ting', name: '三焦水停', organs: ['sanjiao'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['edema', 'difficult_urine', 'heavy_body'], support: ['abdominal_fullness', 'dizziness', 'nausea'],
    formulaPatterns: ['水湿内停'], primary: true, classic: '五苓散'
  },

  // ── 全身/复合证型（说不清脏腑时使用）────────────────────
  {
    id: 'qi_xu', name: '气虚', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['fatigue', 'short_breath', 'spontaneous_sweat'], support: ['poor_appetite', 'dizziness', 'loose_stool'],
    formulaPatterns: ['气虚'], general: true, classic: '六君子汤'
  },
  {
    id: 'xue_xu', name: '血虚', organs: ['general'], bagang: { yy: 'yin', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['dizziness', 'palpitation', 'pale_complexion'], support: ['insomnia', 'forgetfulness', 'numbness'],
    formulaPatterns: ['血虚'], general: true, classic: '四物汤'
  },
  {
    id: 'yin_xu', name: '阴虚', organs: ['general'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['night_sweat', 'hot_palms', 'dry_mouth'], support: ['tidal_fever', 'thirst', 'insomnia'],
    formulaPatterns: ['阴虚'], general: true, classic: '六味地黄丸'
  },
  {
    id: 'yang_xu', name: '阳虚', organs: ['general'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'deficiency' },
    key: ['cold_limbs', 'chill_body', 'clear_urine'], support: ['fatigue', 'edema', 'diarrhea'],
    formulaPatterns: ['阳虚'], general: true, classic: '肾气丸'
  },
  {
    id: 'qi_zhi', name: '气滞', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['distending_pain', 'chest_oppression', 'hypochondriac'], support: ['belching', 'irritability', 'abdominal_fullness'],
    formulaPatterns: ['气滞'], general: true, classic: '四逆散'
  },
  {
    id: 'xue_yu', name: '血瘀', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['stabbing_pain', 'mass_abdomen', 'menstrual_clots'], support: ['numbness', 'chest_pain', 'lower_abdomen'],
    formulaPatterns: ['血瘀'], general: true, classic: '血府逐瘀汤'
  },
  {
    id: 'tan_shi', name: '痰湿', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['cough', 'phlegm_much', 'white_sputum'], support: ['chest_oppression', 'heavy_body', 'dizziness'],
    formulaPatterns: ['痰湿'], general: true, classic: '温胆汤'
  },
  {
    id: 'shi_re', name: '湿热', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['dark_urine', 'urinary_pain', 'leukorrhea_yellow', 'eczema'], support: ['bitter_mouth', 'heavy_body', 'fever'],
    formulaPatterns: ['湿热'], general: true, classic: '茵陈蒿汤'
  },
  {
    id: 're_du', name: '热毒', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['fever', 'sore_throat', 'sores'], support: ['eye_red', 'mouth_ulcer', 'thirst'],
    formulaPatterns: ['热毒'], general: true, classic: '黄连解毒汤'
  },
  {
    id: 'shi_ji', name: '食积', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['food_stagnation', 'belching', 'abdominal_fullness'], support: ['poor_appetite', 'acid_reflux', 'nausea'],
    formulaPatterns: ['食积'], general: true, classic: '保和丸'
  },
  {
    id: 'qi_xue_liang_xu', name: '气血两虚', organs: ['heart', 'spleen'], bagang: { yy: 'yin', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['fatigue', 'dizziness', 'palpitation', 'pale_complexion'], support: ['insomnia', 'poor_appetite', 'loose_stool'],
    formulaPatterns: ['气血两虚'], general: true, composite: true, classic: '十全大补汤'
  },
  {
    id: 'qi_yin_liang_xu', name: '气阴两虚', organs: ['lung', 'spleen'], bagang: { yy: 'yin', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['fatigue', 'dry_mouth', 'spontaneous_sweat'], support: ['palpitation', 'short_breath', 'night_sweat'],
    formulaPatterns: ['气阴两虚'], general: true, composite: true, classic: '生脉散'
  },
  {
    id: 'yin_yang_liang_xu', name: '阴阳两虚', organs: ['heart', 'kidney'], bagang: { yy: 'both', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['cold_limbs', 'night_sweat', 'fatigue'], support: ['dizziness', 'palpitation', 'back_ache'],
    formulaPatterns: ['阴阳两虚'], general: true, composite: true, classic: '肾气丸'
  },
  {
    id: 'yin_xu_huo_wang', name: '阴虚火旺', organs: ['heart', 'kidney'], bagang: { yy: 'yin', ei: 'interior', ch: 'heat', de: 'deficiency' },
    key: ['hot_palms', 'dry_mouth', 'mouth_ulcer', 'night_sweat'], support: ['insomnia', 'sore_throat', 'tidal_fever'],
    formulaPatterns: ['阴虚火旺'], general: true, composite: true, classic: '知柏地黄丸'
  },
  {
    id: 'qi_xu_xue_yu', name: '气虚血瘀', organs: ['heart'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'mixed' },
    key: ['fatigue', 'stabbing_pain', 'numbness'], support: ['chest_pain', 'short_breath', 'palpitation'],
    formulaPatterns: ['气虚血瘀'], general: true, composite: true, classic: '黄芪桂枝五物汤'
  },
  {
    id: 'tan_yu_zu_luo', name: '痰瘀阻络', organs: ['heart'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'mixed' },
    key: ['numbness', 'stabbing_pain', 'dizziness'], support: ['phlegm_much', 'spasm', 'chest_pain'],
    formulaPatterns: ['痰瘀阻络'], general: true, composite: true, classic: '温胆汤'
  }
,
  // ── 药典证型补全（2026-12）──────────────────────────────
  // 这些证型在药典原文/原词里大量出现，但此前没有目录行，导致归入目录证型为空。
  {
    id: 'fei_re', name: '肺热', organs: ['lung'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['cough', 'yellow_sputum', 'sore_throat'], support: ['fever', 'thirst', 'chest_oppression'],
    formulaPatterns: ['肺热'], primary: true, classic: '麻黄杏仁甘草石膏汤'
  },
  {
    id: 'feng_xie_fan_fei', name: '风邪犯肺', organs: ['lung'], bagang: { yy: 'neutral', ei: 'exterior', ch: 'neutral', de: 'excess' },
    key: ['cough', 'throat_itch', 'cough_dry', 'nasal'], support: ['sore_throat', 'chest_oppression', 'aversion_wind'],
    formulaPatterns: ['风邪犯肺'], primary: true, classic: '止嗽散'
  },
  {
    id: 'xin_shen_bu_ning', name: '心神不宁', organs: ['heart'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'mixed' },
    key: ['palpitation', 'insomnia', 'dreamy_sleep'], support: ['anxiety', 'forgetfulness', 'irritability'],
    formulaPatterns: ['心神不宁'], primary: true, classic: '酸枣仁汤'
  },
  {
    id: 'shao_yang', name: '少阳', organs: ['gallbladder'], bagang: { yy: 'neutral', ei: 'half', ch: 'heat', de: 'excess' },
    key: ['alternating', 'bitter_mouth', 'hypochondriac'], support: ['poor_appetite', 'nausea', 'dizziness', 'dry_mouth'],
    formulaPatterns: ['少阳'], primary: true, classic: '小柴胡汤'
  },
  {
    id: 'shen_xu', name: '肾虚', organs: ['kidney'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'deficiency' },
    key: ['back_ache', 'knee_sore', 'tinnitus'], support: ['dizziness', 'frequent_urine', 'fatigue'],
    formulaPatterns: ['肾虚'], primary: true, classic: '六味地黄丸'
  },
  {
    id: 'feng_shi', name: '风湿', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'excess' },
    key: ['joint_pain', 'joint_cold', 'numbness'], support: ['back_ache', 'heavy_body', 'knee_sore'],
    formulaPatterns: ['风湿'], general: true, classic: '独活寄生汤'
  },
  {
    id: 'feng_xie', name: '风邪', organs: ['general'], bagang: { yy: 'neutral', ei: 'exterior', ch: 'neutral', de: 'excess' },
    key: ['headache', 'nasal', 'aversion_wind'], support: ['fever', 'sore_throat', 'sneeze'],
    formulaPatterns: ['风邪'], general: true, classic: '川芎茶调散'
  },
  {
    id: 'han_shi', name: '寒湿', organs: ['general'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'excess' },
    key: ['cold_pain', 'heavy_body', 'joint_cold'], support: ['diarrhea', 'loose_stool', 'poor_appetite'],
    formulaPatterns: ['寒湿'], general: true, classic: '藿香正气散'
  },
  {
    id: 'feng_han', name: '风寒', organs: ['general'], bagang: { yy: 'neutral', ei: 'exterior', ch: 'cold', de: 'excess' },
    key: ['aversion_cold', 'no_sweat', 'nasal_clear', 'headache'], support: ['fever', 'body_ache', 'cough', 'white_sputum'],
    formulaPatterns: ['风寒'], general: true, classic: '麻黄汤'
  },
  {
    id: 'feng_re', name: '风热', organs: ['general'], bagang: { yy: 'neutral', ei: 'exterior', ch: 'heat', de: 'excess' },
    key: ['fever', 'sore_throat', 'nasal_yellow', 'yellow_sputum'], support: ['headache', 'cough', 'dry_mouth', 'thirst'],
    formulaPatterns: ['风热'], general: true, classic: '银翘散'
  },
  {
    id: 'shi_re_excess', name: '实热', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['fever', 'constipation', 'dark_urine'], support: ['sore_throat', 'thirst', 'irritability'],
    formulaPatterns: ['实热'], general: true, classic: '黄连解毒汤'
  },
  {
    id: 'xue_re', name: '血热', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['bleeding', 'fever', 'dark_urine'], support: ['rash', 'sore_throat'],
    formulaPatterns: ['血热'], general: true, classic: '犀角地黄汤'
  },
  {
    id: 'tan_re', name: '痰热', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['cough', 'yellow_sputum', 'phlegm_much'], support: ['chest_oppression', 'fever', 'sore_throat'],
    formulaPatterns: ['痰热'], general: true, classic: '小陷胸汤'
  },
  {
    id: 'tan_huo', name: '痰火', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'heat', de: 'excess' },
    key: ['phlegm_much', 'yellow_sputum', 'irritability'], support: ['cough', 'insomnia', 'constipation'],
    formulaPatterns: ['痰火'], general: true, classic: '礞石滚痰丸'
  },
  {
    id: 'biao_li_ju_shi', name: '表里俱实', organs: ['general'], bagang: { yy: 'neutral', ei: 'both', ch: 'heat', de: 'excess' },
    key: ['constipation', 'fever', 'aversion_cold'], support: ['headache', 'sore_throat', 'edema'],
    formulaPatterns: ['表里俱实'], general: true, classic: '防风通圣散'
  },
  {
    id: 'han_re_cuo_za', name: '寒热错杂', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'mixed', de: 'mixed' },
    key: ['epigastric_pain', 'vomiting', 'diarrhea', 'cold_limbs'], support: ['thirst', 'irritability', 'abdominal_pain', 'poor_appetite'],
    formulaPatterns: ['寒热错杂'], general: true, classic: '乌梅丸'
  },
  {
    id: 'han_ning', name: '寒凝', organs: ['general'], bagang: { yy: 'yang', ei: 'interior', ch: 'cold', de: 'excess' },
    key: ['cold_pain', 'cold_limbs', 'chill_body'], support: ['menstrual_dark', 'diarrhea'],
    formulaPatterns: ['寒凝'], general: true, classic: '当归四逆汤'
  },
  {
    id: 'ying_wei_bu_he', name: '营卫不和', organs: ['general'], bagang: { yy: 'neutral', ei: 'exterior', ch: 'neutral', de: 'mixed' },
    key: ['spontaneous_sweat', 'aversion_wind', 'fever'], support: ['chill_body', 'nasal'],
    formulaPatterns: ['营卫不和'], general: true, classic: '桂枝汤'
  },
  {
    id: 'chong_ren_bu_tiao', name: '冲任不调', organs: ['general'], bagang: { yy: 'neutral', ei: 'interior', ch: 'neutral', de: 'mixed' },
    key: ['menstrual', 'dysmenorrhea', 'breast_distention'], support: ['lower_abdomen', 'irritability', 'back_ache'],
    formulaPatterns: ['冲任不调'], general: true, classic: '逍遥散'
  }
]

const BY_NAME = new Map()
const BY_ID = new Map()
const BY_ALIAS = new Map()

for (const s of SYNDROMES) {
  BY_NAME.set(s.name, s)
  BY_ID.set(s.id, s)
  for (const alias of s.formulaPatterns ?? []) {
    // 别名只用于「证型 → 药典方证标签」匹配，不作为证型展示名。
    if (!BY_ALIAS.has(alias)) BY_ALIAS.set(alias, s)
  }
}

/** 证型名的常见异名（用于输入回填/自由文本）。 */
const NAME_ALIASES = {
  心气虚证: '心气虚', 心阳虚证: '心阳虚', 心血虚证: '心血虚', 心阴虚证: '心阴虚',
  心火证: '心火亢盛', 心火炽盛: '心火亢盛', 痰蒙心窍: '痰蒙心神',
  肝气郁结证: '肝气郁结', 肝郁证: '肝气郁结', 肝火证: '肝火上炎',
  肝阳上亢证: '肝阳上亢', 肝风证: '肝风内动',
  脾气虚证: '脾气虚', 脾阳虚证: '脾阳虚', 脾虚气陷证: '脾虚气陷',
  肺气虚证: '肺气虚', 肺阴虚证: '肺阴虚', 风寒犯肺证: '风寒犯肺', 风热犯肺证: '风热犯肺',
  痰热壅肺证: '痰热壅肺', 肾阳虚证: '肾阳虚', 肾阴虚证: '肾阴虚',
  肾精不足证: '肾精不足', 肾气不固证: '肾气不固', 肾不纳气证: '肾不纳气',
  膀胱湿热证: '膀胱湿热', 胃阴虚证: '胃阴虚', 胃火炽盛证: '胃火炽盛',
  三焦气化不利证: '三焦气化不利', 三焦湿热证: '三焦湿热',
  气血两虚证: '气血两虚', 气阴两虚证: '气阴两虚', 阴阳两虚证: '阴阳两虚',
  肝肾阴虚证: '肝肾阴虚', 心脾两虚证: '心脾两虚', 肝郁脾虚证: '肝郁脾虚',
  脾肾阳虚证: '脾肾阳虚', 肺肾两虚证: '肺肾两虚', 肝胃不和证: '肝胃不和',
  脾胃虚寒证: '脾胃虚寒', 气虚血瘀证: '气虚血瘀', 痰瘀阻络证: '痰瘀阻络'
}

/** 解析证型（name / id / 药典方证别名 / 常见异名）。 */
export function resolveSyndrome(raw) {
  if (raw !== null && typeof raw === 'object') raw = raw.name ?? raw.id ?? raw.syndrome
  if (typeof raw !== 'string') return undefined
  const text = raw.trim()
  if (text === '') return undefined
  if (BY_NAME.has(text)) return BY_NAME.get(text)
  if (BY_ID.has(text)) return BY_ID.get(text)
  if (NAME_ALIASES[text] !== undefined) return BY_NAME.get(NAME_ALIASES[text])
  if (BY_ALIAS.has(text)) return BY_ALIAS.get(text)
  // 容忍「肝郁脾虚证」「肝郁脾虚（证）」这类写法
  const bare = text.replace(/[（(][^）)]*[）)]/g, '').replace(/证$/, '').trim()
  if (BY_NAME.has(bare)) return BY_NAME.get(bare)
  if (NAME_ALIASES[bare] !== undefined) return BY_NAME.get(NAME_ALIASES[bare])
  if (BY_ALIAS.has(bare)) return BY_ALIAS.get(bare)
  return undefined
}

export function syndromeById(id) {
  return BY_ID.get(id)
}

export function syndromeName(raw) {
  return resolveSyndrome(raw)?.name ?? (typeof raw === 'string' ? raw : '')
}

/** 证型的主症展示文本。 */
export function syndromeSymptoms(syndrome, max = 4) {
  const s = resolveSyndrome(syndrome)
  if (s === undefined) return []
  return (s.key ?? []).slice(0, max).map(labelOf)
}

/** 证型选项：label 唯一，含主症；description 列兼症与八纲。 */
export function syndromeOption(syndrome) {
  const s = resolveSyndrome(syndrome)
  if (s === undefined) return undefined
  const key = (s.key ?? []).slice(0, 3).map(labelOf).join('、')
  const support = (s.support ?? []).slice(0, 3).map(labelOf).join('、')
  const bagang = [
    yyLabel(s.bagang?.yy),
    eiLabel(s.bagang?.ei),
    chLabel(s.bagang?.ch),
    deLabel(s.bagang?.de)
  ].filter((x) => x !== '').join('、')
  return {
    label: `${s.name}${key === '' ? '' : `：${key}`}`,
    description: [support === '' ? '' : `兼症：${support}`, bagang].filter((x) => x !== '').join('；'),
    syndrome: s.name,
    symptoms: s.key ?? []
  }
}

function yyLabel(v) {
  return { yin: '阴虚', yang: '阳虚', both: '阴阳两虚', neutral: '' }[v] ?? ''
}
function eiLabel(v) {
  return { exterior: '表证', interior: '里证', half: '半表半里', both: '表里同病', neutral: '' }[v] ?? ''
}
function chLabel(v) {
  return { cold: '寒证', heat: '热证', mixed: '寒热错杂', neutral: '' }[v] ?? ''
}
function deLabel(v) {
  return { deficiency: '虚证', excess: '实证', mixed: '虚实夹杂', neutral: '' }[v] ?? ''
}

/** 由证型名生成证型选项（用于 ask 卡片；label 全局唯一）。 */
export function syndromeOptions(list) {
  const seen = new Set()
  const out = []
  for (const s of list) {
    const opt = syndromeOption(s)
    if (opt === undefined || seen.has(opt.label)) continue
    seen.add(opt.label)
    out.push(opt)
  }
  return out
}

/** 某一脏腑的「本脏腑证型」。 */
export function syndromesForOrgan(organId) {
  return SYNDROMES.filter((s) => Array.isArray(s.organs) && s.organs.includes(organId) && s.primary === true)
}

/** 由已选脏腑得到相关复合证型。 */
export function compositeSyndromesFor(organIds) {
  const selected = new Set(organIds)
  return SYNDROMES.filter((s) => s.composite === true && (s.organs ?? []).every((o) => selected.has(o)))
}

/** 全身/说不清脏腑时的通用证型。 */
export function generalSyndromes() {
  return SYNDROMES.filter((s) => s.general === true)
}

/** 八纲维度及选项。 */
export const BAGANG = BAGANG_DIMENSIONS

export function bagangOption(dimension, label) {
  const dim = BAGANG.find((d) => d.id === dimension)
  return dim?.options.find((o) => o.label === label)
}

export function bagangLabel(dimension, value) {
  const dim = BAGANG.find((d) => d.id === dimension)
  return dim?.options.find((o) => o.id === value)?.label ?? ''
}

/** 证型对应的药典方证标签（含证型名本身）。 */
export function formulaPatternNames(syndrome) {
  const s = resolveSyndrome(syndrome)
  if (s === undefined) return []
  return [...new Set([s.name, ...(s.formulaPatterns ?? [])])]
}

export function isOrgan(id) {
  return ORGAN_IDS.has(id)
}

export function organById(id) {
  return ORGANS.find((o) => o.id === id)
}

const OPTION_INDEX = new Map()
for (const s of SYNDROMES) {
  const option = syndromeOption(s)
  if (option !== undefined) OPTION_INDEX.set(option.label, option)
}

/** 从问诊选项 label 反查证型与症状。 */
export function resolveSyndromeOption(label) {
  if (typeof label !== 'string') return undefined
  return OPTION_INDEX.get(label.trim())
}

/** 所有证型选项（去重），用于证型鉴别。 */
export function allSyndromeOptions() {
  return [...OPTION_INDEX.values()]
}

// ── 药典证型 → 目录证型的完整索引（scripts/gen-syndrome-index.mjs 生成）──────
// 目录条目保留 formulaPatterns 作为「药典原词」证据；真正用于候选检索的是
// 这里生成的 formulaNames（覆盖全部剂型/全部药典标注）。制作索引时保留
// 原人工 formulaNames 到 manualFormulaNames，方便后续复跑脚本时合并。
for (const s of SYNDROMES) {
  s.manualFormulaNames = [...new Set(s.formulaNames ?? [])]
  const generated = Object.prototype.hasOwnProperty.call(SYNDROME_FORMULAS, s.name)
  s.formulaMapping = generated ? 'generated' : 'manual'
  if (generated) s.formulaNames = [...new Set(SYNDROME_FORMULAS[s.name] ?? [])]
  s.classicFallback = SYNDROME_CLASSIC_FALLBACK[s.name] ?? s.classic ?? ''
}
