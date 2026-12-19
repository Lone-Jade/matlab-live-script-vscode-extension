import * as vscode from 'vscode';
import {join} from 'node:path';
import {collect,describe,display,key,preview,textFile} from './Workspace';
import {references,type Preview} from '../language/References';
import {prepare} from './Prepare';
import {transact,reverse,RecoveryError,type Replacement} from './Transaction';
import type {MlxEditorProvider} from '../editor/MlxEditorProvider';
import {ui} from '../../shared/i18n';

export function registerRename(context:vscode.ExtensionContext,provider:MlxEditorProvider){
    const root=join(context.globalStorageUri.fsPath,'rename');
    let last:Replacement[]|undefined,running=false;
    const ensureTrust=()=>{if(!vscode.workspace.isTrusted)throw Error(ui.localOnlyScan);};
    const paths=(files:Replacement[])=>[...new Set(files.flatMap(f=>[f.path,f.target]))];
    const detail=(files:Replacement[])=>files.map(f=>vscode.workspace.asRelativePath(f.path)+
        (f.target===f.path?'':' → '+vscode.workspace.asRelativePath(f.target))).join('\n');

    async function apply(files:Replacement[],undo:boolean){
        const names=paths(files);
        function guard(){
            ensureTrust();
            for(const path of names){
                const mlx=provider.snapshot(path);
                if(textFile(path)?.isDirty||mlx?.dirty||mlx?.busy)throw Error(ui.renameConflict+' · '+path);
            }
        }
        guard();
        for(const f of files){
            if(f.path===f.target)continue;
            const tabs=vscode.window.tabGroups.all.flatMap(g=>g.tabs).filter(tab=>{
                const input=tab.input;
                return (input instanceof vscode.TabInputText||input instanceof vscode.TabInputCustom)&&
                    key(input.uri.fsPath)===key(f.path);
            });
            if(tabs.length&&!await vscode.window.tabGroups.close(tabs,true))return;
        }
        guard();
        await transact(files,root,guard);
        last=undo?undefined:reverse(files);
        for(const path of names){
            const doc=provider.opened(path);
            if(doc&&!doc.workspaceState().dirty)await doc.revert();
        }
        void vscode.window.showInformationMessage(undo?ui.undone:ui.renamed);
    }
    async function rescan(p:Preview){
        const {files,omitted}=await collect(provider);
        return references(files,p.target,p.name,omitted);
    }
    async function rename(){
        let p=await preview(provider,true);
        if(!p)return;
        if(p.issues.length)throw Error(ui.previewOnlyRename);
        const dirty=[...new Set(p.references.filter(r=>r.file.dirty).map(r=>r.file.path))];
        if(dirty.length){
            if(!await vscode.window.showWarningMessage(ui.saveBeforeRename,{modal:true,detail:dirty.join('\n')},ui.saveAffected))return;
            for(const path of dirty){
                const saved=await vscode.workspace.save(vscode.Uri.file(path));
                if(!saved||key(saved.fsPath)!==key(path))throw Error(ui.renameConflict);
            }
            p=await rescan(p);
            await display(p);
            if(p.issues.length)throw Error(ui.previewOnlyRename);
        }
        const {files,drops}=await prepare(p);
        const summary=detail(files)+(drops.length?'\n'+ui.removedCells+'\n'+drops.join('\n'):'');
        // Keep the read-only diff scrollable while the user reviews all files.
        if(!await vscode.window.showWarningMessage(ui.confirmRename+'\n'+summary,ui.applyRename))return;
        const final=await rescan(p);
        if(final.issues.length||describe(final)!==describe(p)||final.references.some((r,i)=>r.file.dirty||
            r.file.hash!==p!.references[i].file.hash))throw Error(ui.renameConflict);
        await apply(files,false);
    }
    async function undo(){
        if(!last)throw Error(ui.noTransaction);
        if(await vscode.window.showWarningMessage(ui.confirmUndo,{modal:true,detail:detail(last)},ui.undoAll))await apply(last,true);
    }
    function register(id:string,action:()=>Promise<void>){
        context.subscriptions.push(vscode.commands.registerCommand('matlabLiveScript.'+id,async()=>{
            if(running)return;
            running=true;
            try{ensureTrust();await action();}
            catch(e){
                if(e instanceof RecoveryError){
                    if(await vscode.window.showErrorMessage(e.message,{modal:true},ui.showRecovery))
                        await vscode.commands.executeCommand('revealFileInOS',vscode.Uri.file(join(e.folder,'manifest.json')));
                }else void vscode.window.showErrorMessage((e as Error).message);
            }finally{running=false;}
        }));
    }
    register('rename',rename);
    register('undoRename',undo);
    register('renameRecovery',async()=>{await vscode.commands.executeCommand('revealFileInOS',vscode.Uri.file(root));});
}
