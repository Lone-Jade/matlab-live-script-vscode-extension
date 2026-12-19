import '../environment.mjs';
import {extensionArgs,language} from '../e2e/language.mjs';
import {mkdirSync,mkdtempSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {_electron as electron} from 'playwright-core';
import {zipSync,unzipSync} from 'fflate';
import template from '../../src/mlx/package/blank.json' with {type:'json'};

delete process.env.ELECTRON_RUN_AS_NODE;
const root=mkdtempSync(resolve('.vscode-test/rename-'));
const workspace=join(root,'信号 演示');
mkdirSync(workspace);
const file=n=>join(workspace,n);
const target=file('experiment.mlx');
const parts=Object.fromEntries(Object.entries(template).map(([k,v])=>[k,Buffer.from(v)]));
const key='matlab/document.xml';
parts[key]=Buffer.from(template[key].replace('<![CDATA[]]>','<![CDATA[x = 2;\ny = gain(x);]]>'));
for(const name of ['experiment.mlx','second.mlx'])writeFileSync(file(name),zipSync(parts));
writeFileSync(file('gain.m'),'function y=gain(x)\r\ny=x*2;\r\nend');
writeFileSync(file('caller.m'),'a=gain(3); % gain');
const profile=join(root,'profile');
mkdirSync(join(profile,'User'),{recursive:true});
const {locale,t}=await language(profile);
writeFileSync(join(profile,'User/settings.json'),JSON.stringify({
    'window.dialogStyle':'custom','workbench.startupEditor':'none','workbench.tips.enabled':false,
    'workbench.colorTheme':locale==='en'?'Default Dark Modern':'Default Light Modern',
    'chat.disableAIFeatures':true,'update.mode':'none','telemetry.telemetryLevel':'off',
    'extensions.autoCheckUpdates':false,'workbench.secondarySideBar.defaultVisibility':'hidden'
}));
const app=await electron.launch({executablePath:process.env.VSCODE_EXECUTABLE,args:[
    '--user-data-dir='+profile,...extensionArgs(profile),'--disable-telemetry','--disable-workspace-trust',
    '--new-window','--skip-welcome','--skip-release-notes','--disable-updates','--locale='+locale,workspace
]});
const page=await app.firstWindow();
page.setDefaultTimeout(15000);
const wait=ms=>page.waitForTimeout(ms);
const press=s=>page.keyboard.press(s);
const type=s=>page.keyboard.insertText(s);
const manifest=JSON.parse(readFileSync('package.nls'+(locale==='en'?'':'.zh-cn')+'.json','utf8'));
async function command(name){
    await press('Control+Shift+p');
    await wait(450);await type(manifest[name]);await wait(650);await press('Enter');await wait(650);
}
async function confirm(text){
    await page.getByText(text,{exact:true}).first().click();
    await wait(550);
}
const xml=()=>Buffer.from(unzipSync(readFileSync(target))[key]).toString();
try{
    await page.locator('.monaco-workbench').waitFor();
    await wait(3000);
    await page.getByText('experiment.mlx',{exact:true}).first().dblclick();
    let f;
    for(let i=0;i<120&&!f;i++){
        for(const frame of page.frames())if(await frame.locator('.cell .cm-content').count().catch(()=>0)){f=frame;break;}
        await wait(200);
    }
    assert.ok(f,'reader');
    await f.getByRole('button',{name:'Markdown'}).click();
    await f.locator('.mode').click();
    await f.locator('.md-source .cm-content').click();
    await type('## Signal gain\n\n**Model** $y = 2x$');
    await f.locator('mjx-container svg').first().waitFor();
    await f.locator('.mode').click();
    await f.getByRole('button',{name:t.done,exact:true}).click();
    const image=await f.evaluate(()=>{
        const canvas=document.createElement('canvas');
        canvas.width=600;canvas.height=140;
        const ctx=canvas.getContext('2d');
        ctx.strokeStyle='#8595a7';
        ctx.beginPath();ctx.moveTo(0,70);ctx.lineTo(600,70);ctx.stroke();
        for(const gain of [1,2]){
            ctx.strokeStyle=gain===1?'#8396a4':'#088bcc';ctx.lineWidth=2.5;ctx.beginPath();
            for(let i=0;i<600;i++)ctx.lineTo(i,70-30*gain*Math.sin(i/25)*Math.exp(-i/750));
            ctx.stroke();
        }
        return canvas.toDataURL().split(',')[1];
    });
    await f.locator('input[type=file]').setInputFiles({name:'signal.png',mimeType:'image/png',buffer:Buffer.from(image,'base64')});
    await f.locator('figure img').first().waitFor();
    await f.getByRole('button',{name:t.docFind}).click();
    await wait(500);
    await f.locator('#root').screenshot({path:'test-results/authoring-'+locale+'.png'});
    await f.getByRole('button',{name:t.docFind}).click();
    await command('rename');
    await type('gain');await press('Enter');await wait(700);
    await type('boost');await press('Enter');
    await confirm(t.saveAffected);
    await confirm(t.applyRename);
    await wait(1300);
    await f.locator('.cm-content').filter({hasText:'boost(x)'}).first().waitFor();
    assert.ok(existsSync(file('boost.m'))&&!existsSync(file('gain.m')));
    assert.match(xml(),/boost\(x\)/);
    assert.match(xml(),/relationshipId/);
    assert.match(xml(),/equation/);
    assert.match(readFileSync(file('caller.m'),'utf8'),/boost\(3\)/);
    await command('undoRename');
    await confirm(t.undoAll);
    await f.locator('.cm-content').filter({hasText:'gain(x)'}).first().waitFor();
    assert.ok(!existsSync(file('boost.m'))&&existsSync(file('gain.m')));
    assert.match(xml(),/relationshipId/);
    assert.match(xml(),/equation/);
    assert.match(xml(),/gain\(x\)/);
    assert.equal(readFileSync(file('caller.m'),'utf8'),'a=gain(3); % gain');
    const dest=resolve('test-results','authoring-'+locale+'.mlx');
    writeFileSync(dest,readFileSync(target));
    console.log('PASS dirty MLX, visual/Markdown, image, formula, two callers, preview, rename and undo',locale);
}catch(e){
    await page.screenshot({path:'test-results/rename-failure.png'}).catch(()=>{});
    throw e;
}finally{await app.close();}
