"""Build the independent, offline-ready Geoquiz Italia HTML and blank SVG map."""
from pathlib import Path
import json
from html import escape

ROOT = Path(__file__).parent

def build():
    data = json.loads((ROOT / 'data/italia-2026.json').read_text(encoding='utf-8'))
    config = json.loads((ROOT / 'config.json').read_text(encoding='utf-8'))
    raw = (ROOT / 'app.html').read_text(encoding='utf-8')
    raw = raw.replace('<link rel="stylesheet" href="style.css">', '<style>\n'+(ROOT / 'style.css').read_text(encoding='utf-8')+'\n</style>')
    raw = raw.replace('<!-- BUILD_DATA -->', '<script type="application/json" id="geo-data">'+json.dumps(data,ensure_ascii=False,separators=(',',':'))+'</script>')
    raw = raw.replace('<!-- BUILD_CONFIG -->','<script type="application/json" id="app-config">'+json.dumps(config,ensure_ascii=False,separators=(',',':'))+'</script>')
    raw = raw.replace('<script src="app.js" defer></script>','<script>\n'+(ROOT / 'app.js').read_text(encoding='utf-8')+'\n</script>')
    assert '<!-- BUILD_' not in raw
    (ROOT/'index.html').write_text(raw,encoding='utf-8')

    alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
    def decode(raw):
        res=[]
        for n in range(0,len(raw),4):
            x=(alphabet.index(raw[n])*64+alphabet.index(raw[n+1]))/200+6
            y=48-(alphabet.index(raw[n+2])*64+alphabet.index(raw[n+3]))/200
            res.append((36+(x-6)*47,20+(48-y)*49.5))
        return res
    arcs=[decode(s) for s in data['arcs']]
    def path(refs):
        coords=[]
        for v in refs:
            part=arcs[v if v>=0 else ~v]
            if v<0:part=part[::-1]
            coords.extend(part if not coords else part[1:])
        if not coords:return ''
        return 'M'+'L'.join(f'{x:.1f},{y:.1f}' for x,y in coords)+'Z'
    pieces=['<?xml version="1.0" encoding="UTF-8"?>',
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 700" role="img" aria-label="Italia: confini delle 110 province">',
            '<rect width="720" height="700" fill="#f2f8f4"/>',
            '<g fill="#fffdf7" stroke="#90aea2" stroke-width="1" stroke-linejoin="round">']
    for u in data['units']:
        d=''.join(path(r) for poly in u['polygons'] for r in poly)
        pieces.append(f'<path id="prov-{u["id"]}" data-provincia="{escape(u["name"],quote=True)}" data-regione="{escape(u["region"],quote=True)}" fill-rule="evenodd" d="{d}"/>')
    pieces.append('</g></svg>')
    (ROOT/'italia.svg').write_text('\n'.join(pieces)+'\n',encoding='utf-8')
    print('Creati index.html e italia.svg: 110 province, 20 regioni, 119 capoluoghi')

if __name__=='__main__':build()
