const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const vscode = require('vscode');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { zipSync, strToU8 } = require('fflate');

exports.run = async () => {
    const root = process.env.MATLAB_ROOT;
    const source = path.join(root, 'toolbox/matlab/demos/SolarPanelEstimator.mlx');
    const uri = vscode.Uri.file(source);
    const hash = () => createHash('sha256').update(fs.readFileSync(source)).digest('hex');
    const before = hash();
    const ext = vscode.extensions.getExtension('xiwei.matlab-live-script');
    assert.ok(ext);
    const active = () => vscode.window.tabGroups.activeTabGroup.activeTab?.input;
    const waitFor = async (test) => {
        for (let i = 0; i < 100; i++) {
            if (test()) return;
            await new Promise(r => setTimeout(r, 100));
        }
        throw new Error('未找到预期编辑器 ' + JSON.stringify(active()));
    };
    const reader = () => active()?.viewType === 'matlabLiveScript.reader';
    if (process.platform==='win32') {
        const engines = ()=>execFileSync('tasklist.exe',['/FO','CSV','/NH'],{windowsHide:true}).toString()
            .split('\n').filter(line=>/^"(matlab|python)\.exe"/i.test(line)).map(line=>line.split(',')[1]);
        const previous = engines();
        const template = require('../../src/mlx/package/blank.json');
        const bytes = zipSync(Object.fromEntries(Object.entries(template).map(([k,x])=>[k,strToU8(x)])));
        const out = path.resolve(__dirname,'../../test-results');
        fs.mkdirSync(out,{recursive:true});
        const folder = fs.mkdtempSync(path.join(out,'lazy-'));
        for (let i=0;i<10;i++) {
            const file = path.join(folder,i+'.mlx');
            fs.writeFileSync(file,bytes);
            await vscode.commands.executeCommand('vscode.openWith',vscode.Uri.file(file),'matlabLiveScript.reader',{preview:false});
        }
        await waitFor(()=>vscode.window.tabGroups.activeTabGroup.tabs.filter(t=>t.input?.viewType==='matlabLiveScript.reader').length===10);
        await vscode.commands.executeCommand('matlabLiveScript.runtime.focus');
        await new Promise(resolve=>setTimeout(resolve,1200));
        assert.deepEqual(engines().filter(id=>!previous.includes(id)),[]);
        console.log('Lazy start PASS: 10 documents and Runtime view, no new Python or MATLAB process');
        const broken=vscode.Uri.file(path.join(folder,'broken.mlx'));
        const xml='matlab/document.xml';
        const invalid={...template,[xml]:template[xml].replace('<![CDATA[]]>','<![CDATA[a=1;\nb = ;]]>')};
        fs.writeFileSync(broken.fsPath,zipSync(Object.fromEntries(Object.entries(invalid).map(([k,x])=>[k,strToU8(x)]))));
        await vscode.commands.executeCommand('vscode.openWith',broken,'matlabLiveScript.reader',{preview:false});
        const problems=()=>vscode.languages.getDiagnostics(broken).filter(i=>i.source==='MLX');
        await waitFor(()=>problems().length===1);
        assert.equal(problems()[0].range.start.line,1);
        assert.equal(problems()[0].range.start.character,2);
        await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
        await waitFor(()=>!problems().length);
        console.log('Native diagnostics PASS: MLX URI, position, disposal');
        await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
    await vscode.commands.executeCommand('vscode.open', uri);
    await waitFor(() => ext.isActive && reader());
    await vscode.commands.executeCommand('workbench.action.splitEditorRight');
    await waitFor(() => vscode.window.tabGroups.all.length === 2 && reader());
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    await vscode.commands.executeCommand('vscode.open', uri);
    await waitFor(reader);
    await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(path.join(root, 'toolbox/matlab/general/Contents.m')));
    await waitFor(() => active() instanceof vscode.TabInputText && active().uri.fsPath.endsWith('.m'));
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    assert.equal(hash(), before);
    console.log('MLX integration PASS: default editor, split, reopen, .m text, SHA-256', before);
};
