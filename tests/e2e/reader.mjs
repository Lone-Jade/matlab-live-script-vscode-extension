import '../environment.mjs';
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
await mkdir('.vscode-test', { recursive: true });
const profile = await mkdtemp(resolve('.vscode-test/ui-'));
await mkdir(join(profile, 'User'));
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
    '--new-window'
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
    const cells = frame.locator('.cell');
    assert.equal(await cells.count(), 3);
    assert.equal(await frame.locator('.cm-content[contenteditable="true"]').count(), 0);
    const capture = async name => {
        await page.waitForTimeout(400);
        await page.screenshot({ path: join(out, name + (dark ? '-dark' : '') + '.png') });
    };
    await capture('reader');
    await cells.first().locator('[aria-expanded]').click();
    assert.equal(await frame.locator('.cm-editor').count(), 2);
    await frame.getByText('展开全部').click();
    await frame.getByText('隐藏代码').click();
    assert.equal(await cells.count(), 0);
    const image = frame.locator('figure img');
    await image.waitFor();
    await image.evaluate(img => img.decode());
    assert.match(await frame.locator('.results pre').innerText(), /336.3291/);
    await capture('output');
    await frame.getByRole('button', {name:'放大图形'}).click();
    assert.equal(await frame.getByText('125%').count(), 1);
    await frame.getByText('125%').click();
    await frame.getByRole('button', {name:'刷新'}).click();
    await frame.locator('aside').waitFor({state:'hidden'});
    await frame.getByText('显示代码').click();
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
    await dashboard.getByText('隐藏代码').click();
    const chart = dashboard.locator('figure img');
    await chart.waitFor();
    await chart.evaluate(img => img.decode());
    assert.equal(await dashboard.locator('.results pre').count(), 1);
    await capture('dashboard');
    console.log('UI PASS', dark ? 'dark' : 'light', 'SolarPanelEstimator + RealTimeDashboard');
} catch (e) {
    if (page) await page.screenshot({ path: join(out, 'failure.png') }).catch(() => {});
    throw e;
} finally {
    await app.close();
    assert.equal(await hash(), before);
}
