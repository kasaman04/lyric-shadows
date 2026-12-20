"""Exercise Real and movie playback with local MP4s and a delayed media server."""
import subprocess
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT if (ROOT / 'node_modules').is_dir() else ROOT.parent / '英語字幕'
SERVER = r"""
const source=process.argv[1], express=require(source+'/node_modules/express'), app=express();
app.get('/',(req,res)=>res.send(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:0}</style>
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


def check_shuffle(browser, url):
    page = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True,
                            has_touch=True, reduced_motion='reduce')
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url)
    ids = page.evaluate("""() => {
        const ids = RealShorts.collection('pattern').scenes.map(s => s.id);
        window.current = () => document.querySelector('.scene.is-active');
        window.order = () => Array.from(document.querySelectorAll('.scene:not([hidden])'))
            .sort((a,b)=>a.offsetTop-b.offsetTop).map(el=>el.dataset.scene);
        RealShorts.open({container:document.querySelector('#app'),work:'pattern',sceneId:ids[12]});
        return ids;
    }""")
    scene = page.locator('.scene.is-active')
    video = scene.locator('video')
    shuffle = scene.get_by_role('button', name='ランダム再生')
    repeat = scene.locator('.repeat')
    page.wait_for_function('current().querySelector("video").currentTime>.2')
    page.evaluate('window.originalVideo=current().querySelector("video")')
    assert shuffle.bounding_box()['y'] < repeat.bounding_box()['y']
    for width, height in [(320, 568), (375, 667), (390, 844)]:
        page.set_viewport_size({'width': width, 'height': height})
        assert scene.evaluate("""s=>s.querySelector('.save').getBoundingClientRect().bottom <
            s.querySelector('.rewind').getBoundingClientRect().top""")
    assert repeat.get_attribute('aria-pressed') == 'true'
    shuffle.tap()
    queue = page.evaluate('order()')
    assert queue[0] == ids[12] and sorted(queue) == sorted(ids) and queue[1:] != ids[13:] + ids[:12]
    assert shuffle.get_attribute('aria-pressed') == 'true' and repeat.get_attribute('aria-pressed') == 'false'
    assert video.evaluate('v=>v===originalVideo && v.currentTime>.15 && !v.paused')
    # Let a real video finish and check both playback credit and audible continuation.
    page.wait_for_function('id=>current().dataset.scene===id && originalVideo.currentTime>.1', arg=queue[1], timeout=14000)
    assert video.evaluate('v=>v===originalVideo && !v.muted && !v.paused')
    assert page.evaluate('id=>JSON.parse(localStorage.getItem(MovieStudyProgress.key))[id]', queue[0]) == 1
    assert scene.locator('.scene-index').inner_text() == f'{ids.index(queue[1])+1} / {len(ids)}'
    scene.locator('.swipe-back').tap()
    assert scene.get_attribute('data-scene') == queue[0]
    scene.locator('.swipe').tap()
    assert scene.get_attribute('data-scene') == queue[1]
    # Exercise the rest of a complete round without waiting for every MP4.
    seen = page.evaluate("""count => Array.from({length:count},()=>{
        current().querySelector('video').dispatchEvent(new Event('ended'));
        return current().dataset.scene;
    })""", len(ids)-1)
    assert seen[:-1] == queue[2:] and seen[-1] != queue[-1]
    page.wait_for_function('originalVideo.currentTime>.1 && !originalVideo.paused')
    assert page.evaluate('order()') != queue
    assert page.locator('video').count() <= 3
    assert scene.get_attribute('data-scene') == seen[-1]
    repeat.tap()
    assert shuffle.get_attribute('aria-pressed') == 'false' and repeat.get_attribute('aria-pressed') == 'true'
    assert page.evaluate('order()') == ids
    assert scene.get_attribute('data-scene') == seen[-1]
    shuffle.tap()
    page.locator('select').select_option('date')
    assert page.evaluate("order().every(id=>id.startsWith('real-date-'))")
    shuffle.tap()
    assert page.evaluate("order().join()===RealShorts.collection('date').scenes.map(s=>s.id).join()")
    assert not errors, errors
    page.close()
    print('Shuffle, audible auto-advance, full round, manual navigation and repeat passed')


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


def check_circular_navigation(browser, url, work):
    page = browser.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
    errors = []
    page.on('pageerror', lambda error: errors.append(str(error)))
    page.goto(url)
    ids = page.evaluate("""work => {
        const real = work === 'pattern';
        const scenes = real ? REAL_SHORT_SCENES.filter(s => s.category === work) : MOVIE_SCENES;
        // Include completed clips in the middle and at the end of the source list.
        const visible = scenes.slice(0, -1).filter((s,i) => i < 2 || i >= scenes.length - 49);
        const hidden = scenes.filter(s => !visible.includes(s));
        localStorage.setItem(MovieStudyProgress.key, JSON.stringify(Object.fromEntries(
            hidden.map(s => [s.id, MovieStudyProgress.limitFor(s.id)]))));
        window.played = [];
        document.addEventListener('playing', e => played.push(e.target.closest('.scene').dataset.scene), true);
        (real ? RealShorts : MovieStudy).open({container: document.querySelector('#app'), work});
        return visible.map(s => s.id);
    }""", work)
    session = page.context.new_cdp_session(page)
    assert page.evaluate('innerWidth') == 390

    def swipe(dy):
        y = 200 if dy > 0 else 700
        for i in range(11):
            session.send('Input.dispatchTouchEvent', {
                'type': 'touchStart' if i == 0 else 'touchMove',
                'touchPoints': [{'x': 156, 'y': y + dy * i / 10}]
            })
            page.wait_for_timeout(22)
        session.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []})

    def check_position(index):
        page.wait_for_function("""([id, index]) => {
            const feed = document.querySelector('.feed'), section = document.querySelector('.scene.is-active');
            const video = section?.querySelector('video');
            return section?.dataset.scene === id && !video.paused && video.currentTime > .1 &&
                Math.abs(feed.scrollTop - index*feed.clientHeight) < 1;
        }""", arg=[ids[index], index], timeout=7000)
        assert page.locator('.is-active .scene-index').inner_text() == f'{index + 1} / {len(ids)}'
        assert parse_qs(urlsplit(page.url).query)['scene'] == [ids[index]]
        assert page.locator('video').count() <= 3
        assert page.evaluate("Array.from(document.querySelectorAll('video')).filter(v=>!v.paused).length") == 1

    last = len(ids) - 1
    check_position(0)
    swipe(100)
    check_position(last)
    assert set(page.evaluate('played')) == {ids[0], ids[last]}
    swipe(500)
    check_position(last - 1)
    swipe(-500)
    check_position(last)
    swipe(-100)
    check_position(0)
    swipe(-500)
    check_position(1)
    swipe(500)
    check_position(0)
    page.locator('.is-active .swipe-back').tap()
    check_position(last)
    page.locator('.is-active .swipe').tap()
    check_position(0)
    page.keyboard.press('ArrowUp')
    check_position(last)
    page.keyboard.press('ArrowDown')
    check_position(0)
    page.mouse.move(140, 250)
    page.mouse.wheel(0, -120)
    check_position(last)
    page.mouse.down()
    page.mouse.move(140, 155, steps=5)
    page.mouse.up()
    check_position(0)
    assert not errors, errors
    page.close()
    print(work, 'circular swipes, taps, keyboard and mouse passed', flush=True)


def check_completion_position(browser, url, work, shuffle=False):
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
    if shuffle:
        active.locator('.shuffle').tap()
        queue = page.evaluate("""()=>Array.from(document.querySelectorAll('.scene:not([hidden])'))
            .sort((a,b)=>a.offsetTop-b.offsetTop).map(el=>el.dataset.scene)""")
        assert queue[0] == ids[3] and set(queue) == {ids[0], ids[1], ids[3], ids[5]}
        steps = [(scene, 0) for scene in queue[1:]] + [(None, None)]
    else:
        steps = [(ids[5], 2), (ids[1], 1), (ids[0], 0), (None, None)]
    for target, position in steps:
        active.locator('video').dispatch_event('ended')
        page.wait_for_timeout(250)
        assert not errors, errors
        if target is None:
            assert page.locator('.movie-empty').is_visible()
            assert page.locator('video').count() == 0
            assert 'scene=' not in page.url
        else:
            assert active.get_attribute('data-scene') == target, page.url
            assert active.locator('.swipe-nav').is_visible() == (page.locator('.scene:not([hidden])').count() > 1)
            params = parse_qs(urlsplit(page.url).query)
            assert params['scene'] == [target] and params['work'] == [work], page.url
            assert page.locator('.feed').evaluate('(e)=>Math.round(e.scrollTop/e.clientHeight)') == position
    page.close()
    print(work, 'shuffle' if shuffle else 'ordered', 'completion position passed')


if __name__ == '__main__':
    server = subprocess.Popen(['node', '-e', SERVER, str(SOURCE)], cwd=ROOT,
                              stdout=subprocess.PIPE, text=True)
    try:
        origin = 'http://127.0.0.1:' + server.stdout.readline().strip() + '/'
        with sync_playwright() as pw:
            browser = pw.chromium.launch(args=['--autoplay-policy=no-user-gesture-required'])
            check_shuffle(browser, origin)
            check_completion_position(browser, origin, 'date', shuffle=True)
            for work in ['pattern', 'all']:
                check_circular_navigation(browser, origin, work)
            for work in ['date', 'sunrise']:
                check_completion_position(browser, origin, work)
            for work in ['omission', 'sunrise']:
                check(browser, origin, work)
            check_audio_after_autoplay_denied(browser, origin)
            browser.close()
    finally:
        server.terminate()
        server.wait()
