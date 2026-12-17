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
const dir=await mkdtemp(join(out,'controls-'));
execFileSync(process.execPath,[resolve('node_modules/vitest/vitest.mjs'),'run','tests/unit/interactive.test.ts'],{
    env:{...process.env,MLX_INTERACTIVE_DIR:dir},stdio:'inherit'
});
const file=join(dir,'InteractiveDampedResponse.mlx');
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
    const status = page.locator('.statusbar-item').filter({hasText:'MATLAB'}).first();
    await status.click();
    let side;
    for (let i=0; i<50 && !side; i++) {
        for (const f of page.frames()) {
            if (await f.locator('strong[data-phase]').count().catch(()=>0)) {side=f;break;}
        }
        await page.waitForTimeout(200);
    }
    assert.ok(side,'Runtime sidebar not loaded');
    assert.equal(await side.locator('strong').innerText(),t['Not Started']);
    assert.deepEqual(added(),[]);
    const toggle=frame.getByRole('switch');
    const sliders=frame.locator('input[type=range]');
    const field=frame.getByLabel(t.inputValue);
    const ready=()=>side.locator('strong[data-phase="Ready"]').waitFor({timeout:120000});
    const expectResult=async text=>{
        const match=frame.locator('.live.success:not(.stale) pre').filter({hasText:text});
        await Promise.race([match.waitFor({timeout:240000}),side.locator('strong[data-phase="Error"]').waitFor({timeout:240000})]);
        assert.ok(await match.isVisible(),await side.locator('main').innerText());
        await ready();
    };
    assert.equal(await toggle.getAttribute('aria-checked'),'false');
    await sliders.first().press('ArrowRight');
    await field.fill('0.2');
    await field.press('Tab');
    await frame.locator('.cm-content').first().filter({hasText:'phi = 0.2;'}).waitFor();
    await toggle.click();
    await toggle.filter({hasText:t.on}).waitFor();
    assert.deepEqual(added(),[]);
    await frame.getByText(t.hideCode,{exact:true}).click();
    assert.equal(await frame.locator('.cm-editor,.gear,.detach').count(),0);
    assert.equal(await frame.locator('.control').count(),6);
    const bounds=await sliders.first().boundingBox();
    const y=bounds.y+bounds.height/2;
    await page.mouse.move(bounds.x+bounds.width*0.34,y);
    await page.mouse.down();
    await page.mouse.move(bounds.x+bounds.width*0.45,y,{steps:50});
    assert.deepEqual(added(),[]);
    await page.mouse.up();
    await side.locator('strong[data-phase="Starting"], strong[data-phase="Running"], strong[data-phase="Error"]').waitFor();
    assert.equal(await sliders.first().inputValue(),'5');
    await ready();
    console.log('First control result',await frame.locator('.live pre').allTextContents());
    await expectResult('A = 5, f = 1, beta = 0.4, phi = 0.2');
    const running=added();
    assert.ok(running.length>=2);
    const plot=frame.locator('.live img');
    await plot.waitFor();
    await plot.evaluate(img=>img.decode());
    await capture('controls');
    await field.fill('0.5');
    await field.press('Enter');
    await expectResult('phi = 0.5');
    await frame.locator('.control select').selectOption('2');
    await expectResult('f = 2');
    await frame.locator('.control input[type=checkbox]').click();
    await side.locator('strong[data-phase="Running"]').waitFor();
    await expectResult('f = 2');
    await frame.getByText(t.showCode,{exact:true}).click();
    await frame.locator('.gear').first().click();
    await frame.locator('.policy select[name=scope]').selectOption('cell');
    await frame.locator('.policy select[name=trigger]').selectOption('debounced');
    await capture('control-settings');
    await frame.locator('.policy button.primary').click();
    await sliders.first().press('ArrowRight');
    await frame.locator('.live.stale').last().waitFor();
    await frame.locator('.live.success:not(.stale)').first().waitFor({timeout:30000});
    await ready();
    assert.equal(await frame.locator('.live.stale').count(),1);
    await toggle.click();
    await frame.getByText(t.hideCode,{exact:true}).click();
    await sliders.first().press('ArrowRight');
    await frame.locator('.native-run').click();
    await expectResult('A = 7');
    await plot.waitFor();
    await frame.locator('.native-run').click();
    await side.locator('strong[data-phase="Running"]').waitFor();
    await expectResult('A = 7');
    await plot.waitFor();
    await frame.getByText(t.showCode,{exact:true}).click();
    const last=cells.last();
    await last.locator('.controls .add').click();
    await last.locator('.controls form select').first().selectOption('button');
    assert.equal(await last.locator('select[name=scope]').inputValue(),'section');
    await last.locator('.controls input[name=label]').fill('Replot');
    await last.locator('.controls form button.primary').click();
    await last.locator('.native-run').filter({hasText:'Replot'}).waitFor();
    await last.locator('.gear').click();
    await last.locator('.policy select[name=scope]').selectOption('none');
    await last.locator('.policy button.primary').click();
    await last.locator('.native-run:disabled').waitFor();
    await cells.first().locator('.cm-content').click();
    await page.keyboard.press('Control+s');
    for(let i=0;i<30 && await hash()===before;i++) await page.waitForTimeout(200);
    assert.notEqual(await hash(),before);
    const {unzipSync}=await import('fflate');
    const xml=Buffer.from(unzipSync(await readFile(file))['matlab/document.xml']).toString();
    assert.ok(xml.includes('A = 7;') && xml.includes('phi = 0.5;'));
    assert.ok(xml.includes('Replot') && xml.includes('Nothing'));
    assert.ok(!xml.includes('debounced') && !xml.includes('sessionScope'));
    console.log('PASS scope, slider, field, dropdown, checkbox, button, save',locale);
    const sourceTab = page.locator('.tab').filter({has:page.getByText('InteractiveDampedResponse.mlx',{exact:true})}).first();
    const closedAt = Date.now();
    await sourceTab.click({button:'middle'});
    console.log('Requested close',locale);
    // Ignore unrelated processes launched only after this session was closed.
    const remaining = ()=>added().filter(id=>running.includes(id));
    while (remaining().length && Date.now()-closedAt<60000) await page.waitForTimeout(500);
    assert.deepEqual(remaining(),[],'运行时未退出');
    console.log('Session processes exited',running.length,'after',Date.now()-closedAt,'ms');
    assert.notEqual(await hash(),before);
    console.log('Controls UI PASS',dark?'dark':'light');
} catch(e) {
    if (page) await page.screenshot({path:join(out,'failure-controls.png')}).catch(err=>console.error(err.message));
    console.error(e);
    await app.evaluate(({app})=>app.exit(1)).catch(()=>{});
    throw e;
} finally { await app.close().catch(()=>{}); }
