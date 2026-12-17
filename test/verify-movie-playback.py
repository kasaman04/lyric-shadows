"""Exercise Real and movie playback with local MP4s and a delayed media server."""
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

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


def check_audio_after_autoplay_denied(browser, url):
    page = browser.new_page(viewport={'width': 390, 'height': 844},
                            is_mobile=True, has_touch=True, reduced_motion='reduce')
    page.add_init_script("""(() => {
        const play = HTMLMediaElement.prototype.play;
        const blockedAudioScenes = window.blockedAudioScenes = new Set();
        let allowedVideo;
        document.addEventListener('click', event => {
            if (event.isTrusted && event.target.closest('.playback-area')) {
                allowedVideo = event.target.closest('.scene').querySelector('video');
            }
        }, true);
        HTMLMediaElement.prototype.play = function () {
            const scene = this.closest('.scene')?.dataset.scene;
            if (blockedAudioScenes.has(scene) && !this.muted && this !== allowedVideo) {
                return Promise.reject(new DOMException('Audio requires a tap', 'NotAllowedError'));
            }
            return play.call(this);
        };
    })()""")
    page.goto(url)
    page.evaluate("""() => RealShorts.open({
        container: document.querySelector('#app'), work: 'idiom', home: () => MovieStudy.close()
    })""")
    second, third, fourth = page.evaluate("""() => {
        const scenes = Array.from(document.querySelectorAll('.scene:not([hidden])'), scene => scene.dataset.scene);
        window.blockedAudioScenes.add(scenes[1]).add(scenes[2]);
        return scenes.slice(1, 4);
    }""")
    active = page.locator('.scene.is-active')
    active_video = 'document.querySelector(".scene.is-active video")'
    audible = f'{active_video} && !{active_video}.muted && {active_video}.currentTime > 0.2'
    page.wait_for_function(audible)

    active.locator('.swipe').tap()
    page.locator(f'.scene.is-active[data-scene="{second}"]').wait_for()
    active.locator('.play-with-audio').wait_for(state='visible')
    assert active.locator('video').evaluate('video => video.paused && !video.muted')
    active.get_by_role('button', name='音声付きで再生').tap()
    page.wait_for_function(audible)
    active.locator('.play-with-audio').wait_for(state='hidden')

    active.locator('.swipe').tap()
    page.locator(f'.scene.is-active[data-scene="{third}"]').wait_for()
    active.locator('.play-with-audio').wait_for(state='visible')
    active.locator('.swipe').tap()
    page.locator(f'.scene.is-active[data-scene="{fourth}"]').wait_for()
    page.wait_for_function(audible)
    assert active.locator('.sound').count() == 0
    page.close()
    print('audible playback after a blocked autoplay passed')


def check_completion_position(browser, url, work):
    """The cloud store can send a change notification inside complete()."""
    page = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.route('**/api/pet/*/movies', lambda route: route.fulfill(json=route.request.post_data_json))
    page.goto(url)
    ids = page.evaluate("""work => {
        const real = work === 'date';
        const scenes = real ? REAL_SHORT_SCENES.filter(s => s.category === work)
                            : MOVIE_SCENES.filter(s => s.work === 'Before Sunrise');
        const ids = scenes.map(s => s.id);
        const limit = MovieStudyProgress.limitFor(ids[0]);
        // Keep four unfinished scenes. The third has to skip a completed neighbor.
        const counts = Object.fromEntries(ids.map((id, i) => [id, [0,1,3,5].includes(i) ? limit-1 : limit]));
        localStorage.setItem(MovieStudyProgress.key, JSON.stringify(counts));
        MovieStudy.initialize('test-completion-position');
        // Isolate navigation from media timing. The real progress store still counts each pass.
        MovieStudyProgress.createPass = () => ({sample(){}, reset(){}, finish(){return true;}});
        history.replaceState(null, '', '?scene=' + ids[3]);
        (real ? RealShorts : MovieStudy).open({
            container:document.querySelector('#app'), work, home:()=>MovieStudy.close()
        });
        return ids;
    }""", work)
    page.wait_for_timeout(250)
    active = page.locator('.scene.is-active')
    assert active.get_attribute('data-scene') == ids[3]
    for target, position in [(ids[5], 2), (ids[1], 1), (ids[0], 0), (None, None)]:
        active.locator('video').dispatch_event('ended')
        page.wait_for_timeout(250)
        assert not errors, errors
        if target is None:
            assert page.locator('.movie-empty').is_visible()
            assert page.locator('video').count() == 0
            assert 'scene=' not in page.url
        else:
            assert active.get_attribute('data-scene') == target, page.url
            params = parse_qs(urlsplit(page.url).query)
            assert params['scene'] == [target] and params['work'] == [work], page.url
            assert page.locator('.feed').evaluate('(e)=>Math.round(e.scrollTop/e.clientHeight)') == position
    page.close()
    print(work, 'completion position passed')


if __name__ == '__main__':
    server = subprocess.Popen(['node', '-e', SERVER, str(SOURCE)], cwd=ROOT,
                              stdout=subprocess.PIPE, text=True)
    try:
        origin = 'http://127.0.0.1:' + server.stdout.readline().strip() + '/'
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
            for work in ['date', 'sunrise']:
                check_completion_position(browser, origin, work)
            for work in ['omission', 'sunrise']:
                check(browser, origin, work)
            check_audio_after_autoplay_denied(browser, origin)
            browser.close()
    finally:
        server.terminate()
        server.wait()
