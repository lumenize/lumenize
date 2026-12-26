import sys, gzip, collections, re
def rd(b,i):
    r=0;s=0
    while True:
        c=b[i];i+=1;r|=(c&127)<<s;s+=7
        if c<128: return r,i
def fields(b):
    i=0
    while i<len(b):
        k,i=rd(b,i);f,w=k>>3,k&7
        if w==0: v,i=rd(b,i)
        elif w==2: n,i=rd(b,i); v=b[i:i+n]; i+=n
        elif w==1: v=b[i:i+8]; i+=8
        elif w==5: v=b[i:i+4]; i+=4
        else: raise Exception(w)
        yield f,w,v
def packed(v,w):
    if w==0: return [v]
    out=[];i=0
    while i<len(v): x,i=rd(v,i); out.append(x)
    return out
raw=open(sys.argv[1],'rb').read()
if raw[:2]==b'\x1f\x8b': raw=gzip.decompress(raw)
strs=[];samples=[];locs={};funcs={};stypes=[]
for f,w,v in fields(raw):
    if f==6: strs.append(v.decode('utf8','replace'))
    elif f==1: stypes.append({ff:vv for ff,ww,vv in fields(v)})
    elif f==2:
        l=[];val=[]
        for ff,ww,vv in fields(v):
            if ff==1: l+=packed(vv,ww)
            elif ff==2: val+=packed(vv,ww)
        samples.append((l,val))
    elif f==4:
        d={'lines':[]}
        for ff,ww,vv in fields(v):
            if ff==1: d['id']=vv
            elif ff==4: d['lines'].append({a:c for a,b_,c in fields(vv)})
        locs[d['id']]=d
    elif f==5:
        d={a:c for a,b_,c in fields(v)}; funcs[d[1]]=d
def name(lid):
    out=[]
    for ln in locs[lid]['lines']:
        fn=funcs.get(ln.get(1),{})
        out.append((strs[fn.get(2,0)] or '(anon)', strs[fn.get(4,0)], ln.get(2,0)))
    return out or [('?','',0)]
print('sample types', [(strs[s.get(1,0)],strs[s.get(2,0)]) for s in stypes], 'samples', len(samples))
vi=len(stypes)-1
self_=collections.Counter(); cum=collections.Counter(); total=0
stacks=[]
for l,val in samples:
    v=val[vi]; total+=v
    frames=[fr for lid in l for fr in name(lid)]  # leaf first
    stacks.append((frames,v))
    self_[frames[0][0]+'  '+frames[0][1].split('/')[-1]]+=v
    for k in {fr[0] for fr in frames}: cum[k]+=v
print('total',total)
print('--- self')
for k,v in self_.most_common(40): print(f'{100*v/total:5.1f}%  {k}')
print('--- cumulative')
for k,v in cum.most_common(90): print(f'{100*v/total:5.1f}%  {k}')
import pickle; pickle.dump((stacks,total),open(sys.argv[1]+'.pkl','wb'))
