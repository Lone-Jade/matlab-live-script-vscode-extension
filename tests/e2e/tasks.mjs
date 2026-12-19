import { language,extensionArgs } from './language.mjs';
import '../environment.mjs';
import { _electron as electron } from 'playwright-core';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import {unzipSync,zipSync} from 'fflate';
import {runtimeProcesses} from '../platform/processes.cjs';
const preflight=process.argv.includes('--preflight');
const {MLX_TASK_DIR:source,VSCODE_EXECUTABLE:executablePath}=process.env;
if(!source||!executablePath)throw Error('Set MLX_TASK_DIR and VSCODE_EXECUTABLE');
const dir=await mkdtemp(resolve('test-results/task-ui-'));
const file=join(dir,'Signal.mlx');
const sample=await readFile(resolve(source,'task2025a_round3.mlx'));
if(preflight){
    const parts=unzipSync(sample),key='matlab/document.xml';
    const cell=s=>'<w:p><w:pPr><w:pStyle w:val="code"/></w:pPr><w:r><w:t>'+s+'</w:t></w:r></w:p>';
    const blocked='<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'+
        '<mc:Choice Requires="R2019b"><w:p><w:customXml w:element="LiveAppIntegratedInline"><w:customXmlPr>'+
        '<w:attr w:name="taskID" w:val="example"/><w:attr w:name="numOfCodeLines" w:val="0"/>'+
        '</w:customXmlPr></w:customXml></w:p></mc:Choice></mc:AlternateContent>';
    const xml=Buffer.from(parts[key]).toString();
    const body=cell("disp('prefix ran')")+blocked+cell("error('should be skipped')");
    const output=xml.replace(/<w:body>.*<\/w:body>/s,'<w:body>'+body+'</w:body>');
    assert.notEqual(output,xml);
    parts[key]=Buffer.from(output);
    await writeFile(file,zipSync(parts),{flag:'wx'});
}else await writeFile(file,sample,{flag:'wx'});
await mkdir('.vscode-test', { recursive: true });
const profile = await mkdtemp(resolve('.vscode-test/ui-'));
await mkdir(join(profile, 'User'));
const {locale,t} = await language(profile);
const dark = process.argv.includes('--dark');
await writeFile(join(profile, 'User/settings.json'), JSON.stringify({
    'window.dialogStyle':'custom',
    ...(process.env.MLX_PYTHON ? {'matlabLiveScript.pythonPath':process.env.MLX_PYTHON,'matlabLiveScript.matlabRoot':process.env.MATLAB_ROOT} : {}),
    'workbench.colorTheme': dark ? 'Default Dark Modern' : 'Default Light Modern',
    'workbench.startupEditor': 'none', 'workbench.tips.enabled': false,
    'telemetry.telemetryLevel': 'off', 'update.mode': 'none',
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    'chat.disableAIFeatures': true, 'extensions.autoCheckUpdates': false
}));
delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath, timeout: 30000, args: [
    '--user-data-dir=' + profile, ...extensionArgs(profile),
    '--skip-welcome','--skip-release-notes','--disable-updates','--disable-telemetry',
    '--locale='+locale, '--new-window'
] });
let page;
try {
    page = await app.firstWindow();
    page.on('pageerror', e => console.warn('page error', e.message.slice(0, 150)));
    page.on('console', msg => {
        if (msg.type() === 'error' && /reader|policy|matlab/i.test(msg.text())) console.warn(msg.text().slice(0,240));
    });
    const window = await app.browserWindow(page);
    await window.evaluate(win => win.setSize(1480, 940));
    await page.locator('.monaco-workbench').waitFor();
    await page.waitForTimeout(3000);
    await page.keyboard.press('Control+p');
    await page.waitForTimeout(400);
    await page.keyboard.insertText(file);
    await page.waitForTimeout(800);
    await page.keyboard.press('Enter');
    let frame;
    for (let n = 0; n < 70; n++) {
        for (const f of page.frames()) {
            if (await f.locator('main .cell').count().catch(() => 0)) { frame = f; break; }
        }
        if (frame) break;
        await page.waitForTimeout(300);
    }
    assert.ok(frame);
    if(preflight){
        const active=runtimeProcesses(app.process().pid);
        const run=frame.getByText('▷ '+t.runAll,{exact:true});
        const confirm=page.getByText('Run preceding steps',{exact:true});
        await run.click();
        await confirm.waitFor();
        await page.keyboard.press('Escape');
        await confirm.waitFor({state:'hidden'});
        assert.deepEqual(active(),[]);
        await run.click();
        await confirm.click();
        await frame.locator('.live.success pre').filter({hasText:'prefix ran'}).waitFor({timeout:150000});
        assert.ok(active().length>=2);
        assert.equal(await frame.locator('.live:not(.stale)').count(),1);
        await page.keyboard.press('Control+w');
        for(let i=0;i<40 && active().length;i++)await page.waitForTimeout(500);
        assert.deepEqual(active(),[]);
        console.log('PASS cancel without launch, confirm prefix only, session closed');
    }else{
        const tasks=frame.locator('.live-task');
        await tasks.first().waitFor({state:'visible'});
        const first=tasks.first();
        assert.ok((await first.innerText()).includes(t.taskNames.SmoothData));
        const method=first.locator('select');
        await method.selectOption('movmean');
        await first.locator('strong').click();
        await page.waitForTimeout(600);
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(600);
        assert.equal(await method.inputValue(),'movmedian');
        await page.keyboard.press('Control+y');
        await page.waitForTimeout(600);
        assert.equal(await method.inputValue(),'movmean');
        await frame.getByText(t.hideCode,{exact:true}).first().click();
        await tasks.first().waitFor({state:'visible'});
        await frame.getByText(t.showCode,{exact:true}).first().click();
        await page.keyboard.press('Control+s');
        await page.waitForTimeout(1500);
        const xml=Buffer.from(unzipSync(await readFile(file))['matlab/document.xml']).toString();
        assert.ok(xml.includes('smoothdata(x,"movmean",5)'));
        await first.scrollIntoViewIfNeeded();
        await first.screenshot({path:join(dir,'tasks-'+locale+'.png')});
        console.log('PASS Live Task controls, undo, redo, hide, save',locale);
    }
} catch(e) {
    if(page)await page.screenshot({path:join(dir,'failure.png')}).catch(()=>{});
    await app.evaluate(({app})=>app.exit(1)).catch(()=>{});
    throw e;
} finally {await app.close().catch(()=>{});}
