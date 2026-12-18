import '../tests/environment.mjs';
import {generate} from '../benchmark/fixtures/generate.mjs';
import {PerformanceRecorder} from '../tests/performance/recorder.mjs';
import {unzipSync} from 'fflate';
import {join,resolve} from 'node:path';
import {existsSync,mkdirSync,mkdtempSync,readFileSync,writeFileSync,renameSync,copyFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';
import {_electron as electron} from 'playwright-core';

delete process.env.ELECTRON_RUN_AS_NODE;
const argv=process.argv.slice(2), version=argv[0]||JSON.parse(readFileSync('package.json')).version;
if(!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Expected a version number');
const runs=Number(argv[1]||10);
const indexOnly=argv.includes('--index');
const collect=argv.includes('--collect');
const startup=collect||argv.includes('--startup');
mkdirSync('test-results',{recursive:true});
mkdirSync('.vscode-test',{recursive:true});
const root=mkdtempSync(resolve('.vscode-test/perf-'));
const log=resolve('test-results/bench-'+version+'-'+Date.now()+'.json');
console.log(log);
const workspace=join(root,'samples'),samples=generate(workspace);
const driver=join(root,'driver'),subject=join(root,'subject');
mkdirSync(driver);
writeFileSync(join(driver,'package.json'),JSON.stringify({name:'bench',publisher:'local',version:'1.0.0',engines:{vscode:'^1.96.0'},activationEvents:['*'],main:'./driver.cjs'}));
copyFileSync('benchmark/scenarios/driver.cjs',join(driver,'driver.cjs'));
for(const [key,bytes] of Object.entries(unzipSync(readFileSync('matlab-live-script-'+version+'.vsix')))){
    if(!key.startsWith('extension/')||key.includes('..')||key.includes('\\')||key.endsWith('/'))continue;
    const file=join(subject,key.slice(10));
    mkdirSync(join(file,'..'),{recursive:true});
    writeFileSync(file,bytes);
}
const stats=new PerformanceRecorder(),failures=[];
const persist=()=>writeFileSync(log,JSON.stringify({version,startup,collect,indexOnly,samples,failures,summary:stats.summary(),raw:stats.values},null,2));
const signal=join(driver,'next'),event=join(driver,'event');
async function until(check,timeout=60000){
    const end=Date.now()+timeout;
    while(Date.now()<end){const v=await check();if(v)return v;await wait(15);}
    throw Error('timeout '+String(check).slice(0,90));
}
async function response(name){
    if(name){writeFileSync(signal+'.tmp',name);renameSync(signal+'.tmp',signal);}
    return until(()=>{
        try {
            const o=JSON.parse(readFileSync(event));
            if(o.error||o.name===name)return o;
        }catch{}
    });
}
async function interact(page,frame){
    const el=frame.locator('.cm-content').first();
    await el.click();
    for(let i=0;i<30;i++){
        await page.keyboard.press('Control+End');
        await page.keyboard.press('Enter');
        await page.keyboard.press('s');
        await frame.evaluate(()=>{
            window.metrics={};
            document.addEventListener('keydown',()=>{
                const t=performance.now();
                const obs=new MutationObserver(()=>{
                    if(document.querySelector('.cm-completionLabel')){
                        window.metrics.complete=performance.now()-t;obs.disconnect();
                    }
                });
                obs.observe(document.body,{childList:true,subtree:true});
                requestAnimationFrame(()=>{window.metrics.edit=performance.now()-t;});
            },{once:true,capture:true});
        });
        await page.keyboard.press('i');
        await frame.waitForFunction(()=>window.metrics.edit!==undefined && window.metrics.complete!==undefined,null,{timeout:4000});
        const m=await frame.evaluate(()=>window.metrics);
        stats.add('edit',m.edit);stats.add('complete',m.complete);
        await page.keyboard.press('Escape');
        await page.keyboard.press('Home');await page.keyboard.press('Shift+End');await page.keyboard.press('Backspace');
        await page.keyboard.press('Backspace');
    }
}
async function workspaceIndex(page,frame){
    await frame.locator('.cell .cm-content').first().click();
    const press=key=>page.keyboard.press(key);
    await press('Control+End');
    await press('Enter');
    const start=performance.now();
    await page.keyboard.insertText('probe4999');
    const option=frame.locator('.cm-completionLabel').filter({hasText:'probe4999'});
    await until(async()=>{
        await press('Control+Space');
        try{await option.waitFor({timeout:300});return true;}catch{return false;}
    },90000);
    stats.add('workspace.cold',performance.now()-start);
    for(let i=0;i<30;i++){
        await press('Escape');
        await option.waitFor({state:'detached',timeout:2000});
        await frame.evaluate(()=>{
            window.indexLatency=undefined;
            const start=e=>{
                if(e.code!=='Space')return;
                document.removeEventListener('keydown',start,true);
                const t=performance.now();
                const observer=new MutationObserver(()=>{
                    if(document.querySelector('.cm-completionLabel')?.textContent==='probe4999'){
                        window.indexLatency=performance.now()-t;
                        observer.disconnect();
                    }
                });
                observer.observe(document.body,{subtree:true,childList:true});
            };
            document.addEventListener('keydown',start,true);
        });
        await press('Control+Space');
        await option.waitFor({timeout:3000});
        stats.add('workspace.warm',await frame.evaluate(()=>window.indexLatency));
    }
    await press('Escape');
    await press('ArrowLeft');
    await press('F12');
    await page.locator('.tab').filter({hasText:'probe4999.m'}).first().waitFor({timeout:12000});
    console.log('PASS workspace function completion and definition');
}
async function run(round){
    const profile=join(root,'profile'+round);
    mkdirSync(join(profile,'User'),{recursive:true});
    writeFileSync(join(profile,'User/settings.json'),JSON.stringify({
        'workbench.startupEditor':'none','workbench.tips.enabled':false,'update.mode':'none',
        'telemetry.telemetryLevel':'off','chat.disableAIFeatures':true,'extensions.autoCheckUpdates':false,
        'workbench.secondarySideBar.defaultVisibility':'hidden','files.hotExit':'onExitAndWindowClose'
    }));
    writeFileSync(event,'{}');
    const app=await electron.launch({executablePath:process.env.VSCODE_EXECUTABLE,timeout:60000,args:[
        '--user-data-dir='+profile,'--extensions-dir='+join(profile,'extensions'),'--extensionDevelopmentPath='+subject,
        '--extensionDevelopmentPath='+driver,'--skip-welcome','--skip-release-notes','--disable-updates','--disable-telemetry',
        '--disable-workspace-trust','--locale=en','--new-window',workspace
    ]});
    try{
        const page=await app.firstWindow();
        await (await app.browserWindow(page)).evaluate(w=>w.setSize(1400,920));
        const info=await until(()=>{try{return JSON.parse(readFileSync(event)).activation;}catch{}});
        stats.add('activation',info);
        const sample=async()=>app.evaluate(({app})=>{
            const sizes={total:0};
            for(const p of app.getAppMetrics()){
                const mib=p.memory.workingSetSize/1024;
                sizes[p.type]=(sizes[p.type]??0)+mib;
                sizes.total+=mib;
            }
            return sizes;
        });
        const memory=async()=>(await sample()).total;
        const initial=await sample(),base=initial.total;
        if(indexOnly){
            await response('small');
            const f=await until(async()=>{
                for(const f of page.frames())if(await f.locator('.cell .cm-content').count().catch(()=>0))return f;
            });
            await workspaceIndex(page,f);
            return;
        }
        const sequence=startup?['small'] : Object.keys(samples);
        if(!round)sequence.push(...Array(20-sequence.length).fill('small'));
        for(const [index,name] of sequence.entries()){
            const cycle=index>=(startup?1:5);
            const t=performance.now();
            const opened=await response(name);
            if(opened.error)throw Error(opened.error);
            const f=await until(async()=>{
                for(const frame of page.frames()) if(frame!==page.mainFrame() && await frame.locator('.cell .cm-content').count().catch(()=>0))return frame;
            });
            await f.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true)))));
            const key=cycle?'cycle':name;
            stats.add(key+'.open',performance.now()-t);
            stats.add(key+'.editors',await f.locator('.cm-editor').count());
            const first=await sample();
            for(const type of new Set([...Object.keys(initial),...Object.keys(first)])){
                if(type!=='total')stats.add(key+'.workingSet.'+type,(first[type]??0)-(initial[type]??0));
            }
            let peak=first.total;
            if(!cycle && name!=='small'){
                const frames=await f.evaluate(async()=>{
                    const dt=[];let prev=performance.now();
                    for(let n=1;n<=32;n++){
                        window.scrollTo(0,(document.body.scrollHeight-innerHeight)*n/32);
                        await new Promise(requestAnimationFrame);
                        const now=performance.now();dt.push(now-prev);prev=now;
                    }
                    return dt;
                });
                stats.add(key+'.fps',32000/frames.reduce((x,y)=>x+y));
                stats.add(key+'.slowFrames',frames.filter(x=>x>25).length);
                peak=Math.max(peak,await memory());
            }
            stats.add(key+'.memory',peak-base);
            stats.add(key+'.totalMiB',peak);
            stats.add(key+'.heapMiB',opened.heap/1048576);
            await response('close');
            await until(()=>f.isDetached(),12000);
            if(collect){
                await wait(200);
                const info=await response('collect');
                if(info.error)throw Error(info.error);
                stats.add('retainedHeapMiB',info.heap/1048576);
            }
            if(round===0) stats.add('afterClose',await memory());
            persist();
        }
        if(!startup && round===0) {
            await response('medium');
            const f=await until(async()=>{
                for(const frame of page.frames()) if(await frame.locator('.cm-content').count().catch(()=>0))return frame;
            });
            await interact(page,f);
        }
    }finally{await app.close();}
}
for(let i=0;i<runs;i++){
    try{await run(i);console.log('PASS',i+1);}
    catch(e){failures.push(String(e));console.error(String(e));if(!i)break;}
    finally{persist();}
}
console.log(stats.summary());
if(failures.length)process.exitCode=1;
