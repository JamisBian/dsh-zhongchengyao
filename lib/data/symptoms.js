// 症状 / 舌象 / 脉象 / 基础病目录（中成药问诊选项库）
//
// 每个条目：{ id, label, cat, aliases? }
//  - id      稳定 ASCII 标识，供辨证引擎匹配
//  - label   面向患者的选项文案（选填时原样显示）
//  - cat     分类，用于分批提问
//  - aliases 同义说法，供模型/自由文本回填时识别
//
// 药典中成药的【功能与主治】用词比经方宽得多，所以本表在经方症状库基础上
// 补了疼痛性质、五官、皮肤、妇科、二便、基础病等条目；基础病用于安全核对，
// 不单独作为选药依据。

import { SYMPTOM_TERMS } from './symptom-terms.js'

/** 分类顺序＝问诊分段的顺序。 */
export const CATEGORIES = [
  { id: 'cold_heat', label: '寒热' },
  { id: 'sweat', label: '汗出' },
  { id: 'head_body', label: '头身' },
  { id: 'chest_abdomen', label: '胸腹' },
  { id: 'digestion', label: '饮食口味' },
  { id: 'stool_urine', label: '二便' },
  { id: 'sleep_mind', label: '睡眠情志' },
  { id: 'respiratory', label: '咳喘咽喉' },
  { id: 'pain', label: '疼痛性质' },
  { id: 'ent', label: '五官' },
  { id: 'skin', label: '皮肤毛发' },
  { id: 'women', label: '妇科' },
  { id: 'urine', label: '小便' },
  { id: 'other', label: '其他' },
  { id: 'conditions', label: '基础病' },
  { id: 'tongue', label: '舌象' },
  { id: 'pulse', label: '脉象' }
]

/** 主症（问诊清单）条目。 */
export const SYMPTOMS = [
  // 寒热
  { id: 'aversion_cold', label: '恶寒怕冷', cat: 'cold_heat', aliases: ['怕冷', '恶寒'] },
  { id: 'aversion_wind', label: '恶风（遇风不适）', cat: 'cold_heat', aliases: ['怕风', '恶风'] },
  { id: 'fever', label: '发热', cat: 'cold_heat', aliases: ['发烧', '身热', '低热', '壮热'] },
  { id: 'low_grade_fever', label: '低热（37.3–38℃）', cat: 'cold_heat', aliases: ['低烧'] },
  { id: 'no_fever', label: '不发热', cat: 'cold_heat' },
  { id: 'alternating', label: '往来寒热（忽冷忽热）', cat: 'cold_heat', aliases: ['忽冷忽热', '寒热往来'] },
  { id: 'tidal_fever', label: '潮热（定时发热）', cat: 'cold_heat', aliases: ['潮热'] },
  { id: 'cold_limbs', label: '手足厥冷', cat: 'cold_heat', aliases: ['手脚冰凉', '手足冷', '四逆'] },
  { id: 'hot_palms', label: '手足心热', cat: 'cold_heat', aliases: ['五心烦热', '骨蒸潮热'] },
  { id: 'chill_body', label: '畏寒肢冷（全身怕冷）', cat: 'cold_heat', aliases: ['畏寒'] },
  { id: 'face_red', label: '面赤/颜面潮红', cat: 'cold_heat', aliases: ['面色赤', '两颧潮红', '面红'] },
  { id: 'heat_sensation', label: '烦热/烘热', cat: 'cold_heat', aliases: ['烘热', '一阵阵发热'] },

  // 汗
  { id: 'no_sweat', label: '无汗', cat: 'sweat' },
  { id: 'spontaneous_sweat', label: '自汗（动则汗出）', cat: 'sweat', aliases: ['自汗', '汗出'] },
  { id: 'night_sweat', label: '盗汗（睡中汗出）', cat: 'sweat', aliases: ['盗汗'] },
  { id: 'profuse_sweat', label: '大汗出', cat: 'sweat', aliases: ['大汗'] },
  { id: 'sticky_sweat', label: '汗出黏腻', cat: 'sweat' },

  // 头身
  { id: 'headache', label: '头痛', cat: 'head_body', aliases: ['头疼', '偏头痛', '头风'] },
  { id: 'dizziness', label: '头晕目眩', cat: 'head_body', aliases: ['头晕', '眩', '目眩', '眩晕', '头昏'] },
  { id: 'stiff_neck', label: '颈项强痛', cat: 'head_body', aliases: ['项强', '脖子僵', '颈椎不适'] },
  { id: 'body_ache', label: '周身疼痛', cat: 'head_body', aliases: ['身疼', '身体酸痛', '肌肉酸痛'] },
  { id: 'back_ache', label: '腰背疼痛', cat: 'head_body', aliases: ['腰痛', '腰酸', '腰膝酸软'] },
  { id: 'waist_sore', label: '腰酸/腰膝酸软', cat: 'head_body', aliases: ['腰膝酸软', '腰酸腿软'] },
  { id: 'knee_sore', label: '膝软无力', cat: 'head_body', aliases: ['膝软', '腿软'] },
  { id: 'joint_pain', label: '关节疼痛', cat: 'head_body', aliases: ['骨节疼痛', '关节痛', '痹痛'] },
  { id: 'joint_red', label: '关节红肿灼热', cat: 'head_body', aliases: ['关节红肿', '红肿热痛'] },
  { id: 'joint_cold', label: '关节冷痛、遇寒加重', cat: 'head_body', aliases: ['关节冷痛', '遇寒加重'] },
  { id: 'heavy_body', label: '身重乏力', cat: 'head_body', aliases: ['身重', '一身尽重', '身体困重'] },
  { id: 'edema', label: '浮肿', cat: 'head_body', aliases: ['水肿', '面目浮肿', '下肢浮肿'] },
  { id: 'swelling', label: '肿胀/肿痛', cat: 'head_body', aliases: ['肿痛', '肿胀'] },

  // 胸腹
  { id: 'chest_oppression', label: '胸闷', cat: 'chest_abdomen', aliases: ['胸满', '胸中窒'] },
  { id: 'chest_pain', label: '胸痛彻背', cat: 'chest_abdomen', aliases: ['胸痛', '心痛彻背', '胸痹', '心前区疼痛'] },
  { id: 'palpitation', label: '心悸', cat: 'chest_abdomen', aliases: ['心动悸', '心慌', '怔忡', '心跳'] },
  { id: 'hypochondriac', label: '胁肋胀满疼痛', cat: 'chest_abdomen', aliases: ['胸胁苦满', '胁痛', '胁满', '胁肋胀满', '胁下满'] },
  { id: 'epigastric_distention', label: '心下（胃脘）痞满', cat: 'chest_abdomen', aliases: ['心下痞', '胃胀', '心下满', '脘腹胀满'] },
  { id: 'epigastric_pain', label: '胃脘疼痛', cat: 'chest_abdomen', aliases: ['胃痛', '心下痛', '胃脘痛'] },
  { id: 'abdominal_pain', label: '腹痛', cat: 'chest_abdomen', aliases: ['腹中痛', '小腹痛'] },
  { id: 'lower_abdomen', label: '少腹急结疼痛', cat: 'chest_abdomen', aliases: ['少腹痛', '小腹痛', '少腹坠痛'] },
  { id: 'abdominal_fullness', label: '腹部胀满', cat: 'chest_abdomen', aliases: ['腹满', '腹胀'] },
  { id: 'rigidity', label: '腹硬拒按', cat: 'chest_abdomen', aliases: ['拒按', '腹硬'] },
  { id: 'mass_abdomen', label: '腹中包块', cat: 'chest_abdomen', aliases: ['癥块', '痞块', '癥瘕'] },
  { id: 'breast_distention', label: '乳房胀痛', cat: 'chest_abdomen', aliases: ['乳胀', '经前乳胀'] },
  { id: 'breast_mass', label: '乳房肿块/乳癖', cat: 'chest_abdomen', aliases: ['乳癖', '乳腺增生', '乳房结节'] },
  { id: 'qi_rush', label: '气从少腹上冲胸', cat: 'chest_abdomen', aliases: ['气上冲胸', '奔豚'] },
  { id: 'lower_abdomen_throb', label: '脐下悸动', cat: 'chest_abdomen', aliases: ['脐下悸', '脐下跳动'] },

  // 饮食口味
  { id: 'bitter_mouth', label: '口苦', cat: 'digestion', aliases: ['口苦咽干'] },
  { id: 'dry_mouth', label: '口干咽干', cat: 'digestion', aliases: ['口干', '咽干', '口燥', '咽燥'] },
  { id: 'thirst', label: '口渴', cat: 'digestion', aliases: ['欲饮水'] },
  { id: 'thirst_cold', label: '口渴喜冷饮', cat: 'digestion', aliases: ['喜冷饮'] },
  { id: 'thirst_no_drink', label: '口渴但不欲饮', cat: 'digestion', aliases: ['但欲漱水不欲咽'] },
  { id: 'nausea', label: '恶心', cat: 'digestion', aliases: ['泛恶'] },
  { id: 'vomiting', label: '呕吐', cat: 'digestion', aliases: ['呕'] },
  { id: 'dry_heave', label: '干呕', cat: 'digestion' },
  { id: 'belching', label: '嗳气（打嗝）', cat: 'digestion', aliases: ['噫气', '打嗝'] },
  { id: 'poor_appetite', label: '食欲差', cat: 'digestion', aliases: ['纳差', '不欲食', '食欲不振', '食欲减退', '不思饮食', '纳呆', '食少', '不吃饭', '不想吃饭', '不爱吃饭', '吃不下', '吃不下饭', '胃口差', '胃口不好', '没有胃口'] },
  { id: 'acid_reflux', label: '反酸', cat: 'digestion', aliases: ['吞酸', '泛酸'] },
  { id: 'heartburn', label: '烧心/胃灼热', cat: 'digestion', aliases: ['烧心', '胃灼热'] },
  { id: 'no_taste', label: '口淡无味', cat: 'digestion' },
  { id: 'borborygmus', label: '肠鸣漉漉', cat: 'digestion', aliases: ['肠鸣', '腹中雷鸣'] },
  { id: 'saliva', label: '吐涎沫/口水多', cat: 'digestion', aliases: ['吐涎沫', '多涎唾'] },
  { id: 'hiccup', label: '呃逆（哕）', cat: 'digestion', aliases: ['哕逆', '打呃'] },
  { id: 'bad_breath', label: '口臭', cat: 'digestion', aliases: ['口气秽臭'] },
  { id: 'mouth_ulcer', label: '口腔溃疡/口疮', cat: 'digestion', aliases: ['口疮', '口舌生疮'] },
  { id: 'gum_swelling', label: '牙龈肿痛', cat: 'digestion', aliases: ['齿龈肿痛'] },
  { id: 'toothache', label: '牙痛', cat: 'digestion', aliases: ['齿痛'] },
  { id: 'food_stagnation', label: '食积/停食', cat: 'digestion', aliases: ['积滞', '伤食', '消化不良'] },

  // 二便
  { id: 'constipation', label: '便秘', cat: 'stool_urine', aliases: ['大便不通', '排便困难'] },
  { id: 'hard_stool', label: '大便干硬', cat: 'stool_urine', aliases: ['大便硬', '燥屎', '便干'] },
  { id: 'diarrhea', label: '腹泻', cat: 'stool_urine', aliases: ['下利', '泄泻'] },
  { id: 'loose_stool', label: '大便溏薄', cat: 'stool_urine', aliases: ['便溏', '大便稀溏'] },
  { id: 'mucus_stool', label: '大便黏液/脓血', cat: 'stool_urine', aliases: ['里急后重', '脓血便'] },
  { id: 'dark_urine', label: '小便黄少', cat: 'stool_urine', aliases: ['尿黄', '尿赤', '小便短赤'] },
  { id: 'clear_urine', label: '小便清长', cat: 'stool_urine', aliases: ['尿清', '夜尿清长'] },
  { id: 'frequent_urine', label: '尿频', cat: 'stool_urine', aliases: ['小便频数', '夜尿多'] },
  { id: 'difficult_urine', label: '小便不利', cat: 'stool_urine', aliases: ['排尿不畅', '尿少', '小便难'] },
  { id: 'urinary_urgency', label: '尿急', cat: 'urine', aliases: ['小便急迫'] },
  { id: 'urinary_pain', label: '尿痛/小便涩痛', cat: 'urine', aliases: ['尿痛', '尿道灼痛'] },
  { id: 'hematuria', label: '尿血', cat: 'urine', aliases: ['血尿'] },
  { id: 'turbid_urine', label: '尿浊', cat: 'urine', aliases: ['小便浑浊', '白浊'] },
  { id: 'hemorrhoid', label: '痔疮', cat: 'stool_urine', aliases: ['内痔', '外痔', '混合痔'] },
  { id: 'anal_pain', label: '肛门疼痛', cat: 'stool_urine', aliases: ['肛痛'] },
  { id: 'anal_itching', label: '肛门瘙痒', cat: 'stool_urine', aliases: ['肛痒'] },

  // 睡眠情志
  { id: 'insomnia', label: '失眠', cat: 'sleep_mind', aliases: ['不得眠', '不寐', '不得卧', '入睡难', '睡眠差', '难眠'] },
  { id: 'dreamy_sleep', label: '多梦', cat: 'sleep_mind' },
  { id: 'irritability', label: '心烦易怒', cat: 'sleep_mind', aliases: ['心烦', '易怒', '烦躁易怒'] },
  { id: 'restlessness', label: '烦躁不安', cat: 'sleep_mind', aliases: ['烦躁', '坐立不安'] },
  { id: 'depression', label: '情绪低落', cat: 'sleep_mind', aliases: ['喜悲伤欲哭', '脏躁', '抑郁'] },
  { id: 'anxiety', label: '焦虑紧张', cat: 'sleep_mind', aliases: ['焦虑', '紧张', '恐惧', '易惊', '心神不宁'] },
  { id: 'forgetfulness', label: '健忘', cat: 'sleep_mind', aliases: ['记忆力减退'] },
  { id: 'lethargy', label: '嗜睡但欲寐', cat: 'sleep_mind', aliases: ['但欲寐', '嗜睡'] },
  { id: 'delirium', label: '神昏谵语', cat: 'sleep_mind', aliases: ['谵语', '神昏'] },

  // 咳喘咽喉
  { id: 'cough', label: '咳嗽', cat: 'respiratory', aliases: ['咳', '久咳'] },
  { id: 'cough_dry', label: '干咳少痰', cat: 'respiratory', aliases: ['干咳', '无痰'] },
  { id: 'wheezing', label: '喘息', cat: 'respiratory', aliases: ['喘', '气喘', '喘促'] },
  { id: 'white_sputum', label: '痰白清稀', cat: 'respiratory', aliases: ['痰稀', '清痰', '白痰'] },
  { id: 'yellow_sputum', label: '痰黄黏稠', cat: 'respiratory', aliases: ['黄痰', '痰稠'] },
  { id: 'phlegm_much', label: '痰多', cat: 'respiratory', aliases: ['痰涎壅盛', '咳痰量多'] },
  { id: 'sore_throat', label: '咽痛', cat: 'respiratory', aliases: ['咽喉肿痛', '咽喉疼痛'] },
  { id: 'throat_itch', label: '咽痒', cat: 'respiratory', aliases: ['咽喉痒'] },
  { id: 'hoarseness', label: '声音嘶哑', cat: 'respiratory', aliases: ['声哑', '失音', '喉瘖'] },
  { id: 'tonsil_swelling', label: '扁桃体肿大/喉核红肿', cat: 'respiratory', aliases: ['喉核红肿', '扁桃体炎'] },
  { id: 'nasal', label: '鼻塞流涕', cat: 'respiratory', aliases: ['鼻鸣', '鼻塞', '流涕'] },
  { id: 'nasal_clear', label: '流清涕', cat: 'respiratory', aliases: ['清涕', '鼻流清涕'] },
  { id: 'nasal_yellow', label: '流黄涕', cat: 'respiratory', aliases: ['黄涕', '鼻流浊涕'] },
  { id: 'sneeze', label: '打喷嚏', cat: 'respiratory', aliases: ['喷嚏'] },
  { id: 'throat_globus', label: '咽中异物感（梅核气）', cat: 'respiratory', aliases: ['咽中如有炙脔', '梅核气'] },
  { id: 'short_breath', label: '短气（气不够用）', cat: 'respiratory', aliases: ['短气', '气短'] },
  { id: 'orthopnea', label: '喘不得平卧', cat: 'respiratory', aliases: ['喘不得卧', '不得平卧', '倚息不得卧'] },

  // 疼痛性质
  { id: 'distending_pain', label: '胀痛', cat: 'pain', aliases: ['胀满疼痛'] },
  { id: 'stabbing_pain', label: '刺痛/固定不移', cat: 'pain', aliases: ['刺痛', '痛如针刺'] },
  { id: 'dull_pain', label: '隐痛', cat: 'pain', aliases: ['绵绵作痛'] },
  { id: 'burning_pain', label: '灼痛', cat: 'pain', aliases: ['烧灼痛'] },
  { id: 'cold_pain', label: '冷痛/遇寒痛甚', cat: 'pain', aliases: ['冷痛', '得温痛减'] },
  { id: 'worse_cold', label: '遇冷加重', cat: 'pain', aliases: ['受凉加重', '遇寒加重'] },
  { id: 'worse_heat', label: '遇热加重', cat: 'pain', aliases: ['受热加重'] },
  { id: 'worse_emotion', label: '情绪波动时加重', cat: 'pain', aliases: ['生气后加重', '情志不畅加重'] },
  { id: 'worse_fatigue', label: '劳累后加重', cat: 'pain', aliases: ['疲劳加重'] },
  { id: 'worse_food', label: '进食后加重', cat: 'pain', aliases: ['饭后加重'] },

  // 五官
  { id: 'eye_red', label: '目赤/眼红', cat: 'ent', aliases: ['目赤肿痛', '结膜充血'] },
  { id: 'blurred_vision', label: '视物模糊/昏花', cat: 'ent', aliases: ['视物昏花', '视力模糊', '眼花'] },
  { id: 'eye_dry', label: '眼干/目涩', cat: 'ent', aliases: ['目睛干涩', '眼干'] },
  { id: 'photophobia', label: '畏光', cat: 'ent', aliases: ['羞明'] },
  { id: 'tearing', label: '流泪/迎风流泪', cat: 'ent', aliases: ['流泪', '迎风流泪'] },
  { id: 'tinnitus', label: '耳鸣', cat: 'ent', aliases: ['耳鸣耳聋'] },
  { id: 'deafness', label: '听力下降/耳聋', cat: 'ent', aliases: ['耳聋'] },
  { id: 'ear_pain', label: '耳痛', cat: 'ent', aliases: ['耳肿疼痛'] },

  // 皮肤毛发
  { id: 'itching', label: '皮肤瘙痒', cat: 'skin', aliases: ['瘙痒', '身痒', '皮肤痒'] },
  { id: 'rash', label: '皮疹/风疹', cat: 'skin', aliases: ['荨麻疹', '瘾疹'] },
  { id: 'eczema', label: '湿疹/湿疮', cat: 'skin', aliases: ['湿疮', '皮炎'] },
  { id: 'acne', label: '痤疮/粉刺', cat: 'skin', aliases: ['青春痘', '粉刺'] },
  { id: 'skin_dry', label: '皮肤干燥脱屑', cat: 'skin', aliases: ['肌肤干燥', '脱屑'] },
  { id: 'chilblain', label: '冻疮', cat: 'skin' },
  { id: 'melasma', label: '黄褐斑/色斑', cat: 'skin', aliases: ['黄褐斑', '色斑', '酒齄鼻'] },
  { id: 'hair_loss', label: '脱发/白发', cat: 'skin', aliases: ['脱发', '须发早白'] },

  // 妇科
  { id: 'menstrual', label: '月经不调', cat: 'women', aliases: ['经期紊乱', '月经先后不定期'] },
  { id: 'dysmenorrhea', label: '痛经', cat: 'women', aliases: ['经行腹痛'] },
  { id: 'leukorrhea', label: '带下量多', cat: 'women', aliases: ['带下'] },
  { id: 'leukorrhea_yellow', label: '带下色黄', cat: 'women', aliases: ['黄带', '带下黄稠'] },
  { id: 'leukorrhea_white', label: '带下色白', cat: 'women', aliases: ['白带', '带下清稀'] },
  { id: 'menstruation_heavy', label: '月经量多', cat: 'women', aliases: ['经量多', '月经过多'] },
  { id: 'menstruation_light', label: '月经量少', cat: 'women', aliases: ['经量少', '月经过少'] },
  { id: 'menstrual_clots', label: '经血有血块', cat: 'women', aliases: ['血块'] },
  { id: 'menstrual_dark', label: '经色紫暗', cat: 'women', aliases: ['经色暗'] },
  { id: 'menopause_symptoms', label: '更年期烘热汗出', cat: 'women', aliases: ['更年期', '烘热汗出'] },

  // 其他
  { id: 'fatigue', label: '疲乏无力', cat: 'other', aliases: ['乏力', '少气', '神疲', '倦怠', '没力气'] },
  { id: 'weight_loss', label: '消瘦', cat: 'other', aliases: ['虚羸'] },
  { id: 'jaundice', label: '身目发黄', cat: 'other', aliases: ['黄疸', '身黄'] },
  { id: 'bleeding', label: '出血（衄血/便血/崩漏）', cat: 'other', aliases: ['衄血', '便血', '崩漏'] },
  { id: 'numbness', label: '肢体麻木', cat: 'other', aliases: ['麻木', '手足麻木'] },
  { id: 'spasm', label: '筋脉拘挛', cat: 'other', aliases: ['抽筋', '痉挛', '拘挛'] },
  { id: 'sore_limbs', label: '四肢酸疼', cat: 'other', aliases: ['肢节烦疼', '四肢酸痛'] },
  { id: 'muscle_twitch', label: '肌肉跳动/筋惕肉瞤', cat: 'other', aliases: ['筋惕肉瞤', '肌肉跳动'] },
  { id: 'spermatorrhea', label: '遗精/滑精', cat: 'other', aliases: ['遗精', '滑精'] },
  { id: 'impotence', label: '阳痿', cat: 'other', aliases: ['勃起功能障碍'] },
  { id: 'premature_ejaculation', label: '早泄', cat: 'other' },
  { id: 'night_crying', label: '小儿夜啼', cat: 'other', aliases: ['夜啼'] },
  { id: 'prolapse', label: '脏器下垂（脱肛/子宫脱垂）', cat: 'other', aliases: ['脱肛', '子宫脱垂', '内脏下垂'] },
  { id: 'enuresis', label: '遗尿/尿床', cat: 'other', aliases: ['遗尿'] },
  { id: 'motion_sickness', label: '晕车晕船', cat: 'other', aliases: ['晕车', '晕船'] },
  { id: 'trauma', label: '跌打损伤', cat: 'other', aliases: ['跌扑损伤', '扭伤', '软组织挫伤'] },
  { id: 'burns', label: '烧烫伤', cat: 'other', aliases: ['烫伤', '烧伤'] },
  { id: 'sores', label: '疮疡/痈疽/疔疮', cat: 'other', aliases: ['疮疡', '痈疽', '疔疮', '无名肿毒', '乳痈', '疮疖'] },
  { id: 'lymph_node', label: '瘰疬/淋巴结肿大', cat: 'other', aliases: ['瘰疬', '淋巴结肿大', '皮下结块'] },
  { id: 'goiter', label: '瘿瘤/甲状腺肿大', cat: 'other', aliases: ['瘿瘤', '甲状腺肿大'] },
  { id: 'subcutaneous_mass', label: '皮下肿块/阴疽', cat: 'other', aliases: ['阴疽', '皮下肿块', '多发性脓肿'] },
  { id: 'pale_complexion', label: '面色萎黄/苍白', cat: 'other', aliases: ['面色萎黄', '面色苍白', '面黄'] },

  // 基础病/西医诊断（安全核对与适应证匹配用，不单独定方）
  { id: 'hypertension', label: '高血压', cat: 'conditions' },
  { id: 'diabetes', label: '糖尿病', cat: 'conditions', aliases: ['血糖高'] },
  { id: 'hyperlipidemia', label: '高脂血症', cat: 'conditions', aliases: ['血脂高'] },
  { id: 'coronary_heart_disease', label: '冠心病/心绞痛', cat: 'conditions', aliases: ['冠心病', '心绞痛'] },
  { id: 'stroke', label: '中风/脑梗', cat: 'conditions', aliases: ['中风', '脑梗死', '脑梗塞', '脑血栓'] },
  { id: 'rhinitis', label: '鼻炎/鼻窦炎', cat: 'conditions', aliases: ['鼻炎', '鼻窦炎'] },
  { id: 'pharyngitis', label: '咽炎/喉炎', cat: 'conditions', aliases: ['咽炎', '喉炎'] },
  { id: 'bronchitis', label: '支气管炎', cat: 'conditions', aliases: ['气管炎'] },
  { id: 'asthma', label: '哮喘', cat: 'conditions', aliases: ['哮喘/慢阻肺', '慢阻肺'] },
  { id: 'gastritis', label: '胃炎', cat: 'conditions' },
  { id: 'peptic_ulcer', label: '消化性溃疡', cat: 'conditions', aliases: ['胃溃疡', '十二指肠溃疡', '消化性溃疡/消化道出血', '消化道出血'] },
  { id: 'enteritis', label: '肠炎', cat: 'conditions', aliases: ['结肠炎'] },
  { id: 'hemorrhoid_disease', label: '痔疮（已诊断）', cat: 'conditions' },
  { id: 'menstrual_disorder', label: '月经病（已诊断）', cat: 'conditions', aliases: ['闭经'] },
  { id: 'pelvic_inflammation', label: '盆腔炎/附件炎', cat: 'conditions', aliases: ['盆腔炎', '附件炎'] },
  { id: 'prostatitis', label: '前列腺炎/增生', cat: 'conditions', aliases: ['前列腺炎', '前列腺增生'] },
  { id: 'arthritis', label: '关节炎/风湿', cat: 'conditions', aliases: ['关节炎', '风湿性关节炎', '类风湿'] },
  { id: 'cervical_spondylosis', label: '颈椎病', cat: 'conditions' },
  { id: 'lumbago', label: '腰肌劳损/腰椎病', cat: 'conditions', aliases: ['腰肌劳损', '腰椎间盘突出'] },
  { id: 'osteoporosis', label: '骨质疏松/骨质增生', cat: 'conditions', aliases: ['骨质疏松', '骨质增生'] },
  { id: 'psoriasis', label: '银屑病', cat: 'conditions', aliases: ['白疕'] },
  { id: 'cataract', label: '白内障', cat: 'conditions' },
  { id: 'glaucoma', label: '青光眼', cat: 'conditions' },
  { id: 'vision_fatigue', label: '视疲劳/干眼', cat: 'conditions', aliases: ['视疲劳', '干眼'] },
  { id: 'sore_throat_disease', label: '扁桃体炎', cat: 'conditions' },
  { id: 'liver_disease', label: '肝病/肝功能异常', cat: 'conditions', aliases: ['肝病', '肝功能异常', '肝炎', '脂肪肝'] },
  { id: 'kidney_disease', label: '肾病/肾功能异常', cat: 'conditions', aliases: ['肾功能异常', '肾炎', '肾功能不全'] },
  { id: 'hyperthyroidism', label: '甲状腺功能亢进', cat: 'conditions', aliases: ['甲亢'] },
  { id: 'coagulopathy', label: '凝血功能异常/抗凝治疗', cat: 'conditions', aliases: ['凝血异常', '抗凝', '凝血功能异常/正在抗凝'] },
  { id: 'cancer', label: '肿瘤/放化疗', cat: 'conditions', aliases: ['肿瘤', '癌症', '放化疗'] },
  { id: 'heart_failure', label: '心功能不全/心律失常', cat: 'conditions', aliases: ['心衰', '心律失常'] }
]

/** 舌象（多选）。 */
export const TONGUE = [
  { id: 'tongue_pink', label: '舌淡红' },
  { id: 'tongue_pale', label: '舌淡白' },
  { id: 'tongue_red', label: '舌红' },
  { id: 'tongue_crimson', label: '舌绛红' },
  { id: 'tongue_purple', label: '舌暗紫' },
  { id: 'tongue_swollen', label: '舌体胖大' },
  { id: 'tongue_teeth', label: '舌边齿痕' },
  { id: 'coat_thin_white', label: '苔薄白' },
  { id: 'coat_white_greasy', label: '苔白腻' },
  { id: 'coat_yellow', label: '苔黄' },
  { id: 'coat_yellow_greasy', label: '苔黄腻' },
  { id: 'coat_none', label: '少苔/无苔' }
]

/** 脉象（多选）。 */
export const PULSE = [
  { id: 'pulse_float', label: '浮' },
  { id: 'pulse_deep', label: '沉' },
  { id: 'pulse_slow', label: '迟' },
  { id: 'pulse_rapid', label: '数' },
  { id: 'pulse_wiry', label: '弦' },
  { id: 'pulse_slippery', label: '滑' },
  { id: 'pulse_thin', label: '细' },
  { id: 'pulse_rough', label: '涩' },
  { id: 'pulse_tight', label: '紧' },
  { id: 'pulse_weak', label: '微/弱' },
  { id: 'pulse_deficient', label: '虚' },
  { id: 'pulse_surging', label: '洪大' },
  { id: 'pulse_knotted', label: '结代' }
]

/** 全部可选条目（主症 + 舌 + 脉）。 */
export const ALL_ITEMS = [...SYMPTOMS, ...TONGUE, ...PULSE]

const BY_ID = new Map(ALL_ITEMS.map((item) => [item.id, item]))

/** 同义说法 → id（含 label 自身）。 */
const BY_ALIAS = new Map()
for (const item of ALL_ITEMS) {
  BY_ALIAS.set(item.label, item.id)
  const bare = item.label.replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').trim()
  if (bare !== '') BY_ALIAS.set(bare, item.id)
  for (const alias of item.aliases ?? []) BY_ALIAS.set(alias, item.id)
}
// 药典/口语用词（长词优先）
const TERM_LIST = []
for (const [id, terms] of Object.entries(SYMPTOM_TERMS)) {
  for (const term of terms) TERM_LIST.push([term, id])
}
TERM_LIST.sort((a, b) => b[0].length - a[0].length)

/** 取条目。 */
export function item(id) {
  return BY_ID.get(id)
}

/** 取展示文案；未知 id 原样返回。 */
export function labelOf(id) {
  return BY_ID.get(id)?.label ?? id
}

/**
 * 把用户/模型给的标签或 id 统一成 id。
 * 容忍去掉括注、空白与全半角差异；无法识别时返回 undefined。
 */
export function resolveId(raw) {
  if (typeof raw !== 'string') return undefined
  const text = raw.trim()
  if (text === '') return undefined
  if (BY_ID.has(text)) return text
  const labelMatch = ALL_ITEMS.find((x) => x.label === text)
  if (labelMatch !== undefined) return labelMatch.id
  const bare = text.replace(/（[^）]*）/g, '').replace(/\([^)]*\)/g, '').trim()
  if (BY_ID.has(bare)) return bare
  if (BY_ALIAS.has(bare)) return BY_ALIAS.get(bare)
  if (BY_ALIAS.has(text)) return BY_ALIAS.get(text)
  if (bare.startsWith('脉') && BY_ALIAS.has(bare.slice(1))) return BY_ALIAS.get(bare.slice(1))
  if (bare.startsWith('舌') && BY_ALIAS.has(bare.slice(1))) return BY_ALIAS.get(bare.slice(1))
  return undefined
}

/** 一组原始标签 → 去重后的 id 列表（无法识别的丢弃）。 */
export function resolveIds(list) {
  const out = []
  for (const raw of list ?? []) {
    const id = resolveId(raw)
    if (id !== undefined && !out.includes(id)) out.push(id)
  }
  return out
}

/**
 * 从一整段自由文本里识别症状（长词匹配，用于患者原话/补充说明）。
 * @param {string} text
 * @returns {string[]} 症状 id
 */
export function resolveIdsInText(text) {
  if (typeof text !== 'string' || text === '') return []
  const out = []
  const seen = new Set()
  for (const [term, id] of TERM_LIST) {
    if (term.length < 2) continue
    if (seen.has(id)) continue
    if (text.includes(term)) {
      out.push(id)
      seen.add(id)
    }
  }
  return out
}

/** 分类下的主症条目。 */
export function byCategory(cat) {
  return SYMPTOMS.filter((s) => s.cat === cat)
}
