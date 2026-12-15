"""Exercise Real and movie playback with local MP4s and a delayed media server."""
import subprocess
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT if (ROOT / 'node_modules').is_dir() else ROOT.parent / '英語字幕'
SERVER = r"""
const source=process.argv[1], express=require(source+'/node_modules/express'), app=express();
app.get('/',(req,res)=>res.send(`<!doctype html><meta charset="utf-8"><style>body{margin:0}</style>
<link rel="stylesheet" href="/movie-study.css"><link rel="stylesheet" href="/real-shorts.css">
<div id="app"></div><script src="/pet-playback.js"></script><script src="/movie-study-data.js"></script>
<script src="/movie-study-progress.js"></script><script src="/movie-study.js"></script>
<script src="/real-shorts-data.js"></script><script src="/real-shorts.js"></script>`));
app.use((req,res,next)=>/\.(jpg|mp4)$/.test(req.path)?setTimeout(next,160):next());
app.use(express.static('public'));
app.use(express.static(source+'/public'));
const server=app.listen(0,'127.0.0.1',()=>console.log(server.address().port));
"""


def check(browser, url, work):
    page = browser.new_page(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    errors, requests = [], []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.on('request', lambda req: requests.append(req.url.split('?')[0]))
    page.goto(url)
    page.evaluate("""work=>{
        window.active=()=>document.querySelector('.is-active video');
        window.plays=[];
        document.addEventListener('playing',e=>plays.push(e.target.currentSrc),true);
        (work==='sunrise'?MovieStudy:RealShorts).open({
            container:document.querySelector('#app'),work,home:()=>MovieStudy.close()
        });
    }""", work)
    page.wait_for_function('active()?.currentTime>.3')
    assert sum(path.endswith('.jpg') for path in requests) <= 2
    assert page.locator('video').count() == 2
    if work == 'omission':
        page.wait_for_function("document.querySelector('.is-active + .scene video').readyState>=2")
        page.wait_for_function('plays.length>=2')
        assert page.evaluate('plays[0]===plays[1]')
        assert page.evaluate("JSON.parse(localStorage.getItem(MovieStudyProgress.key))['real-omission-01']") == 1
        page.locator('.is-active .playback-area').click()
        page.wait_for_function('active().paused')
        page.locator('.is-active .rewind').click()
        page.wait_for_function('active().currentTime===0')
        page.locator('.is-active .playback-area').click()
        page.wait_for_function('active().currentTime>.1')
    for key in ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp']:
        page.evaluate('window.lastVideo=active()')
        page.keyboard.press(key)
        page.wait_for_function('active()!==lastVideo && active()?.currentTime>.1 && !active().paused')
        assert page.evaluate("Array.from(document.querySelectorAll('video')).filter(v=>!v.paused).length") == 1
        assert page.locator('video').count() <= 3
    if work == 'omission':
        page.locator('select').select_option('that')
        page.wait_for_function("active()?.currentSrc.includes('real-that-01') && active().currentTime>.1")
        page.locator('select').select_option('omission')
        page.wait_for_function("active()?.currentSrc.includes('real-omission-01') && active().currentTime>.1")
    page.evaluate('MovieStudy.close()')
    assert page.locator('video').count() == 0
    assert not errors, errors
    page.close()
    print(work, 'passed')


if __name__ == '__main__':
    server = subprocess.Popen(['node', '-e', SERVER, str(SOURCE)], cwd=ROOT,
                              stdout=subprocess.PIPE, text=True)
    try:
        origin = 'http://127.0.0.1:' + server.stdout.readline().strip() + '/'
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
            for work in ['omission', 'sunrise']:
                check(browser, origin, work)
            browser.close()
    finally:
        server.terminate()
        server.wait()
