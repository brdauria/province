"""Builds the local geography dataset from the compact, 2026 ISTAT-derived files."""
from pathlib import Path
import json

ROOT = Path(__file__).parent
ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
RAW_ARCS = (ROOT / 'data/arcs.txt').read_text().replace('\n','').split('.')

def decode_arc(raw):
    assert len(raw) % 4 == 0 and len(raw) >= 8, raw
    points = []
    for i in range(0, len(raw), 4):
        a, b, c, d = (ALPHABET.index(ch) for ch in raw[i:i+4])
        x = (a * 64 + b) / 200 + 6
        y = 48 - (c * 64 + d) / 200
        points.append((x, y))
    return points


def resolve_ring(ids, arcs):
    out = []
    for idx in ids:
        part = arcs[idx if idx >= 0 else ~idx]
        if idx < 0:
            part = part[::-1]
        out.extend(part if not out else part[1:])
    if out and out[0] != out[-1]:
        out.append(out[0])
    return out


def get_polygons(unit, arcs):
    return [ [resolve_ring(r, arcs) for r in poly] for poly in unit['polygons'] ]


def parse():
    assert len(RAW_ARCS) == 510, len(RAW_ARCS)
    decoded = [decode_arc(x) for x in RAW_ARCS]
    lines = (ROOT / 'data/unita.txt').read_text().strip().splitlines()
    units = []
    for line in lines:
        code, name, region, polytext, citytext = line.split('|')
        polygons = [[[int(x) for x in ring.split(',')]
                     for ring in poly.split('_')]
                    for poly in polytext.split(';')]
        cities = []
        for city in citytext.split(';'):
            cityname, lon, lat = city.split('~')
            cities.append({'name':cityname, 'lon':float(lon), 'lat':float(lat)})
        units.append({'id':code, 'name':name, 'region':region, 'polygons':polygons, 'cities':cities})
    corrections = json.loads((ROOT / 'data/capoluoghi-centri.json').read_text())
    for unit in units:
        for city in unit['cities']:
            if city['name'] in corrections:
                city['lon'], city['lat'] = corrections[city['name']]
    assert len(units)==110, len(units)
    assert len(set(x['id'] for x in units))==110
    assert len(set(x['region'] for x in units))==20
    assert sum(len(x['cities']) for x in units)==119
    assert all(0 <= (~a if a < 0 else a) < len(decoded) for x in units for p in x['polygons'] for r in p for a in r)
    return decoded, units

if __name__=='__main__':
    arcs, units = parse()
    geo = {'version':'2026-01-01','arcs':RAW_ARCS,'units':units}
    path = ROOT / 'data/italia-2026.json'
    path.write_text(json.dumps(geo,ensure_ascii=False,separators=(',',':'))+'\n')
    print('wrote',path,'bytes',path.stat().st_size)
    from shapely.geometry import Polygon,Point
    outside = []
    for u in units:
        polys=[]
        for poly in get_polygons(u,arcs):
            if len(poly[0])>=4:
                try: polys.append(Polygon(poly[0],holes=[p for p in poly[1:] if len(p)>=4]).buffer(0))
                except Exception as ex: print('invalid',u['name'],ex)
        for city in u['cities']:
            pt=Point(city['lon'],city['lat'])
            if not any(p.buffer(.02).covers(pt) for p in polys):
                outside.append((u['name'],city['name'],city['lon'],city['lat'],round(min(p.distance(pt) for p in polys),3)))
    print('outside provinces',len(outside),'/119')
    for o in outside: print(o)
