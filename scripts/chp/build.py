import json,re,sys,os
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from kb import derive, domain_of, ensure_indicators, SYMPTOM_TERMS
from core import CORE
rows=json.load(open(os.environ.get('CHP_OUT','.research/build/entries.json')))
by_name={}
for r in rows:
    by_name[r['name']]=r
    by_name.setdefault(r['baseName'],r)
# 互见方
for r in rows:
    ref=r.get('crossRef')
    if ref:
        t=by_name.get(ref) or by_name.get(re.sub(r'[（(].*','',ref))
        if t: r['composition']=t['composition']; r['compositionFrom']=t['name']
# 单味方名推断
HERBS=[x['name'] for x in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'herbs.json')))]
for r in rows:
    if not r['composition']:
        for h in sorted(HERBS,key=len,reverse=True):
            if r['baseName'].startswith(h) and len(h)>=2:
                r['composition']=[{'herb':h,'amount':'适量'}]
                r['compositionFrom']='name'
                break
core_map={c[0]:c for c in CORE}
for r in rows:
    inds,syn,pat=derive(r)
    dom=domain_of(r)
    inds=ensure_indicators(r, inds, syn, dom)
    r['indicators']=inds
    r['syndromes']=syn
    r['patterns']=pat
    r['domain']=dom
    c=core_map.get(r['name'])
    if c:
        _,dom,pats,key,sec,other,contra=c
        merged=[]
        seen=set()
        for ids,w in ((key,3),(sec,2),(other,1)):
            for sid in ids:
                if sid in seen: continue
                seen.add(sid); merged.append({'id':sid,'w':w})
        r['core']=True
        r['domain']=dom
        r['patterns']=pats
        r['indicators']=merged[:12]
        r['contra']=contra
json.dump(rows,open(os.environ.get('CHP_OUT2','.research/build/entries2.json'),'w'),ensure_ascii=False,indent=1)
print('entries',len(rows),'with inds',sum(1 for r in rows if r['indicators']))
print('no comp',sum(1 for r in rows if not r['composition']))
for n in ['感冒清热颗粒','银翘解毒片','连花清瘟胶囊','急支糖浆','逍遥丸','六味地黄丸','归脾丸','参苓白术散','益母草颗粒','云南白药','麝香保心丸','牛黄降压丸']:
    r=next((x for x in rows if x['name']==n),None)
    if r:
        print('\n',n,'| page',r['page'],'|',r['domain'],'|',r['syndromes'])
        print(' inds',[(i['id'],i['w']) for i in r['indicators']])
        print(' comp',[c['herb'] for c in r['composition']][:10])
