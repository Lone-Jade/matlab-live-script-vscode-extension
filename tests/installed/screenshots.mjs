import '../environment.mjs';
import {extensionArgs,language} from '../e2e/language.mjs';
import {readFileSync,mkdirSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {_electron as electron} from 'playwright-core';
import assert from 'node:assert/strict';

assert.ok(process.env.MLX_INSTALLED_DIR);
delete process.env.ELECTRON_RUN_AS_NODE;
const profile=mkdtempSync(resolve('.vscode-test/screenshot-'));
const {locale}=await language(profile);
const target=join(profile,'DampedResponse-results.mlx');
writeFileSync(target,readFileSync(process.argv[2]));
mkdirSync(join(profile,'User'));
writeFileSync(join(profile,'User/settings.json'),JSON.stringify({
    'workbench.colorTheme':locale==='en'?'Default Dark Modern':'Default Light Modern',
    'workbench.startupEditor':'none','update.mode':'none','workbench.tips.enabled':false,
    'telemetry.telemetryLevel':'off','chat.disableAIFeatures':true,'extensions.autoCheckUpdates':false
}));
const app=await electron.launch({executablePath:process.env.VSCODE_EXECUTABLE,args:[
    '--user-data-dir='+profile,...extensionArgs(profile),'--skip-welcome','--skip-release-notes',
    '--disable-updates','--disable-telemetry','--locale='+locale,'--new-window'
]});
try {
    const page=await app.firstWindow();
    await (await app.browserWindow(page)).evaluate(w=>w.setSize(1340,1020));
    await page.locator('.monaco-workbench').waitFor();
    await page.waitForTimeout(3000);
    await page.keyboard.press('Control+p');
    await page.waitForTimeout(500);
    await page.keyboard.insertText(target);
    await page.waitForTimeout(700);
    await page.keyboard.press('Enter');
    for(let i=0;i<100;i++){
        const f=page.frames().find(f=>f.url().includes('index.html') && f.name()==='active-frame');
        const candidates=f?[f]:page.frames();
        let done=false;
        for(const child of candidates){
            if(!await child.locator('.results img').count().catch(()=>0))continue;
            const image=child.locator('.results img').first();
            await image.evaluate(async img=>{await img.decode();img.scrollIntoView({block:'end'});});
            await page.mouse.move(10,10);
            await page.waitForTimeout(600);
            const box=await child.locator('header').boundingBox();
            const height=await child.evaluate(()=>innerHeight);
            assert.ok(box&&height);
            await page.screenshot({path:'test-results/sample-'+locale+'.png',clip:{
                x:Math.ceil(box.x)+1,y:Math.ceil(box.y)+1,width:Math.floor(box.width)-2,height:Math.floor(height)-2
            }});
            console.log('PASS',locale);
            done=true;
            break;
        }
        if(done)break;
        if(i===99)throw Error('Missing plot');
        await page.waitForTimeout(200);
    }
}finally{await app.close();}
