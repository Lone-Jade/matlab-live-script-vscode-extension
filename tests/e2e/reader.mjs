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
const file = join(MATLAB_ROOT, 'toolbox/matlab/demos/SolarPanelEstimator.mlx');
const hash = async () => createHash('sha256').update(await readFile(file)).digest('hex');
const before = await hash();
const out = resolve('test-results');
await mkdir(out, { recursive: true });
execFileSync(process.execPath,[resolve('node_modules/vitest/vitest.mjs'),'run','tests/unit/writer.test.ts'], {
    env:{...process.env,MLX_WRITE_TEST:'1'},stdio:'inherit'
});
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
    await window.evaluate(win => win.setSize(1150, 920));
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
    assert.equal(await cells.count(), 3);
    assert.equal(await frame.locator('.cm-content[contenteditable="true"]').count(), 3);
    const capture = async name => {
        await page.waitForTimeout(400);
        await page.screenshot({ path: join(out, name + (dark ? '-dark' : '') + '.png') });
    };
    const readOnlyCopy = frame.locator('.guard').filter({hasText:t.saveCopy});
    assert.match(await readOnlyCopy.innerText(),locale==='zh-cn'?/原文件包含/:/original contains/);
    await capture('reader');
    await cells.first().getByRole('button',{name:/^MATLAB\s*01$/}).click();
    assert.equal(await frame.locator('.cm-editor').count(), 2);
    await frame.getByText(t.expandAll).click();
    await frame.getByText(t.hideCode).click();
    assert.equal(await cells.count(), 0);
    assert.ok(await frame.locator('.compact-controls .control').count()>0);
    assert.equal(await frame.locator('.gear,.detach').count(),0);
    const image = frame.locator('figure img');
    await image.waitFor();
    await image.evaluate(img => img.decode());
    assert.match(await frame.locator('.results pre').innerText(), /336.3291/);
    await capture('output');
    await frame.getByRole('button', {name:t.plus}).click();
    assert.equal(await frame.getByText('125%').count(), 1);
    await frame.getByText('125%').click();
    await frame.getByRole('button', {name:t.refresh}).click();
    await frame.locator('aside').waitFor({state:'hidden'});
    await frame.getByText(t.showCode).click();
    await image.scrollIntoViewIfNeeded();
    await capture('inline');
    await window.evaluate(win => win.setSize(600, 780));
    await page.waitForTimeout(500);
    assert.equal(await frame.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    await capture('narrow');
    await window.evaluate(win => win.setSize(1150, 920));
    await page.keyboard.press('Control+p');
    await page.waitForTimeout(400);
    await page.keyboard.insertText(join(MATLAB_ROOT, 'toolbox/matlab/demos/RealTimeDashboard.mlx'));
    await page.waitForTimeout(800);
    await page.keyboard.press('Enter');
    let dashboard;
    for (let n = 0; n < 40 && !dashboard; n++) {
        for (const f of page.frames()) {
            if (await f.locator('.cell').count().catch(() => 0) === 2) { dashboard = f; break; }
        }
        await page.waitForTimeout(200);
    }
    assert.ok(dashboard);
    await dashboard.getByText(t.hideCode).click();
    const chart = dashboard.locator('figure img');
    await chart.waitFor();
    await chart.evaluate(img => img.decode());
    assert.equal(await dashboard.locator('.results pre').count(), 1);
    await capture('dashboard');
    const demo = join(out,'Signal.mlx');
    const sample = join(out,'Edit'+(dark?'Dark':'Light')+'.mlx');
    await writeFile(sample,await readFile(demo));
    await page.keyboard.press('Control+p');
    await page.waitForTimeout(400);
    await page.keyboard.insertText(sample);
    await page.waitForTimeout(800);
    await page.keyboard.press('Enter');
    let editor;
    for (let n=0;n<50 && !editor;n++) {
        for (const f of page.frames()) {
            if (await f.locator('.control').count().catch(()=>0)===4) { editor=f;break; }
        }
        await page.waitForTimeout(200);
    }
    assert.ok(editor,'编辑器未打开');
    await editor.locator('mjx-container svg').nth(1).waitFor();
    assert.equal(await editor.locator('mjx-container svg').count(),2);
    await page.mouse.move(10,10);
    await capture('editor');
    await editor.locator('input[type=range]').press('ArrowRight');
    const code = editor.locator('.cell .cm-content');
    await code.click();
    await page.keyboard.press('Control+End');
    await page.keyboard.press('Enter');
    await page.keyboard.insertText('% saved from VS Code');
    await page.waitForTimeout(500);
    assert.match(await code.innerText(),/A = 4;/);
    await page.keyboard.press('Control+z');
    await page.waitForTimeout(600);
    assert.doesNotMatch(await code.innerText(),/saved from VS Code/);
    await page.keyboard.press('Control+y');
    await page.waitForTimeout(500);
    assert.match(await code.innerText(),/saved from VS Code/);
    await editor.getByRole('button',{name:'Markdown'}).click();
    await editor.locator('.visual').waitFor();
    await editor.locator('.mode').click();
    await editor.locator('.md-source .cm-content').click();
    await page.keyboard.insertText('**能量** $E=mc^2$');
    await editor.locator('strong').filter({hasText:'能量'}).first().waitFor();
    await capture('markdown');
    await editor.getByRole('button',{name:t.done,exact:true}).click();
    await editor.getByRole('button',{name:t.addControl,exact:true}).click();
    await editor.locator('input[name="name"]').fill('1bad');
    await editor.getByRole('button',{name:t.insertControl}).click();
    await editor.getByText(t.badName,{exact:true}).click();
    await editor.locator('input[name="name"]').fill('gain');
    await editor.getByRole('button',{name:t.insertControl}).click();
    await editor.locator('.control').nth(4).waitFor();
    await editor.locator('.control select').selectOption('1');
    await editor.locator('input[type=checkbox]').click();
    await editor.getByLabel(t.inputValue).fill('0.5');
    await editor.getByLabel(t.inputValue).press('Enter');
    await code.click();
    await page.keyboard.press('Control+s');
    await page.waitForTimeout(1500);
    const { unzipSync } = await import('fflate');
    const saved = Buffer.from(unzipSync(await readFile(sample))['matlab/document.xml']).toString();
    assert.match(saved,/saved from VS Code/);
    assert.match(saved,/能量/);
    assert.match(saved,/A = 4;/);
    for (const line of ['gain = 5;', 'phi = 0.5;', 'showLegend = false;', 'f = 1;']) assert.ok(saved.includes(line),line);
    console.log('UI PASS', dark ? 'dark' : 'light', 'SolarPanelEstimator + RealTimeDashboard');
} catch (e) {
    if (page) await page.screenshot({ path: join(out, 'failure.png') }).catch(() => {});
    throw e;
} finally {
    await app.close();
    assert.equal(await hash(), before);
}
