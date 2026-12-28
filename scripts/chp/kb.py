# -*- coding: utf-8 -*-
"""中成药方证知识库原型：症状/证型词表、药典条目指标抽取、匹配评分。"""
import json,re,math

try:
    from patterns import (
        PATTERN_ALIASES, PATTERN_PROFILE, SYNDROME_COMPONENTS_EXTRA,
        SYNDROME_TERMS_EXTRA, FUNCTION_PATTERN_RULES, ENTRY_PATTERN_OVERRIDES,
        NON_PROFILE_IDS,
    )
except Exception:  # 以包方式导入时的兜底
    from .patterns import (
        PATTERN_ALIASES, PATTERN_PROFILE, SYNDROME_COMPONENTS_EXTRA,
        SYNDROME_TERMS_EXTRA, FUNCTION_PATTERN_RULES, ENTRY_PATTERN_OVERRIDES,
        NON_PROFILE_IDS,
    )

# ── 症状词表（id → 药典常见表述） ────────────────────────────────
SYMPTOM_TERMS = {
 # 寒热
 'fever':['发热','发烧','身热','壮热','高热','低热','体温升高','恶寒发热'],
 'aversion_cold':['恶寒','怕冷','畏寒','寒战','恶寒发热'],
 'aversion_wind':['恶风','怕风'],
 'alternating':['往来寒热','寒热往来','忽冷忽热'],
 'tidal_fever':['潮热','午后潮热'],
 'cold_limbs':['手足厥冷','手足冰冷','四肢不温','手脚冰凉','手足不温','四肢厥冷'],
 'hot_palms':['手足心热','五心烦热','五心潮热','骨蒸潮热','潮热盗汗'],
 'chill_body':['畏寒肢冷','畏寒','肢冷','形寒肢冷','畏寒喜暖','喜温怕冷'],
 'face_red':['面赤','颜面潮红','两颧潮红','面红'],
 'low_grade_fever':['低热','午后低热'],
 # 汗
 'no_sweat':['无汗'],
 'spontaneous_sweat':['自汗','汗出','动则汗出','容易出汗'],
 'night_sweat':['盗汗','夜寐汗出','睡中汗出'],
 'profuse_sweat':['大汗','大汗出','汗多'],
 'sticky_sweat':['汗出黏腻','汗黏'],
 # 头身
 'headache':['头痛','头疼','偏头痛','头风'],
 'dizziness':['头晕','眩晕','目眩','头昏','头目眩晕','头晕目眩'],
 'stiff_neck':['颈项强痛','项强','颈椎病','颈项僵硬','脖子僵'],
 'body_ache':['周身疼痛','身痛','身体酸痛','肌肉酸痛','全身酸痛'],
 'back_ache':['腰背疼痛','腰痛','腰酸','腰膝酸软','腰膝酸痛','腰腿疼痛','腰脊酸痛'],
 'joint_pain':['关节疼痛','关节痛','痹痛','骨节疼痛','肢体关节疼痛'],
 'heavy_body':['身重','肢体沉重','身体困重','乏力身重'],
 'edema':['浮肿','水肿','面目浮肿','下肢浮肿'],
 'numbness':['麻木','肢体麻木','手足麻木','肌肤麻木'],
 'sore_limbs':['四肢酸疼','四肢酸痛','肢体酸痛','腰腿酸软'],
 'spasm':['筋脉拘挛','抽筋','痉挛','拘挛','抽搐'],
 'waist_sore':['腰酸','腰膝酸软','腰膝酸痛','腰骶酸痛','腰痛'],
 'knee_sore':['膝软','腰膝酸软','膝酸'],
 'joint_red':['关节红肿','关节灼热','红肿热痛'],
 'joint_cold':['关节冷痛','遇寒加重','得温痛减'],
 'swelling':['肿胀','肿痛','浮肿','水肿'],
 # 胸腹
 'chest_oppression':['胸闷','胸中窒','胸满','胸部闷痛','胸闷不舒'],
 'chest_pain':['胸痛','心痛','胸痹','心前区疼痛','胸部刺痛','胸痛彻背'],
 'palpitation':['心悸','心慌','怔忡','心动悸','心悸不安'],
 'hypochondriac':['胁痛','胁肋胀痛','胸胁苦满','胁肋胀满','胁下痞硬','肝区疼痛'],
 'epigastric_distention':['胃脘痞满','心下痞','胃胀','脘腹胀满','胃脘胀满','脘腹痞满','胃脘胀痛'],
 'epigastric_pain':['胃痛','胃脘痛','胃脘疼痛','心下痛','胃脘刺痛','胃脘隐痛'],
 'abdominal_pain':['腹痛','腹中痛','小腹疼痛','少腹疼痛','腹部疼痛'],
 'lower_abdomen':['少腹急结','少腹疼痛','小腹疼痛','少腹坠痛'],
 'abdominal_fullness':['腹胀','腹部胀满','脘腹胀满','腹满','腹胀满'],
 'rigidity':['腹硬拒按','拒按','腹硬'],
 'mass_abdomen':['腹中包块','癥块','痞块','癥瘕'],
 'breast_distention':['乳房胀痛','乳胀','乳房胀满','经前乳胀'],
 'breast_mass':['乳房肿块','乳癖','乳腺增生','乳房结节'],
 'distending_pain':['胀痛','胀满疼痛'],
 'stabbing_pain':['刺痛','固定不移','痛如针刺'],
 'dull_pain':['隐痛','绵绵作痛'],
 'burning_pain':['灼痛','烧灼痛'],
 'cold_pain':['冷痛','遇寒痛甚','得温痛减'],
 # 饮食口味
 'bitter_mouth':['口苦','口苦咽干'],
 'dry_mouth':['口干','咽干','口燥','口干咽燥','口舌干燥','咽干口燥'],
 'thirst':['口渴','欲饮水','口干渴'],
 'thirst_cold':['口渴喜冷饮','喜冷饮','渴喜冷饮'],
 'thirst_no_drink':['口渴不欲饮','但欲漱水不欲咽'],
 'nausea':['恶心','泛恶','欲呕'],
 'vomiting':['呕吐','呕'],
 'dry_heave':['干呕'],
 'belching':['嗳气','打嗝','噫气'],
 'poor_appetite':['食欲不振','食欲减退','食欲不好','食少','纳差','纳呆','不思饮食','不欲饮食','食少纳呆','胃口差','胃口不好','没有胃口','不吃饭','不想吃饭','不爱吃饭','吃不下饭','吃不下'],
 'acid_reflux':['反酸','吞酸','泛酸'],
 'heartburn':['烧心','胃灼热','嘈心'],
 'no_taste':['口淡','口淡无味','口不知味'],
 'borborygmus':['肠鸣','腹中雷鸣'],
 'saliva':['吐涎沫','口水多','多涎'],
 'hiccup':['呃逆','哕'],
 'bad_breath':['口臭','口气秽臭'],
 'mouth_ulcer':['口腔溃疡','口疮','口舌生疮','口腔糜烂'],
 'gum_swelling':['牙龈肿痛','齿龈肿痛','牙龈红肿'],
 'toothache':['牙痛','齿痛','牙齿疼痛'],
 'throat_itch':['咽痒','咽喉痒'],
 'hoarseness':['声音嘶哑','声哑','失音','喉瘖'],
 'sore_throat':['咽痛','咽喉肿痛','咽喉疼痛','乳蛾','喉痹','咽干灼热'],
 'tonsil_swelling':['喉核红肿','扁桃体肿大','扁桃体炎'],
 'nasal':['鼻塞','流涕','鼻流清涕','鼻流浊涕','喷嚏','鼻痒'],
 'nasal_clear':['流清涕','鼻流清涕','清涕'],
 'nasal_yellow':['流黄涕','鼻流浊涕','黄涕'],
 'sneeze':['喷嚏','打喷嚏'],
 'eye_red':['目赤','目赤肿痛','眼红','结膜充血'],
 'blurred_vision':['视物昏花','视力模糊','视物模糊','目昏','眼花'],
 'eye_dry':['目睛干涩','眼干','目涩'],
 'photophobia':['畏光','羞明'],
 'tinnitus':['耳鸣','耳聋','听力下降','耳鸣耳聋'],
 'deafness':['耳聋','听力下降'],
 'ear_pain':['耳痛','耳肿疼痛'],
 # 二便
 'constipation':['便秘','大便不通','大便秘结','排便困难'],
 'hard_stool':['大便干硬','大便干燥','便干','大便干结'],
 'diarrhea':['腹泻','泄泻','下利','大便次数增多','水样便'],
 'loose_stool':['便溏','大便溏薄','大便稀溏','溏泄'],
 'mucus_stool':['大便黏液','脓血便','里急后重','黏液脓血便'],
 'dark_urine':['小便黄','尿黄','尿赤','小便短赤'],
 'clear_urine':['小便清长','尿清','夜尿清长'],
 'frequent_urine':['尿频','小便频数','夜尿多','夜尿频多'],
 'difficult_urine':['小便不利','排尿不畅','尿少','小便难'],
 'urinary_urgency':['尿急','小便急迫'],
 'urinary_pain':['尿痛','小便涩痛','尿道灼痛','尿赤涩痛'],
 'hematuria':['尿血','血尿'],
 'turbid_urine':['尿浊','小便浑浊','白浊'],
 'hemorrhoid':['痔疮','痔','内痔','外痔','混合痔'],
 'anal_pain':['肛门疼痛','肛痛'],
 'anal_itching':['肛门瘙痒','肛痒'],
 # 睡眠情志
 'insomnia':['失眠','不寐','入睡困难','睡眠差','睡卧不安','不得眠','难以入睡'],
 'dreamy_sleep':['多梦','梦多'],
 'irritability':['心烦','易怒','烦躁易怒','心烦易怒'],
 'restlessness':['烦躁','烦躁不安','坐立不安'],
 'depression':['情绪低落','抑郁','郁证','喜悲伤欲哭','心情抑郁'],
 'anxiety':['焦虑','紧张','心神不宁','心悸不安','易惊'],
 'forgetfulness':['健忘','记忆力减退','记忆减退'],
 'lethargy':['嗜睡','但欲寐','精神萎靡'],
 'delirium':['神昏','谵语','神志不清'],
 # 咳喘
 'cough':['咳嗽','咳','久咳','干咳','咳痰'],
 'wheezing':['喘息','气喘','喘促','哮喘','喘'],
 'white_sputum':['痰白','痰白清稀','咳痰清稀','痰稀','白痰'],
 'yellow_sputum':['痰黄','痰黄黏稠','黄痰','咳痰黄稠','痰稠'],
 'phlegm_much':['痰多','咳痰量多','痰涎壅盛'],
 'cough_dry':['干咳','干咳少痰','咳嗽少痰','无痰'],
 'short_breath':['短气','气短','气不足','动则气短'],
 'orthopnea':['喘不得卧','不能平卧','倚息不得卧'],
 # 其他
 'fatigue':['乏力','疲乏','神疲','倦怠','没力气','体倦','神疲乏力','气短乏力','倦怠乏力','全身乏力'],
 'weight_loss':['消瘦','形体消瘦','体重下降'],
 'jaundice':['黄疸','身目发黄','身黄','目黄'],
 'bleeding':['出血','衄血','便血','崩漏','咳血','吐血','咯血','尿血','皮下出血'],
 'menstrual':['月经不调','月经先后不定期','经期紊乱','月经量少','月经量多','闭经','痛经','崩漏'],
 'dysmenorrhea':['痛经','经行腹痛','经期腹痛'],
 'leukorrhea':['带下','带下量多','白带','黄带'],
 'leukorrhea_yellow':['带下色黄','黄带','带下黄稠','带下臭秽'],
 'leukorrhea_white':['带下色白','白带','带下清稀'],
 'menstruation_heavy':['月经量多','经量多','月经过多'],
 'menstruation_light':['月经量少','经量少','月经过少'],
 'menstrual_clots':['血块','经血色暗','经色紫暗','有血块'],
 'menstrual_dark':['经色紫暗','经色暗','色暗有块'],
 'menopause_symptoms':['更年期','围绝经期','烘热汗出','潮热汗出'],
 'itching':['皮肤瘙痒','瘙痒','身痒','皮肤痒','阴痒'],
 'rash':['皮疹','风疹','瘾疹','荨麻疹','皮肤红斑'],
 'eczema':['湿疹','湿疮','皮炎'],
 'acne':['痤疮','粉刺','青春痘'],
 'skin_dry':['皮肤干燥','肌肤干燥','脱屑'],
 'hair_loss':['脱发','头发脱落','须发早白','白发'],
 'spermatorrhea':['遗精','滑精','梦遗'],
 'impotence':['阳痿','勃起功能障碍'],
 'premature_ejaculation':['早泄'],
 'food_stagnation':['食积','积滞','停食','伤食','消化不良'],
 'night_crying':['夜啼','夜间哭闹'],
 'enuresis':['遗尿','尿床'],
 'motion_sickness':['晕车','晕船','眩晕呕吐'],
 'heat_sensation':['烦热','身热','烘热','五心烦热'],
 # 证候/疾病（低权重）
 'hypertension':['高血压','血压升高'],
 'diabetes':['糖尿病','消渴','血糖升高'],
 'hyperlipidemia':['高脂血症','血脂高','血脂异常'],
 'coronary_heart_disease':['冠心病','心绞痛','心肌缺血','心肌梗死'],
 'stroke':['中风','脑梗死','脑梗塞','脑血栓','中风恢复期','中风后遗症','半身不遂'],
 'rhinitis':['鼻炎','鼻窦炎','过敏性鼻炎'],
 'pharyngitis':['咽炎','喉炎','咽喉炎'],
 'bronchitis':['支气管炎','气管炎'],
 'asthma':['哮喘','喘息性支气管炎'],
 'gastritis':['胃炎','慢性胃炎','浅表性胃炎','萎缩性胃炎'],
 'peptic_ulcer':['消化性溃疡','胃溃疡','十二指肠溃疡'],
 'enteritis':['肠炎','结肠炎','慢性肠炎'],
 'hemorrhoid_disease':['痔疮','痔','内痔','外痔','混合痔'],
 'menstrual_disorder':['月经不调','月经先后不定期','闭经'],
 'pelvic_inflammation':['盆腔炎','附件炎','子宫内膜炎','宫颈炎'],
 'prostatitis':['前列腺炎','前列腺增生'],
 'arthritis':['关节炎','风湿性关节炎','类风湿性关节炎','骨关节炎'],
 'cervical_spondylosis':['颈椎病','颈肩综合征'],
 'lumbago':['腰肌劳损','腰椎间盘突出','腰痛'],
 'osteoporosis':['骨质疏松','骨质增生'],
 'psoriasis':['银屑病','白疕'],
 'cataract':['白内障'],
 'glaucoma':['青光眼'],
 'vision_fatigue':['视疲劳','眼疲劳'],
 'burns':['烧烫伤','烫伤','烧伤'],
 'trauma':['跌打损伤','跌扑损伤','扭伤','软组织挫伤','骨折'],
 'sore_throat_disease':['扁桃体炎','咽喉炎'],
}


# 补充药典中成药适应证的高频表述（2026-11 补）
SYMPTOM_TERMS.update({
 'fatigue': SYMPTOM_TERMS['fatigue'] + ['体弱','四肢无力','面色萎黄','面色苍白','面黄','全身乏力','神疲乏力','倦怠乏力'],
 'sore_throat': SYMPTOM_TERMS['sore_throat'] + ['喉痹','乳蛾','咽喉肿痛','咽喉疼痛','喉核红肿'],
 'eye_red': SYMPTOM_TERMS['eye_red'] + ['风热火眼','眼睛红肿','眼睛红肿痛痒','眼睑红烂','沙眼','角膜炎','结膜炎','目赤肿痛'],
 'eye_dry': SYMPTOM_TERMS['eye_dry'] + ['眼干','目涩','目睛干涩'],
 'blurred_vision': SYMPTOM_TERMS['blurred_vision'] + ['视物不清','突然不见','内障目暗','视网膜静脉阻塞','视力下降'],
 'tearing': ['流泪','迎风流泪','溢泪'],
 'fever': SYMPTOM_TERMS['fever'] + ['瘟疫','流行性感冒','流感','乙型脑炎','热病发烧','新久热','血热'],
 'diarrhea': SYMPTOM_TERMS['diarrhea'] + ['痢疾'],
 'hypochondriac': SYMPTOM_TERMS['hypochondriac'] + ['肝区疼痛','肝脏肿大','肝炎'],
 'jaundice': SYMPTOM_TERMS['jaundice'] + ['黄疸型肝炎'],
 'cough': SYMPTOM_TERMS['cough'] + ['肺热咳嗽','顿咳'],
 'yellow_sputum': SYMPTOM_TERMS['yellow_sputum'] + ['痰中带脓','脓痰','痰黄稠厚'],
 'epigastric_pain': SYMPTOM_TERMS['epigastric_pain'] + ['脘腹疼痛','脘腹冷痛','心胃气痛','肚痛'],
 'cold_pain': SYMPTOM_TERMS['cold_pain'] + ['寒凝气滞','脘腹冷痛'],
 'joint_pain': SYMPTOM_TERMS['joint_pain'] + ['痹病','风湿骨痛','关节四肢疼痛','筋骨疼痛'],
 'sore_limbs': SYMPTOM_TERMS['sore_limbs'] + ['四肢疼痛','肌肉酸麻','四肢酸麻'],
 'spasm': SYMPTOM_TERMS['spasm'] + ['筋脉拘挛','拘挛'],
 'numbness': SYMPTOM_TERMS['numbness'] + ['肌肉酸麻'],
 'urinary_pain': SYMPTOM_TERMS['urinary_pain'] + ['小便热痛','尿道灼热'],
 'mouth_ulcer': SYMPTOM_TERMS['mouth_ulcer'] + ['口腔炎症'],
 'breast_mass': SYMPTOM_TERMS['breast_mass'] + ['乳岩','乳房肿块'],
 'trauma': SYMPTOM_TERMS['trauma'] + ['闪腰岔气','挫伤','创伤','跌扑肿痛','跌打肿痛','跌打损伤','跌扑损伤'],
 'bleeding': SYMPTOM_TERMS['bleeding'] + ['创伤出血'],
 'acne': SYMPTOM_TERMS['acne'] + ['粉刺','酒齄'],
 'sores': ['疮疡','痈疽','疔疮','无名肿毒','热疖','痈毒','乳痈','肿毒','溃疡','疮口','疮疖'],
 'lymph_node': ['瘰疬','淋巴结肿大','皮下结块','颈部肿块'],
 'goiter': ['瘿瘤','甲状腺肿大','瘿病'],
 'subcutaneous_mass': ['阴疽','皮下肿硬','多发性脓肿','皮下肿块'],
 'chilblain': ['冻疮'],
 'melasma': ['黄褐斑','酒齄鼻','色斑'],
 'pale_complexion': ['面色萎黄','面色苍白','面黄'],
 # 证型画像/问诊选项里用到、但旧词表缺的条目
 'prolapse': ['脱肛','子宫脱垂','内脏下垂','脏器下垂'],
 'throat_globus': ['咽中异物感','梅核气','咽中如有炙脔'],
 'muscle_twitch': ['肌肉跳动','筋惕肉瞤'],
 'qi_rush': ['气从少腹上冲','气上冲胸','奔豚'],
 'lower_abdomen_throb': ['脐下悸动','脐下悸','脐下跳动'],
 'heat_sensation': ['烦热','烘热','一阵阵发热','身热'],
 'worse_cold': ['遇冷加重','受凉加重','遇寒加重'],
 'worse_heat': ['遇热加重','受热加重'],
 'worse_emotion': ['情绪波动时加重','生气后加重','情志不畅加重'],
 'worse_fatigue': ['劳累后加重','疲劳加重'],
 'worse_food': ['进食后加重','饭后加重'],
 'no_fever': ['不发热','体温正常'],
})

SYNDROME_TERMS = {
 '风寒':['风寒','外感风寒','风寒感冒','风寒束表','风寒袭肺','风寒犯肺','风寒湿痹','风寒阻络'],
 '风热':['风热','外感风热','风热感冒','风热犯肺','风热上攻','风热外束','风热壅盛'],
 '暑湿':['暑湿','暑热','中暑','伤暑'],
 '湿热':['湿热','湿热下注','湿热蕴结','湿热内蕴','大肠湿热','肝胆湿热','膀胱湿热','湿热瘀阻','湿热壅盛','脾胃湿热'],
 '湿毒':['湿毒','湿毒蕴肤','湿毒浸淫','湿热毒'],
 '热毒':['热毒','火毒','热毒壅盛','热毒血瘀','热毒内盛','热毒炽盛','热毒蕴结','火毒内盛'],
 '痰热':['痰热','痰热壅肺','痰热内扰','痰热咳嗽','痰热阻肺'],
 '痰湿':['痰湿','痰浊','痰湿内阻','痰湿中阻','痰浊阻遏','痰湿阻络','痰浊蒙窍'],
 '寒湿':['寒湿','寒湿困脾','寒湿痹阻','寒湿阻络'],
 '风湿':['风湿','风湿痹阻','风寒湿痹','风湿瘀阻','风湿阻络'],
 '血瘀':['血瘀','瘀血','瘀阻','瘀滞','瘀血阻络','心血瘀阻','气滞血瘀','气虚血瘀','痰瘀阻络','寒凝血瘀','瘀血阻滞'],
 '气滞':['气滞','肝气郁结','肝郁气滞','气机不畅','肝郁','气滞血瘀'],
 '食积':['食积','食滞','积滞','停食','伤食','食积化热'],
 '气虚':['气虚','脾肺气虚','肺气虚','脾气虚','中气不足','气虚血瘀','气虚水停'],
 '血虚':['血虚','气血两虚','气血不足','心脾两虚','气血亏虚','血虚生风'],
 '阴虚':['阴虚','肾阴虚','肝肾阴虚','肺阴虚','胃阴虚','阴虚火旺','气阴两虚','心肾阴虚','阴虚阳亢'],
 '阳虚':['阳虚','肾阳虚','脾肾阳虚','脾阳虚','心阳虚','命门火衰','阳虚水泛'],
 '气阴两虚':['气阴两虚','气阴亏虚'],
 '脾虚':['脾虚','脾胃虚弱','脾失健运','脾肾两虚','脾胃气虚','脾虚湿盛'],
 '肾虚':['肾虚','肾亏','肾精不足','肾气不固','肝肾不足','肝肾亏虚','肾气亏虚'],
 '肝郁':['肝郁','肝气郁结','肝郁脾虚','肝郁气滞','肝郁化火'],
 '肝火':['肝火','肝火上炎','肝经郁热'],
 '心火':['心火','心火上炎','心火亢盛'],
 '心神不宁':['心神不宁','心神不安','心胆气虚','心肾不交','心血不足','心神失养'],
 '肺热':['肺热','肺热咳嗽','肺胃热盛','肺胃蕴热','肺经热盛'],
 '肺燥':['肺燥','燥热','燥邪犯肺','肺阴不足','肺燥咳嗽'],
 '胃热':['胃热','胃火','胃火上炎','脾胃湿热','胃热炽盛'],
 '胃寒':['胃寒','脾胃虚寒','中焦虚寒','寒凝胃脘','胃阳虚'],
 '气郁':['气郁','情志不畅','情志不遂'],
 '气虚血瘀':['气虚血瘀'],
 '阴虚火旺':['阴虚火旺'],
 '冲任不调':['冲任不调','冲任失调','冲任虚寒'],
 '乳癖':['乳癖','乳腺增生'],
 '消渴':['消渴','糖尿病'],
 '胸痹':['胸痹','冠心病','心绞痛','心肌缺血'],
 '中风':['中风','脑梗死','脑梗塞','脑血栓','中风恢复期','中风后遗症'],
 '眩晕':['眩晕','头晕'],
 '头痛':['头痛','偏头痛','头风'],
 '失眠':['失眠','不寐'],
 '郁证':['郁证','抑郁','焦虑'],
 '痹证':['痹证','痹病','关节疼痛','风湿性关节炎','类风湿'],
 '淋证':['淋证','尿路感染','前列腺炎','膀胱炎'],
 '带下':['带下','盆腔炎','附件炎','阴道炎','宫颈炎'],
 '月经不调':['月经不调','痛经','闭经','崩漏'],
 '湿疹':['湿疹','湿疮','皮炎'],
 '痤疮':['痤疮','粉刺'],
 '银屑病':['银屑病','白疕'],
 '鼻炎':['鼻炎','鼻窦炎','过敏性鼻炎'],
 '咽炎':['咽炎','喉炎','扁桃体炎'],
 '牙痛':['牙痛','齿痛','牙龈肿痛'],
 '口疮':['口疮','口腔溃疡'],
 '目疾':['目赤','视物昏花','白内障','青光眼','视疲劳','干眼'],
 '耳鸣':['耳鸣','耳聋'],
 '咳嗽':['咳嗽','咳喘','支气管炎'],
 '哮喘':['哮喘','喘息','喘证'],
 '胃痛':['胃痛','胃脘痛','胃炎','消化性溃疡'],
 '腹泻':['腹泻','泄泻','肠炎'],
 '便秘':['便秘','大便不通'],
 '痔疮':['痔疮','痔','肛裂'],
 '跌打':['跌打损伤','跌扑','扭伤','软组织挫伤','骨折'],
 '烧烫伤':['烧烫伤','烫伤','烧伤'],
 '疮疡':['疮疡','痈疽','疔疮','无名肿毒'],
 '肿瘤':['肿瘤','癌','放化疗'],

 '肝郁脾虚':['肝郁脾虚'],
 '心脾两虚':['心脾两虚'],
 '脾肾两虚':['脾肾两虚','脾肾阳虚'],
 '肺肾两虚':['肺肾两虚'],
 '肝肾阴虚':['肝肾阴虚'],
 '气阴两虚':['气阴两虚'],
 '气血两虚':['气血两虚'],
 '阴虚火旺':['阴虚火旺'],
 '肝阳上亢':['肝阳上亢'],
 '痰瘀阻络':['痰瘀阻络'],
 '气虚血瘀':['气虚血瘀'],
 '湿热下注':['湿热下注'],
 '寒湿困脾':['寒湿困脾'],
 '脾胃虚寒':['脾胃虚寒'],
 '肾阴亏损':['肾阴亏损','肾阴不足'],
 '肾阳不足':['肾阳不足','肾阳虚'],
 '心肾不交':['心肾不交'],
 '心火亢盛':['心火亢盛'],
 '肺胃热盛':['肺胃热盛'],
 '风热犯肺':['风热犯肺'],
 '风寒袭肺':['风寒袭肺'],
 '痰热壅肺':['痰热壅肺'],
 '肝火上炎':['肝火上炎'],
 '肝气郁结':['肝气郁结'],
}

# 合并 patterns.py 里补充的证型词条（气血两亏、心脾不足、肝胃不和等），
# 否则这些写法抽不到证型，方证只剩几个症状在裸奔。
for _tag, _terms in SYNDROME_TERMS_EXTRA.items():
    _merged = list(SYNDROME_TERMS.get(_tag, []))
    for _t in _terms:
        if _t not in _merged:
            _merged.append(_t)
    SYNDROME_TERMS[_tag] = _merged

# ── 条目指标抽取 ────────────────────────────────────────────────
TERM_INDEX=[]
for sid,terms in SYMPTOM_TERMS.items():
    for t in terms:
        TERM_INDEX.append((t,sid))
for tag,terms in SYNDROME_TERMS.items():
    for t in terms:
        TERM_INDEX.append((t,'S:'+tag))
TERM_INDEX.sort(key=lambda x:len(x[0]),reverse=True)

COMPOUND_TERMS = {
 '恶寒发热':['aversion_cold','fever'], '发热恶寒':['fever','aversion_cold'],
 '畏寒发热':['chill_body','fever'], '头晕目眩':['dizziness'], '头晕耳鸣':['dizziness','tinnitus'],
 '腰膝酸软':['back_ache','knee_sore'], '腰膝酸痛':['back_ache','knee_sore'],
 '胸胁苦满':['hypochondriac','chest_oppression'], '胸胁胀痛':['hypochondriac','distending_pain'],
 '脘腹胀满':['epigastric_distention','abdominal_fullness'], '胃脘胀痛':['epigastric_distention','epigastric_pain'],
 '大便秘结':['constipation','hard_stool'], '大便干结':['constipation','hard_stool'],
 '小便短赤':['dark_urine','urinary_pain'], '尿赤涩痛':['dark_urine','urinary_pain'],
 '带下量多':['leukorrhea'], '带下色黄':['leukorrhea','leukorrhea_yellow'], '带下色白':['leukorrhea','leukorrhea_white'],
 '月经量少':['menstruation_light'], '月经量多':['menstruation_heavy'],
 '神疲乏力':['fatigue'], '气短乏力':['short_breath','fatigue'],
 '心悸失眠':['palpitation','insomnia'], '失眠多梦':['insomnia','dreamy_sleep'],
 '视物昏花':['blurred_vision'], '咽喉肿痛':['sore_throat'], '鼻塞流涕':['nasal'],
 '咳嗽咳痰':['cough','phlegm_much'], '关节疼痛':['joint_pain'], '肢体麻木':['numbness'],
}
SYNDROME_COMPONENTS = {
 '肝郁脾虚':['肝郁','脾虚'], '心脾两虚':['血虚','脾虚','心神不宁','心血虚'],
 '脾肾两虚':['脾虚','肾虚'], '肺肾两虚':['肺虚','肾虚'], '肝肾阴虚':['阴虚','肾虚','肝阴不足','肾阴亏损'],
 '气阴两虚':['气虚','阴虚'], '气血两虚':['气虚','血虚'], '阴虚火旺':['阴虚','虚火'],
 '肝阳上亢':['阴虚'], '痰瘀阻络':['痰湿','血瘀'], '气虚血瘀':['气虚','血瘀'],
 '湿热下注':['湿热'], '寒湿困脾':['寒湿','脾虚'], '脾胃虚寒':['胃寒','脾虚','脾阳虚','胃阳虚'],
 '肾阴亏损':['阴虚','肾虚'], '肾阳不足':['阳虚','肾虚'], '心肾不交':['心神不宁','肾虚','心阴亏虚','肾阴亏损','阴虚'],
 '心火亢盛':['心火'], '肺胃热盛':['肺热','胃热'], '风热犯肺':['风热','肺热'],
 '风寒袭肺':['风寒'], '痰热壅肺':['痰热','肺热'], '肝火上炎':['肝火'], '肝气郁结':['肝郁','气滞'],
}
for _tag, _parts in SYNDROME_COMPONENTS_EXTRA.items():
    _merged = list(SYNDROME_COMPONENTS.get(_tag, []))
    for _p in _parts:
        if _p not in _merged:
            _merged.append(_p)
    SYNDROME_COMPONENTS[_tag] = _merged

def canonical_pattern(tag):
    """把「气血两亏」等写法归一为「气血两虚」。"""
    tag = PATTERN_ALIASES.get(tag, tag)
    return PATTERN_ALIASES.get(tag, tag)

DISEASE_TAGS = {'消渴','胸痹','中风','眩晕','头痛','失眠','郁证','痹证','淋证','带下','月经不调','湿疹','痤疮','银屑病','鼻炎','咽炎','牙痛','口疮','目疾','耳鸣','咳嗽','哮喘','胃痛','腹泻','便秘','痔疮','跌打','烧烫伤','疮疡','肿瘤'}

def match_terms(text):
    """症状最长匹配 + 复合短语展开；证型在此之上单独处理。"""
    if not text: return []
    hits=[]
    occupied=[False]*len(text)
    # 先处理复合短语（占用），保证「恶寒发热」同时落到两个症状
    for phrase,ids in sorted(COMPOUND_TERMS.items(),key=lambda kv:-len(kv[0])):
        start=0
        while True:
            i=text.find(phrase,start)
            if i<0: break
            if not any(occupied[i:i+len(phrase)]):
                for j in range(i,i+len(phrase)): occupied[j]=True
                for sid in ids: hits.append((i,phrase,sid))
            start=i+1
    for term,sid in TERM_INDEX:
        start=0
        while True:
            i=text.find(term,start)
            if i<0: break
            if not any(occupied[i:i+len(term)]):
                for j in range(i,i+len(term)): occupied[j]=True
                hits.append((i,term,sid))
            start=i+1
    hits.sort()
    return hits

DISEASE_LIKE = {
 'hypertension','diabetes','hyperlipidemia','coronary_heart_disease','stroke',
 'rhinitis','pharyngitis','bronchitis','asthma','gastritis','peptic_ulcer',
 'enteritis','hemorrhoid_disease','menstrual_disorder','pelvic_inflammation',
 'prostatitis','arthritis','cervical_spondylosis','lumbago','osteoporosis',
 'psoriasis','cataract','glaucoma','vision_fatigue','cancer',
}

def expand_pattern_tags(tags):
    """复合证型 → 自身 + 可参与打分的子证型（去重、保序）。"""
    out=[]
    for tag in tags:
        tag=canonical_pattern(tag)
        for part in [tag]+SYNDROME_COMPONENTS.get(tag,[]):
            part=canonical_pattern(part)
            if part not in out:
                out.append(part)
    return out

def extract_pattern_tags(text, with_specific=False):
    """从功能主治原文抽证型；允许证型词与症状词重叠。

    with_specific=True 时返回 (specific, expanded)：
      · specific 只含原文直接命中的证型（如「气血两虚」「心脾两虚」）；
      · expanded 再把复合证型拆成子证型（气虚/血虚/脾虚），供打分匹配。
    证型画像只用 specific，避免每个气血两虚方都被气虚/血虚的泛症状灌满。
    """
    # 「微恶风寒/恶风寒/畏风寒」是症状，不是风寒证；不先去掉会让风热感冒方
    # 被误标成风寒（同一 formKey 还会传染给同方其他剂型）。
    text = text.replace('微恶风寒', '微恶风').replace('恶风寒', '恶风').replace('畏风寒', '畏风')
    tags=[]
    for tag,terms in SYNDROME_TERMS.items():
        if any(t in text for t in terms):
            tags.append(tag)
    specific=[]
    for tag in tags:
        tag=canonical_pattern(tag)
        if tag not in specific:
            specific.append(tag)
    expanded=expand_pattern_tags(tags)
    return (specific,expanded) if with_specific else expanded

def fallback_patterns(text, with_specific=False):
    """原文只有功能、没有明确证型时，从功能词反推证型。"""
    tags=[]
    for pattern,rules in FUNCTION_PATTERN_RULES:
        if re.search(pattern,text):
            for tag in rules:
                tag=canonical_pattern(tag)
                if tag not in tags:
                    tags.append(tag)
    specific=list(tags)
    expanded=expand_pattern_tags(tags)
    return (specific,expanded) if with_specific else expanded

def derive(entry):
    """抽取一首中成药的功能主治方证指标 + 证型。

    返回 (indicators, syndromes, patterns, specific)：
      · indicators 只含原文抽到的症状，带 src='text'；
      · patterns 是全部证型标签（含复合证型拆出的子证型），供打分/匹配；
      · specific 是原文直接命中的证型，供证型画像使用。
    证型画像症状由 apply_pattern_profiles() 在第二遍补入。
    """
    name=entry.get('name') or ''
    func=(entry.get('functions') or '').strip()
    ind=(entry.get('indications') or '').strip()
    text=func+'。'+ind
    hits=match_terms(text)
    # 症见之后的内容权重更高；功能句里的症状权重最低
    zj=text.find('症见')
    ind_start=len(func)+1 if func else 0
    weights={}
    for pos,term,sid in hits:
        if sid.startswith('S:'):
            continue
        w=1.0
        if zj>=0 and pos>zj:
            w=2.0
        elif pos>=ind_start:
            w=1.5
        if term in name:
            w=min(2.5,w+0.5)
        if sid in DISEASE_LIKE:
            w=min(w,1.0)
        weights[sid]=max(weights.get(sid,0),w)
    ranked=sorted(weights.items(),key=lambda kv:-kv[1])
    indicators=[{'id':k,'w':round(v,1),'src':'text'} for k,v in ranked[:10]]

    specific,syndromes=extract_pattern_tags(text, with_specific=True)
    override=ENTRY_PATTERN_OVERRIDES.get(name)
    if override:
        # 极少数方名/功能词会误导自动抽取（如姜酊「驱风」并不是风邪证），
        # 人工指定优先。
        specific=list(override)
        syndromes=expand_pattern_tags(specific)
    elif not [x for x in specific if x not in DISEASE_TAGS]:
        # 只抽到病名（跌打、肿瘤、月经不调…）不算证型；改用功能词反推。
        # 三七片「散瘀止血」应落到血瘀，而不是把病名当成证型去拉一串无关症状。
        fb_specific,fb_syndromes=fallback_patterns(text, with_specific=True)
        if fb_syndromes:
            specific,syndromes=fb_specific,fb_syndromes
    patterns=[x for x in syndromes if x not in DISEASE_TAGS] or list(syndromes)
    specific=[x for x in specific if x not in DISEASE_TAGS] or list(specific)
    if not patterns:
        patterns=['其他']
    if not specific:
        specific=list(patterns)
    return indicators,syndromes,patterns,specific

def apply_pattern_profiles(indicators, patterns, profiles):
    """把证型画像里的主症/兼症补入 indicators，并返回证型来源的指标 id。

    · key 症权重 2.5，support 权重 1.5；
    · 原文已有同一症状时只升不降，保留原文权重；
    · 返回的 pattern_ids 用于审计「每个证型都有对应症状入库」。
    """
    out=[dict(i) for i in indicators]
    by_id={i['id']:i for i in out}
    pattern_ids=[]
    def bump(sid,weight):
        if sid not in SYMPTOM_TERMS:
            return
        if sid in by_id:
            item=by_id[sid]
            # 原文已有该症状时保留 src（text/core/function），只加 pattern 标记；
            # 这样运行时能分开「本方原文主治」与「证型画像补入」两套证据。
            # 即使原文权重已经更高（核心方常见），也要标记它同时被证型画像支持。
            item['pattern']=True
            if weight>item.get('w',0):
                item['w']=weight
        else:
            item={'id':sid,'w':weight,'src':'pattern','pattern':True}
            out.append(item)
            by_id[sid]=item
        if sid not in pattern_ids:
            pattern_ids.append(sid)
    for tag in patterns:
        prof=profiles.get(tag) or {}
        for sid in prof.get('key',[]):
            bump(sid,2.5)
        for sid in prof.get('support',[]):
            bump(sid,1.5)
    return out,pattern_ids

def build_pattern_profiles(rows):
    """人工画像优先；没有人工画像的证型，用全库共现统计补一个。

    统计指标：该证型条目里出现的频率 × 相对全库的 lift，取前 3 主症 / 3 兼症。
    这样即使某个冷门证型只在两三首方里出现，也能自动拥有证型症状，
    而不是像旧数据那样 patterns=[]、只能拿几个泛症状裸奔。
    """
    from collections import Counter, defaultdict
    n=len(rows)
    global_counts=Counter()
    for r in rows:
        for ind in r.get('baseIndicators') or []:
            if ind['id'] in NON_PROFILE_IDS:
                continue
            global_counts[ind['id']]+=1
    members=defaultdict(list)
    for r in rows:
        for p in set(r.get('specificPatterns') or r.get('patterns') or []):
            members[p].append(r)
    stats={}
    for p,group in members.items():
        n_p=len(group)
        if n_p<2:
            continue
        counts=Counter()
        for r in group:
            for ind in r.get('baseIndicators') or []:
                if ind['id'] in NON_PROFILE_IDS:
                    continue
                counts[ind['id']]+=1
        scored=[]
        for sid,count in counts.items():
            if count/n_p < 0.25:
                continue
            lift=((count+0.5)/n_p)/((global_counts[sid]+0.5)/n)
            scored.append((lift*math.sqrt(count),sid))
        scored.sort(reverse=True)
        key=[sid for _,sid in scored[:3]]
        support=[sid for _,sid in scored[3:6]]
        if key:
            stats[p]={'key':key,'support':support}
    # 人工画像覆盖统计画像；没有统计的证型用人工；两者都没有的，回落到本方原文主症
    profiles={}
    for tag,prof in PATTERN_PROFILE.items():
        profiles[tag]={'key':list(prof.get('key',[])),'support':list(prof.get('support',[]))}
    for tag,prof in stats.items():
        profiles.setdefault(tag,prof)
    for p,group in members.items():
        if p in profiles:
            continue
        own=[]
        for ind in sorted(group[0].get('baseIndicators') or [],key=lambda i:-i['w']):
            if ind['id'] not in NON_PROFILE_IDS and ind['id'] not in own:
                own.append(ind['id'])
        if own:
            profiles[p]={'key':own[:3],'support':own[3:6]}
    return profiles

def infer_syndromes(case):
    pos=set(case.get('symptoms',[])+case.get('tongue',[])+case.get('pulse',[]))
    cond=set(case.get('conditions',[]))
    out=[]
    def has(*ids): return all(x in pos for x in ids)
    def any_(*ids): return any(x in pos for x in ids)
    cold_signs=sum(1 for x in ('aversion_cold','chill_body','cold_limbs','no_sweat','nasal_clear','white_sputum','clear_urine','loose_stool') if x in pos)
    heat_signs=sum(1 for x in ('fever','sore_throat','yellow_sputum','nasal_yellow','thirst_cold','dark_urine','constipation','tongue_red','coat_yellow','pulse_rapid') if x in pos)
    def_tag=sum(1 for x in ('tongue_pale','coat_thin_white','pulse_weak','pulse_deep','pulse_thin','pulse_deficient') if x in pos)
    if any_('aversion_cold','chill_body') and any_('nasal_clear','no_sweat','white_sputum','pulse_float','pulse_tight') and cold_signs>=2:
        out.append('风寒')
    if any_('fever','low_grade_fever') and any_('sore_throat','yellow_sputum','nasal_yellow','thirst_cold') and any_('tongue_red','coat_yellow','pulse_rapid') and heat_signs>=2:
        out.append('风热')
    if any_('nausea','vomiting','diarrhea') and any_('heavy_body','dizziness') and has('fever'):
        out.append('暑湿')
    damp_signs=sum(1 for x in ('coat_yellow_greasy','pulse_slippery','heavy_body','yellow_sputum','leukorrhea_yellow','eczema','urinary_pain','dark_urine') if x in pos)
    if damp_signs>=2 and heat_signs>=2 and any_('yellow_sputum','leukorrhea_yellow','dark_urine','eczema','urinary_pain'):
        out.append('湿热')
    if any_('yellow_sputum','phlegm_much') and any_('fever','sore_throat','tongue_red','coat_yellow') and any_('yellow_sputum','phlegm_much'):
        out.append('痰热')
    if any_('white_sputum','phlegm_much','heavy_body','dizziness') and any_('coat_white_greasy','pulse_slippery') and not any_('yellow_sputum','tongue_red','coat_yellow'):
        out.append('痰湿')
    if any_('fatigue','short_breath','spontaneous_sweat') and any_('tongue_pale','pulse_weak','pulse_deficient'):
        out.append('气虚')
    if any_('dizziness','palpitation','insomnia','numbness') and any_('tongue_pale','pulse_thin'):
        out.append('血虚')
    yin_specific=sum(1 for x in ('night_sweat','hot_palms','tidal_fever','tinnitus','blurred_vision') if x in pos)
    if yin_specific>=1 and any_('tongue_red','coat_none','pulse_thin','pulse_rapid') and any_('night_sweat','hot_palms','tidal_fever','dry_mouth','tinnitus','blurred_vision'):
        out.append('阴虚')
    if any_('chill_body','cold_limbs','clear_urine','diarrhea') and any_('tongue_pale','pulse_deep','pulse_weak') and def_tag>=1:
        out.append('阳虚')
    if any_('hypochondriac','chest_oppression','irritability','breast_distention') and any_('pulse_wiry',):
        out.append('气滞')
    if any_('stabbing_pain','mass_abdomen','menstrual_clots','tongue_purple','pulse_rough'):
        out.append('血瘀')
    if any_('acid_reflux','belching','abdominal_fullness','poor_appetite','food_stagnation') and any_('coat_yellow_greasy','coat_white_greasy'):
        out.append('食积')
    if any_('hypochondriac','irritability','depression') and any_('pulse_wiry',):
        out.append('肝郁')
    if any_('poor_appetite','loose_stool','fatigue') and any_('tongue_pale','tongue_teeth','pulse_weak'):
        out.append('脾虚')
    if any_('back_ache','waist_sore','tinnitus','night_sweat','cold_limbs') and any_('tongue_pale','tongue_red','pulse_deep','pulse_weak','pulse_thin'):
        out.append('肾虚')
    if has('cough') and any_('yellow_sputum','phlegm_much') and any_('sore_throat','fever','tongue_red','coat_yellow'):
        out.append('肺热')
    if any_('epigastric_pain','heartburn','acid_reflux') and any_('tongue_red','coat_yellow','pulse_rapid') and any_('dry_mouth','bitter_mouth','thirst'):
        out.append('胃热')
    if any_('epigastric_pain','cold_pain') and any_('aversion_cold','chill_body','tongue_pale'):
        out.append('胃寒')
    if any_('insomnia','palpitation','anxiety') and any_('tongue_red','pulse_thin','pulse_rapid'):
        out.append('心神不宁')
    if any_('fatigue','dizziness','palpitation') and any_('tongue_pale','pulse_weak','pulse_thin'):
        if '气虚' not in out: out.append('气虚')
        if '血虚' not in out: out.append('血虚')
    if any_('face_red','eye_red','bitter_mouth') and any_('irritability','headache','dizziness') and any_('pulse_wiry','pulse_rapid','tongue_red','coat_yellow'):
        out.append('肝火')
    if any_('dizziness','headache') and any_('irritability','face_red','bitter_mouth') and any_('pulse_wiry','pulse_rapid'):
        out.append('肝阳上亢')
    if any_('chest_pain','chest_oppression') and any_('stabbing_pain','tongue_purple','pulse_rough'):
        out.append('胸痹')
    if any_('stroke') or 'stroke' in cond:
        out.append('中风')
    return list(dict.fromkeys(out))

DOMAIN_RULES={
 '妇科':['月经','带下','痛经','闭经','崩漏','妊娠','产后','乳癖','乳房','更年期','盆腔炎','附件炎','子宫','宫颈'],
 '儿科':['小儿','儿童','婴儿','夜啼','遗尿','疳积'],
 '皮肤':['皮疹','湿疹','痤疮','瘙痒','银屑病','荨麻疹','皮炎','疮疡','疥癣','白疕'],
 '骨伤':['跌打','扭伤','骨折','关节','颈肩','颈椎','腰椎','腰腿','痹痛','骨质增生','骨质疏松','腰肌劳损'],
 '五官':['目赤','视物','白内障','青光眼','耳鸣','耳聋','鼻炎','鼻窦','咽炎','喉炎','扁桃体','牙痛','口腔溃疡','口疮'],
 '泌尿':['小便','尿频','尿急','尿痛','淋证','前列腺','水肿','肾炎'],
 '消化':['胃','肠','腹泻','便秘','食欲','胁痛','黄疸','肝','胆','积滞','食积'],
 '心脑':['胸痹','心悸','心绞痛','冠心病','高血压','中风','脑','眩晕','头痛'],
 '呼吸':['感冒','发热','咳嗽','咳喘','哮喘','痰','咽痛','鼻塞'],
 '神志':['失眠','抑郁','焦虑','健忘','心神','烦躁'],
 '外科':['痔','肛','烧伤','烫伤','疮','痈','疔','肿毒'],
}

def domain_of(entry):
    text=(entry.get('name','')+' '+(entry.get('functions') or '')+' '+(entry.get('indications') or ''))
    best='其他'; score=0
    for dom,words in DOMAIN_RULES.items():
        s=sum(1 for w in words if w in text)
        if s>score: score=s; best=dom
    return best

SOFT_EQUIV = {
 'hypochondriac':['distending_pain','chest_oppression'],
 'distending_pain':['hypochondriac'],
 'dysmenorrhea':['menstrual','menstrual_clots','lower_abdomen'],
 'menstrual':['dysmenorrhea','menstruation_light','menstruation_heavy','menstrual_clots'],
 'menstruation_light':['menstrual'],
 'menstruation_heavy':['menstrual'],
 'menstrual_clots':['dysmenorrhea','menstrual'],
 'insomnia':['dreamy_sleep'],
 'dreamy_sleep':['insomnia'],
 'nasal':['nasal_clear','nasal_yellow','sneeze'],
 'nasal_clear':['nasal'],
 'nasal_yellow':['nasal'],
 'cough':['phlegm_much','cough_dry'],
 'phlegm_much':['cough','yellow_sputum','white_sputum'],
 'yellow_sputum':['phlegm_much'],
 'white_sputum':['phlegm_much'],
 'sore_throat':['throat_itch','tonsil_swelling'],
 'diarrhea':['loose_stool'],
 'loose_stool':['diarrhea'],
 'constipation':['hard_stool'],
 'hard_stool':['constipation'],
 'back_ache':['knee_sore','waist_sore'],
 'knee_sore':['back_ache'],
 'waist_sore':['back_ache'],
 'fatigue':['short_breath'],
 'short_breath':['fatigue'],
 'dry_mouth':['thirst'],
 'thirst':['dry_mouth'],
 'aversion_cold':['chill_body'],
 'chill_body':['aversion_cold'],
 'joint_pain':['joint_red','joint_cold'],
 'joint_red':['joint_pain'],
 'joint_cold':['joint_pain'],
 'night_sweat':['hot_palms'],
 'hot_palms':['night_sweat'],
 'acid_reflux':['heartburn'],
 'heartburn':['acid_reflux'],
 'leukorrhea':['leukorrhea_yellow','leukorrhea_white'],
 'leukorrhea_yellow':['leukorrhea'],
 'leukorrhea_white':['leukorrhea'],
 'fever':['low_grade_fever'],
 'tinnitus':['deafness'],
 'deafness':['tinnitus'],
 'breast_distention':['breast_mass'],
 'breast_mass':['breast_distention'],
 'epigastric_distention':['abdominal_fullness'],
 'abdominal_fullness':['epigastric_distention'],
 'epigastric_pain':['epigastric_distention'],
 'palpitation':['insomnia'],
 'irritability':['restlessness'],
 'restlessness':['irritability'],
 'depression':['irritability'],
}

def score_case(case, entries):
    cs=set(case.get('symptoms',[])+case.get('conditions',[]))
    syn=set(infer_syndromes(case))
    domains=set(case.get('domains',[]))
    rows=[]
    for e in entries:
        inds=e.get('indicators') or []
        if len(inds)<2: continue
        total=sum(i['w'] for i in inds)
        core=sorted(inds,key=lambda i:-i['w'])[:3]
        ctotal=sum(i['w'] for i in core)
        matched=[]
        hit=0.0
        for i in inds:
            if i['id'] in cs:
                matched.append(i); hit+=i['w']
            else:
                for alt in SOFT_EQUIV.get(i['id'],[]):
                    if alt in cs:
                        matched.append({**i,'soft':True}); hit+=i['w']*0.6; break
        if len(matched)<2 and not any(i['w']>=2.5 for i in matched): continue
        if hit < 3: continue
        chit=0.0
        for c in core:
            if c['id'] in cs: chit+=c['w']
            else:
                for alt in SOFT_EQUIV.get(c['id'],[]):
                    if alt in cs: chit+=c['w']*0.6; break
        coreRatio=chit/ctotal if ctotal else 0
        coverage=hit/(total if e.get('core') else max(total,6))
        esyn=set(e.get('patterns') or [])
        inter=syn&esyn
        synRatio=len(inter)/len(syn|esyn) if (syn and esyn) else 0
        patternCoverage=len(inter)/len(syn) if syn else 0
        dom=e.get('domain')
        domainBonus=0.04 if dom in domains else 0
        domainPenalty=0.04 if (dom and domains and dom not in domains) else 0
        matchQuality=min(1,len(matched)/4)*min(1,hit/6)
        tierPenalty=0 if e.get('core') else 0.10
        coreBonus=0.08 if e.get('core') else 0
        contra=0
        if '风寒' in esyn and ('风热' in syn or '热毒' in syn or '痰热' in syn): contra+=0.18
        if '风热' in esyn and '风寒' in syn: contra+=0.18
        if ('气虚' in esyn or '阳虚' in esyn or '脾虚' in esyn) and ('湿热' in syn or '痰热' in syn): contra+=0.08
        if ('阴虚' in esyn) and ('痰湿' in syn or '阳虚' in syn): contra+=0.08
        if ('血瘀' in esyn or '活血' in (e.get('functions') or '')) and 'bleeding' in cs: contra+=0.10
        for cid in (e.get('contra') or []):
            if cid in cs: contra+=0.06
        contra=min(contra,0.30)
        raw=0.38*coreRatio+0.30*coverage+0.12*synRatio+0.08*patternCoverage+0.06*matchQuality+domainBonus+coreBonus-tierPenalty-domainPenalty-contra
        rows.append({'entry':e,'score':max(0,raw),'coreRatio':coreRatio,'coverage':coverage,'synRatio':synRatio,'patternCoverage':patternCoverage,'matched':matched,'syn':inter,'contra':contra})
    rows.sort(key=lambda x:-x['score'])
    return rows

# ── 保障所有非 blocked 品种至少 2 条方证指标 ───────────────────
# 药典里有些品种的【功能与主治】只有病名/功能词，自动抽取可能只剩 0–1 条。
# 为了让「除 blocked 外全部可参与方证判断」，用功能词、证型、科别做低权重兜底；
# 这些兜底指标的权重为 1，不会压过药典原文里权重 2–3 的主症。

FUNCTION_FALLBACK = [
 ('清热解毒', ['fever', 'sore_throat']),
 ('清热', ['fever']),
 ('解毒', ['sores']),
 ('活血', ['stabbing_pain']),
 ('化瘀', ['stabbing_pain']),
 ('祛瘀', ['stabbing_pain']),
 ('补气', ['fatigue']),
 ('益气', ['fatigue']),
 ('养血', ['dizziness']),
 ('补血', ['dizziness']),
 ('健脾', ['poor_appetite']),
 ('温中散寒', ['cold_pain', 'epigastric_pain']),
 ('散寒', ['cold_pain']),
 ('止咳', ['cough']),
 ('化痰', ['phlegm_much']),
 ('祛痰', ['phlegm_much']),
 ('平喘', ['wheezing']),
 ('利水', ['edema']),
 ('消肿', ['edema', 'swelling']),
 ('通便', ['constipation']),
 ('止泻', ['diarrhea']),
 ('安神', ['insomnia']),
 ('明目', ['blurred_vision']),
 ('祛风', ['joint_pain']),
 ('除湿', ['heavy_body']),
 ('通络', ['numbness']),
 ('止痛', ['stabbing_pain']),
 ('止血', ['bleeding']),
 ('消食', ['food_stagnation']),
 ('调经', ['menstrual']),
 ('止带', ['leukorrhea']),
 ('壮阳', ['impotence', 'back_ache']),
 ('降脂', ['hyperlipidemia']),
 ('降压', ['hypertension']),
 ('降糖', ['diabetes']),
 ('解痉', ['spasm']),
 ('抗胆碱', ['spasm', 'abdominal_pain']),
 ('开窍', ['delirium']),
 ('通窍', ['nasal']),
 ('利咽', ['sore_throat']),
 ('清肝', ['eye_red']),
 ('平肝', ['dizziness']),
 ('息风', ['spasm']),
 ('疏肝', ['hypochondriac']),
 ('理气', ['distending_pain']),
 ('行气', ['distending_pain']),
 ('宽胸', ['chest_oppression']),
 ('通脉', ['chest_pain']),
 ('强心', ['palpitation']),
 ('生津', ['dry_mouth']),
 ('养阴', ['dry_mouth']),
 ('滋阴', ['night_sweat']),
 ('温肾', ['cold_limbs']),
 ('补肾', ['back_ache']),
 ('固涩', ['spermatorrhea']),
 ('止遗', ['spermatorrhea']),
 ('缩尿', ['frequent_urine']),
 ('通淋', ['urinary_pain']),
 ('排石', ['urinary_pain']),
 ('退黄', ['jaundice']),
 ('利胆', ['hypochondriac']),
 ('疮疡', ['sores']),
 ('瘰疬', ['lymph_node']),
 ('瘿瘤', ['goiter']),
]

PATTERN_FALLBACK = {
 '风寒': ['aversion_cold'], '风热': ['fever'], '暑湿': ['nausea'],
 '湿热': ['dark_urine'], '湿毒': ['itching'], '热毒': ['sore_throat'],
 '痰热': ['yellow_sputum'], '痰湿': ['phlegm_much'], '寒湿': ['cold_pain'],
 '风湿': ['joint_pain'], '血瘀': ['stabbing_pain'], '气滞': ['distending_pain'],
 '食积': ['food_stagnation'], '气虚': ['fatigue'], '血虚': ['dizziness'],
 '阴虚': ['night_sweat'], '阳虚': ['cold_limbs'], '气阴两虚': ['fatigue', 'dry_mouth'],
 '脾虚': ['poor_appetite'], '肾虚': ['back_ache'], '肝郁': ['hypochondriac'],
 '肝火': ['eye_red'], '心火': ['mouth_ulcer'], '心神不宁': ['insomnia'],
 '肺热': ['cough'], '肺燥': ['cough_dry'], '胃热': ['epigastric_pain'],
 '胃寒': ['cold_pain'], '肝郁脾虚': ['hypochondriac', 'poor_appetite'],
 '心脾两虚': ['insomnia', 'fatigue'], '脾肾两虚': ['poor_appetite', 'back_ache'],
 '肺肾两虚': ['cough', 'back_ache'], '肝肾阴虚': ['dizziness', 'night_sweat'],
 '气血两虚': ['fatigue', 'dizziness'], '阴虚火旺': ['hot_palms'],
 '肝阳上亢': ['dizziness', 'headache'], '痰瘀阻络': ['numbness'],
 '气虚血瘀': ['fatigue', 'stabbing_pain'], '湿热下注': ['urinary_pain'],
 '寒湿困脾': ['loose_stool'], '脾胃虚寒': ['cold_pain'], '肾阴亏损': ['night_sweat'],
 '肾阳不足': ['cold_limbs'], '心肾不交': ['insomnia'], '心火亢盛': ['mouth_ulcer'],
 '肺胃热盛': ['sore_throat'], '风热犯肺': ['cough'], '风寒袭肺': ['cough'],
 '痰热壅肺': ['yellow_sputum'], '肝火上炎': ['eye_red'], '肝气郁结': ['hypochondriac'],
 '宫寒': ['cold_pain', 'dysmenorrhea'], '少阳': ['alternating'],
 '表里俱实': ['constipation', 'fever'], '肠燥': ['constipation'],
 '水湿内停': ['edema'], '淋证': ['urinary_pain'], '痹证': ['joint_pain'],
 '胸痹': ['chest_pain'], '中风': ['stroke'], '眩晕': ['dizziness'],
 '头痛': ['headache'], '失眠': ['insomnia'], '郁证': ['depression'],
 '带下': ['leukorrhea'], '月经不调': ['menstrual'], '湿疹': ['eczema'],
 '痤疮': ['acne'], '银屑病': ['psoriasis'], '鼻炎': ['nasal'],
 '咽炎': ['sore_throat'], '牙痛': ['toothache'], '口疮': ['mouth_ulcer'],
 '目疾': ['blurred_vision'], '耳鸣': ['tinnitus'], '咳嗽': ['cough'],
 '哮喘': ['wheezing'], '胃痛': ['epigastric_pain'], '腹泻': ['diarrhea'],
 '便秘': ['constipation'], '痔疮': ['hemorrhoid'], '跌打': ['trauma'],
 '烧烫伤': ['burns'], '疮疡': ['sores'], '肿瘤': ['cancer'],
}

DOMAIN_FALLBACK = {
 '呼吸': ['cough', 'fever'], '消化': ['poor_appetite', 'abdominal_fullness'],
 '心脑': ['palpitation', 'dizziness'], '神志': ['insomnia', 'irritability'],
 '妇科': ['menstrual', 'dysmenorrhea'], '骨伤': ['joint_pain', 'trauma'],
 '五官': ['sore_throat', 'blurred_vision'], '皮肤': ['itching', 'rash'],
 '泌尿': ['urinary_pain', 'frequent_urine'], '儿科': ['fever', 'food_stagnation'],
 '外科': ['swelling', 'sores'], '其他': ['fatigue', 'poor_appetite'],
}

def ensure_indicators(entry, indicators, syndromes, domain):
    """保证每首方至少有 2 条方证指标；兜底指标权重 1，不压过原文主症。"""
    out = [dict(i) for i in indicators]
    existing = {i['id'] for i in out}
    def add(sid, weight=1, src='fallback'):
        if sid not in existing and sid in SYMPTOM_TERMS:
            out.append({'id': sid, 'w': weight, 'src': src})
            existing.add(sid)
    text = (entry.get('functions') or '') + '。' + (entry.get('indications') or '')
    for keyword, ids in FUNCTION_FALLBACK:
        if keyword in text:
            for sid in ids:
                add(sid, 1, 'function')
    for tag in syndromes:
        for sid in PATTERN_FALLBACK.get(tag, []):
            add(sid, 1, 'pattern-fallback')
    if len(out) < 2:
        for sid in DOMAIN_FALLBACK.get(domain, DOMAIN_FALLBACK['其他']):
            add(sid, 1, 'domain')
    if len(out) < 2:
        for sid in ['fatigue', 'poor_appetite']:
            add(sid, 1, 'domain')
    return out
