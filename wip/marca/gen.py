import math
PHI=(1+5**0.5)/2
def spiral_path():
    b=math.log(PHI)/(math.pi/2); t1=1.72*math.pi; t0=t1-3.3*math.pi; n=260; R=168.0
    ts=[(t0+(t1-t0)*i/n) for i in range(n+1)]
    def rad(t): return R*math.exp(b*(t-t1))
    def hw(t): return min(0.19*rad(t), 25.0)
    def P(t,off):
        r=rad(t)+off
        return (r*math.cos(t), -r*math.sin(t))
    outer=[P(t,hw(t)) for t in ts]; inner=[P(t,-hw(t)) for t in ts][::-1]
    # ponta externa arredondada
    cx,cy=P(t1,0); h=hw(t1); a0=math.atan2(outer[-1][1]-cy, outer[-1][0]-cx)
    cap=[(cx+h*math.cos(a0-math.pi*j/16), cy+h*math.sin(a0-math.pi*j/16)) for j in range(1,16)]
    allp=outer+cap+inner
    xs=[p[0] for p in allp]; ys=[p[1] for p in allp]
    w=max(xs)-min(xs); hh=max(ys)-min(ys); sc=292/max(w,hh)
    ox=256-(min(xs)+w/2)*sc; oy=256-(min(ys)+hh/2)*sc
    return "M"+" L".join(f"{x*sc+ox:.1f} {y*sc+oy:.1f}" for x,y in allp)+" Z"
SP=spiral_path()
def grad(id_,a,b,c):
    return f'<linearGradient id="{id_}" gradientUnits="userSpaceOnUse" x1="110" y1="90" x2="400" y2="420"><stop offset="0" stop-color="{a}"/><stop offset=".55" stop-color="{b}"/><stop offset="1" stop-color="{c}"/></linearGradient>'
def svg(kind,theme,uid):
    dark = theme=='dark'
    bg = '#0B0B0C' if dark else '#FFFFFF'
    g = f'url(#g{uid})'
    main = g if dark else '#0B0B0C'
    accent = '#FFF6D6' if dark else g
    defs = grad(f'g{uid}','#F8E7A0','#D9B23C','#A47C1B') if dark else grad(f'g{uid}','#E2BC4A','#C39A2A','#8F6B14')
    if kind=='espiral':
        body=f'<path d="{SP}" fill="{g}"/>'
    elif kind=='monograma':
        body=(f'<path d="M140 396 L256 136 L372 396" fill="none" stroke="{main}" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>'
              f'<path d="M192 308 L320 308" fill="none" stroke="{main}" stroke-width="40" stroke-linecap="round"/>'
              f'<path d="M292 92 L334 50" fill="none" stroke="{accent}" stroke-width="34" stroke-linecap="round"/>')
    elif kind=='phi':
        body=(f'<circle cx="256" cy="268" r="102" fill="none" stroke="{main}" stroke-width="40"/>'
              f'<path d="M256 98 L256 424" stroke="{accent if not dark else g}" stroke-width="40" stroke-linecap="round"/>')
    elif kind=='barras':
        hs=[94,152,246]; x=114; parts=[]
        for i,h in enumerate(hs):
            col = (g if i<2 else accent) if dark else (main if i<2 else g)
            parts.append(f'<rect x="{x}" y="{392-h}" width="76" height="{h}" rx="22" fill="{col}"/>'); x+=104
        body=''.join(parts)
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><defs>{defs}</defs><rect width="512" height="512" fill="{bg}"/>{body}</svg>'
kinds=[('espiral','1 · Espiral áurea','A proporção áurea desenhada: a espiral que dá nome ao app.'),
       ('monograma','2 · Monograma Á','A letra do nome, com o acento em destaque.'),
       ('phi','3 · Phi (φ)','O símbolo matemático do número áureo.'),
       ('barras','4 · Barras áureas','Três barras em proporção áurea, como um gráfico subindo.')]
rows=[]; n=0
for k,title,desc in kinds:
    cells=[]
    for theme in ('dark','light'):
        n+=1; big=svg(k,theme,n)
        n+=1; small=svg(k,theme,n)
        n+=1; tiny=svg(k,theme,n)
        page = '#17171A' if theme=='dark' else '#ECECEF'
        ring = '0 0 0 1px rgba(255,255,255,.14)' if theme=='dark' else '0 0 0 1px rgba(0,0,0,.12)'
        cells.append(f'<div class="cell" style="background:{page}"><div class="big" style="box-shadow:{ring}">{big}</div><div class="smalls"><div class="round r96" style="box-shadow:{ring}">{small}</div><div class="round r48" style="box-shadow:{ring}">{tiny}</div></div></div>')
    rows.append(f'<section><header><h2>{title}</h2><p>{desc}</p></header><div class="pair">{"".join(cells)}</div></section>')
html=f'''<!doctype html><html lang="pt-BR"><meta charset="utf-8"><style>
*{{box-sizing:border-box}} body{{margin:0;background:#0B0B0C;color:#F4F1E8;font-family:"Plus Jakarta Sans","Inter","Segoe UI",system-ui,sans-serif;padding:28px 24px 32px;width:760px}}
h1{{font-size:26px;margin:0 0 4px;font-weight:700;letter-spacing:-.01em}} .sub{{color:#A9A493;font-size:14px;margin:0 0 22px}}
section{{margin:0 0 22px}} header{{margin:0 0 10px}} h2{{font-size:17px;margin:0;color:#E7C65A;font-weight:700}} header p{{margin:2px 0 0;color:#BDB8A8;font-size:13.5px}}
.pair{{display:grid;grid-template-columns:1fr 1fr;gap:12px}} .cell{{border-radius:18px;padding:18px;display:flex;align-items:center;justify-content:space-between;gap:14px}}
.big{{width:168px;height:168px;border-radius:38px;overflow:hidden}} .big svg,.round svg{{display:block;width:100%;height:100%}}
.smalls{{display:flex;flex-direction:column;align-items:center;gap:14px;padding-right:18px}} .round{{border-radius:50%;overflow:hidden}} .r96{{width:84px;height:84px}} .r48{{width:44px;height:44px}}
</style><h1>Áureo · opções de ícone</h1><p class="sub">Cada opção em fundo preto e em fundo branco, no tamanho grande e como aparece na tela inicial do celular.</p>{"".join(rows)}</html>'''
open('aureo.html','w').write(html)
for k,_,_ in kinds:
    open(f'icone-{k}-preto.svg','w').write(svg(k,'dark',1)); open(f'icone-{k}-branco.svg','w').write(svg(k,'light',1))
