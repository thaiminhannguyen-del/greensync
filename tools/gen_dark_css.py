import re,colorsys,sys
SITE='/home/user/greensync/site/'
FILES=['styles.css','v2.css','weather-panel.css','monitor.css','history.css','gs3.css']
NAMED={'white':'#ffffff'}
def parse_hex(h):
    h=h[1:]
    if len(h) in(3,4): h=''.join(c*2 for c in h)
    r,g,b=(int(h[i:i+2],16)/255 for i in (0,2,4))
    a=int(h[6:8],16)/255 if len(h)==8 else 1
    return r,g,b,a
def fmt(r,g,b,a):
    if a>=0.999: return '#%02x%02x%02x'%(round(r*255),round(g*255),round(b*255))
    return 'rgba(%d,%d,%d,%.2f)'%(round(r*255),round(g*255),round(b*255),a)
def tx(rgba,kind):
    r,g,b,a=rgba
    h,l,s=colorsys.rgb_to_hls(r,g,b)
    if kind in('bg','border') and s<0.08: h,s=0.38,0.3
    if kind=='bg':
        if l<0.6: return None
        if a<0.2 and l>0.9: return None  # faint white overlays on dark heroes
        nl=0.07+(1-l)*0.55; ns=min(s,0.45)
    elif kind=='border':
        if l<0.6: return None
        nl=0.16+(1-l)*0.35; ns=min(s,0.4)
    else:
        if l>=0.5: return None
        nl=0.62+(0.5-l)*0.7; ns=min(s,0.55)
    r,g,b=colorsys.hls_to_rgb(h,nl,ns)
    return fmt(r,g,b,a)
COL=re.compile(r'#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*(?:,\s*[\d.]+\s*)?\)|\bwhite\b')
def conv_value(v,kind):
    changed=[False]
    def rep(m):
        t=m.group(0)
        if t.startswith('#'): rgba=parse_hex(t)
        elif t=='white': rgba=(1,1,1,1)
        else:
            n=[float(x) for x in re.findall(r'[\d.]+',t)]; rgba=(n[0]/255,n[1]/255,n[2]/255,n[3] if len(n)>3 else 1)
        o=tx(rgba,kind)
        if o is None: return t
        changed[0]=True; return o
    if 'url(' in v: return None
    out=COL.sub(rep,v)
    return out if changed[0] else None
PROPS={'background':'bg','background-color':'bg','background-image':'bg','color':'fg','border':'border','border-color':'border','border-top':'border','border-bottom':'border','border-left':'border','border-right':'border','border-top-color':'border','border-bottom-color':'border','border-left-color':'border','border-right-color':'border'}
SKIP_SEL=re.compile(r'gs-top|gs-hero|gs-live|gs-gauge|gs-chip|gs-scene|camera-frame|gs-camera-frame|gs-door|v2-hero|notification-badge|::selection|gs-skip|primary-button|\.switch|gs-tab|brand__logo|gs-brand')
def walk(css,media,out):
    i=0;n=len(css)
    while i<n:
        j=css.find('{',i)
        if j<0: break
        head=css[i:j].strip()
        # find matching brace
        depth=1;k=j+1
        while k<n and depth:
            if css[k]=='{':depth+=1
            elif css[k]=='}':depth-=1
            k+=1
        body=css[j+1:k-1]
        if head.startswith('@media') or head.startswith('@supports'):
            sub=[];walk(body,head,sub)
            if sub: out.append(head+'{'+''.join(sub)+'}')
        elif head.startswith('@'):
            pass
        else:
            decls=[]
            for d in body.split(';'):
                if ':' not in d: continue
                p,v=d.split(':',1);p=p.strip().lower();v=v.strip()
                if p not in PROPS: continue
                imp='!important' in v
                nv=conv_value(v.replace('!important','').strip(),PROPS[p])
                if nv: decls.append(f'{p}:{nv}'+('!important' if imp else ''))
            if decls:
                sels=[s.strip() for s in re.sub(r'/\*.*?\*/','',head,flags=re.S).split(',') if s.strip()]
                sels=[s for s in sels if not SKIP_SEL.search(s)]
                if sels:
                    ps=[]
                    for s in sels:
                        if s.startswith(':root'): continue
                        if s.startswith('html'): s=s[4:].strip() or 'body'
                        ps.append(':root[data-theme=dark] '+s)
                    if ps: out.append(','.join(ps)+'{'+';'.join(decls)+'}')
        i=k
res=[]
for f in FILES:
    css=re.sub(r'/\*.*?\*/','',open(SITE+f,encoding='utf8').read(),flags=re.S)
    sub=[];walk(css,None,sub)
    res.append(f'/* auto: {f} */\n'+'\n'.join(sub))
open('/home/user/build/dark/auto.css','w').write('\n'.join(res))
print(sum(len(r) for r in res))
