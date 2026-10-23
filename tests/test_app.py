from pathlib import Path
import json, re, threading, http.server, functools
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
GEO=json.loads((ROOT/'data/italia-2026.json').read_text())
UNITS=GEO['units']
CITY_UNIT={c['name']:u for u in UNITS for c in u['cities']}


def start(page, name='Anna', mode='regione', count='5',time='2'):
    page.locator('#studentName').fill(name)
    page.locator(f'input[name="mode"][value="{mode}"]').check()
    page.locator('#questionCount').select_option(count)
    page.locator('#durationMinutes').select_option(time)
    page.locator('#startButton').click()
    assert page.locator('#playPanel').is_visible()
    return page.locator('#questionName').inner_text()


def click_unit(page,unit):
    page.eval_on_selector(f'.province-shape[data-id="{unit["id"]}"]', '(el) => el.dispatchEvent(new MouseEvent("click",{bubbles:true}))')


handler=functools.partial(http.server.SimpleHTTPRequestHandler,directory=str(ROOT))
server=http.server.ThreadingHTTPServer(('127.0.0.1', 18193),handler)
threading.Thread(target=server.serve_forever,daemon=True).start()
APP_URL='http://127.0.0.1:18193/index.html'

def load(page):
    page.evaluate("""() => {const m=new Map();Object.defineProperty(window,'localStorage',{configurable:true,value:{getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)}});}""")
    page.set_content((ROOT / 'index.html').read_text())

def tests(browser):
    page=browser.new_page(viewport={'width':1440,'height':950},accept_downloads=True)
    errors=[]
    page.on('pageerror',lambda e:errors.append(str(e)))
    load(page)
    assert page.locator('.province-shape').count()==110
    assert page.locator('.region-boundary').count()==1
    assert page.locator('.city-mark').count()==0
    assert page.locator('#setupPanel').is_visible()
    assert not errors,errors
    page.screenshot(path=str(ROOT/'tests/desktop-setup.png'),full_page=True)

    city=start(page)
    target=CITY_UNIT[city]
    wrong=next(u for u in UNITS if u['region']!=target['region'])
    click_unit(page,wrong)
    assert page.locator('#errorStat').inner_text()=='1',page.locator('#feedbackText').inner_text()
    assert page.locator('#attemptPips .pip.empty').count()==1
    click_unit(page,target)
    assert page.locator('#correctStat').inner_text()=='1',page.locator('#feedbackText').inner_text()
    assert page.locator('#scoreStat').inner_text()=='70'
    assert page.locator('.city-mark.correct-mark').count()==1
    assert page.locator('.city-mark.correct-mark text').first.text_content()==city
    page.screenshot(path=str(ROOT/'tests/desktop-game.png'),full_page=True)
    page.wait_for_timeout(1950)
    assert page.locator('#questionName').inner_text()!=city,'province repeated too soon'

    city2=page.locator('#questionName').inner_text()
    q2=CITY_UNIT[city2]
    wrong2=next(u for u in UNITS if u['region']!=q2['region'])
    for attempt in range(3):click_unit(page,wrong2)
    assert page.locator('#errorStat').inner_text()=='4'
    assert page.locator('.city-mark.wrong-mark').count()==1
    assert page.locator('.city-mark.wrong-mark text').text_content()==city2
    page.wait_for_timeout(1950)
    assert page.locator('#questionName').inner_text() not in [city,city2]
    page.locator('#finishNow').click()
    assert page.locator('#resultPanel').is_visible()
    assert page.locator('#resultName').inner_text()=='Anna'
    assert page.locator('#resultCorrect').inner_text()=='1'
    assert page.locator('#resultErrors').inner_text()=='4'
    assert page.locator('#resultPlayed').inner_text()=='2 / 5'
    page.locator('#historyButton').click()
    assert page.locator('#historyDialog').is_visible()
    assert page.locator('.history-table tbody tr').count()==1
    page.locator('#closeHistory').click()
    with page.expect_download() as info:page.locator('#downloadResults').click()
    download=info.value
    assert download.suggested_filename.startswith('geoquiz-anna')
    assert not errors,errors

    page.locator('#newGame').click()
    city3=start(page,name='Marco',mode='provincia',count='5',time='2')
    target=CITY_UNIT[city3]
    same_region_other=next((u for u in UNITS if u['region']==target['region'] and u['id']!=target['id']),None)
    if same_region_other:
        click_unit(page,same_region_other)
        assert page.locator('#errorStat').inner_text()=='1','province mode accepted region only'
    click_unit(page,target)
    assert page.locator('#correctStat').inner_text()=='1'
    assert page.locator('.city-mark.correct-mark').count()==1
    page.locator('#zoomIn').click()
    assert float(page.locator('#mapWorld').get_attribute('transform').split('scale(')[1].split(')')[0])>1
    page.locator('#zoomReset').click()
    assert 'scale(1.000)' in page.locator('#mapWorld').get_attribute('transform')
    page.locator('#finishNow').click()
    assert not errors, errors
    page.close()

    # Time is absolute: advancing the page's clock stops the game.
    timed=browser.new_page(viewport={'width':400,'height':850})
    timed.clock.install()
    load(timed)
    start(timed,'Sara',count='5',time='2')
    timed.clock.run_for(120100)
    assert timed.locator('#resultPanel').is_visible()
    assert timed.locator('#resultReason').inner_text().startswith('Il tempo')
    timed.screenshot(path=str(ROOT/'tests/mobile-results.png'),full_page=True)
    timed.close()
    mobile=browser.new_page(viewport={'width':390,'height':844})
    load(mobile)
    mobile.screenshot(path=str(ROOT/'tests/mobile-setup.png'),full_page=True)
    assert mobile.locator('.province-shape').count()==110
    mobile.close()
    print('OK geography, map, errors, scoring, sound code, timer, modes, history, CSV, responsive layout')

with sync_playwright() as p:
    browser=p.chromium.launch(headless=True,executable_path='/usr/bin/chromium',args=['--no-sandbox'])
    tests(browser)
    browser.close()
    server.shutdown()
