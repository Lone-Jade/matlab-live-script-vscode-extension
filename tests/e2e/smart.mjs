import { language } from './language.mjs';
import '../environment.mjs';
import { execFileSync } from 'node:child_process';
import { _electron as electron } from 'playwright-core';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const { MATLAB_ROOT, VSCODE_EXECUTABLE: executablePath } = process.env;
if (!MATLAB_ROOT || !executablePath) throw new Error('界面测试需要设置 MATLAB_ROOT 和 VSCODE_EXECUTABLE');

const processes = ()=>execFileSync('tasklist.exe',['/FO','CSV','/NH'],{windowsHide:true}).toString()
    .split('\n').filter(line=>/^"(matlab|python)\.exe"/i.test(line)).map(line=>line.split(',')[1]);
const baseline = processes();
const added = ()=>processes().filter(id=>!baseline.includes(id));
const out = resolve('test-results');
await mkdir(out, { recursive: true });
const dir=await mkdtemp(join(out,'smart-'));
execFileSync(process.execPath,[resolve('node_modules/vitest/vitest.mjs'),'run','tests/unit/smart.test.ts'],{
    env:{...process.env,MLX_SMART_DIR:dir},stdio:'inherit'
});
const file=join(dir,'SmartEditingDemo.mlx');
const hash = async () => createHash('sha256').update(await readFile(file)).digest('hex');
const before = await hash();
await mkdir('.vscode-test', { recursive: true });
const profile = await mkdtemp(resolve('.vscode-test/ui-'));
await mkdir(join(profile, 'User'));
const {locale,t} = await language(profile);
const dark = process.argv.includes('--dark');
await writeFile(join(profile, 'User/settings.json'), JSON.stringify({
    'workbench.colorTheme': dark ? 'Default Dark Modern' : 'Default Light Modern',
    'workbench.startupEditor': 'none', 'workbench.tips.enabled': false,
    'telemetry.telemetryLevel': 'off', 'update.mode': 'none',
    'workbench.secondarySideBar.defaultVisibility': 'hidden',
    'chat.disableAIFeatures': true, 'extensions.autoCheckUpdates': false
}));
delete process.env.ELECTRON_RUN_AS_NODE;
const app = await electron.launch({ executablePath, timeout: 30000, args: [
    '--user-data-dir=' + profile, '--extensions-dir=' + join(profile,'extensions'),
    '--extensionDevelopmentPath=' + process.cwd(),
    '--skip-welcome','--skip-release-notes','--disable-updates','--disable-telemetry',
    '--locale='+locale, '--new-window','--disable-workspace-trust',dir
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
    assert.ok(frame, 'Reader missing in ' + page.frames().map(f => f.url().split('?')[0]));
    page.setDefaultTimeout(8000);
    assert.equal(await frame.locator('html').getAttribute('lang'),locale);
    await frame.getByText('▷ '+t.runAll,{exact:true}).waitFor();
    console.log('Confirmed editor language',locale);
    const cells = frame.locator('.cell');
    assert.equal(await cells.count(),2);
    const capture = async name=>{
        await page.mouse.move(15,15);
        await page.waitForTimeout(500);
        await page.screenshot({path:join(out,name+(dark?'-dark':'')+'.png')});
    };
    const content=cells.last().locator('.cm-content');
    const press=key=>page.keyboard.press(key);
    await content.click();
    await press('Control+End');await press('Enter');
    await page.keyboard.insertText('samples = s');
    const elapsed=frame.evaluate(()=>new Promise(resolve=>{
        const start=performance.now();
        const observer=new MutationObserver(()=>{
            if(document.querySelector('.cm-completionLabel')){
                observer.disconnect();resolve(Math.round(performance.now()-start));
            }
        });
        observer.observe(document.body,{subtree:true,childList:true});
    }));
    await press('i');
    const option=frame.locator('.cm-completionLabel').filter({hasText:'signalTime'});
    await option.waitFor();
    console.log('DOM completion after two characters',await elapsed,'ms');
    await page.keyboard.type('gna',{delay:45});
    await option.waitFor();
    await capture('smart');
    await option.click();
    await content.filter({hasText:'samples = signalTime'}).waitFor();
    await press('ArrowLeft');await press('F12');
    const first=cells.first().locator('.cm-content');
    await page.waitForTimeout(400);
    assert.ok(await first.evaluate(el=>el===document.activeElement),'jump to local definition');
    await content.click();await press('Control+End');await press('Enter');
    await page.keyboard.insertText('broken = ;');
    await frame.locator('.issue-count').click();
    const problem=frame.locator('.problems button').filter({hasText:t.assignment});
    await problem.waitFor();
    await frame.locator('.cm-lintRange-error').first().waitFor();
    await capture('smart-issues');
    assert.deepEqual(added(),[]);
    await frame.getByText(t.hideCode,{exact:true}).click();
    await problem.click();
    await content.waitFor();
    await page.waitForTimeout(300);
    assert.equal(await content.evaluate(el=>document.getSelection()?.toString()),'=');
    await press('Control+End');await press('Home');await press('Shift+End');
    await page.keyboard.insertText('dampedW');
    await press('Control+Space');
    const workspace=frame.locator('.cm-completionLabel').filter({hasText:'dampedWave'});
    await workspace.waitFor();
    await press('Tab');
    await content.filter({hasText:/dampedWave$/}).waitFor();
    await problem.waitFor({state:'detached'});
    await press('ArrowLeft');await press('F12');
    await page.locator('.tab').filter({hasText:'dampedWave.m'}).first().waitFor();
    assert.deepEqual(added(),[]);
    assert.equal(await hash(),before);
    if(process.argv.includes('--engine')){
        const tab=page.locator('.tab').filter({hasText:'SmartEditingDemo.mlx'}).first();
        await tab.click();
        // Switching back from .m can cause VS Code to recreate the Webview.
        let frame;
        for(let n=0;n<50&&!frame;n++){
            await page.waitForTimeout(150);
            for(const f of page.frames()){
                if(await f.locator('main .cell').count().catch(()=>0)===2){frame=f; break;}
            }
        }
        assert.ok(frame);
        const cells=frame.locator('.cell');
        const content=cells.last().locator('.cm-content');
        await content.click();
        await press('Control+End');await press('Home');await press('Shift+End');
        await page.keyboard.insertText('broken = ;');
        await frame.locator('.check').click();
        await frame.locator('.problems button').filter({hasText:t.assignment}).waitFor();
        await page.locator('.statusbar-item').filter({hasText:'MATLAB'}).first().click();
        let side;
        for(let n=0;n<50&&!side;n++) {
            for(const f of page.frames()) if(await f.locator('strong[data-phase]').count().catch(()=>0)){side=f;break;}
            await page.waitForTimeout(150);
        }
        assert.ok(side);
        await cells.first().locator('button.run').click();
        await side.locator('strong[data-phase="Ready"]').waitFor({timeout:180000});
        await frame.locator('.check').click();
        const checked=frame.locator('.problems small').filter({hasText:t.analyzed}).first();
        await checked.waitFor({timeout:90000});
        await frame.locator('.problems button[data-severity=error]').first().waitFor();
        await capture('smart-engine');
        await content.click();
        await press('Control+End');await press('Enter');
        await page.keyboard.insertText('other = ;');
        await frame.locator('.problems button').filter({hasText:'SYNER'}).nth(1).waitFor({timeout:30000});
        await checked.waitFor();
        await content.click();
        await press('Control+s');
        for(let n=0;n<40 && await hash()===before;n++) await page.waitForTimeout(150);
        assert.notEqual(await hash(),before);
        const running=added();
        await tab.click({button:'middle'});
        for(let n=0;n<120 && added().some(p=>running.includes(p));n++) await page.waitForTimeout(500);
        assert.deepEqual(added().filter(p=>running.includes(p)),[]);
        console.log('PASS manual + automatic Engine analysis and session cleanup');
    }
    console.log('Smart UI PASS',locale,'completion, F12, diagnostics, reveal, workspace');
} catch(e) {
    if(page) await page.screenshot({path:join(out,'failure-smart.png')}).catch(()=>{});
    throw e;
} finally {
    // Only a disposable profile and generated fixture are opened by this test.
    await app.evaluate(({app})=>app.exit(0)).catch(()=>{});
    await app.close().catch(()=>{});
}
