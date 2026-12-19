import * as vscode from 'vscode';
import {basename,extname} from 'node:path';
import {lstat,readFile,realpath} from 'node:fs/promises';
import {TypeScriptMlxCodec} from '../mlx/codec/TypeScriptMlxCodec';
import type {MlxEditorProvider} from '../editor/MlxEditorProvider';
import {digest} from '../editor/Storage';
import {definitions,identifier,references,type Preview,type Source} from '../language/References';
import {ui} from '../../shared/i18n';

export const key=(path:string)=>process.platform==='win32'?path.toLowerCase():path;
export const textFile=(path:string)=>vscode.workspace.textDocuments.find(d=>d.uri.scheme==='file'&&key(d.uri.fsPath)===key(path));
export async function collect(provider:MlxEditorProvider){
    if(!vscode.workspace.isTrusted||!vscode.workspace.workspaceFolders?.length||
        vscode.workspace.workspaceFolders.some(f=>f.uri.scheme!=='file'))throw Error(ui.localOnlyScan);
    const files:Source[]=[],omitted:string[]=[],seen=new Set<string>();
    const paths=await vscode.workspace.findFiles('**/*.{m,M,mlx,MLX,mLx,mlX,mLX,Mlx,MLx,MlX}','**/{.git,node_modules,.vscode-test}/**',20001);
    if(paths.length>20000)omitted.push('20 000+');
    const codec=new TypeScriptMlxCodec();
    let total=0;
    // VS Code does not guarantee findFiles ordering across scans.
    paths.sort((a,b)=>a.fsPath<b.fsPath?-1:a.fsPath>b.fsPath?1:0);
    for(const uri of paths){
        const path=uri.fsPath;
        if(seen.has(key(path)))continue;
        seen.add(key(path));
        try{
            const stat=await lstat(path);
            if(!stat.isFile()||stat.nlink!==1||key(await realpath(path))!==key(path)||stat.size>50*1024*1024||
                (total+=stat.size)>256*1024*1024)throw Error();
            const data=await readFile(path);
            const hash=digest(data);
            if(extname(path).toLowerCase()==='.mlx'){
                const open=provider.snapshot(path);
                if(open&&(open.busy||open.hash!==hash))omitted.push(path);
                const blocks=open?.dirty?open.blocks:(await codec.readPackage(data)).blocks;
                files.push({path,hash,dirty:!!open?.dirty,blocks});
            }else{
                const open=textFile(path);
                const content=open?.isDirty?open.getText():new TextDecoder('utf-8',{fatal:true}).decode(data);
                if(open&&!open.isDirty&&open.getText().replaceAll('\r\n','\n')!==content.replaceAll('\r\n','\n'))omitted.push(path);
                if(content.includes('\0'))throw Error();
                files.push({path,hash,dirty:!!open?.isDirty,blocks:[{id:0,kind:'code',content,style:'code',runs:[],outputIds:[]}]});
            }
        }catch{omitted.push(path);}
    }
    return {files,omitted};
}

export function describe(p:Preview){
    const lines=[p.target.name+' → '+p.name+'  ('+p.references.length+')'];
    if(p.target.kind==='public')lines.push(basename(p.target.path)+' → '+p.name+extname(p.target.path));
    for(const issue of p.issues)lines.push('⚠ '+issue);
    for(const r of p.references){
        lines.push('',vscode.workspace.asRelativePath(r.file.path)+(r.file.dirty?' *':'')+' · #'+(r.id+1)+' · '+(r.line+1)+':'+(r.column+1),
            '- '+r.before,'+ '+r.after);
    }
    return lines.join('\n');
}
export async function preview(provider:MlxEditorProvider,rename=false){
    const input=await vscode.window.showInputBox({title:ui.lookupName,validateInput:s=>identifier(s)?undefined:ui.badName});
    if(!input)return;
    const {files,omitted}=await collect(provider);
    const choices=definitions(files,input).map(d=>({label:vscode.workspace.asRelativePath(d.path),description:d.kind+' · '+d.scope,d}));
    if(!choices.length)throw Error(ui.noWorkspaceDefinition+' · '+omitted.length);
    const choice=choices.length===1?choices[0]:await vscode.window.showQuickPick(choices,{title:ui.lookupName});
    if(!choice)return;
    const name=rename?await vscode.window.showInputBox({title:ui.newName,validateInput:s=>identifier(s)&&s!==input?undefined:ui.badName}):input;
    if(!name)return;
    const plan=references(files,choice.d,name,omitted);
    await display(plan);
    return plan;
}
const previews=new Map<string,string>();
let seq=0;
export function registerPreviews(ctx:vscode.ExtensionContext){
    ctx.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider('mlx-references',{
        provideTextDocumentContent:uri=>previews.get(uri.path)
    }),vscode.workspace.onDidCloseTextDocument(d=>{
        if(d.uri.scheme==='mlx-references')previews.delete(d.uri.path);
    }));
}
export async function display(plan:Preview){
    const uri=vscode.Uri.from({scheme:'mlx-references',path:'/Review-'+(++seq)+'.diff'});
    previews.set(uri.path,describe(plan));
    const doc=await vscode.workspace.openTextDocument(uri);
    const column=vscode.window.activeTextEditor?.document.uri.scheme==='mlx-references'?
        vscode.ViewColumn.Active:vscode.ViewColumn.Beside;
    await vscode.window.showTextDocument(doc,{preview:true,viewColumn:column});
}
