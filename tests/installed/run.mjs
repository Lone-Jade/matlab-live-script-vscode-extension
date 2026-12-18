import '../environment.mjs';
import {spawnSync} from 'node:child_process';
import {join,resolve,dirname} from 'node:path';
import {mkdirSync,mkdtempSync,readdirSync,existsSync} from 'node:fs';
import assert from 'node:assert/strict';

const exe=process.env.VSCODE_EXECUTABLE;
assert.ok(exe && existsSync(exe),'Set VSCODE_EXECUTABLE to Microsoft Code.exe');
const base=dirname(exe);
const entry=['',...readdirSync(base).filter(n=>/^[a-f0-9]{8,40}$/i.test(n))]
    .map(dir=>join(base,dir,'resources/app/out/cli.js')).find(p=>existsSync(p));
assert.ok(entry,'Missing VS Code CLI');
mkdirSync('.vscode-test',{recursive:true});
const folder=mkdtempSync(resolve('.vscode-test/installed-'));
const dir=join(folder,'extensions');
const id='xiwei.matlab-live-script';
console.log('Isolated extensions',dir);
function cli(...args){
    const r=spawnSync(exe,[entry,'--user-data-dir='+join(folder,'user'),'--extensions-dir='+dir,
        '--disable-telemetry','--disable-updates',...args],{
        env:{...process.env,ELECTRON_RUN_AS_NODE:'1'},encoding:'utf8',windowsHide:true,timeout:90000});
    assert.equal(r.status,0,String(r.stdout)+r.stderr+String(r.error||''));
    return r.stdout;
}
function check(version){
    const installed=cli('--list-extensions','--show-versions').trim().split(/\r?\n/).filter(line=>line.startsWith(id+'@'));
    assert.deepEqual(installed,version?[id+'@'+version]:[]);
    console.log('PASS',version||'empty');
}
function install(version){
    cli('--install-extension',resolve('matlab-live-script-'+version+'.vsix'),'--force');
    check(version);
}
check();
install('0.10.0');
cli('--uninstall-extension',id);
check();
install('0.10.0');
cli('--uninstall-extension',id);
check();
install('0.9.0');
install('0.10.0');
console.log('PASS clean install, uninstall, reinstall and upgrade');
if(!process.argv.includes('--cli')){
    const tests=['installed/offline'];
    if(process.argv.includes('--engine'))tests.push('e2e/reader --zh-cn','e2e/runtime --dark',
        'e2e/controls --zh-cn','e2e/smart --engine --dark','e2e/output --zh-cn','e2e/output --results --dark');
    for(const test of tests){
        const [name,...args]=test.split(' ');
        console.log(test);
        const r=spawnSync(process.execPath,['tests/'+name+'.mjs',...args],{
            env:{...process.env,MLX_INSTALLED_DIR:dir},stdio:'inherit'});
        if(r.status!==0)process.exitCode=1;
    }
}
