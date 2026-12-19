import { LanguageServices } from './language/LanguageSession';
import {preview,registerPreviews} from './commands/Workspace';
import {registerRename} from './commands/Rename';
import { setLanguage } from '../shared/i18n';
import { configure, tr } from './l10n';
import * as vscode from 'vscode';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { MlxEditorProvider, createCopy } from './editor/MlxEditorProvider';
import { blankPackage } from './mlx/package/Blank';
import { RuntimeManager } from './execution/RuntimeManager';

let runtimes:RuntimeManager|undefined;
export function deactivate() { return runtimes?.shutdown(); }

export function activate(context: vscode.ExtensionContext) {
    setLanguage(vscode.env.language);
    configure(vscode.env.language,(key,...args)=>vscode.l10n.t(key,...args));
    const backups = join(context.globalStorageUri.fsPath,'backups');
    runtimes = new RuntimeManager(context);
    const language=new LanguageServices();
    const provider = new MlxEditorProvider(context.extensionUri,backups,runtimes,language);
    registerPreviews(context);
    registerRename(context,provider);
    context.subscriptions.push(language,vscode.commands.registerCommand('matlabLiveScript.references',()=>preview(provider).then(()=>undefined)));
    context.subscriptions.push(provider, vscode.window.registerCustomEditorProvider(
        'matlabLiveScript.reader',provider,{supportsMultipleEditorsPerDocument:true}
    ),vscode.commands.registerCommand('matlabLiveScript.new',()=>createCopy(blankPackage(),tr('New Live Script'))),
    vscode.commands.registerCommand('matlabLiveScript.saveResults',()=>provider.saveResults()),
    vscode.commands.registerCommand('matlabLiveScript.recover',async()=>{
        const names = await readdir(backups).catch(()=>[] as string[]);
        if (!names.length) return vscode.window.showInformationMessage(tr('No backups are available.'));
        const name = await vscode.window.showQuickPick(names.sort().reverse(),{title:tr('Restore to a new file and keep the original')});
        if (name) await createCopy(await readFile(join(backups,name)),tr('Restore from Backup'));
    }));
}
