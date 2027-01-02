'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {createHash}=require('node:crypto');
const dir=path.join(__dirname,'../public/speaking');

// A local checkout can contain uncommitted speaking changes.
function localVersion(){
  const hash=createHash('sha256');
  for(const folder of [dir,__dirname]){
    const files=fs.readdirSync(folder).filter(name=>folder===dir
      ? /\.(?:html|css|m?js|json)$/.test(name)
      : /^speaking(?:-life|-background)?\.js$/.test(name));
    for(const name of files.sort())hash.update(fs.readFileSync(path.join(folder,name)));
  }
  return hash.digest('hex').slice(0,8);
}

module.exports=function speakingPage(req,res){
  const commit=process.env.RENDER_GIT_COMMIT||'';
  const version=/^[a-f0-9]{40}$/i.test(commit)?commit.slice(0,8):localVersion();
  res.set({'Cache-Control':'no-store','X-Speaking-Version':version});
  if(req.method==='HEAD')return res.end();
  const html=fs.readFileSync(path.join(dir,'index.html'),'utf8');
  res.type('html').send(html.replace('data-version=""','data-version="'+version+'"'));
};
