import { language,extensionArgs } from './language.mjs';
import '../environment.mjs';
import { _electron as electron } from 'playwright-core';
import { mkdir, mkdtemp, writeFile, readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import assert from 'node:assert/strict';
import {unzipSync} from 'fflate';
const {MLX_TASK_DIR:source,VSCODE_EXECUTABLE:executablePath}=process.env;
if(!source||!executablePath)throw Error('Set MLX_TASK_DIR and VSCODE_EXECUTABLE');
const dir=await mkdtemp(resolve('test-results/task-ui-'));
const file=join(dir,'Signal.mlx');
await writeFile(file,await readFile(resolve(source,'task2025a_round3.mlx')),{flag:'wx'});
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
} catch(e) {
    if(page)await page.screenshot({path:join(dir,'failure.png')}).catch(()=>{});
    await app.evaluate(({app})=>app.exit(1)).catch(()=>{});
    throw e;
} finally {await app.close().catch(()=>{});}
