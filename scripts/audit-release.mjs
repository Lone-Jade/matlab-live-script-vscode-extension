import {execFileSync} from 'node:child_process';
import {readFileSync,existsSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import assert from 'node:assert/strict';
const git=(...args)=>execFileSync('git',args,{maxBuffer:128*1024*1024});
const tracked=git('ls-files','-z').toString().split('\0').filter(Boolean);
const counts={current:{},history:{},metadata:{}};
const rules={
    credentials:/-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{32,}|github_pat_[\w]{60,}|AKIA[A-Z0-9]{16}|(?:api[_-]?key|access[_-]?token|password)\s*[:=]\s*["'][\w/+.-]{14,}/i,
    home:/(?:[A-Z]:[\\/]+Users[\\/]+[^/\\\s]+|\/(?:Users|home)\/[\w.-]+\/)/i,
    drive:/\b[A-Z]:[\\/][\w\p{L}+. -]+[\\/]/u,
    email:/[\w.+-]+@(?!users\.noreply\.github\.com)[\w.-]+\.[a-z]{2,}/i,
    localIdentity:/\bXI[W]EI\b/,
};
function scan(group,name,bytes){
    const findings=counts[group];
    const hit=k=>findings[k]=(findings[k]??0)+1;
    if(/(?:^|\/)(?:\.local|\.env|\.npmrc|\.venv)(?:\/|$)|\.(mlx|mat|fig|pfx|pem|key|vsix)$/i.test(name))hit('privateFiles');
    if(bytes.includes(0))hit('binary');
    const text=bytes.toString();
    for(const [k,r] of Object.entries(rules))if(r.test(text))hit(k);
}
for(const name of tracked){
    const bytes=readFileSync(name);
    scan('current',name,bytes);
    if(name.endsWith('.md') && name!=='THIRD_PARTY_NOTICES.md'){
        for(const match of bytes.toString().matchAll(/\]\(([^()\s]+)\)/g)){
            const path=match[1].split('#')[0];
            if(!path||/^(?:https?:|mailto:)/.test(path))continue;
            if(!existsSync(resolve(dirname(name),decodeURIComponent(path))))throw Error('Broken relative link in '+name);
        }
    }
}
const entries=git('rev-list','--objects','--all').toString().trim().split('\n');
const objects=gitBatch(entries.map(line=>line.split(' ')[0]).join('\n')+'\n');
function gitBatch(input){return execFileSync('git',['cat-file','--batch'],{input,maxBuffer:128*1024*1024});}
let offset=0,blobs=0;
for(const line of entries){
    const end=objects.indexOf(10,offset);
    const [,type,size]=objects.subarray(offset,end).toString().split(' ');
    const body=objects.subarray(end+1,end+1+Number(size));
    if(type==='blob'){scan('history',line.slice(line.indexOf(' ')+1),body);blobs++;}
    if(type==='commit'||type==='tag')scan('metadata','',body);
    offset=end+2+Number(size);
}
const pkg=JSON.parse(readFileSync('package.json'));
const lock=JSON.parse(readFileSync('package-lock.json'));
assert.equal(pkg.version,lock.version);
assert.equal(pkg.version,lock.packages[''].version);
assert.equal(pkg.license,'MIT');
assert.equal(pkg.license,lock.packages[''].license);
assert.ok(tracked.includes('LICENSE') && readFileSync('LICENSE','utf8').startsWith('MIT License'));
const licenses={};
for(const [path,item] of Object.entries(lock.packages)){
    if(!path)continue;
    assert.ok(item.license,'Missing dependency license metadata');
    licenses[item.license]=(licenses[item.license]??0)+1;
}
for(const name of ['README.md','README.zh-CN.md','CHANGELOG.md','resources/CHANGELOG.md']){
    assert.ok(readFileSync(name,'utf8').includes(pkg.version),'Review version in '+name);
}
const notices=readFileSync('THIRD_PARTY_NOTICES.md','utf8');
const bundled=[...notices.matchAll(/^## (.+?) (.+)$/gm)].map(m=>m[1]+'@'+m[2]);
assert.ok(bundled.length && notices.split('~~~text').length>bundled.length);
for(const name of Object.keys(pkg.dependencies)){
    if(!name.startsWith('@types/'))assert.ok(bundled.some(k=>k.startsWith(name+'@')),'Review bundled notices for '+name);
}
for(const file of ['demo.vsix','.local/sample','test-results/sample','sample.mlx','.env','dist/extension.cjs']){
    git('check-ignore','-q',file);
}
const report={version:pkg.version,license:pkg.license,private:pkg.private,tracked:tracked.length,blobs,counts,
    direct:Object.keys(pkg.dependencies).length,dev:Object.keys(pkg.devDependencies).length,
    lockEntries:Object.keys(lock.packages).length-1,licenses,bundled,publicRelease:false};
mkdirSync('test-results',{recursive:true});
writeFileSync('test-results/release-audit.json',JSON.stringify(report,null,2));
console.log({...report,bundled:bundled.length});
if(Object.values(counts).some(group=>group.credentials||group.privateFiles||group.home))throw Error('Manual privacy review required. No matched values printed.');
