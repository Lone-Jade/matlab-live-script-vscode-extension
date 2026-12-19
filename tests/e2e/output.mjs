import { language,extensionArgs } from './language.mjs';
import '../environment.mjs';
import { execFileSync } from 'node:child_process';
import { _electron as electron } from 'playwright-core';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const { MATLAB_ROOT, VSCODE_EXECUTABLE: executablePath } = process.env;
if (!MATLAB_ROOT || !executablePath) throw new Error('界面测试需要设置 MATLAB_ROOT 和 VSCODE_EXECUTABLE');
import { unzipSync, zipSync } from 'fflate';
import {runtimeProcesses} from '../platform/processes.cjs';
const out = resolve('test-results');
await mkdir(out, { recursive: true });
execFileSync(process.execPath,[resolve('node_modules/vitest/vitest.mjs'),'run','tests/unit/writer.test.ts'], {
    env:{...process.env,MLX_WRITE_TEST:'1'},stdio:'inherit'
});
const dir = await mkdtemp(join(out,'运行测试-'));
const file = join(dir,'DampedResponse.mlx');
const parts = unzipSync(await readFile(join(out,'Empty.mlx')));
const cell = source=>'<w:p><w:pPr><w:pStyle w:val="code"/></w:pPr><w:r><w:t><![CDATA['+source+']]></w:t></w:r></w:p>';
const body = '<w:p><w:pPr><w:pStyle w:val="title"/></w:pPr><w:r><w:t>阻尼振荡 · Damped response</w:t></w:r></w:p>'+
    cell(`t = (0:0.02:6)'; y = exp(-0.4*t).*cos(2*pi*t);
T = table(t,y,abs(y)>0.2,'VariableNames',{'Time','Signal','Active'});
M = reshape(1:7500,300,25);`)+
    '<w:p><w:pPr><w:sectPr/></w:pPr></w:p>'+
    cell(`plot(t,y,'LineWidth',1.8); grid on
xlabel('Time (s)'); ylabel('Amplitude'); xlim([0 6]);`);
parts['matlab/document.xml'] = Buffer.from(Buffer.from(parts['matlab/document.xml']).toString().replace(/<w:body>.*<\/w:body>/s,'<w:body>'+body+'</w:body>'));
await writeFile(file,zipSync(parts));
const hash = async () => createHash('sha256').update(await readFile(file)).digest('hex');
const before = await hash();
await mkdir('.vscode-test', { recursive: true });
const profile = await mkdtemp(resolve('.vscode-test/ui-'));
await mkdir(join(profile, 'User'));
const {locale,t} = await language(profile);
const dark = process.argv.includes('--dark');
const results = process.argv.includes('--results');
await writeFile(join(profile, 'User/settings.json'), JSON.stringify({
    ...(process.env.MLX_PYTHON ? {'matlabLiveScript.pythonPath':process.env.MLX_PYTHON,'matlabLiveScript.matlabRoot':MATLAB_ROOT} : {}),
    'workbench.colorTheme': dark ? 'Default Dark Modern' : 'Default Light Modern',
    'workbench.startupEditor': 'none', 'workbench.tips.enabled': false,
    'window.dialogStyle': 'custom',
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
const added = runtimeProcesses(app.process().pid);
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
    await frame.getByText('▷ '+t.runAll,{exact:true}).click();
    await side.locator('strong[data-phase="Ready"],strong[data-phase="Error"]').waitFor({timeout:240000});
    assert.equal(await side.locator('strong').innerText(),t.Ready,await side.locator('main').innerText());
    const running = added();
    assert.ok(running.length>=2,'Expected the Python bridge and MATLAB processes');
    await side.getByText(t.isolated,{exact:true}).waitFor();
    await frame.getByRole('button',{name:t.show,exact:true}).waitFor();
    const image = frame.locator('.live img');
    await image.waitFor({timeout:15000});
    assert.ok(await image.evaluate(el=>el.complete && el.naturalWidth>100));
    assert.equal(await frame.locator('.live figure').count(),1);
    const tools = frame.locator('.live figcaption button');
    await tools.last().click();
    await tools.nth(3).filter({hasText:'125%'}).waitFor();
    await tools.nth(3).click();
    await image.evaluate(el=>el.scrollIntoView({block:'end'}));
    await capture('inline-plot');
    if(results) {
        const target=join(dir,'DampedResponse-results.mlx');
        await app.evaluate(({dialog},target)=>{
            dialog.showSaveDialog=async (_window,options)=>{
                if(options.defaultPath.toLowerCase()!==target.toLowerCase()) throw Error('Unexpected destination: '+options.defaultPath);
                return {canceled:false,filePath:target};
            };
        },target);
        await frame.locator('.editable').first().click();
        await frame.locator('.mode').click();
        await frame.locator('.md-source .cm-content').click();
        await page.keyboard.press('End');
        await page.keyboard.insertText(' · v0.9');
        await frame.locator('.md-source button.copy').click();
        await frame.locator('.save-results').click();
        const confirm=page.getByText(t.confirmResults,{exact:true});
        await confirm.waitFor();
        await capture('save-results');
        await confirm.click();
        await page.getByText('DampedResponse-results.mlx',{exact:true}).first().waitFor({timeout:20000});
        const saved=unzipSync(await readFile(target));
        assert.match(Buffer.from(saved['matlab/output.xml']).toString(),/data:image\/png;base64,/);
        assert.match(Buffer.from(saved['matlab/document.xml']).toString(),/v0\.9/);
        assert.equal(await hash(),before);
        const source=page.locator('.tab.dirty').filter({hasText:'DampedResponse.mlx'}).first();
        await source.waitFor();
        let preview;
        for(let i=0;i<80 && !preview;i++){
            for(const child of page.frames()){
                const image=child.locator('.results:not(.live) img').first();
                if(await image.count().catch(()=>0)) {preview=image;break;}
            }
            await page.waitForTimeout(100);
        }
        assert.ok(preview);
        await preview.scrollIntoViewIfNeeded();
        await capture('results-copy');
        await source.click();
        await page.keyboard.press('Control+z');
        await page.locator('.tab.dirty').filter({hasText:'DampedResponse.mlx'}).waitFor({state:'hidden'});
        await page.keyboard.press('Control+w');
        await side.locator('strong[data-phase="Not Started"]').waitFor({timeout:30000});
        // Revealing the copy can recreate its webview. Wait for the image to
        // decode before closing the host, including on slower machines.
        let decoded=false;
        for(let i=0;i<150&&!decoded;i++){
            for(const child of page.frames()){
                decoded=await child.locator('.results:not(.live) img').evaluateAll(images=>
                    images.some(img=>img.complete&&img.naturalWidth>0)).catch(()=>false);
                if(decoded)break;
            }
            if(!decoded)await page.waitForTimeout(100);
        }
        assert.ok(decoded,'Missing decoded result image after closing source');
        console.log('Results copy PASS',locale);
    } else {
        async function inspect(name) {
            await side.getByRole('button',{name,exact:true}).click();
            for (let n=0;n<20;n++) {
                for (const f of page.frames()) {
                    if ((await f.locator('header strong').allTextContents().then(a=>a[0]).catch(()=>''))===name) {
                        await f.locator('tbody td').first().waitFor({timeout:12000});
                        return f;
                    }
                }
                await page.waitForTimeout(300);
            }
            throw Error('Missing data viewer');
        }
        const table = await inspect('T');
        await image.evaluate(el=>el.scrollIntoView({block:'end'}));
        await table.getByRole('button',{name:t.copyAll,exact:true}).waitFor();
        assert.equal(await table.locator('tbody tr').count(),100);
        assert.match(await table.locator('thead').innerText(),/Signal/);
        const first = table.locator('tbody td').first();
        const last = table.locator('tbody td').nth(4);
        await first.hover();
        await page.mouse.down();
        await last.hover();
        await page.mouse.up();
        assert.equal(await table.locator('td.selected').count(),4);
        await capture('table');
        await table.locator('nav div').first().locator('button').last().click();
        await table.locator('tbody th').first().filter({hasText:'101'}).waitFor();
        await table.locator('nav input').first().fill('301');
        await table.locator('nav > button').click();
        await table.locator('tbody th').first().filter({hasText:'301'}).waitFor();
        await cells.first().locator('.cm-content').click();
        await page.keyboard.press('Control+Enter');
        await table.locator('.status').filter({hasText:/refresh|刷新/i}).waitFor({timeout:60000});
        await table.locator('.tools button').first().click();
        await table.locator('tbody th').first().filter({hasText:/^1$/}).waitFor();
        await cells.first().locator('.cm-content').click();
        const matrix = await inspect('M');
        await matrix.locator('nav div').last().locator('button').last().click();
        await matrix.locator('tbody td').first().filter({hasText:'6001'}).waitFor();
        await capture('matrix');
        const sourceTab = page.locator('.tab').filter({has:page.getByText('DampedResponse.mlx',{exact:true})}).first();
        const closedAt = Date.now();
        await sourceTab.click({button:'middle'});
        await matrix.locator('.status').filter({hasText:/Session closed|会话已结束/}).waitFor({timeout:60000});
        assert.ok(await matrix.locator('.tools button').first().isDisabled());
        assert.equal(await matrix.locator('tbody td').first().innerText(),'6001');
        // Ignore unrelated processes launched only after this session was closed.
        const remaining = ()=>added().filter(id=>running.includes(id));
        while (remaining().length && Date.now()-closedAt<60000) await page.waitForTimeout(500);
        assert.deepEqual(remaining(),[],'运行时未退出');
        console.log('Session processes exited',running.length,'after',Date.now()-closedAt,'ms');
        assert.equal(await hash(),before);
        console.log('Output UI PASS',dark?'dark':'light');
    }
} catch(e) {
    if (page) await page.screenshot({path:join(out,'failure-output.png')}).catch(()=>{});
    throw e;
} finally { await app.close(); }
