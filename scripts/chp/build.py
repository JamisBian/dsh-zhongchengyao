import json,re,sys,os
from collections import defaultdict
sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from kb import (
    derive, domain_of, ensure_indicators, build_pattern_profiles,
    apply_pattern_profiles, SYMPTOM_TERMS, canonical_pattern,
)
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
    inds,syn,pat,specific=derive(r)
    dom=domain_of(r)
    c=core_map.get(r['name'])
    if c:
        _,dom,pats,key,sec,other,contra=c
        merged=[]
        seen=set()
        for ids,w in ((key,3),(sec,2),(other,1)):
            for sid in ids:
                if sid in seen: continue
                seen.add(sid); merged.append({'id':sid,'w':w,'src':'core'})
        r['core']=True
        r['domain']=dom
        pats=[canonical_pattern(x) for x in pats]
        r['patterns']=pats
        r['specificPatterns']=list(pats)
        r['syndromes']=syn
        r['contra']=contra
        r['baseIndicators']=ensure_indicators(r, merged, syn, dom)
    else:
        r['domain']=dom
        r['patterns']=pat
        r['specificPatterns']=specific
        r['syndromes']=syn
        r['baseIndicators']=ensure_indicators(r, inds, syn, dom)

# 第二遍之前：用全库共现为每个证型补画像（人工画像优先）
profiles=build_pattern_profiles(rows)

SRC_PRIORITY={'core':0,'text':1,'pattern':2,'function':3,'pattern-fallback':4,'domain':5,'fallback':6}
for r in rows:
    prof_tags=r.get('specificPatterns') or r.get('patterns') or []
    inds,pids=apply_pattern_profiles(r['baseIndicators'],prof_tags,profiles)
    inds.sort(key=lambda i:(-i['w'],SRC_PRIORITY.get(i.get('src'),9)))
    # 16 条足够覆盖原文主症 + 证型画像；再多会把 coverage 分母撑得过大
    r['indicators']=inds[:16]
    r['patternIndicators']=pids
    r['patternProfiles']={p:profiles.get(p,{}) for p in (r.get('patterns') or [])}

# 同一首方不同剂型（丸/片/胶囊/颗粒/口服液…）共用一套方证。
# 药典各剂型的【功能与主治】写法偶有出入，若不归一，会出现「六味地黄胶囊比
# 六味地黄丸更像六味地黄」这种荒唐结果；也会让同名方的分数无谓地分裂。
FORM_WORDS=sorted([
 '注射用','注射液','注射剂','软胶囊','肠溶胶囊','缓释胶囊','滴丸','浓缩丸',
 '水蜜丸','大蜜丸','水丸','微丸','蜜丸','丸','颗粒','口服液','合剂','糖浆','煎膏',
 '流浸膏','软膏','乳膏','凝胶','搽剂','涂剂','酊剂','酊','酒剂','酒','茶剂',
 '袋泡茶','散剂','散','片','胶囊','栓','滴眼液','眼膏','气雾剂','喷雾剂','膏',
 '含片','泡腾片','咀嚼片','分散片','丹','锭','胶','露','水',
],key=len,reverse=True)
def form_key(name):
    base=re.sub(r'[（(][^）)]*[）)]','',name or '').strip()
    for w in FORM_WORDS:
        if base.endswith(w) and len(base)>len(w):
            base=base[:-len(w)]
            break
    return base
for r in rows:
    r['formKey']=form_key(r['name'])

groups=defaultdict(list)
for r in rows:
    if r.get('formKey'):
        groups[r['formKey']].append(r)
for key,group in groups.items():
    if len(group)<2:
        continue
    patterns=[]; specific=[]; pids=[]; inds={}
    for r in group:
        for p in r.get('patterns') or []:
            if p not in patterns: patterns.append(p)
        for p in r.get('specificPatterns') or []:
            if p not in specific: specific.append(p)
        for pid in r.get('patternIndicators') or []:
            if pid not in pids: pids.append(pid)
        for ind in r.get('indicators') or []:
            old=inds.get(ind['id'])
            if old is None or ind['w']>old['w']:
                row={'id':ind['id'],'w':ind['w'],'src':ind.get('src') or 'text'}
                if ind.get('pattern') is True or (old and old.get('pattern') is True):
                    row['pattern']=True
                inds[ind['id']]=row
            elif ind.get('pattern') is True and old.get('pattern') is not True:
                old['pattern']=True
    merged=sorted(inds.values(),key=lambda i:(-i['w'],SRC_PRIORITY.get(i.get('src'),9)))[:16]
    keep={i['id'] for i in merged}
    pids=[pid for pid in pids if pid in keep]
    for r in group:
        r['patterns']=patterns
        r['specificPatterns']=specific
        r['indicators']=merged
        r['patternIndicators']=pids

json.dump(rows,open(os.environ.get('CHP_OUT2','.research/build/entries2.json'),'w'),ensure_ascii=False,indent=1)

print('entries',len(rows))
print('no functions',sum(1 for r in rows if not (r.get('functions') or '').strip()))
print('no indications',sum(1 for r in rows if not (r.get('indications') or '').strip()))
print('no patterns',sum(1 for r in rows if not r.get('patterns')))
print('no pattern indicators',sum(1 for r in rows if not r.get('patternIndicators')))
print('no comp',sum(1 for r in rows if not r['composition']))
print('profiles',len(profiles))
for n in ['人参养荣丸','理中丸','四君子丸','逍遥丸','六味地黄丸','归脾丸']:
    r=next((x for x in rows if x['name']==n),None)
    if r:
        print('\n',n,'|',r['domain'],'|',r.get('patterns'))
        print(' inds',[(i['id'],i['w'],i.get('src')) for i in r['indicators']])
        print(' patternIndicators',r.get('patternIndicators'))
