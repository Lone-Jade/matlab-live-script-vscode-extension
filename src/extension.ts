import * as vscode from 'vscode';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MlxEditorProvider, createCopy } from './editor/MlxEditorProvider';
import { blankPackage } from './mlx/package/Blank';
import { RuntimeManager } from './execution/RuntimeManager';

let runtimes:RuntimeManager|undefined;
export function deactivate() { return runtimes?.shutdown(); }

export function activate(context: vscode.ExtensionContext) {
    const backups = join(context.globalStorageUri.fsPath,'backups');
    runtimes = new RuntimeManager(context);
    const provider = new MlxEditorProvider(context.extensionUri,backups,runtimes);
    context.subscriptions.push(provider, vscode.window.registerCustomEditorProvider(
        'matlabLiveScript.reader',provider,{supportsMultipleEditorsPerDocument:true}
    ),vscode.commands.registerCommand('matlabLiveScript.new',()=>createCopy(blankPackage(),'新建 Live Script')),
    vscode.commands.registerCommand('matlabLiveScript.recover',async()=>{
        const names = await readdir(backups).catch(()=>[] as string[]);
        if (!names.length) return vscode.window.showInformationMessage('暂无可恢复的保存前备份');
        const name = await vscode.window.showQuickPick(names.sort().reverse(),{title:'恢复到新文件，保留当前原件'});
        if (name) await createCopy(await readFile(join(backups,name)),'从备份恢复');
    }));
}
