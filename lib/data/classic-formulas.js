// 经典方剂回退库（仅在中成药没有对应方证时使用）
//
// 数据来源：仲景经方与后世常用方，组成按现代常用成人一日量整理；
// 仅作辨证参考，必须由执业中医师加减处方，不可自行长期煎服。
// 中成药有对应品种时，优先按药典中成药建议处理（见 data/index.js）。

export const CLASSIC_FORMULAS = [
  {
    "id": "桂枝甘草汤_sh",
    "name": "桂枝甘草汤",
    "source": "《伤寒论·辨太阳病脉证并治》",
    "composition": [
      {
        "herb": "桂枝",
        "dose": "12g"
      },
      {
        "herb": "甘草",
        "dose": "6g"
      }
    ],
    "decoction": "上二味，以水三升，温服一升，去滓。顿服。",
    "safety": []
  },
  {
    "id": "suanzaoren_tang",
    "name": "酸枣仁汤",
    "source": "《金匮要略·血痹虚劳病脉证并治》",
    "composition": [
      {
        "herb": "酸枣仁",
        "dose": "约 30g"
      },
      {
        "herb": "甘草",
        "dose": "3g"
      },
      {
        "herb": "知母",
        "dose": "6g"
      },
      {
        "herb": "茯苓",
        "dose": "6g"
      },
      {
        "herb": "川芎",
        "dose": "6g"
      }
    ],
    "decoction": "上五味，以水八升，煮酸枣仁得六升，内诸药，煮取三升，分温三服。",
    "safety": [
      "痰热、食积所致的失眠不宜",
      "孕妇慎用川芎"
    ]
  },
  {
    "id": "温胆汤_hf",
    "name": "温胆汤",
    "source": "《三因极一病证方论》（转引自黄煌《经方使用手册》）",
    "composition": [
      {
        "herb": "姜制半夏",
        "dose": "15g"
      },
      {
        "herb": "茯苓",
        "dose": "15g"
      },
      {
        "herb": "陈皮",
        "dose": "15g"
      },
      {
        "herb": "生甘草",
        "dose": "5g"
      },
      {
        "herb": "枳壳",
        "dose": "15g"
      },
      {
        "herb": "竹茹",
        "dose": "10g"
      },
      {
        "herb": "干姜",
        "dose": "5g"
      },
      {
        "herb": "红枣",
        "dose": "15g"
      }
    ],
    "decoction": "以水1100ml，煮沸后调文火再煎煮40分钟，取汤液300ml，分2～3次温服。",
    "safety": [
      "使用本方多需排除器质性病变，以免延误病情"
    ]
  },
  {
    "id": "huanglian_ejiao_tang",
    "name": "黄连阿胶汤",
    "source": "《伤寒论·辨少阴病脉证并治》",
    "composition": [
      {
        "herb": "黄连",
        "dose": "12g"
      },
      {
        "herb": "黄芩",
        "dose": "6g"
      },
      {
        "herb": "芍药",
        "dose": "6g"
      },
      {
        "herb": "鸡子黄",
        "dose": "2枚"
      },
      {
        "herb": "阿胶",
        "dose": "9g"
      }
    ],
    "decoction": "上五味，以水六升，先煮三物，取二升，去滓，内胶烊尽，小冷，内鸡子黄，搅令相得，温服七合，日三服。",
    "safety": [
      "脾胃虚寒、便溏者禁用",
      "黄连苦寒，不宜久服",
      "阿胶滋腻，消化不良者慎用"
    ]
  },
  {
    "id": "zhenwu_tang",
    "name": "真武汤",
    "source": "《伤寒论·辨少阴病脉证并治》",
    "composition": [
      {
        "herb": "茯苓",
        "dose": "9g"
      },
      {
        "herb": "芍药",
        "dose": "9g"
      },
      {
        "herb": "生姜",
        "dose": "9g",
        "prep": "切"
      },
      {
        "herb": "白术",
        "dose": "6g"
      },
      {
        "herb": "附子",
        "dose": "1枚",
        "prep": "炮，去皮，破八片"
      }
    ],
    "decoction": "上五味，以水八升，煮取三升，去滓，温服七合，日三服。",
    "safety": [
      "附子需炮制、先煎 60 分钟以上",
      "阴虚内热、湿热壅盛者禁用",
      "孕妇慎用"
    ]
  },
  {
    "id": "sini_san",
    "name": "四逆散",
    "source": "《伤寒论·辨少阴病脉证并治》",
    "composition": [
      {
        "herb": "甘草",
        "dose": "3g",
        "prep": "炙"
      },
      {
        "herb": "枳实",
        "dose": "3g",
        "prep": "破，水渍，炙干"
      },
      {
        "herb": "柴胡",
        "dose": "3g"
      },
      {
        "herb": "芍药",
        "dose": "3g"
      }
    ],
    "decoction": "上四味，捣筛，白饮和服方寸匕，日三服。现代：水煎，分二次温服。",
    "safety": [
      "真阳衰微之四逆（脉微欲绝）禁用，当用四逆汤"
    ]
  },
  {
    "id": "zz_12_05",
    "name": "镇肝熄风汤",
    "source": "《医学衷中参西录》",
    "composition": [
      {
        "herb": "怀牛膝",
        "dose": "30g"
      },
      {
        "herb": "生赭石",
        "dose": "30g",
        "prep": "先煎"
      },
      {
        "herb": "生龙骨",
        "dose": "15g",
        "prep": "先煎"
      },
      {
        "herb": "生牡蛎",
        "dose": "15g",
        "prep": "先煎"
      },
      {
        "herb": "生龟板",
        "dose": "15g",
        "prep": "先煎"
      },
      {
        "herb": "生白芍",
        "dose": "15g"
      },
      {
        "herb": "玄参",
        "dose": "15g"
      },
      {
        "herb": "天冬",
        "dose": "15g"
      },
      {
        "herb": "川楝子",
        "dose": "6g"
      },
      {
        "herb": "生麦芽",
        "dose": "6g"
      },
      {
        "herb": "茵陈",
        "dose": "6g"
      },
      {
        "herb": "甘草",
        "dose": "4.5g"
      }
    ],
    "decoction": "水煎服，分 2 次温服；矿物类药先煎。",
    "safety": [
      "脾胃虚寒、大便溏泄者慎用；孕妇慎用。"
    ]
  },
  {
    "id": "danggui_sini_tang",
    "name": "当归四逆汤",
    "source": "《伤寒论·辨厥阴病脉证并治》",
    "composition": [
      {
        "herb": "当归",
        "dose": "9g"
      },
      {
        "herb": "桂枝",
        "dose": "9g",
        "prep": "去皮"
      },
      {
        "herb": "芍药",
        "dose": "9g"
      },
      {
        "herb": "细辛",
        "dose": "9g"
      },
      {
        "herb": "甘草",
        "dose": "6g",
        "prep": "炙"
      },
      {
        "herb": "通草",
        "dose": "6g"
      },
      {
        "herb": "大枣",
        "dose": "25枚",
        "prep": "擘"
      }
    ],
    "decoction": "上七味，以水八升，煮取三升，去滓，温服一升，日三服。",
    "safety": [
      "细辛久煎，用量不宜过大",
      "热厥（胸腹灼热、口渴）禁用"
    ]
  },
  {
    "id": "六君子汤_hf",
    "name": "六君子汤",
    "source": "《黄煌经方使用手册》（转引自黄煌《经方使用手册》）",
    "composition": [
      {
        "herb": "人参",
        "dose": "9g"
      },
      {
        "herb": "白术",
        "dose": "9g"
      },
      {
        "herb": "茯苓",
        "dose": "9g"
      },
      {
        "herb": "炙甘草",
        "dose": "6g"
      },
      {
        "herb": "陈皮",
        "dose": "6g"
      },
      {
        "herb": "半夏",
        "dose": "9g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "阴虚火旺、口干咽燥者慎用；孕妇慎用半夏。"
    ]
  },
  {
    "id": "lizhong_tang",
    "name": "理中丸（汤）",
    "source": "《伤寒论·辨霍乱病脉证并治》",
    "composition": [
      {
        "herb": "人参",
        "dose": "9g"
      },
      {
        "herb": "干姜",
        "dose": "9g"
      },
      {
        "herb": "甘草",
        "dose": "9g",
        "prep": "炙"
      },
      {
        "herb": "白术",
        "dose": "9g"
      }
    ],
    "decoction": "上四味，捣筛，蜜和为丸，如鸡子黄许大，以沸汤数合和一丸，研碎，温服之，日三四服，夜二服。现代：水煎，分二次温服；或蜜丸每服 9g。",
    "safety": [
      "湿热、实热证禁用",
      "阴虚津伤者慎用"
    ]
  },
  {
    "id": "补中益气汤_hf",
    "name": "补中益气汤",
    "source": "《内外伤辨惑论》（转引自黄煌《经方使用手册》）",
    "composition": [
      {
        "herb": "黄芪",
        "dose": "15g"
      },
      {
        "herb": "人参",
        "dose": "10g"
      },
      {
        "herb": "白术",
        "dose": "10g"
      },
      {
        "herb": "炙甘草",
        "dose": "5g"
      },
      {
        "herb": "陈皮",
        "dose": "10g"
      },
      {
        "herb": "当归",
        "dose": "10g"
      },
      {
        "herb": "升麻",
        "dose": "10g"
      },
      {
        "herb": "柴胡",
        "dose": "10g"
      }
    ],
    "decoction": "按手册常用剂量，水煎分 2–3 次温服。",
    "safety": [
      "日本有服用本方引起肝损伤和嗜酸细胞性胸膜炎的案例报道"
    ]
  },
  {
    "id": "huangtu_tang",
    "name": "黄土汤",
    "source": "《金匮要略·惊悸吐衄下血胸满瘀血病脉证并治》",
    "composition": [
      {
        "herb": "甘草",
        "dose": "9g"
      },
      {
        "herb": "干地黄",
        "dose": "9g"
      },
      {
        "herb": "白术",
        "dose": "9g"
      },
      {
        "herb": "附子",
        "dose": "9g",
        "prep": "炮"
      },
      {
        "herb": "阿胶",
        "dose": "9g"
      },
      {
        "herb": "黄芩",
        "dose": "9g"
      }
    ],
    "decoction": "上七味，以水八升，煮取三升，分温二服。现代：灶心黄土先煎澄清，取上清液煎余药，阿胶烊化。",
    "safety": [
      "出血量大、面色苍白、血压下降者须立即急诊，不可自行服药",
      "附子先煎",
      "湿热出血禁用"
    ]
  },
  {
    "id": "yinchenhao_tang",
    "name": "茵陈蒿汤",
    "source": "《伤寒论·辨阳明病脉证并治》",
    "composition": [
      {
        "herb": "茵陈蒿",
        "dose": "18g"
      },
      {
        "herb": "栀子",
        "dose": "14枚",
        "prep": "擘"
      },
      {
        "herb": "大黄",
        "dose": "6g",
        "prep": "去皮"
      }
    ],
    "decoction": "上三味，以水一斗，先煮茵陈，减六升，内二味，煮取三升，去滓，分温三服。小便当利，尿如皂角汁状，色正赤，一宿腹减，黄从小便去也。",
    "safety": [
      "阴黄（寒湿）禁用",
      "孕妇慎用",
      "大黄后下或减量可缓泻"
    ]
  },
  {
    "id": "maimendong_tang",
    "name": "麦门冬汤",
    "source": "《金匮要略·肺痿肺痈咳嗽上气病脉证并治》",
    "composition": [
      {
        "herb": "麦门冬",
        "dose": "约 42g"
      },
      {
        "herb": "半夏",
        "dose": "约 12g"
      },
      {
        "herb": "人参",
        "dose": "6g"
      },
      {
        "herb": "甘草",
        "dose": "6g"
      },
      {
        "herb": "粳米",
        "dose": "约 15g"
      },
      {
        "herb": "大枣",
        "dose": "12枚"
      }
    ],
    "decoction": "上六味，以水一斗二升，煮取六升，温服一升，日三夜一服。",
    "safety": [
      "痰湿壅盛、痰白量多者不宜",
      "脾胃虚寒者慎用"
    ]
  },
  {
    "id": "mahuang_tang",
    "name": "麻黄汤",
    "source": "《伤寒论·辨太阳病脉证并治中》",
    "composition": [
      {
        "herb": "麻黄",
        "dose": "9g",
        "prep": "去节"
      },
      {
        "herb": "桂枝",
        "dose": "6g",
        "prep": "去皮"
      },
      {
        "herb": "甘草",
        "dose": "3g",
        "prep": "炙"
      },
      {
        "herb": "杏仁",
        "dose": "70个",
        "prep": "去皮尖"
      }
    ],
    "decoction": "上四味，以水九升，先煮麻黄，减二升，去上沫，内诸药，煮取二升半，去滓，温服八合。覆取微似汗，不须啜粥，余如桂枝法将息。现代：水煎二次，取汁 300ml，分二次温服，取微汗。",
    "safety": [
      "麻黄含麻黄碱：高血压、冠心病、心律失常、甲亢、失眠者慎用或禁用",
      "表虚自汗、脉微弱者禁用",
      "得汗即止，不可过汗"
    ]
  },
  {
    "id": "ma_xing_shi_gan_tang",
    "name": "麻黄杏仁甘草石膏汤",
    "source": "《伤寒论·辨太阳病脉证并治中》",
    "composition": [
      {
        "herb": "麻黄",
        "dose": "12g",
        "prep": "去节"
      },
      {
        "herb": "杏仁",
        "dose": "50个",
        "prep": "去皮尖"
      },
      {
        "herb": "甘草",
        "dose": "6g",
        "prep": "炙"
      },
      {
        "herb": "石膏",
        "dose": "24g",
        "prep": "碎，绵裹"
      }
    ],
    "decoction": "上四味，以水七升，煮麻黄，减二升，去上沫，内诸药，煮取二升，去滓，温服一升。",
    "safety": [
      "麻黄慎用于高血压、心脏病",
      "风寒咳喘、痰白清稀者不宜"
    ]
  },
  {
    "id": "小陷胸汤_hf",
    "name": "小陷胸汤",
    "source": "《伤寒论》（转引自黄煌《经方使用手册》）",
    "composition": [
      {
        "herb": "黄连",
        "dose": "5g"
      },
      {
        "herb": "半夏",
        "dose": "15g"
      },
      {
        "herb": "全瓜蒌",
        "dose": "50g"
      }
    ],
    "decoction": "以水1100ml，煮沸后调文火再煎煮30分钟，取汤液300ml，分2～3次温服。",
    "safety": [
      "便溏、舌淡者慎用"
    ]
  },
  {
    "id": "xiao_qinglong_tang",
    "name": "小青龙汤",
    "source": "《伤寒论·辨太阳病脉证并治中》",
    "composition": [
      {
        "herb": "麻黄",
        "dose": "9g",
        "prep": "去节"
      },
      {
        "herb": "芍药",
        "dose": "9g"
      },
      {
        "herb": "细辛",
        "dose": "9g"
      },
      {
        "herb": "干姜",
        "dose": "9g"
      },
      {
        "herb": "甘草",
        "dose": "9g",
        "prep": "炙"
      },
      {
        "herb": "桂枝",
        "dose": "9g",
        "prep": "去皮"
      },
      {
        "herb": "五味子",
        "dose": "约 9g"
      },
      {
        "herb": "半夏",
        "dose": "约 9g",
        "prep": "洗"
      }
    ],
    "decoction": "上八味，以水一斗，先煮麻黄，减二升，去上沫，内诸药，煮取三升，去滓，温服一升。现代：水煎二次，取汁 400ml，分三次温服。",
    "safety": [
      "细辛原方三两→9g，超现代药典常用量，临床多减至 3g 并久煎",
      "干咳无痰、阴虚燥咳者禁用",
      "高血压者慎用麻黄"
    ]
  },
  {
    "id": "shenqi_wan",
    "name": "肾气丸",
    "source": "《金匮要略·血痹虚劳病脉证并治》",
    "composition": [
      {
        "herb": "干地黄",
        "dose": "24g"
      },
      {
        "herb": "山药",
        "dose": "12g"
      },
      {
        "herb": "山茱萸",
        "dose": "12g"
      },
      {
        "herb": "泽泻",
        "dose": "9g"
      },
      {
        "herb": "茯苓",
        "dose": "9g"
      },
      {
        "herb": "牡丹皮",
        "dose": "9g"
      },
      {
        "herb": "桂枝",
        "dose": "3g"
      },
      {
        "herb": "附子",
        "dose": "3g",
        "prep": "炮"
      }
    ],
    "decoction": "上八味，末之，炼蜜和丸梧子大，酒下十五丸，加至二十五丸，日再服。现代：每服 6–9g，日二次，淡盐汤送下。",
    "safety": [
      "阴虚火旺、湿热下注者禁用",
      "感冒发热期间停服",
      "含附子，需炮制"
    ]
  },
  {
    "id": "guizhi_jia_longgu_muli_tang",
    "name": "桂枝加龙骨牡蛎汤",
    "source": "《金匮要略·血痹虚劳病脉证并治》",
    "composition": [
      {
        "herb": "桂枝",
        "dose": "9g",
        "prep": "去皮"
      },
      {
        "herb": "芍药",
        "dose": "9g"
      },
      {
        "herb": "生姜",
        "dose": "9g",
        "prep": "切"
      },
      {
        "herb": "甘草",
        "dose": "6g",
        "prep": "炙"
      },
      {
        "herb": "大枣",
        "dose": "12枚",
        "prep": "擘"
      },
      {
        "herb": "龙骨",
        "dose": "9g"
      },
      {
        "herb": "牡蛎",
        "dose": "9g",
        "prep": "熬"
      }
    ],
    "decoction": "上七味，以水七升，煮取三升，分温三服。",
    "safety": [
      "湿热下注之遗精不宜",
      "龙骨牡蛎质重，宜先煎"
    ]
  },
  {
    "id": "zhuling_tang",
    "name": "猪苓汤",
    "source": "《伤寒论·辨阳明病脉证并治》",
    "composition": [
      {
        "herb": "猪苓",
        "dose": "3g",
        "prep": "去皮"
      },
      {
        "herb": "茯苓",
        "dose": "3g"
      },
      {
        "herb": "泽泻",
        "dose": "3g"
      },
      {
        "herb": "阿胶",
        "dose": "3g"
      },
      {
        "herb": "滑石",
        "dose": "3g",
        "prep": "碎"
      }
    ],
    "decoction": "上五味，以水四升，先煮四味，取二升，去滓，内阿胶烊消，温服七合，日三服。",
    "safety": [
      "阴虚而无水湿者不宜",
      "孕妇慎用滑石"
    ]
  },
  {
    "id": "xiexin_tang",
    "name": "泻心汤",
    "source": "《金匮要略·惊悸吐衄下血胸满瘀血病脉证并治》",
    "composition": [
      {
        "herb": "大黄",
        "dose": "6g"
      },
      {
        "herb": "黄连",
        "dose": "3g"
      },
      {
        "herb": "黄芩",
        "dose": "3g"
      }
    ],
    "decoction": "上三味，以水三升，煮取一升，顿服之。",
    "safety": [
      "苦寒直折，虚寒出血禁用",
      "孕妇禁用",
      "中病即止，不可久服"
    ]
  },
  {
    "id": "gegen_huangqin_huanglian_tang",
    "name": "葛根黄芩黄连汤",
    "source": "《伤寒论·辨太阳病脉证并治中》",
    "composition": [
      {
        "herb": "葛根",
        "dose": "24g"
      },
      {
        "herb": "甘草",
        "dose": "6g",
        "prep": "炙"
      },
      {
        "herb": "黄芩",
        "dose": "9g"
      },
      {
        "herb": "黄连",
        "dose": "9g"
      }
    ],
    "decoction": "上四味，以水八升，先煮葛根，减二升，内诸药，煮取二升，去滓，分温再服。",
    "safety": [
      "虚寒下利禁用",
      "黄连苦寒，久服伤胃"
    ]
  },
  {
    "id": "maziren_wan",
    "name": "麻子仁丸",
    "source": "《伤寒论·辨阳明病脉证并治》",
    "composition": [
      {
        "herb": "麻子仁",
        "dose": "约 30g"
      },
      {
        "herb": "芍药",
        "dose": "24g"
      },
      {
        "herb": "枳实",
        "dose": "24g",
        "prep": "炙"
      },
      {
        "herb": "大黄",
        "dose": "48g",
        "prep": "去皮"
      },
      {
        "herb": "厚朴",
        "dose": "约 12g",
        "prep": "炙，去皮"
      },
      {
        "herb": "杏仁",
        "dose": "约 15g",
        "prep": "去皮尖，熬，别作脂"
      }
    ],
    "decoction": "上六味，蜜和丸如梧桐子大，饮服十丸，日三服，渐加，以知为度。现代：炼蜜为丸，每服 9g，日 1–2 次。",
    "safety": [
      "孕妇慎用",
      "津亏血少之便秘宜配合养阴"
    ]
  },
  {
    "id": "wuling_san",
    "name": "五苓散",
    "source": "《伤寒论·辨太阳病脉证并治中》",
    "composition": [
      {
        "herb": "猪苓",
        "dose": "9g"
      },
      {
        "herb": "泽泻",
        "dose": "15g"
      },
      {
        "herb": "白术",
        "dose": "9g"
      },
      {
        "herb": "茯苓",
        "dose": "9g"
      },
      {
        "herb": "桂枝",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "阴虚津亏、孕妇慎用；不宜久服。"
    ]
  },
  {
    "id": "黄连解毒汤_hf",
    "name": "黄连解毒汤",
    "source": "《外台秘要》（转引自黄煌《经方使用手册》）",
    "composition": [
      {
        "herb": "黄连",
        "dose": "10g"
      },
      {
        "herb": "黄芩",
        "dose": "10g"
      },
      {
        "herb": "黄柏",
        "dose": "10g"
      },
      {
        "herb": "山栀子",
        "dose": "15g"
      }
    ],
    "decoction": "以水1000ml，煮沸后调文火再煎煮30分钟，取汤液300ml，分2～3次温服。",
    "safety": [
      "平素精神萎靡、喜热畏冷者，贫血者，食欲不振者，肝肾功能不全者，均宜慎用"
    ]
  },
  {
    "id": "十全大补汤_hf",
    "name": "十全大补汤",
    "source": "《太平惠民和剂局方·诸虚门》（转引自黄煌《经方使用手册》）",
    "composition": [
      {
        "herb": "人参",
        "dose": "10g"
      },
      {
        "herb": "黄芪",
        "dose": "15g"
      },
      {
        "herb": "白术",
        "dose": "10g"
      },
      {
        "herb": "茯苓",
        "dose": "10g"
      },
      {
        "herb": "当归",
        "dose": "10g"
      },
      {
        "herb": "白芍",
        "dose": "10g"
      },
      {
        "herb": "熟地",
        "dose": "15g"
      },
      {
        "herb": "川芎",
        "dose": "10g"
      },
      {
        "herb": "肉桂",
        "dose": "5g"
      },
      {
        "herb": "炙甘草",
        "dose": "5g"
      }
    ],
    "decoction": "按手册常用剂量，水煎分 2–3 次温服。",
    "safety": [
      "体格壮实，肤色黑，血黏稠者慎用",
      "舌红苔黄者，脉滑实者慎用",
      "恶心呕吐，腹胀满者慎用"
    ]
  },
  {
    "id": "生脉散_hf",
    "name": "生脉散",
    "source": "《黄煌经方使用手册》（转引自黄煌《经方使用手册》）",
    "composition": [
      {
        "herb": "人参",
        "dose": "10g"
      },
      {
        "herb": "麦冬",
        "dose": "15g"
      },
      {
        "herb": "五味子",
        "dose": "10g"
      }
    ],
    "decoction": "以水1000ml，煮沸后调文火再煎煮40分钟，取汤液300ml，分2～3次温服。",
    "safety": []
  },
  {
    "id": "huangqi_guizhi_wuwu_tang",
    "name": "黄芪桂枝五物汤",
    "source": "《金匮要略·血痹虚劳病脉证并治》",
    "composition": [
      {
        "herb": "黄芪",
        "dose": "9g"
      },
      {
        "herb": "芍药",
        "dose": "9g"
      },
      {
        "herb": "桂枝",
        "dose": "9g"
      },
      {
        "herb": "生姜",
        "dose": "18g",
        "prep": "切"
      },
      {
        "herb": "大枣",
        "dose": "12枚"
      }
    ],
    "decoction": "上五味，以水六升，煮取二升，温服七合，日三服。",
    "safety": [
      "阴虚火旺、实热者不宜",
      "孕妇慎用桂枝"
    ]
  },
  {
    "id": "siwu_tang",
    "name": "四物汤",
    "source": "《太平惠民和剂局方》",
    "composition": [
      {
        "herb": "熟地黄",
        "dose": "15g"
      },
      {
        "herb": "当归",
        "dose": "10g"
      },
      {
        "herb": "白芍",
        "dose": "10g"
      },
      {
        "herb": "川芎",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "脾虚便溏者慎用；孕妇慎用川芎。"
    ]
  },
  {
    "id": "daochi_san",
    "name": "导赤散",
    "source": "《小儿药证直诀》",
    "composition": [
      {
        "herb": "生地黄",
        "dose": "10g"
      },
      {
        "herb": "木通",
        "dose": "6g"
      },
      {
        "herb": "淡竹叶",
        "dose": "6g"
      },
      {
        "herb": "生甘草",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "木通苦寒，脾胃虚寒者慎用；孕妇慎用；不宜久服。"
    ]
  },
  {
    "id": "xuefu_zhuyu_tang",
    "name": "血府逐瘀汤",
    "source": "《医林改错》",
    "composition": [
      {
        "herb": "桃仁",
        "dose": "12g"
      },
      {
        "herb": "红花",
        "dose": "9g"
      },
      {
        "herb": "当归",
        "dose": "9g"
      },
      {
        "herb": "生地黄",
        "dose": "9g"
      },
      {
        "herb": "川芎",
        "dose": "5g"
      },
      {
        "herb": "赤芍",
        "dose": "6g"
      },
      {
        "herb": "牛膝",
        "dose": "9g"
      },
      {
        "herb": "桔梗",
        "dose": "5g"
      },
      {
        "herb": "柴胡",
        "dose": "3g"
      },
      {
        "herb": "枳壳",
        "dose": "6g"
      },
      {
        "herb": "甘草",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "孕妇禁用；有出血倾向、正在抗凝/抗血小板治疗者慎用；体虚者慎用。"
    ]
  },
  {
    "id": "guipi_tang",
    "name": "归脾汤",
    "source": "《济生方》",
    "composition": [
      {
        "herb": "白术",
        "dose": "10g"
      },
      {
        "herb": "当归",
        "dose": "10g"
      },
      {
        "herb": "茯苓",
        "dose": "10g"
      },
      {
        "herb": "黄芪",
        "dose": "15g"
      },
      {
        "herb": "龙眼肉",
        "dose": "10g"
      },
      {
        "herb": "远志",
        "dose": "6g"
      },
      {
        "herb": "酸枣仁",
        "dose": "15g"
      },
      {
        "herb": "木香",
        "dose": "6g"
      },
      {
        "herb": "炙甘草",
        "dose": "6g"
      },
      {
        "herb": "人参",
        "dose": "6g"
      },
      {
        "herb": "生姜",
        "dose": "3片"
      },
      {
        "herb": "大枣",
        "dose": "3枚"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "感冒发热、实热内盛者不宜；高血压、水肿者慎用甘草。"
    ]
  },
  {
    "id": "longdan_xiegan_tang",
    "name": "龙胆泻肝汤",
    "source": "《医方集解》",
    "composition": [
      {
        "herb": "龙胆草",
        "dose": "6g"
      },
      {
        "herb": "黄芩",
        "dose": "9g"
      },
      {
        "herb": "栀子",
        "dose": "9g"
      },
      {
        "herb": "泽泻",
        "dose": "12g"
      },
      {
        "herb": "木通",
        "dose": "6g"
      },
      {
        "herb": "车前子",
        "dose": "9g"
      },
      {
        "herb": "当归",
        "dose": "6g"
      },
      {
        "herb": "生地黄",
        "dose": "12g"
      },
      {
        "herb": "柴胡",
        "dose": "6g"
      },
      {
        "herb": "生甘草",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "脾胃虚寒者慎用；孕妇慎用；不宜久服。"
    ]
  },
  {
    "id": "yiguan_jian",
    "name": "一贯煎",
    "source": "《续名医类案》",
    "composition": [
      {
        "herb": "生地黄",
        "dose": "15g"
      },
      {
        "herb": "沙参",
        "dose": "10g"
      },
      {
        "herb": "麦冬",
        "dose": "10g"
      },
      {
        "herb": "当归",
        "dose": "10g"
      },
      {
        "herb": "枸杞子",
        "dose": "10g"
      },
      {
        "herb": "川楝子",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "脾胃虚寒、大便溏泄者慎用。"
    ]
  },
  {
    "id": "xiaoyao_san",
    "name": "逍遥散",
    "source": "《太平惠民和剂局方》",
    "composition": [
      {
        "herb": "柴胡",
        "dose": "10g"
      },
      {
        "herb": "当归",
        "dose": "10g"
      },
      {
        "herb": "白芍",
        "dose": "10g"
      },
      {
        "herb": "白术",
        "dose": "10g"
      },
      {
        "herb": "茯苓",
        "dose": "10g"
      },
      {
        "herb": "炙甘草",
        "dose": "6g"
      },
      {
        "herb": "薄荷",
        "dose": "3g"
      },
      {
        "herb": "生姜",
        "dose": "3片"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "阴虚火旺、口苦咽干者慎用。"
    ]
  },
  {
    "id": "liuwei_dihuang_wan",
    "name": "六味地黄丸",
    "source": "《小儿药证直诀》",
    "composition": [
      {
        "herb": "熟地黄",
        "dose": "15g"
      },
      {
        "herb": "山茱萸",
        "dose": "10g"
      },
      {
        "herb": "山药",
        "dose": "10g"
      },
      {
        "herb": "泽泻",
        "dose": "10g"
      },
      {
        "herb": "茯苓",
        "dose": "10g"
      },
      {
        "herb": "牡丹皮",
        "dose": "10g"
      }
    ],
    "decoction": "可作汤剂水煎服；成药为蜜丸，按说明书服用。",
    "safety": [
      "脾虚便溏者慎用；感冒发热期间不宜。"
    ]
  },
  {
    "id": "pingwei_san",
    "name": "平胃散",
    "source": "《太平惠民和剂局方》",
    "composition": [
      {
        "herb": "苍术",
        "dose": "10g"
      },
      {
        "herb": "厚朴",
        "dose": "10g"
      },
      {
        "herb": "陈皮",
        "dose": "10g"
      },
      {
        "herb": "甘草",
        "dose": "6g"
      },
      {
        "herb": "生姜",
        "dose": "3片"
      },
      {
        "herb": "大枣",
        "dose": "2枚"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "阴虚津亏、孕妇慎用。"
    ]
  },
  {
    "id": "yupingfeng_san",
    "name": "玉屏风散",
    "source": "《丹溪心法》",
    "composition": [
      {
        "herb": "黄芪",
        "dose": "15g"
      },
      {
        "herb": "白术",
        "dose": "10g"
      },
      {
        "herb": "防风",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "外感发热、实热证不宜。"
    ]
  },
  {
    "id": "zuogui_yin",
    "name": "左归饮",
    "source": "《景岳全书》",
    "composition": [
      {
        "herb": "熟地黄",
        "dose": "15g"
      },
      {
        "herb": "山药",
        "dose": "10g"
      },
      {
        "herb": "枸杞子",
        "dose": "10g"
      },
      {
        "herb": "山茱萸",
        "dose": "10g"
      },
      {
        "herb": "茯苓",
        "dose": "10g"
      },
      {
        "herb": "炙甘草",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "脾虚便溏、痰湿内盛者慎用。"
    ]
  },
  {
    "id": "baohe_wan",
    "name": "保和丸",
    "source": "《丹溪心法》",
    "composition": [
      {
        "herb": "山楂",
        "dose": "15g"
      },
      {
        "herb": "神曲",
        "dose": "10g"
      },
      {
        "herb": "半夏",
        "dose": "9g"
      },
      {
        "herb": "茯苓",
        "dose": "10g"
      },
      {
        "herb": "陈皮",
        "dose": "6g"
      },
      {
        "herb": "连翘",
        "dose": "10g"
      },
      {
        "herb": "莱菔子",
        "dose": "10g"
      }
    ],
    "decoction": "可作汤剂水煎服；成药为丸剂，按说明书服用。",
    "safety": [
      "脾胃虚寒、孕妇慎用。"
    ]
  },
  {
    "id": "sanren_tang",
    "name": "三仁汤",
    "source": "《温病条辨》",
    "composition": [
      {
        "herb": "杏仁",
        "dose": "10g"
      },
      {
        "herb": "白蔻仁",
        "dose": "6g"
      },
      {
        "herb": "薏苡仁",
        "dose": "15g"
      },
      {
        "herb": "厚朴",
        "dose": "6g"
      },
      {
        "herb": "半夏",
        "dose": "9g"
      },
      {
        "herb": "通草",
        "dose": "6g"
      },
      {
        "herb": "滑石",
        "dose": "15g"
      },
      {
        "herb": "淡竹叶",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服，分 2 次温服。",
    "safety": [
      "阴虚津亏者慎用；孕妇慎用滑石、通草。"
    ]
  },
  {
    "id": "zhibai_dihuang_wan",
    "name": "知柏地黄丸",
    "source": "《医方考》",
    "composition": [
      {
        "herb": "熟地黄",
        "dose": "15g"
      },
      {
        "herb": "山茱萸",
        "dose": "10g"
      },
      {
        "herb": "山药",
        "dose": "10g"
      },
      {
        "herb": "泽泻",
        "dose": "10g"
      },
      {
        "herb": "茯苓",
        "dose": "10g"
      },
      {
        "herb": "牡丹皮",
        "dose": "10g"
      },
      {
        "herb": "知母",
        "dose": "10g"
      },
      {
        "herb": "黄柏",
        "dose": "6g"
      }
    ],
    "decoction": "可作汤剂水煎服；成药为蜜丸，按说明书服用。",
    "safety": [
      "脾虚便溏者慎用；孕妇慎用。"
    ]
  },
  {
    "id": "guizhi_tang",
    "name": "桂枝汤",
    "source": "《伤寒论·辨太阳病脉证并治》",
    "composition": [
      {
        "herb": "桂枝",
        "dose": "9g"
      },
      {
        "herb": "白芍",
        "dose": "9g"
      },
      {
        "herb": "生姜",
        "dose": "9g"
      },
      {
        "herb": "大枣",
        "dose": "4枚"
      },
      {
        "herb": "炙甘草",
        "dose": "6g"
      }
    ],
    "decoction": "水煎服。服后啜热稀粥，温覆取微汗。",
    "safety": [
      "表实无汗、里热炽盛者不宜。",
      "孕妇慎用。"
    ]
  },
  {
    "id": "xiaochaihu_tang",
    "name": "小柴胡汤",
    "source": "《伤寒论·辨太阳病脉证并治》",
    "composition": [
      {
        "herb": "柴胡",
        "dose": "12g"
      },
      {
        "herb": "黄芩",
        "dose": "9g"
      },
      {
        "herb": "姜半夏",
        "dose": "9g"
      },
      {
        "herb": "生姜",
        "dose": "9g"
      },
      {
        "herb": "人参",
        "dose": "6g"
      },
      {
        "herb": "炙甘草",
        "dose": "6g"
      },
      {
        "herb": "大枣",
        "dose": "4枚"
      }
    ],
    "decoction": "水煎，去滓，温服，日三服。",
    "safety": [
      "阴虚火旺、肝阳上亢者慎用。",
      "孕妇慎用。",
      "半夏须炮制。"
    ]
  },
  {
    "id": "yinqiao_san",
    "name": "银翘散",
    "source": "《温病条辨·上焦篇》",
    "composition": [
      {
        "herb": "连翘",
        "dose": "15g"
      },
      {
        "herb": "金银花",
        "dose": "15g"
      },
      {
        "herb": "桔梗",
        "dose": "9g"
      },
      {
        "herb": "薄荷",
        "dose": "6g（后下）"
      },
      {
        "herb": "竹叶",
        "dose": "6g"
      },
      {
        "herb": "生甘草",
        "dose": "6g"
      },
      {
        "herb": "荆芥",
        "dose": "9g"
      },
      {
        "herb": "淡豆豉",
        "dose": "9g"
      },
      {
        "herb": "牛蒡子",
        "dose": "9g"
      }
    ],
    "decoction": "原方为散，水煮后香气大出即取服；作汤剂则薄荷后下，不宜久煎。",
    "safety": [
      "风寒感冒、脾胃虚寒者不宜。",
      "孕妇慎用。"
    ]
  },
  {
    "id": "huoxiang_zhengqi_san",
    "name": "藿香正气散",
    "source": "《太平惠民和剂局方》",
    "composition": [
      {
        "herb": "藿香",
        "dose": "9g"
      },
      {
        "herb": "紫苏",
        "dose": "9g"
      },
      {
        "herb": "白芷",
        "dose": "6g"
      },
      {
        "herb": "大腹皮",
        "dose": "9g"
      },
      {
        "herb": "茯苓",
        "dose": "9g"
      },
      {
        "herb": "姜半夏",
        "dose": "9g"
      },
      {
        "herb": "白术",
        "dose": "9g"
      },
      {
        "herb": "陈皮",
        "dose": "6g"
      },
      {
        "herb": "厚朴",
        "dose": "6g"
      },
      {
        "herb": "桔梗",
        "dose": "6g"
      },
      {
        "herb": "炙甘草",
        "dose": "6g"
      },
      {
        "herb": "生姜",
        "dose": "3片"
      },
      {
        "herb": "大枣",
        "dose": "3枚"
      }
    ],
    "decoction": "原方为散，作汤剂水煎服；藿香、紫苏后下。",
    "safety": [
      "阴虚火旺、湿热内盛者不宜。",
      "孕妇慎用。",
      "半夏须炮制。"
    ]
  },
  {
    "id": "chuanxiong_chatiao_san",
    "name": "川芎茶调散",
    "source": "《太平惠民和剂局方》",
    "composition": [
      {
        "herb": "川芎",
        "dose": "9g"
      },
      {
        "herb": "荆芥",
        "dose": "9g"
      },
      {
        "herb": "白芷",
        "dose": "6g"
      },
      {
        "herb": "羌活",
        "dose": "6g"
      },
      {
        "herb": "甘草",
        "dose": "6g"
      },
      {
        "herb": "细辛",
        "dose": "3g"
      },
      {
        "herb": "防风",
        "dose": "9g"
      },
      {
        "herb": "薄荷",
        "dose": "6g（后下）"
      }
    ],
    "decoction": "原方为散，食后清茶调下；作汤剂则薄荷后下。",
    "safety": [
      "阴虚阳亢头痛者不宜。",
      "细辛有小毒，不宜过量。",
      "孕妇慎用。"
    ]
  },
  {
    "id": "duhuo_jisheng_tang",
    "name": "独活寄生汤",
    "source": "《备急千金要方》",
    "composition": [
      {
        "herb": "独活",
        "dose": "9g"
      },
      {
        "herb": "桑寄生",
        "dose": "15g"
      },
      {
        "herb": "杜仲",
        "dose": "9g"
      },
      {
        "herb": "牛膝",
        "dose": "9g"
      },
      {
        "herb": "细辛",
        "dose": "3g"
      },
      {
        "herb": "秦艽",
        "dose": "9g"
      },
      {
        "herb": "茯苓",
        "dose": "9g"
      },
      {
        "herb": "肉桂",
        "dose": "3g（后下）"
      },
      {
        "herb": "防风",
        "dose": "9g"
      },
      {
        "herb": "川芎",
        "dose": "6g"
      },
      {
        "herb": "人参",
        "dose": "6g"
      },
      {
        "herb": "甘草",
        "dose": "6g"
      },
      {
        "herb": "当归",
        "dose": "9g"
      },
      {
        "herb": "白芍",
        "dose": "9g"
      },
      {
        "herb": "干地黄",
        "dose": "9g"
      }
    ],
    "decoction": "水煎服；细辛先煎，肉桂后下。",
    "safety": [
      "湿热痹证、关节红肿热痛者不宜。",
      "孕妇慎用。",
      "细辛有小毒，不宜过量。"
    ]
  },
  {
    "id": "xijiao_dihuang_tang",
    "name": "犀角地黄汤",
    "source": "《备急千金要方》",
    "composition": [
      {
        "herb": "水牛角",
        "dose": "30g（先煎，代犀角）"
      },
      {
        "herb": "生地黄",
        "dose": "24g"
      },
      {
        "herb": "白芍",
        "dose": "12g"
      },
      {
        "herb": "牡丹皮",
        "dose": "9g"
      }
    ],
    "decoction": "水煎服；水牛角先煎30分钟。",
    "safety": [
      "脾胃虚寒、阳虚出血者不宜。",
      "孕妇慎用。",
      "本方以水牛角代犀角。"
    ]
  },
  {
    "id": "mengshi_guntan_wan",
    "name": "礞石滚痰丸",
    "source": "《丹溪心法》",
    "composition": [
      {
        "herb": "煅金礞石",
        "dose": "9g（先煎）"
      },
      {
        "herb": "沉香",
        "dose": "3g（后下）"
      },
      {
        "herb": "黄芩",
        "dose": "9g"
      },
      {
        "herb": "熟大黄",
        "dose": "6g"
      }
    ],
    "decoction": "原方为丸；作汤剂参考，金礞石先煎，沉香、大黄后下。",
    "safety": [
      "孕妇禁用。",
      "脾胃虚寒、气虚体弱者慎用。",
      "礞石重坠，不宜久服。"
    ]
  },
  {
    "id": "fangfeng_tongsheng_san",
    "name": "防风通圣散",
    "source": "《黄帝素问宣明论方》",
    "composition": [
      {
        "herb": "防风",
        "dose": "9g"
      },
      {
        "herb": "荆芥",
        "dose": "9g"
      },
      {
        "herb": "连翘",
        "dose": "9g"
      },
      {
        "herb": "麻黄",
        "dose": "6g"
      },
      {
        "herb": "薄荷",
        "dose": "6g（后下）"
      },
      {
        "herb": "川芎",
        "dose": "6g"
      },
      {
        "herb": "当归",
        "dose": "9g"
      },
      {
        "herb": "白芍",
        "dose": "9g"
      },
      {
        "herb": "白术",
        "dose": "9g"
      },
      {
        "herb": "栀子",
        "dose": "9g"
      },
      {
        "herb": "大黄",
        "dose": "6g（后下）"
      },
      {
        "herb": "芒硝",
        "dose": "6g（冲服）"
      },
      {
        "herb": "石膏",
        "dose": "15g（先煎）"
      },
      {
        "herb": "黄芩",
        "dose": "9g"
      },
      {
        "herb": "甘草",
        "dose": "6g"
      },
      {
        "herb": "桔梗",
        "dose": "6g"
      },
      {
        "herb": "滑石",
        "dose": "15g（包煎）"
      }
    ],
    "decoction": "原方为散；作汤剂水煎服，石膏先煎，芒硝冲服，大黄、薄荷后下。",
    "safety": [
      "孕妇禁用。",
      "表虚自汗、体弱便溏者慎用。",
      "含麻黄，高血压、心脏病、甲亢者慎用。"
    ]
  },
  {
    "id": "wumei_wan",
    "name": "乌梅丸",
    "source": "《伤寒论·辨厥阴病脉证并治》",
    "composition": [
      {
        "herb": "乌梅",
        "dose": "30g"
      },
      {
        "herb": "细辛",
        "dose": "3g"
      },
      {
        "herb": "干姜",
        "dose": "9g"
      },
      {
        "herb": "黄连",
        "dose": "6g"
      },
      {
        "herb": "当归",
        "dose": "9g"
      },
      {
        "herb": "附子",
        "dose": "6g（先煎）"
      },
      {
        "herb": "蜀椒",
        "dose": "6g"
      },
      {
        "herb": "桂枝",
        "dose": "9g"
      },
      {
        "herb": "人参",
        "dose": "6g"
      },
      {
        "herb": "黄柏",
        "dose": "6g"
      }
    ],
    "decoction": "原方为丸；作汤剂参考，附子先煎1小时。",
    "safety": [
      "孕妇慎用。",
      "附子有毒，须先煎。",
      "实热或湿热下注者不宜。"
    ]
  },
  {
    "id": "zhishou_san",
    "name": "止嗽散",
    "source": "《医学心悟·咳嗽门》",
    "composition": [
      {
        "herb": "桔梗",
        "dose": "9g"
      },
      {
        "herb": "荆芥",
        "dose": "9g"
      },
      {
        "herb": "紫菀",
        "dose": "9g"
      },
      {
        "herb": "百部",
        "dose": "9g"
      },
      {
        "herb": "白前",
        "dose": "9g"
      },
      {
        "herb": "甘草",
        "dose": "6g"
      },
      {
        "herb": "陈皮",
        "dose": "6g"
      }
    ],
    "decoction": "原方为散，温水或姜汤调服；作汤剂则水煎服。",
    "safety": [
      "阴虚肺燥咳嗽不宜。",
      "孕妇慎用。",
      "外感初起表证重者不宜单用。"
    ]
  }
]

export const CLASSIC_DOSE_NOTE = '以上为经典方剂现代常用成人一日量参考，非药典制剂；剂量须由执业中医师根据年龄、体重、孕产、肝肾功能与合并用药调整。'
