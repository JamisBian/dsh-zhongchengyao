import os
import json,re,glob,os,sys
RAW=os.environ.get('CHP_RAW','.research/chp-raw')
OUT=os.environ.get('CHP_OUT','.research/build/entries.json')

def clean(html):
    text=re.sub(r'<br\s*/?>','\n',html)
    text=re.sub(r'</p>','\n',text)
    text=re.sub(r'<[^>]+>','',text)
    text=text.replace('&nbsp;',' ').replace('&amp;','&').replace('&lt;','<').replace('&gt;','>').replace('&quot;','"')
    text=text.replace('\u3000',' ')
    text=re.sub(r'[ \t]+',' ',text)
    text=re.sub(r'\n\s*\n+','\n',text)
    return text.strip()

HERBS=[]
try:
    import json as _json
    HERBS=[x['name'] for x in _json.load(open(os.path.join(os.path.dirname(__file__),'herbs.json')))]
except Exception:
    pass
HERBS=sorted(set(HERBS+['人参提取物','人参茎叶总皂苷','总皂苷','提取物','挥发油','薄荷脑','樟脑','冰片','人工牛黄','人工麝香','水牛角浓缩粉']),key=len,reverse=True)
HERB_SET=set(HERBS)
PREFIX=re.compile(r'^(炒|制|炙|煅|酒|醋|盐|姜|蜜|麸|土|砂|蒸|煮|燀|烫|煨|焙|生|鲜|干|焦|炭|炮|清|麸炒|土炒|砂炒|蛤粉炒|滑石粉炒|米炒|酒蒸|酒炙|醋炙|盐炙|姜炙|蜜炙|煅制|制炭|炒炭)+')

def segment_herbs(text):
    out=[]
    i=0
    n=len(text)
    while i<n:
        if text[i] in ' \t\n、，,;；。()（）':
            i+=1; continue
        found=None
        for h in HERBS:
            if text.startswith(h,i):
                found=h; break
        if found:
            out.append(found); i+=len(found)
        else:
            # 未识别字符：并入上一味或单独保留
            j=i
            while j<n and not any(text.startswith(h,j) for h in HERBS[:200]):
                j+=1
                if j-i>6: break
            chunk=text[i:j].strip()
            if chunk: out.append(chunk)
            i=max(j,i+1)
    return [x for x in out if x]

def split_sections(t):
    parts=re.split(r'【([^】]{1,12})】',t)
    out={}
    for i in range(1,len(parts)-1,2):
        key=parts[i].strip()
        if key not in out: out[key]=parts[i+1].strip()
    return out,parts[0].strip()

FORMS=['注射用','注射液','注射剂','冻干','软胶囊','肠溶胶囊','缓释胶囊','阴道泡腾片','阴道栓','肛门栓','滴丸','浓缩丸','水蜜丸','大蜜丸','水丸','微丸','蜜丸','丸','颗粒','口服液','合剂','糖浆','煎膏','流浸膏','浸膏','软膏','乳膏','凝胶','搽剂','涂剂','酊剂','酊','酒剂','酒','茶剂','袋泡茶','散剂','散','片','胶囊','栓','滴眼液','眼膏','气雾剂','喷雾剂','膏','含片','泡腾片','咀嚼片','分散片','丸','丹','锭','胶','露','油','贴膏','膏药','洗剂','曲剂','炙剂','条剂','线剂','钉剂','棒剂','饼剂','熨剂','灸剂','烟剂','香囊','干混悬剂','混悬液','乳剂','滴剂','吸入剂','鼻喷雾剂']

def form_of(name):
    inner=''
    m=re.search(r'[（(]([^）)]+)[）)]\s*$',name)
    base=name
    if m:
        inner=m.group(1)
        base=name[:m.start()].strip()
    for f in sorted(FORMS,key=len,reverse=True):
        if inner.endswith(f) and f not in ('丸','片','散','膏','酒','茶','胶','丹','油'):
            return inner
        if base.endswith(f):
            return f
    if inner and len(inner)<=6: return inner
    return base[-2:] if len(base)>=2 else base

def route_of(name,form,usage):
    u=usage or ''
    if '注射' in name or re.search(r'(肌内注射|静脉滴注|静脉注射|皮下注射|穴位注射)',u): return 'injection'
    if '滴眼' in u or form in ('滴眼液','眼膏'): return 'ophthalmic'
    if '舌下' in u: return 'sublingual'
    if '鼻腔' in u or '滴鼻' in u or form in ('滴鼻液','鼻喷雾剂'): return 'nasal'
    if '龋齿' in u or '齿缝' in u: return 'dental'
    if form in ('栓','阴道泡腾片') or re.search(r'(塞入|置入肛门|阴道给药|直肠给药|肛门给药)',u): return 'rectal/vaginal'
    oral = re.search(r'(口服|冲服|调服|送服|吞服|含服|煎服|泡服|嚼服|温开水送下|黄酒送服|兼服|饭后服|一次\d|一日\d)',u) is not None
    external = re.search(r'(外用|涂|敷|搽|洗|熏|贴|喷|吹|滴于|点入|扑撒)',u) is not None
    if oral and external: return 'oral+external'
    if oral: return 'oral'
    if external:
        if '喷' in u and ('口腔' in u or '吸入' in u): return 'inhalation'
        return 'external'
    if any(x in form for x in ('软膏','乳膏','凝胶','搽剂','涂剂','酊','酒','洗剂','贴膏','膏药','气雾剂','喷雾剂')):
        return 'external'
    return 'oral'

def parse_comp(text):
    if not text: return [], None
    items=[]
    # find herb + amount pairs
    pat=re.compile(r'([\u4e00-\u9fff（）()]+?)(\d+(?:\.\d+)?)\s*(kg|mg|g|ml|L|克|毫克|毫升)')
    for m in pat.finditer(text):
        herb=m.group(1).strip('、，,;； ')
        herb=re.sub(r'^(取|加|另取)','',herb)
        if len(herb)>=1 and not re.match(r'^[以上本品]',herb):
            items.append({'herb':herb,'amount':m.group(2)+m.group(3)})
    if items: return items, None
    # 无剂量：逐行是一味药；或以「同××方」互见
    lines=[l.strip(' \t、，,;；') for l in text.split('\n') if l.strip()]
    cross=None
    for line in lines:
        if re.match(r'^同.+',line):
            cross=re.sub(r'^同','',line).strip().rstrip('。')
            continue
        if re.match(r'^以上|^本品|^[（(]\d+[）)]',line): continue
        if len(line)>80: continue
        if re.search(r'[0-9]',line) and not re.search(r'[\u4e00-\u9fff]',line): continue
        chunks=[c for c in re.split(r'[\s、，,]+',line) if c]
        for c in chunks:
            c=re.sub(r'^(取|加|另取)','',c).strip()
            if not c: continue
            if len(c)>12:
                for h in segment_herbs(c): items.append({'herb':h,'amount':'适量'})
            elif 1<=len(c)<=20:
                items.append({'herb':c,'amount':'适量'})
    if items: return items, cross
    return [], cross

def parse_lead_comp(lead):
    if not lead: return []
    text=lead
    m=re.search(r'本品(?:系)?(?:为|由)(.+?)(?:等药味)?(?:经加工制成|加工制成|加工而成|制成)',text)
    if not m:
        m=re.search(r'由(.+?)(?:等药味)?(?:加工制成|加工而成|制成)',text)
    if not m:
        m=re.search(r'本品为(.+?)(?:片|丸|胶囊|颗粒|散|膏|口服液|合剂|糖浆|酊|栓|锭)$',text)
    if not m: return []
    body=m.group(1)
    body=re.sub(r'\[[^\]]*\]','',body)
    body=body.replace('等药味','')
    parts=re.split(r'[、，,]',body)
    out=[]
    for p in parts:
        p=p.strip()
        if 1<=len(p)<=20 and not re.search(r'[0-9]',p):
            out.append({'herb':p,'amount':'适量'})
    return out

def norm_title(name):
    name=re.sub(r'[（(][^）)]*[）)]$','',name).strip()
    return name

def main():
    rows=[]
    for f in glob.glob(RAW+'/*.json'):
        if os.path.basename(f)=='directory.json': continue
        e=json.load(open(f))
        title=e.get('title')
        if not title: continue
        t=clean(e.get('htmlContent',''))
        sec,lead=split_sections(t)
        comp,cross=parse_comp(sec.get('处方',''))
        if not comp: comp=parse_lead_comp(lead)
        func=sec.get('功能与主治') or sec.get('功能主治') or sec.get('适应症') or sec.get('类别') or ''
        func=func.strip()
        if '用于' in func:
            functions,indications=func.split('用于',1)
            functions=functions.strip().rstrip('。；;')
            indications='用于'+indications.strip()
        elif '主治' in func:
            # 药典部分条目写作「……。主治……」，没有「用于」二字。
            # 不能因此把主治证候丢掉，否则该品种只能用功能词兜底，方证会失真。
            functions,indications=func.split('主治',1)
            functions=functions.strip().rstrip('。；;')
            indications='用于'+indications.strip()
        elif re.search(r'对.{0,40}(所致|具有|患者)',func):
            # 「……。对毒瘀内结所致肿瘤患者具有……」：把「对……」之后视为主治，
            # 不要把整段功能重复塞进 indications。
            functions,indications=func.split('对',1)
            functions=functions.strip().rstrip('。；;')
            indications='用于'+indications.strip()
        else:
            # 少数条目只有功能、没有独立主治（如「健胃驱风。」）。
            # 功能本身也是方证信息，保留到 indications，避免整条空白。
            functions=func.strip().rstrip('。；;')
            indications=func.strip()
        # 极少数条目在「主要」处被网页分段截断，去掉这个残尾，避免把
        # 「主要」当成功能词参与方证抽取。
        functions=re.sub(r'[。；;]?\s*主要\s*$','',functions).strip()
        if functions=='' and indications:
            functions=indications.replace('用于','',1).strip().rstrip('。')
        usage=sec.get('用法与用量','').strip()
        attention='\n'.join(x for x in [sec.get('注意',''),sec.get('注意事项',''),sec.get('禁忌','')] if x).strip()
        spec=sec.get('规格','').strip()
        form=form_of(title)
        route=route_of(title,form,usage)
        rows.append({
            'entryId':int(os.path.basename(f).replace('.json','')),
            'name':title,
            'baseName':norm_title(title),
            'pinyin':e.get('pinyinTitle',''),
            'page':e.get('pageNum'),
            'form':form,
            'route':route,
            'lead':lead,
            'composition':comp,
            'crossRef':cross,
            'functions':functions,
            'indications':indications,
            'usage':usage,
            'attention':attention,
            'spec':spec,
            'storage':sec.get('贮藏','').strip(),
        })
    rows.sort(key=lambda x:(x['page'],x['entryId']))
    os.makedirs(os.path.dirname(OUT),exist_ok=True)
    json.dump(rows,open(OUT,'w'),ensure_ascii=False,indent=1)
    print('wrote',len(rows),'to',OUT)
    from collections import Counter
    print('forms',Counter(r['form'] for r in rows).most_common(20))
    print('routes',Counter(r['route'] for r in rows).most_common(20))
    print('no comp',sum(1 for r in rows if not r['composition']))
    print('no func',sum(1 for r in rows if not r['functions'] and not r['indications']))
    print('no indications',sum(1 for r in rows if not r['indications']))

if __name__=='__main__': main()
