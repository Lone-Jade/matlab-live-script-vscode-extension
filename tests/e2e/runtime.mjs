import { language,extensionArgs } from './language.mjs';
import '../environment.mjs';
import { execFileSync } from 'node:child_process';
import { _electron as electron } from 'playwright-core';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const { MATLAB_ROOT, VSCODE_EXECUTABLE: executablePath, MLX_PYTHON, MLX_EXPECT_RELEASE: release } = process.env;
if (release) {
    assert.match(release, /^R\d{4}[ab]$/);
    assert.ok(MLX_PYTHON, 'Set MLX_PYTHON for a release-specific UI test');
}
if (!MATLAB_ROOT || !executablePath) throw new Error('界面测试需要设置 MATLAB_ROOT 和 VSCODE_EXECUTABLE');
import { unzipSync, zipSync } from 'fflate';
import {runtimeProcesses} from '../platform/processes.cjs';
const out = resolve('test-results');
await mkdir(out, { recursive: true });
execFileSync(process.execPath,[resolve('node_modules/vitest/vitest.mjs'),'run','tests/unit/writer.test.ts'], {
    env:{...process.env,MLX_WRITE_TEST:'1'},stdio:'inherit'
});
const dir = await mkdtemp(join(out,'运行测试-'));
const file = join(dir,'experiment.mlx');
const parts = unzipSync(await readFile(join(out,'Empty.mlx')));
const cell = source=>'<w:p><w:pPr><w:pStyle w:val="code"/></w:pPr><w:r><w:t><![CDATA['+source+']]></w:t></w:r></w:p>';
const body = '<w:p><w:pPr><w:pStyle w:val="title"/></w:pPr><w:r><w:t>信号采样与幅值分析</w:t></w:r></w:p>'+
    cell('A = 3;\nf = 5;\nt = 0:0.01:1;\ny = A * sin(2*pi*f*t);')+
    '<w:p><w:pPr><w:sectPr/></w:pPr></w:p>'+
    cell("peak = max(y);\nfprintf('峰值 = %.2f，采样点数 = %d\\n', peak, numel(t));"+
        (release ? "\nfprintf('Runtime R%s\\n',version('-release'));" : ''));
parts['matlab/document.xml'] = Buffer.from(Buffer.from(parts['matlab/document.xml']).toString().replace(/<w:body>.*<\/w:body>/s,'<w:body>'+body+'</w:body>'));
await writeFile(file,zipSync(parts));
const hash = async () => createHash('sha256').update(await readFile(file)).digest('hex');
const before = await hash();
await mkdir('.vscode-test', { recursive: true });
const profile = await mkdtemp(resolve('.vscode-test/ui-'));
await mkdir(join(profile, 'User'));
const {locale,t} = await language(profile);
const dark = process.argv.includes('--dark');
await writeFile(join(profile, 'User/settings.json'), JSON.stringify({
    ...(process.env.MLX_PICK_RELEASE ? {'matlabLiveScript.interpreters':[MLX_PYTHON,process.env.MLX_SECOND_PYTHON]} :
        MLX_PYTHON ? {'matlabLiveScript.pythonPath':MLX_PYTHON,'matlabLiveScript.matlabRoot':MATLAB_ROOT} : {}),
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
const added = runtimeProcesses(app.process().pid);
try {
    page = await app.firstWindow();
    page.on('pageerror', e => console.warn('page error', e.message.slice(0, 150)));
    page.on('console', msg => {
        if (msg.type() === 'error' && /reader|policy|matlab/i.test(msg.text())) console.warn(msg.text().slice(0,240));
    });
    const window = await app.browserWindow(page);
    await window.evaluate(win => win.setSize(1310, 860));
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
        await page.screenshot({path:join(out,name+(release?'-'+release:'')+(dark?'-dark':'')+'.png')});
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
    await capture('runtime-idle');
    await frame.getByText('▷ '+t.runAll,{exact:true}).click();
    if(process.env.MLX_PICK_RELEASE){
        const picker=page.locator('.quick-input-widget:visible');
        await picker.waitFor({timeout:20000});
        for(const version of ['R2024b','R2025a'])await picker.getByText(version,{exact:true}).first().waitFor();
        await picker.getByText(release,{exact:true}).first().click();
    }
    await side.locator('strong[data-phase="Ready"],strong[data-phase="Error"]').waitFor({timeout:120000});
    assert.equal(await side.locator('strong').innerText(),t.Ready,await side.locator('main').innerText());
    await frame.locator('.live.success').nth(1).waitFor();
    assert.match(await frame.locator('.live pre').innerText(),/3.00.*101/);
    if (release) {
        assert.ok((await frame.locator('.live pre').innerText()).includes('Runtime '+release));
        assert.ok((await status.innerText()).includes(release));
        if(release!=='R2025a')assert.ok(await frame.locator('.save-results').isDisabled());
        console.log('Confirmed MATLAB release in output and status bar',release);
    }
    assert.equal(await side.locator('td:first-child').count(),5);
    const started = added();
    console.log('Engine active',started.length);
    assert.ok(started.length>=2);
    await capture('runtime-ready');
    await cells.first().locator('.cm-content').click();
    await page.keyboard.press('Control+Enter');
    await page.waitForTimeout(1000);
    assert.deepEqual(added().sort(),started.sort());
    await cells.last().getByText(t.runSection).click();
    await page.waitForTimeout(1000);
    await side.getByText(t.rootDir).click();
    await page.waitForTimeout(700);
    if(process.env.MLX_SWITCH_RELEASE){
        const other=process.env.MLX_SWITCH_RELEASE;
        assert.match(other,/^R\d{4}[ab]$/);
        assert.notEqual(other,release);
        const pick=async()=>{
            await side.getByRole('button',{name:t.selectVersion,exact:true}).click();
            const picker=page.locator('.quick-input-widget:visible');
            await picker.getByText(other,{exact:true}).first().click();
        };
        // Stub only the expected switch prompt in this test profile, cancel once then confirm.
        await app.evaluate(({dialog},warning)=>{
            const original=dialog.showMessageBox.bind(dialog);
            let count=0;
            dialog.showMessageBox=async(...args)=>{
                const opts=args.at(-1);
                if(!opts.message?.includes(warning))return original(...args);
                return {response:count++===0?opts.cancelId:opts.defaultId??0,checkboxChecked:false};
            };
        },t.switchWarning);
        await pick();
        await page.locator('.quick-input-widget:visible').waitFor({state:'hidden'});
        await page.waitForTimeout(1300);
        await side.locator('strong[data-phase="Ready"]').waitFor();
        assert.ok((await status.innerText()).includes(release));
        assert.equal(await side.locator('td:first-child').count(),5);
        await pick();
        await side.getByText(other,{exact:true}).first().waitFor({timeout:150000});
        await side.locator('strong[data-phase="Ready"]').waitFor({timeout:150000});
        assert.equal(await side.locator('td:first-child').count(),0);
        assert.ok(await frame.locator('.save-results').isDisabled());
        await frame.getByText('▷ '+t.runAll,{exact:true}).click();
        await frame.locator('.live pre').filter({hasText:'Runtime '+other}).waitFor({timeout:60000});
        assert.ok((await status.innerText()).includes(other));
        console.log('PASS switch cancellation, fresh workspace, new output',other);
    }
    if (dark) {
        const content = cells.first().locator('.cm-content');
        await content.click();
        await page.keyboard.press('Control+End');
        await page.keyboard.press('Enter');
        await page.keyboard.insertText('pause(30);');
        await page.waitForTimeout(350);
        await page.keyboard.press('Control+Enter');
        await side.locator('strong[data-phase="Running"]').waitFor();
        await capture('runtime-running');
        await side.getByText(t.stop,{exact:true}).click();
        await frame.locator('.live.cancelled').waitFor();
        await side.locator('strong[data-phase="Ready"]').waitFor();
        await content.click();
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(300);
        await page.keyboard.press('Control+z');
        await page.waitForTimeout(300);
        assert.doesNotMatch(await content.innerText(),/pause/);
    }
    await cells.first().locator('.cm-content').click();
    await page.keyboard.press('Control+w');
    for (let i=0;i<40 && added().length;i++) await page.waitForTimeout(500);
    assert.deepEqual(added(),[],'运行时未退出');
    assert.equal(await hash(),before);
    console.log('Runtime UI PASS',dark?'dark':'light');
} catch(e) {
    if (page) await page.screenshot({path:join(out,'failure-runtime.png')}).catch(()=>{});
    throw e;
} finally { await app.close(); }
