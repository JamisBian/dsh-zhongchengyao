import json,re,sys
sys.path.insert(0,'.research')
from safety import analyze
rows=json.load(open('.research/build/entries2.json'))
def clean_pinyin(s):
    s=(s or '').replace('ɑ','a').replace('ü','u')
    s=re.sub(r'[^A-Za-z ]','',s)
    return re.sub(r'\s+',' ',s).strip()
out=[]
for r in rows:
    a=analyze(r); r.update(a)
    inds=[{'id':i['id'],'w':i['w']} for i in r.get('indicators') or []]
    comp=[{'herb':c.get('herb',''),'amount':c.get('amount','适量')} for c in (r.get('composition') or []) if c.get('herb')]
    pats=r.get('patterns') or []
    ind_text=(r.get('indications') or '').replace('用于','',1)
    brief=('、'.join(pats[:3])+'；' if pats else '')+ind_text[:56]
    out.append({
        'id':'chp-'+str(r['entryId']),
        'entryId':r['entryId'],
        'name':r['name'],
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
js='// 自动生成：请勿手改。数据源：《中国药典》2020年版一部（国家药典委员会）\n// 由 scripts/gen-chp-data.py 从药典官网条目生成；仅收载「成方制剂和单味制剂」。\n\nexport const CHP_ENTRIES = '+json.dumps(out,ensure_ascii=False,separators=(',',':'))+';\n'
open('lib/data/chp-entries.js','w').write(js)
print('entries',len(out),'core',sum(1 for x in out if x['core']),'blocked',sum(1 for x in out if x['risk']=='blocked'),'bytes',len(js.encode()))
