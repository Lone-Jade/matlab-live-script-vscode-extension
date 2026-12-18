import '../environment.mjs';
import {runtimeProcesses} from '../platform/processes.cjs';
import {extensionArgs} from '../e2e/language.mjs';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {_electron as electron} from 'playwright-core';
import {unzipSync} from 'fflate';
import {generate} from '../../benchmark/fixtures/generate.mjs';

assert.ok(process.env.MLX_INSTALLED_DIR||process.argv.includes('--development'));
delete process.env.ELECTRON_RUN_AS_NODE;
const root=mkdtempSync(resolve('.vscode-test/editor-'));
const workspace=join(root,'信号 演示');
const target=join(workspace,'offline.mlx');
generate(workspace,1);
const largeOnly=process.argv.includes('--large');
async function launch(mode,fn){
    const profile=join(root,mode);
    mkdirSync(join(profile,'User'),{recursive:true});
    writeFileSync(join(profile,'User/settings.json'),JSON.stringify({
        'security.workspace.trust.startupPrompt':'never','window.restoreWindows':'all',
        'files.hotExit':'onExitAndWindowClose','workbench.startupEditor':'none',
        'workbench.tips.enabled':false,'chat.disableAIFeatures':true,'update.mode':'none',
        'extensions.autoCheckUpdates':false,'telemetry.telemetryLevel':'off',
        'matlabLiveScript.pythonPath':join(root,'absent-python')
    }));
    const args=['--user-data-dir='+profile,...extensionArgs(profile),'--disable-telemetry','--new-window',
        '--skip-welcome','--skip-release-notes','--disable-updates','--locale=en'];
    if(mode==='restricted')args.push(workspace);
    else args.push('--disable-workspace-trust',workspace);
    const app=await electron.launch({executablePath:process.env.VSCODE_EXECUTABLE,args});
    const owned=runtimeProcesses(app.process().pid);
    const page=await app.firstWindow();
    try {
        page.setDefaultTimeout(12000);
        await page.locator('.monaco-workbench').waitFor();
        await page.waitForTimeout(3000);
        async function reader(selector='.cell'){
            for(let i=0;i<100;i++){
                for(const f of page.frames())if(await f.locator(selector).count().catch(()=>0))return f;
                await page.waitForTimeout(150);
            }
            throw Error('No reader for '+selector);
        }
        await fn({page,app,reader});
        if(!largeOnly)assert.deepEqual(owned(),[]);
    }catch(e){
        await page.screenshot({path:'test-results/offline-failure.png'}).catch(()=>{});
        throw e;
    }finally{await app.close();}
}
if(!largeOnly)await launch('trusted',async({page,app,reader})=>{
    await app.evaluate(({dialog},file)=>{dialog.showSaveDialog=async()=>({filePath:file,canceled:false});},target);
    await page.keyboard.press('Control+Shift+p');
    await page.waitForTimeout(500);
    await page.keyboard.insertText('MATLAB Live Script: New Blank MLX');
    await page.waitForTimeout(800);
    await page.keyboard.press('Enter');
    const f=await reader();
    const code=f.locator('.cell .cm-content').first();
    await code.click();
    await page.keyboard.insertText('a=42;');
    await code.filter({hasText:'42'}).waitFor();
    await page.waitForTimeout(500);
    await page.keyboard.press('Control+z');
    await code.filter({hasNotText:'42'}).waitFor();
    await page.waitForTimeout(500);
    await page.keyboard.press('Control+y');
    await code.filter({hasText:'42'}).waitFor();
    await f.getByRole('button',{name:'Markdown'}).click();
    await f.locator('.visual').click();
    await page.keyboard.insertText('Visual ');
    await f.locator('.mode').click();
    await f.locator('.md-source .cm-content').click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText('**离线** $x^2$');
    await f.locator('mjx-container svg').first().waitFor();
    await f.getByRole('button',{name:'Outline & search'}).click();
    await f.locator('.nav-search input[type=search]').fill('42');
    await f.locator('.nav-search input[placeholder="Literal replacement"]').fill('84');
    await f.locator('.nav-search button').filter({hasText:'→ 84'}).waitFor();
    await f.getByRole('button',{name:'Replace all'}).click();
    await code.filter({hasText:'84'}).waitFor();
    await f.getByRole('button',{name:'Outline & search'}).click();
    await code.click();
    await page.keyboard.press('Control+z');
    await code.filter({hasText:'42'}).waitFor();
    await f.locator('input[type=file]').setInputFiles({name:'example.png',mimeType:'image/png',buffer:Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')});
    await f.locator('figure img').first().waitFor();
    await f.getByRole('button',{name:'+ Table',exact:true}).click();
    await f.locator('.grid-editor input').first().fill('data');
    console.log('PASS search, replace, undo, image and table');
    await code.click();
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(1500);
    const xml=()=>Buffer.from(unzipSync(readFileSync(target))['matlab/document.xml']).toString();
    assert.match(xml(),/离线/);
    assert.match(xml(),/Visual/);
    assert.match(xml(),/relationshipId/);
    assert.match(xml(),/data<\/w:t>/);
    assert.match(xml(),/a=42/);
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' % unsaved');
    await page.waitForTimeout(2500);
    assert.doesNotMatch(xml(),/unsaved/);
    console.log('PASS new, Markdown, formula, undo/redo, offline save');
});
await launch('trusted',async({page,reader})=>{
    if(!largeOnly){
        const f=await reader();
        await f.locator('.cell .cm-content').filter({hasText:'unsaved'}).waitFor();
        console.log('PASS hot exit');
    }
    async function open(file){
        await page.keyboard.press('Control+p');
        await page.waitForTimeout(400);
        await page.keyboard.insertText(join(workspace,file));
        await page.waitForTimeout(700);
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1200);
    }
    await open('probe0.m');
    await page.locator('.monaco-editor .view-lines').filter({hasText:'probe0'}).first().waitFor();
    console.log('PASS .m text editor');
    await open('many.mlx');
    const many=await reader('article .cm-content:has-text("signalTime")');
    const count=async()=>many.locator('.cm-editor').count();
    assert.ok(await count()<40);
    const first=many.locator('.cm-content').first();
    await first.click();
    await page.keyboard.press('Control+Home');
    await page.keyboard.press('Shift+ArrowRight');
    // CodeMirror scrolls its selection into view during the next measure cycle.
    await many.waitForFunction(()=>window.getSelection()?.toString()==='s');
    await many.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true)))));
    // At narrow widths the toolbar wraps. Mounted blocks then grow beyond
    // their estimates, moving the last block below the original scroll limit.
    // Follow the changing bottom like a continuous scrollbar drag.
    await many.waitForFunction(()=>{
        const root=document.scrollingElement;
        if(!root)return false;
        if(root.scrollTop+root.clientHeight<root.scrollHeight-1){
            window.scrollTo(0,root.scrollHeight);
            return false;
        }
        return [...document.querySelectorAll('.cm-content')].some(el=>
            el.textContent.includes('y999') && el.getBoundingClientRect().top<innerHeight);
    },undefined,{polling:80,timeout:4000});
    const last=many.locator('.cm-content').filter({hasText:'y999'});
    await last.waitFor();
    assert.ok(await count()<40);
    assert.equal(await many.evaluate(()=>window.getSelection()?.toString()),'s');
    await last.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('disp(y0);');
    await page.waitForTimeout(350);
    await many.locator('.cm-content').filter({hasText:'disp(y0);'}).filter({hasText:'y0 ='}).waitFor({state:'detached'});
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('F12');
    await many.waitForFunction(()=>getSelection()?.toString()==='y0' && scrollY<1200);
    assert.ok(await count()<40);
    console.log('PASS 1000 cells, focused selection, bounded editors, F12 from last to unmounted first block');
    await page.keyboard.press('Control+\\');
    await page.waitForTimeout(2000);
    const split=await reader('article .cm-content:has-text("y0 =")');
    const other=page.frames().filter(f=>f!==split);
    const peer=(await Promise.all(other.map(async f=>await f.locator('.cm-content').filter({hasText:'y0 ='}).count().catch(()=>0)?f:undefined))).find(Boolean);
    assert.ok(peer,'Missing second view');
    const line=split.locator('.cm-content').filter({hasText:'y0 ='}).first();
    await line.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.insertText(' % split-change');
    const changed=peer.locator('.cm-content').filter({hasText:'split-change'});
    await changed.waitFor();
    await page.keyboard.press('Control+z');
    await changed.waitFor({state:'detached'});
    console.log('PASS live split patch and undo');
});
if(!largeOnly)await launch('restricted',async({reader,page})=>{
    await page.getByText('Restricted Mode',{exact:true}).first().waitFor();
    await page.getByText('small.mlx',{exact:true}).first().dblclick();
    const f=await reader();
    await f.getByText(/Only local documents in trusted workspaces/).waitFor();
    assert.equal(await f.locator('.cell button.run,.cm-content[contenteditable=true]').count(),0);
    console.log('PASS restricted mode, no execution');
});
