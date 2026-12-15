const assert = require('node:assert/strict');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const vscode = require('vscode');
const path = require('node:path');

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
