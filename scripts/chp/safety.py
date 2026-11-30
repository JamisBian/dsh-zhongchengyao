import re
BLOCK_HERBS=['马钱子','番木鳖','雄黄','朱砂','蟾酥','轻粉','红粉','水银','铅丹','斑蝥','洋金花','罂粟壳','生川乌','生草乌','生附子','雷公藤','昆明山海棠','水蛭','虻虫']
CAUTION_HERBS={
 '附子':'含附子（乌头类），须炮制并严格控制剂量；孕妇禁用；不宜与半夏、瓜蒌、贝母、白蔹、白及同用。',
 '川乌':'含川乌（乌头类），毒性较强；孕妇禁用；须医师处方。',
 '草乌':'含草乌（乌头类），毒性较强；孕妇禁用；须医师处方。',
 '麻黄':'含麻黄碱，高血压、冠心病、心律失常、甲亢、失眠者慎用；不宜与降压药、强心苷同用。',
 '细辛':'细辛有小毒，不宜过量或长期服用。',
 '大黄':'泻下药，孕妇、体虚、腹泻者慎用；不宜久服。',
 '芒硝':'泻下药，孕妇禁用；脾虚便溏者慎用。',
 '桃仁':'活血药，孕妇禁用；出血倾向或抗凝治疗者慎用。',
 '红花':'活血药，孕妇禁用；出血倾向或抗凝治疗者慎用。',
 '三棱':'破血药，孕妇禁用；出血倾向者慎用。',
 '莪术':'破血药，孕妇禁用；出血倾向者慎用。',
 '益母草':'活血调经，孕妇禁用；月经过多者慎用。',
 '何首乌':'何首乌有肝损伤报道，肝功能不全者慎用，不宜长期大量服用。',
 '甘草':'长期大量甘草可致水钠潴留、低血钾、血压升高；高血压、水肿者慎用。',
 '苦杏仁':'含苦杏仁苷，不宜过量。',
 '半夏':'半夏有毒，须炮制；孕妇慎用。',
 '天南星':'天南星有毒，须炮制；孕妇慎用。',
 '冰片':'冰片辛香走窜，孕妇慎用。',
 '麝香':'麝香活血通经，孕妇禁用。',
 '蜂蜜':'含蜂蜜/糖类辅料，糖尿病患者注意。',
 '蔗糖':'含蔗糖辅料，糖尿病患者注意。',
 '饴糖':'含饴糖，糖尿病患者及湿盛中满者慎用。',
}
WESTERN=['格列本脲','对乙酰氨基酚','咖啡因','布洛芬','吲哚美辛','氢氯噻嗪','利血平','可乐定','苯巴比妥','阿司匹林','氯苯那敏','右美沙芬','愈创木酚','氨茶碱','泼尼松','地塞米松','甲氧氯普胺','西咪替丁']
FLAG_PATTERNS={
 'pregnancy':['孕妇禁用','孕妇忌用','孕妇忌服','孕妇慎用','妊娠期妇女禁用','妊娠禁服'],
 'lactation':['哺乳期','哺乳妇女'],
 'children':['儿童禁用','儿童慎用','婴幼儿','新生儿','小儿不宜','儿童用药'],
 'elderly':['年老体弱','老年患者','老年人'],
 'hypertension':['高血压'],
 'heart':['心脏病','冠心病','心律失常','心功能不全','心力衰竭'],
 'diabetes':['糖尿病'],
 'liver':['肝病','肝功能','肝炎'],
 'kidney':['肾病','肾功能','肾功能不全'],
 'bleeding':['出血倾向','凝血功能障碍','抗凝','血小板减少'],
 'driver':['驾驶','高空作业','机械操作'],
 'glaucoma':['青光眼'],
 'prostate':['前列腺肥大','前列腺增生'],
 'ulcer':['消化性溃疡','溃疡病'],
 'alcohol':['乙醇','酒精'],
 'allergy':['过敏'],
 'longterm':['不宜久服','不宜长期','不可久服'],
}
def norm(h):
    h=re.sub(r'[（(][^）)]*[）)]','',h)
    h=re.sub(r'^(制|炙|炒|焦|煅|酒|醋|盐|姜|蜜|麸|土|砂|蒸|煮|燀|烫|煨|焙|生|鲜|干|清)+','',h)
    return h
def analyze(entry):
    comp=entry.get('composition') or []
    text='、'.join([c.get('herb','') for c in comp])+' '+(entry.get('name') or '')+' '+(entry.get('attention') or '')
    reasons=[]; flags=[]; blocked=False
    for h in comp:
        raw=h.get('herb',''); base=norm(raw)
        if raw in BLOCK_HERBS or base in BLOCK_HERBS:
            blocked=True; reasons.append(f'含{raw}：属毒性/特殊管理药材，不适合自行服用，须医师处方。')
        if base in CAUTION_HERBS and CAUTION_HERBS[base] not in reasons:
            reasons.append(CAUTION_HERBS[base])
    if entry.get('route')=='injection':
        blocked=True; reasons.append('注射剂：须医疗机构使用，不得自行注射。')
    for w in WESTERN:
        if w in text:
            blocked=True; reasons.append(f'含西药成分/辅料（{w}）：属中西药复方，须药师核对，不宜自行叠加。')
            break
    att=entry.get('attention') or ''
    for flag,keys in FLAG_PATTERNS.items():
        if any(k in att for k in keys):
            flags.append(flag)
    if 'alcohol' in flags or entry.get('form') in ('酊','酒') or '水' in entry.get('name','') and '藿香正气' in entry.get('name',''):
        flags.append('alcohol') if 'alcohol' not in flags else None
    if re.search(r'孕妇(禁用|忌用|忌服)',att): flags.append('pregnancy_absolute')
    risk='blocked' if blocked else ('caution' if reasons or flags else 'ok')
    return {'risk':risk,'riskReasons':list(dict.fromkeys(reasons)),'flags':list(dict.fromkeys(flags))}
