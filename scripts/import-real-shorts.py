"""Import reviewed, locally acquired real-conversation clips into this app."""
import argparse
import concurrent.futures
import json
import re
import subprocess
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
LABELS={'random':'ランダムチャット','date':'デート','street':'街頭インタビュー','daily':'日常の掛け合い','phrase':'Would have','idiom':'フレーズ','that':'関係代名詞 that','omission':'関係代名詞の省略','pattern':'30型'}
parser=argparse.ArgumentParser()
parser.add_argument('--source',type=Path,default=ROOT.parent/'output/real-conversation-shorts-20261123')
args=parser.parse_args();source=args.source.resolve()
items=json.loads((source/'ready/manifest.json').read_text(encoding='utf-8'))['clips']
registry=ROOT/'data/real-shorts-scenes.json'
existing=json.loads(registry.read_text(encoding='utf-8')) if registry.exists() else []
by_id={scene['id']:scene for scene in existing}
counts={key:0 for key in LABELS}
incoming_ids=set()
for item in items:
    counts[item['category']]+=1
    item.setdefault('nativeId',f"real-{item['category']}-{counts[item['category']]:02}")
    sid=item['nativeId']
    digits = r'\d{2,3}' if item['category'] in ('idiom','pattern') else r'\d{2}'
    assert re.fullmatch(r'real-' + item['category'] + '-' + digits, sid), sid
    assert sid not in incoming_ids,('duplicate scene',sid)
    incoming_ids.add(sid)
    assert sid not in by_id or by_id[sid]['sourceVideoId']==item['id'],('existing progress belongs to another video',sid)
    assert item['captions'] and item['duration']>0,sid
    if item['category']=='pattern':
        if sid not in by_id and re.fullmatch(r'(?:\d+\s+)?I respect that[.!?]?', item['title'].strip(), re.I):
            raise ValueError(f"{sid}: 「I respect that.」は30型の新規候補から除外されています")
        assert any(cue.get('highlights') for cue in item['captions']),sid
    previous_end=0
    for cue in item['captions']:
        assert cue['en'].strip() and cue['ja'].strip(),sid
        assert previous_end<=cue['start']<cue['end']<=item['duration']+.01,(sid,cue)
        if 'highlights' in cue:
            for language in ('en','ja'):
                parts=cue['highlights'][language]
                assert isinstance(parts,list) and parts,(sid,language)
                offset=0
                for part in parts:
                    start=cue[language].find(part,offset)
                    assert part.strip() and start>=0,(sid,language,part)
                    offset=start+len(part)
        highlight = cue.get('jaHighlight')
        if highlight is not None:
            text = highlight['text']
            assert item['category'] in ('idiom','that','omission') and text.strip() and cue['ja'].count(text) == 1, (sid, highlight)
            assert cue['start'] <= highlight['start'] < highlight['end'] <= cue['end'], (sid, highlight)
        previous_end=cue['end']

def caption_english(text,ja):
    text=re.sub(r'\bi\b','I',text.strip())
    text=text[:1].upper()+text[1:]
    if text[-1:] not in '.?!…,:;—-':text+='?' if ja.endswith('？') else '.'
    return text

def build(item):
    sid=item['nativeId'];media=ROOT/'public/real-shorts/media'/(sid+'.mp4');poster=ROOT/'public/real-shorts/posters'/(sid+'.jpg')
    media.parent.mkdir(parents=True,exist_ok=True);poster.parent.mkdir(parents=True,exist_ok=True)
    if not media.exists():
        input_start=item.get('inputStart',item['start'])
        scale='scale=1280:720:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1' if item['category'] in ('phrase','idiom','that','omission','pattern') else 'scale=-2:1280,setsar=1'
        subprocess.run(['ffmpeg','-y','-nostdin','-v','error','-ss',str(input_start),'-i',str(source/'source'/(item['id']+'.mp4')),'-t',str(item['duration']),'-map','0:v:0','-map','0:a:0','-map_metadata','-1','-map_chapters','-1','-write_tmcd','0','-vf',scale,'-af','loudnorm=I=-16:TP=-1.5:LRA=11','-c:v','libx264','-preset','veryfast','-crf','21','-threads','3','-pix_fmt','yuv420p','-r','30','-c:a','aac','-ar','48000','-b:a','128k','-movflags','+faststart',str(media)],check=True)
    if not poster.exists():
        subprocess.run(['ffmpeg','-v','error','-ss',str(min(4,item['duration']/2)),'-i',str(media),'-vf','scale=360:-2','-frames:v','1','-q:v','3',str(poster)],check=True)
    result={'id':sid,'category':item['category'],'work':'リアル英会話','displayWork':LABELS[item['category']]+' · '+item['creator'],'title':item['title'],'description':LABELS[item['category']],'duration':item['duration'],'source':item['sourceUrl'],'sourceStart':item['start'],'sourceEnd':item['end'],'creator':item['creator'],'sourceVideoId':item['id'],'bakedEnglish':True,'video':'/real-shorts/media/'+media.name,'poster':'/real-shorts/posters/'+poster.name,'captions':[{'id':f'{sid}-cue-{i+1:03}','start':c['start'],'end':c['end'],'speechText':caption_english(c['en'],c['ja']),'language':'en','en':caption_english(c['en'],c['ja']),'ja':c['ja']} for i,c in enumerate(item['captions'])],'subtitleVerification':'source captions reviewed against independent local acoustic recognition; editorial Japanese review; not full human listening'}
    print(json.dumps({'id':sid,'seconds':item['duration'],'captions':len(result['captions'])}),flush=True)
    result['bakedEnglish']=item.get('bakedEnglish',True)
    for original, caption in zip(item['captions'], result['captions']):
        if 'highlights' in original:
            caption['highlights'] = original['highlights']
        if original.get('jaHighlight') is not None:
            caption['jaHighlight'] = original['jaHighlight']
    if item.get('targetPhrase'):result['targetPhrase']=item['targetPhrase']
    if item['category']=='phrase' and 'form' in item:
        assert item['form'] in ('negative','question'),sid
        result['form']=item['form']
    if item.get('description'):result['description']=item['description']
    if item.get('subtitleVerification'):result['subtitleVerification']=item['subtitleVerification']
    return result

with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
    imported=list(pool.map(build,items))
for scene in imported:by_id[scene['id']]=scene
published=list(by_id.values())
data=json.dumps(published,ensure_ascii=False,indent=2)
(ROOT/'data/real-shorts-scenes.json').write_text(data,encoding='utf-8')
(ROOT/'public/real-shorts-data.js').write_text('window.REAL_SHORT_SCENES = '+data+';\n',encoding='utf-8')
print(json.dumps({'scenes':len(published),'groups':counts,'seconds':round(sum(x['duration'] for x in published),3)}))
