import json,re,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from safety import analyze
from kb import SYMPTOM_TERMS

rows=json.load(open('.research/build/entries2.json'))

def clean_pinyin(s):
    s=(s or '').replace('ɑ','a').replace('ü','u')
    s=re.sub(r'[^A-Za-z ]','',s)
    return re.sub(r'\s+',' ',s).strip()

out=[]
for r in rows:
    a=analyze(r); r.update(a)
    inds=[]
    ind_ids=set()
    for i in r.get('indicators') or []:
        if not i.get('id') or i['id'] in ind_ids:
            continue
        ind_ids.add(i['id'])
        row={'id':i['id'],'w':i['w'],'src':i.get('src') or 'text'}
        if i.get('pattern'): row['pattern']=True
        inds.append(row)
    comp=[{'herb':c.get('herb',''),'amount':c.get('amount','适量')} for c in (r.get('composition') or []) if c.get('herb')]
    pats=r.get('patterns') or []
    # 证型画像指标必须真的在 indicators 里，避免审计出现「画像指向不存在的指标」
    pattern_ids=[pid for pid in (r.get('patternIndicators') or []) if pid in ind_ids]
    brief=('、'.join(pats[:3])+'；' if pats else '')+((r.get('indications') or '').replace('用于','',1)[:56])
    out.append({
        'id':'chp-'+str(r['entryId']),
        'entryId':r['entryId'],
        'name':r['name'],
        'baseName':r.get('baseName') or r['name'],
        'formKey':r.get('formKey') or r.get('baseName') or r['name'],
        'page':r.get('page'),
        'source':'《中国药典》2020年版一部·成方制剂和单味制剂',
        'form':r.get('form') or '',
        'route':r.get('route') or 'oral',
        'composition':comp,
        'compositionUnknown':len(comp)==0,
        'description':r.get('lead') or '',
        'functions':r.get('functions') or '',
        'indications':r.get('indications') or '',
        'usage':r.get('usage') or '',
        'attention':r.get('attention') or '',
        'spec':r.get('spec') or '',
        'storage':r.get('storage') or '',
        'patterns':pats,
        'specificPatterns':r.get('specificPatterns') or pats,
        'patternIndicators':pattern_ids,
        'indicators':inds,
        'contra':r.get('contra') or [],
        'domain':r.get('domain') or '其他',
        'core':bool(r.get('core')),
        'risk':r.get('risk') or 'ok',
        'riskReasons':r.get('riskReasons') or [],
        'flags':r.get('flags') or [],
        'pinyin':clean_pinyin(r.get('pinyin')),
        'brief':brief.strip(),
    })

js='// 自动生成：请勿手改。数据源：《中国药典》2020年版一部（国家药典委员会）\n// 由 scripts/gen-chp-data.py 从药典官网条目生成；仅收载「成方制剂和单味制剂」。\n// 每条含 functions/indications 原文、证型 patterns、证型画像 patternIndicators 与方证 indicators。\n\nexport const CHP_ENTRIES = '+json.dumps(out,ensure_ascii=False,separators=(',',':'))+';\n'
open('lib/data/chp-entries.js','w').write(js)

# 运行时自由文本回填用的同义词表，跟数据层同源生成，避免词表漂移。
lines=['// 药典/患者口语中的症状同义表述（用于自由文本回填与药典适应证匹配）',
       '// 自动生成：scripts/chp/finalize.py，来自 scripts/chp/kb.py 的 SYMPTOM_TERMS。',
       '',
       'export const SYMPTOM_TERMS = {']
for sid in sorted(SYMPTOM_TERMS):
    terms=[]
    for t in SYMPTOM_TERMS[sid]:
        if t not in terms:
            terms.append(t)
    lines.append(f'  {json.dumps(sid,ensure_ascii=False)}: [')
    for t in terms:
        lines.append(f'    {json.dumps(t,ensure_ascii=False)},')
    lines.append('  ],')
lines.append('};')
lines.append('')
open('lib/data/symptom-terms.js','w').write('\n'.join(lines))

print('entries',len(out),'core',sum(1 for x in out if x['core']),'blocked',sum(1 for x in out if x['risk']=='blocked'),'bytes',len(js.encode()))
print('no functions',sum(1 for x in out if not x['functions'].strip()))
print('no indications',sum(1 for x in out if not x['indications'].strip()))
print('no patterns',sum(1 for x in out if not x['patterns']))
print('no patternIndicators',sum(1 for x in out if not x['patternIndicators']))
print('no indicators',sum(1 for x in out if len(x['indicators'])<2))
print('symptom terms',len(SYMPTOM_TERMS))
