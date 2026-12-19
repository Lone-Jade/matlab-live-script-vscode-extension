import { LanguageSession,type LanguageServices } from '../language/LanguageSession';
import {languageRequest} from '../../shared/protocol/Language';
import { keyOf, nativePolicy, validPolicy, type ControlPolicy } from '../../shared/model/ControlPolicy';
import { literal, type Edit } from '../../shared/model/Editing';
import { ui } from '../../shared/i18n';
import { tr } from '../l10n';
import { locale, messages } from '../../shared/i18n';
import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { TypeScriptMlxCodec } from '../mlx/codec/TypeScriptMlxCodec';
import { limits } from '../mlx/validation/PackageValidator';
import { toView, type ParsedDocument } from '../../shared/model/Document';
import { isRequest, type Response } from '../../shared/protocol/EditorMessages';

import { Writer } from '../mlx/codec/Writer';
import { applyEdit } from '../../shared/model/Editing';
import type { Block } from '../../shared/model/Document';
import { digest,writeLocal } from './Storage';
import {preflight} from '../execution/ExecutionPlan';
import type {Scope} from '../../shared/protocol/Runtime';
import { plan, planSelection, type Runtime } from '../execution/Runtime';
import { prepareResults } from '../execution/ResultSnapshot';
import { basename } from 'node:path';
import type { RuntimeManager } from '../execution/RuntimeManager';
import { runtimeRequest, writableResults } from '../../shared/protocol/Runtime';

export async function createCopy(bytes:Uint8Array,title:string) {
    const uri = await vscode.window.showSaveDialog({ title,filters:{'Live Script':['mlx']} });
    if (!uri) return;
    if (uri.scheme !== 'file') throw Error(tr('Only local files are supported.'));
    await writeLocal(uri.fsPath,bytes);
    await vscode.commands.executeCommand('vscode.openWith',uri,'matlabLiveScript.reader');
}

type Change = vscode.CustomDocumentEditEvent<MlxDocument>;
class MlxDocument implements vscode.CustomDocument {
    private readonly updates = new vscode.EventEmitter<Response>();
    readonly onChange = this.updates.event;
    private active?: Promise<void>;
    private snapshot?: ParsedDocument;
    private writer?: Writer;
    private hash = '';
    private revision = 0;
    private nextId = 0;
    private closed = false;
    private message?: Extract<Response,{type:'document'}|{type:'notice'|'error'}>;
    private blocks:Block[] = [];
    private saved?:Block[];
    workspaceState(){
        const phase=this.runtime?.state.phase;
        return {blocks:this.blocks,hash:this.hash,dirty:this.saved!==this.blocks,
            busy:this.writing||!!this.active||!this.writer||!!phase&&['Queued','Starting','Running','Stopping'].includes(phase)};
    }
    private writing = false;

    private runtime?:Runtime;
    private language?:LanguageSession;
    private drag?:{key:string; after:Block[]};

    private control(id:number,index:number) {
        const block=this.blocks.find(b=>b.id===id);
        const c=block?.controls?.[index];
        if (!block || block.kind!=='code' || block.locked || !c || c.invalid ||
            block.content.slice(c.start,c.end)!==literal(c)) throw Error(ui.invalidControl);
        return {c,policy:this.runtime?.state.policies?.[keyOf(id,index)]??nativePolicy(c)};
    }

    private schedule(edit:Extract<Edit,{op:'control'}>,before:Block[]) {
        if (!this.runtime || !this.runtime.state.autoRun || edit.syncOnly) return;
        const {id,index}=edit;
        const previous=before.find(b=>b.id===id)?.controls?.[index];
        const {c,policy}=this.control(id,index);
        if (!previous || literal(previous)===literal(c) || policy.scope==='none') return;
        this.runtime.schedule(()=>{
            if (this.closed || this.active || !this.writer || !vscode.workspace.isTrusted) return;
            const latest=this.control(id,index);
            if (latest.c!==c || latest.policy.scope==='none') return;
            return plan(this.blocks,latest.policy.scope,id);
        },policy.trigger==='debounced');
    }

    private reindex(edit:Edit) {
        const r=this.runtime;
        if (!r) return;
        if (edit.op!=='detach' && edit.op!=='remove' && edit.op!=='configure') return;
        const next:Record<string,ControlPolicy>={};
        for (const [key,policy] of Object.entries(r.state.policies??{})) {
            const [id,i]=key.split(':').map(Number);
            if (id!==edit.id) next[key]=policy;
            else if (edit.op==='detach' && i!==edit.index) next[keyOf(id,i>edit.index?i-1:i)]=policy;
            else if (edit.op==='configure') {
                next[key]=i===edit.index && edit.scope!==undefined ? {...policy,scope:edit.scope}:policy;
            }
        }
        r.policies(next);
    }
    constructor(readonly uri:vscode.Uri, private emit:(change:Change)=>void,private backups:string,
        private backupId?:string,private manager?:RuntimeManager,services?:LanguageServices) {
        this.runtime = manager?.open(uri,state=>{
            if (!this.closed) this.updates.fire({type:'runtime',state});
        });
        if(services) this.language=new LanguageSession(services,uri,this.runtime,m=>this.updates.fire(m));
    }

    private readonly patches=new WeakMap<Response,Response>();
    wire(message:Response){return this.patches.get(message)??message;}

    private publish(origin?:string,ack?:number,reload=false,edit?:Edit) {
        if (!this.snapshot || this.closed) return;
        if (reload) this.drag=undefined;
        const view = { ...toView(this.snapshot), byteLength:this.snapshot.byteLength, blocks:this.blocks, readOnly:this.snapshot.readOnly,
            copyOnly:this.writer?.copyOnly };
        this.message = { type:'document',view,revision:++this.revision,nextId:this.nextId,origin,ack };
        if(edit?.op==='change' && origin && ack!==undefined){
            this.patches.set(this.message,{type:'patch',base:this.revision-1,revision:this.revision,
                origin,ack,edit:{op:'change',id:edit.id,text:edit.text}});
        }
        this.language?.edited(this.blocks,this.revision,!!this.writer);
        this.runtime?.edited(this.revision,reload,this.blocks);
        this.updates.fire(this.message);
    }

    private async load() {
        try {
            const fs = vscode.workspace.fs;
            const recovery = this.backupId ? JSON.parse(Buffer.from(await fs.readFile(vscode.Uri.parse(this.backupId))).toString()) : undefined;
            if (!recovery && (await fs.stat(this.uri)).size > limits.file) throw Error(tr('This file exceeds 100 MB. Open it in MATLAB.'));
            const bytes = recovery ? Buffer.from(recovery.source,'base64') : await fs.readFile(this.uri);
            const doc = await new TypeScriptMlxCodec().readPackage(bytes);
            let writer:Writer|undefined;
            if (this.uri.scheme !== 'file' || !vscode.workspace.isTrusted) doc.readOnly = tr('Only local documents in trusted workspaces can be edited.');
            else {
                try { writer = await Writer.open(bytes,doc); }
                catch (e) { doc.readOnly = (e as Error).message; }
            }
            if (this.closed) return;
            this.writer = writer;
            doc.byteLength=bytes.byteLength;
            this.snapshot = doc;
            this.blocks = recovery?.blocks ?? doc.blocks;
            this.saved = recovery ? undefined : this.blocks;
            this.nextId = recovery?.nextId ?? doc.blocks.length;
            this.hash = recovery?.hash ?? digest(bytes);
            this.backupId = undefined;
            this.publish(undefined,undefined,true);
        } catch (error) {
            if (this.closed) return;
            // A failed revert must keep unsaved work and the last good snapshot.
            if (this.snapshot && this.blocks !== this.saved) throw error;
            this.snapshot = undefined;
            this.writer = undefined;
            this.message = {type:'error',text:error instanceof Error ? error.message.slice(0,240) : tr('Could not read the file.')};
            this.updates.fire(this.message);
        }
    }

    private refresh() {
        this.active ??= this.load().finally(()=>{ this.active = undefined; });
        return this.active;
    }

    async save(target:vscode.Uri, token:vscode.CancellationToken, saveAs=false) {
        if (!this.writer || target.scheme !== 'file') throw Error(tr('This document is read-only.'));
        if (this.writing) throw Error(tr('A save is in progress.'));
        this.drag=undefined;
        this.writing = true;
        const blocks = this.blocks;
        try {
            const {reason,drop}=this.writer.assessSave(blocks);
            if(!reason && drop.size){
                const list=blocks.filter(b=>b.kind==='code').flatMap((b,i)=>drop.has(b.id)?[i+1]:[]);
                const ok=await vscode.window.showWarningMessage(ui.removedCells+' · '+list.join(', '),{modal:true},ui.removeHistory);
                if(!ok)throw new vscode.CancellationError();
            }
            if (reason) {
                const choice = await vscode.window.showWarningMessage(reason+tr('. The original will be kept. The copy will not include saved results.'),{modal:true},tr('Save a Copy Without Results'));
                if (!choice) throw new vscode.CancellationError();
                if (!saveAs) {
                    await createCopy(await this.writer.encode(blocks,true),tr('Save a Copy Without Results'));
                    throw new vscode.CancellationError();
                }
            }
            if(this.closed||this.blocks!==blocks||!vscode.workspace.isTrusted)throw new vscode.CancellationError();
            const bytes = await this.writer.encode(blocks,!!reason);
            await writeLocal(target.fsPath,bytes,saveAs ? undefined : {hash:this.hash,backups:this.backups},()=>token.isCancellationRequested);
            if (!saveAs) { this.hash = digest(bytes); this.saved = blocks; }
        } finally { this.writing = false; }
    }

    private async convert(revision:number){
        const writer=this.writer;
        const changed=()=>this.closed||!vscode.workspace.isTrusted||this.revision!==revision||this.writer!==writer;
        if(!writer||changed()||this.writing)throw Error(ui.resultChanged);
        this.writing=true;
        try{
            const target=writer.doc.release==='R2024b'?'R2025a':'R2024b';
            const {drop,reason}=writer.assessSave(this.blocks);
            if(reason)throw Error(reason);
            if(!await vscode.window.showQuickPick([target],{title:ui.convertTo})||changed())return;
            const bytes=await writer.convert(this.blocks,target);
            if(changed())throw Error(ui.resultChanged);
            const list=this.blocks.filter(b=>b.kind==='code').flatMap((b,i)=>drop.has(b.id)?[i+1]:[]);
            const detail=ui.conversion+(list.length?'\n'+ui.removedCells+' · '+list.join(', '):'');
            const ok=await vscode.window.showInformationMessage(writer.doc.release+' → '+target,{modal:true,detail},ui.convertOk);
            if(!ok||changed())return;
            const name=basename(this.uri.fsPath).replace(/\.mlx$/i,'-'+target+'.mlx');
            const uri=await vscode.window.showSaveDialog({title:ui.convert,filters:{'Live Script':['mlx']},
                defaultUri:vscode.Uri.joinPath(this.uri,'..',name)});
            if(!uri||changed())return;
            if(uri.scheme!=='file')throw Error(tr('Only local files are supported.'));
            await writeLocal(uri.fsPath,bytes,undefined,changed);
            await vscode.commands.executeCommand('vscode.openWith',uri,'matlabLiveScript.reader',{preview:false});
        }finally{this.writing=false;}
    }

    async saveResults(revision=this.revision) {
        const runtime=this.runtime, writer=this.writer;
        if(this.writing) throw Error(tr('A save is in progress.'));
        if(!writer || !runtime || !vscode.workspace.isTrusted || !writableResults(writer.doc.release,runtime.state.release))
            throw Error(ui.resultFormat);
        const state=runtime.state;
        if(Object.values(state.results).some(r=>!r.stale && r.release!==writer.doc.release))throw Error(ui.resultFormat);
        const changed=()=>this.closed || !!this.active || !vscode.workspace.isTrusted || this.revision!==revision ||
            this.writer!==writer || !runtime.idle || runtime.state.results!==state.results;
        if(!Object.keys(state.results).length) throw Error(ui.noResults);
        if(changed()) throw Error(ui.resultChanged);
        this.writing=true;
        try {
            const {items,summary}=prepareResults(writer.doc,this.blocks,state.results,id=>runtime.image(id));
            if(!items.size) {
                await vscode.window.showInformationMessage(ui.noResults,{modal:true,detail:summary});
                return;
            }
            const bytes=await writer.encodeWithResults(this.blocks,items);
            if(changed()) throw Error(ui.resultChanged);
            const name=basename(this.uri.fsPath).replace(/\.mlx$/i,'-results.mlx');
            const choice=await vscode.window.showInformationMessage(ui.saveResults+' · '+name,
                {modal:true,detail:summary},ui.confirmResults);
            if(choice!==ui.confirmResults) return;
            if(changed()) throw Error(ui.resultChanged);
            const target=await vscode.window.showSaveDialog({title:ui.saveResults,filters:{'Live Script':['mlx']},
                defaultUri:vscode.Uri.joinPath(this.uri,'..',name)});
            if(!target) return;
            if(changed()) throw Error(ui.resultChanged);
            if(target.scheme!=='file') throw Error(tr('Only local files are supported.'));
            if(target.fsPath===this.uri.fsPath) throw Error(tr('The file already exists. Choose another name.'));
            await writeLocal(target.fsPath,bytes,undefined,changed);
            await vscode.commands.executeCommand('vscode.openWith',target,'matlabLiveScript.reader',{preview:false});
        } finally { this.writing=false; }
    }

    async backup(destination:vscode.Uri):Promise<vscode.CustomDocumentBackup> {
        if (!this.writer) throw Error(tr('This document is not ready for backup.'));
        const payload = JSON.stringify({source:Buffer.from(this.writer.original).toString('base64'),
            hash:this.hash,blocks:this.blocks,nextId:this.nextId});
        await vscode.workspace.fs.writeFile(destination,Buffer.from(payload));
        return {id:destination.toString(),delete:()=>vscode.workspace.fs.delete(destination)};
    }
    async revert() {
        if (this.writing) throw Error(tr('Wait for the save to finish before reverting.'));
        this.backupId = undefined;
        await this.refresh();
    }

    private async runSelection(runtime:Runtime,scope:Scope,id:number,send:(message:Response)=>void,origin:'manual'|'button') {
        const {revision,blocks}=this;
        const {selected,blocked,skipped}=preflight(blocks,scope,id);
        if(!blocked)return runtime.start(planSelection(blocks,selected),origin);
        send({type:'jump',revision,target:{id:blocked.id,offset:0,length:0}});
        const label=blocked.content.slice(0,100).replace(/[\r\n]/g,' ');
        if(!selected.some(b=>b.kind==='code'&&b.content.trim()))
            throw Error(tr('Nothing can run before {0}.',label));
        const cells=planSelection(blocks,selected);
        const action=tr('Run preceding steps');
        const summary=tr('Stop before {0}. Run only these code blocks: {1}',label,cells.map(c=>c.ordinal).join(', '));
        const answer=await vscode.window.showWarningMessage(summary,{modal:true},action);
        if(answer!==action)return;
        if(this.closed||this.active||this.runtime!==runtime||!vscode.workspace.isTrusted||
            this.revision!==revision||this.blocks!==blocks||!this.writer)
            throw Error(tr('The document changed or is read-only. Check it and try again.'));
        send({type:'notice',text:tr('Not run this time: {0} and all later steps in the selection.',label)});
        return runtime.start(cells,origin,undefined,skipped);
    }

    async receive(input:unknown,send:(message:Response)=>void,origin='') {
        if (this.closed) return;
        const notice = (text:string)=>send({type:'notice',text});
        if(languageRequest(input)) return this.language?.receive(input,send);
        if (runtimeRequest(input)) {
            const runtime = this.runtime;
            if (!runtime || !vscode.workspace.isTrusted) return notice(tr('Run MATLAB in a trusted local workspace.'));
            if (input.type==='autoRun'||input.type==='button'||input.type==='policy') {
                if (!this.writer || input.revision!==this.revision || this.active) return notice(ui.invalidControl);
                if (input.type==='autoRun') return runtime.setAutomatic(input.enabled);
                try {
                    const {id,index}=input;
                    const {c,policy}=this.control(id,index);
                    if (input.type==='policy') {
                        if (!validPolicy(c,input.policy)) throw Error(ui.controlLocked);
                        const native=nativePolicy(c);
                        const next={...runtime.state.policies};
                        const key=keyOf(id,index);
                        if (input.policy.scope===native.scope && input.policy.trigger===native.trigger) delete next[key];
                        else next[key]={scope:input.policy.scope,trigger:input.policy.trigger};
                        runtime.policies(next);
                    } else {
                        if (c.type!=='button' || policy.scope==='none') throw Error(ui.controlLocked);
                        await this.runSelection(runtime,policy.scope,id,send,'button');
                    }
                } catch(e) { notice((e as Error).message); }
                return;
            }
            if (input.type==='plot') {
                const t = messages(vscode.env.language);
                const bytes = runtime.image(input.id);
                if (!bytes) return notice(t.invalid);
                if (input.action==='load') send({type:'plot',id:input.id,uri:'data:image/png;base64,'+bytes.toString('base64')});
                else if (input.action==='show') {
                    if (!await runtime.show(input.id)) notice(t.closed);
                } else {
                    try {
                        const target = await vscode.window.showSaveDialog({filters:{PNG:['png']},saveLabel:t.save,
                            defaultUri:vscode.Uri.joinPath(this.uri,'..','Figure.png')});
                        if (!target) return;
                        if (target.scheme!=='file' || !/\.png$/i.test(target.fsPath)) return notice(t.saveError);
                        await vscode.workspace.fs.writeFile(target,bytes);
                    } catch { notice(t.saveError); }
                }
            } else if (input.type==='showRuntime') {
                await vscode.commands.executeCommand('matlabLiveScript.runtime.focus');
            } else if (input.type==='stop') await runtime.stop();
            else if (input.type==='run') {
                if (!this.writer || input.revision!==this.revision || this.active) return notice(tr('The document changed or is read-only. Check it and try again.'));
                try { await this.runSelection(runtime,input.scope,input.id,send,'manual'); }
                catch(e) { notice((e as Error).message); }
            }
            return;
        }
        if (!isRequest(input)) return;
        if (input.type === 'ready') {
            if (this.message) send(this.message);
            else await this.refresh();
            this.language?.ready(send);
            if (this.runtime) send({type:'runtime',state:this.runtime.state});
        } else if (input.type === 'refresh') {
            if (this.snapshot && this.blocks!==this.saved) return notice(tr('Save your changes or revert the file in VS Code first.'));
            await this.refresh();
        } else if(input.type==='convert'){
            try { await this.convert(input.revision); }catch(e){notice((e as Error).message);}
        } else if (input.type==='saveResults') {
            try { await this.saveResults(input.revision); }
            catch(e) { notice((e as Error).message); }
        } else if (input.type === 'saveCopy' && this.writer) {
            if(this.writing) return notice(tr('A save is in progress.'));
            this.writing=true;
            try { await createCopy(await this.writer.encode(this.blocks,true),tr('Save a Copy Without Results')); }
            catch(e) { notice((e as Error).message); }
            finally { this.writing=false; }
        } else if (input.type === 'edit') {
            try {
                const parent = this.message?.type === 'document' ? this.message : undefined;
                if (input.revision!==this.revision || this.active || (input.parent != null &&
                    (parent?.origin!==origin || parent.ack!==input.parent))) throw Error(tr('The document changed. Retry with the latest content.'));
                if (!this.writer) throw Error(tr('This document is read-only.'));
                const before = this.blocks;
                const edit=input.edit;
                const prior=this.runtime?.state.policies;
                const after = applyEdit(before,input.edit,this.nextId);
                if (after.length > before.length) this.nextId++;
                this.blocks = after;
                this.reindex(edit);
                const policies=this.runtime?.state.policies;
                const writer = this.writer;
                const restore = (blocks:Block[],settings?:Record<string,ControlPolicy>)=>{
                    if (this.writer !== writer) return;
                    this.drag=undefined;
                    if (prior!==policies) this.runtime?.policies(settings??{});
                    this.blocks = blocks;
                    this.publish();
                };
                const key=edit.op==='control' && Number.isSafeInteger(edit.gesture)
                    ? [origin,edit.id,edit.index,edit.gesture].join(':') : '';
                if (key && this.drag?.key===key && this.drag.after===before) this.drag.after=after;
                else {
                    const history={key,after};
                    this.drag=key?history:undefined;
                    this.emit({document:this,label:tr('Edit Live Script'),undo:()=>restore(before,prior),
                        redo:()=>restore(history.after,policies)});
                }
                this.publish(origin,input.sequence,false,edit);
                if (edit.op==='control') this.schedule(edit,before);
            } catch (error) {
                if (this.message) send({...this.message, ...{origin:undefined,ack:undefined}});
                notice((error as Error).message);
            }
        } else if ('revision' in input && input.revision === this.revision && this.snapshot) {
            const { id, revision } = input;
            if (input.type === 'image') {
                const uri = this.snapshot.images.get(id);
                if (uri) send({ type:'image',id,uri,revision });
            } else {
                const block = this.blocks.find(b=>b.id===id);
                if (block?.kind !== 'code') return;
                try {
                    await vscode.env.clipboard.writeText(block.content);
                    send({type:'copied',id,revision});
                } catch { notice(tr('Clipboard unavailable. Select and copy the code manually.')); }
            }
        }
    }
    dispose() {
        this.closed = true;
        this.language?.dispose();
        this.manager?.close(this.uri,this.runtime);
        this.updates.dispose();
        this.snapshot = undefined;
        this.message = undefined;
        this.writer = undefined;
    }
}

export class MlxEditorProvider implements vscode.CustomEditorProvider<MlxDocument> {
    private panels=new Map<vscode.WebviewPanel,MlxDocument>();
    opened(path:string){
        const key=(s:string)=>process.platform==='win32'?s.toLowerCase():s;
        return [...this.panels.values()].find(d=>key(d.uri.fsPath)===key(path));
    }
    snapshot(path:string){return this.opened(path)?.workspaceState();}
    async saveResults() {
        const doc=[...this.panels].find(([panel])=>panel.active)?.[1];
        if(!doc) return vscode.window.showInformationMessage(ui.selectEditor);
        try { await doc.saveResults(); }
        catch(e) { await vscode.window.showErrorMessage((e as Error).message); }
    }
    private changes = new vscode.EventEmitter<Change>();
    readonly onDidChangeCustomDocument = this.changes.event;
    constructor(private readonly extensionUri:vscode.Uri,private readonly backups='',private manager?:RuntimeManager,private language?:LanguageServices) {}
    dispose() { this.changes.dispose(); }
    openCustomDocument(uri:vscode.Uri,context?:vscode.CustomDocumentOpenContext) {
        return new MlxDocument(uri,e=>this.changes.fire(e),this.backups,context?.backupId,this.manager,this.language);
    }
    saveCustomDocument(d:MlxDocument,t:vscode.CancellationToken) { return d.save(d.uri,t); }
    saveCustomDocumentAs(d:MlxDocument,u:vscode.Uri,t:vscode.CancellationToken) { return d.save(u,t,true); }
    revertCustomDocument(d:MlxDocument) { return d.revert(); }
    backupCustomDocument(d:MlxDocument,c:vscode.CustomDocumentBackupContext) { return d.backup(c.destination); }

    resolveCustomEditor(doc: MlxDocument, panel: vscode.WebviewPanel) {
        const web = panel.webview;
        const root = vscode.Uri.joinPath(this.extensionUri, 'dist', 'web');
        web.options = { enableScripts: true, localResourceRoots: [root] };
        const asset = (name: string) => web.asWebviewUri(vscode.Uri.joinPath(root, name));
        const nonce = randomBytes(24).toString('base64');
        const panelId = randomBytes(12).toString('hex');
        const send = (message: Response) => { void web.postMessage(message); };
        const changes = doc.onChange(message=>send(doc.wire(message)));
        const messages = web.onDidReceiveMessage(input => doc.receive(input, send, panelId));
        const focus = panel.onDidChangeViewState(()=>this.manager?.render());
        this.panels.set(panel,doc);
        panel.onDidDispose(() => { this.panels.delete(panel); changes.dispose(); messages.dispose(); focus.dispose(); });
        web.html = `<!doctype html><html lang="${locale(vscode.env.language)}"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; worker-src blob:; img-src data:; style-src ${web.cspSource} 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; script-src 'nonce-${nonce}' 'strict-dynamic'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('reader.css')}">
<title>MATLAB Live Script Editor</title></head>
<body><div id="root" data-nonce="${nonce}" data-panel="${panelId}">${tr('Reading Live Script…')}</div>
<script type="module" nonce="${nonce}" src="${asset('reader.js')}"></script></body></html>`;
    }
}
