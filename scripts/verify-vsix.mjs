import {unzipSync} from 'fflate';
import {createHash} from 'node:crypto';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const pkg=JSON.parse(readFileSync('package.json'));
const file=pkg.name+'-'+pkg.version+'.vsix';
const bytes=readFileSync(file);
const seen=new Set();
const zip=unzipSync(bytes,{filter:entry=>{
    assert.ok(!seen.has(entry.name.toLowerCase()),'Duplicate package entry');
    seen.add(entry.name.toLowerCase());
    return true;
}});
const expected=['package.json','package.nls.json','package.nls.zh-cn.json','LICENSE.txt','THIRD_PARTY_NOTICES.md',
    'dist/extension.cjs','dist/web/reader.js','dist/web/main.js','dist/web/reader.css','dist/web/Formula.js','dist/web/MarkdownLanguage.js',
    'resources/runtime.svg','resources/runtime.js','resources/runtime.css','resources/data.js','resources/data.css',
    'l10n/bundle.l10n.json','l10n/bundle.l10n.zh-cn.json','python/bridge/main.py','python/bridge/environment.py',
    'python/bridge/figures.py','matlab/+mlxbridge/analyze.m','matlab/+mlxbridge/page.m','matlab/+mlxbridge/figures.m',
    'readme.md','changelog.md'];
const manifest='extension.vsixmanifest';
assert.deepEqual(Object.keys(zip).sort(),[manifest,'[Content_Types].xml',...expected.map(f=>'extension/'+f)].sort());
assert.ok(Buffer.from(zip[manifest]).toString().includes('Version="'+pkg.version+'"'));
for(const name of expected){
    const path=({'readme.md':'resources/README.md','changelog.md':'resources/CHANGELOG.md','LICENSE.txt':'LICENSE'})[name]??name;
    const data=Buffer.from(zip['extension/'+name]);
    assert.ok(data.length && data.equals(readFileSync(path)),'Stale or empty VSIX file '+name);
    assert.ok(!/(?:[A-Z]:[\\/]+Users[\\/]|\/(?:Users|home)\/[^/]+\/|-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[A-Za-z0-9]{32,})/i.test(data.toString()),'Review private data in '+name);
}
assert.ok(Buffer.from(zip['extension/dist/web/reader.js']).toString().includes('./main.js'));
assert.ok(Buffer.from(zip['extension/dist/web/main.js']).toString().includes('import("./Formula.js")'));
assert.ok(Buffer.from(zip['extension/dist/web/main.js']).toString().includes('import("./MarkdownLanguage.js")'));
const report={file,entries:seen.size,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')};
mkdirSync('test-results',{recursive:true});
writeFileSync('test-results/vsix.json',JSON.stringify(report,null,2));
console.log(report);
