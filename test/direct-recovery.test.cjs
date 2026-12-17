const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const app=fs.readFileSync(require.resolve('../public/app.js'),'utf8');
const start=app.indexOf('function linkedDeviceId()'),end=app.indexOf('\nfunction loadHiddenPhrases()',start);
assert(start>=0&&end>start);const source=app.slice(start,end);
const target='12345678-1234-4234-8234-123456789abc',previous='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
function setup(hash,blocked=false){const memory=new Map([['phraseDeviceId',previous],['savedPhraseIds','["old"]'],['hiddenPhraseIds','["hidden"]']]),state={savedPhraseIds:new Set(['old']),hiddenPhraseIds:new Set(['hidden'])};let generated=0;
 const context={URLSearchParams,window:{location:{hash}},Date,state,DEVICE_ID_KEY:'phraseDeviceId',localStorage:{getItem:k=>memory.get(k)||null,setItem(k,v){if(blocked)throw Error('full');memory.set(k,v);}},readStoredValue:k=>memory.get(k)||'',writeStoredValue:(k,v)=>memory.set(k,v),writeStoredIds:(k,v)=>memory.set(k,JSON.stringify(v)),createDeviceId:()=>{generated++;return 'new-device-123456';}};
 const location = new URL('https://example.test/' + hash);
 context.URL = URL;
 context.location = context.window.location = location;
 context.history = { replaceState(_state, _title, url) { location.href = url; } };
 vm.createContext(context);vm.runInContext(source,context);return {context,memory,state,generated:()=>generated,load:()=>context.loadDeviceId()};}
test('direct home link selects the saved identity before loading data and backs up previous preferences',()=>{const s=setup('#saved-device='+target);assert.equal(s.load(),target);assert.equal(s.generated(),0);assert.equal(s.memory.get('phraseDeviceId'),target);assert.equal(s.state.savedPhraseIds.size,0);assert.equal(s.memory.get('savedPhraseIds'),'[]');const b=JSON.parse(s.memory.get('lyricIdentityBackupsV1'))[0];assert.equal(b.values.phraseDeviceId,previous);assert.equal(b.values.savedPhraseIds,'["old"]');});
test('refreshing the direct link keeps the same identity and does not reset restored preferences',()=>{const s=setup('#saved-device='+target);s.load();s.memory.set('savedPhraseIds','["restored"]');s.state.savedPhraseIds.add('restored');assert.equal(s.load(),target);assert.equal(JSON.parse(s.memory.get('lyricIdentityBackupsV1')).length,1);assert.equal(s.memory.get('savedPhraseIds'),'["restored"]');assert(s.state.savedPhraseIds.has('restored'));});
test('ordinary and invalid links preserve the current identity and preferences',()=>{for(const hash of ['','#pet','#saved-device=invalid']){const s=setup(hash);assert.equal(s.load(),previous);assert.equal(s.memory.get('savedPhraseIds'),'["old"]');}});
test('failed backup stops the switch without clearing the current preferences',()=>{const s=setup('#saved-device='+target,true);assert.throws(()=>s.load(),/full/);assert.equal(s.memory.get('phraseDeviceId'),previous);assert(s.state.savedPhraseIds.has('old'));assert.equal(s.memory.get('savedPhraseIds'),'["old"]');});
