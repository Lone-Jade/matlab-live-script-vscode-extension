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
import { plan, type Runtime } from '../execution/Runtime';
import type { RuntimeManager } from '../execution/RuntimeManager';
import { runtimeRequest } from '../../shared/protocol/Runtime';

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
    private message?: Response;
    private blocks:Block[] = [];
    private saved?:Block[];
    private writing = false;

    private runtime?:Runtime;
    constructor(readonly uri:vscode.Uri, private emit:(change:Change)=>void,private backups:string,
        private backupId?:string,private manager?:RuntimeManager) {
        this.runtime = manager?.open(uri,state=>{
            if (!this.closed) this.updates.fire({type:'runtime',state});
        });
    }

    private publish(origin?:string,ack?:number,reload=false) {
        if (!this.snapshot || this.closed) return;
        const view = { ...toView(this.snapshot), blocks:this.blocks, readOnly:this.snapshot.readOnly,
            copyOnly:this.writer?.copyOnly };
        this.message = { type:'document',view,revision:++this.revision,nextId:this.nextId,origin,ack };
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
        this.writing = true;
        const blocks = this.blocks;
        try {
            if (this.writer.copyOnly) {
                const choice = await vscode.window.showWarningMessage(this.writer.copyOnly+tr('. The original will be kept. The copy will not include saved results.'),{modal:true},tr('Save a Copy Without Results'));
                if (!choice) throw new vscode.CancellationError();
                if (!saveAs) {
                    await createCopy(await this.writer.encode(blocks,true),tr('Save a Copy Without Results'));
                    throw new vscode.CancellationError();
                }
            }
            const bytes = await this.writer.encode(blocks,!!this.writer.copyOnly);
            await writeLocal(target.fsPath,bytes,saveAs ? undefined : {hash:this.hash,backups:this.backups},()=>token.isCancellationRequested);
            if (!saveAs) { this.hash = digest(bytes); this.saved = blocks; }
        } finally { this.writing = false; }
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

    async receive(input:unknown,send:(message:Response)=>void,origin='') {
        if (this.closed) return;
        const notice = (text:string)=>send({type:'notice',text});
        if (runtimeRequest(input)) {
            const runtime = this.runtime;
            if (!runtime || !vscode.workspace.isTrusted) return notice(tr('Run MATLAB in a trusted local workspace.'));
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
                try { await runtime.start(plan(this.blocks,input.scope,input.id)); }
                catch(e) { notice((e as Error).message); }
            }
            return;
        }
        if (!isRequest(input)) return;
        if (input.type === 'ready') {
            if (this.message) send(this.message);
            else await this.refresh();
            if (this.runtime) send({type:'runtime',state:this.runtime.state});
        } else if (input.type === 'refresh') {
            if (this.snapshot && this.blocks!==this.saved) return notice(tr('Save your changes or revert the file in VS Code first.'));
            await this.refresh();
        } else if (input.type === 'saveCopy' && this.writer) {
            try { await createCopy(await this.writer.encode(this.blocks,true),tr('Save a Copy Without Results')); }
            catch(e) { notice((e as Error).message); }
        } else if (input.type === 'edit') {
            try {
                const parent = this.message?.type === 'document' ? this.message : undefined;
                if (input.revision!==this.revision || this.active || (input.parent != null &&
                    (parent?.origin!==origin || parent.ack!==input.parent))) throw Error(tr('The document changed. Retry with the latest content.'));
                if (!this.writer) throw Error(tr('This document is read-only.'));
                const before = this.blocks;
                const after = applyEdit(before,input.edit,this.nextId);
                if (after.length > before.length) this.nextId++;
                this.blocks = after;
                const writer = this.writer;
                const restore = (blocks:Block[])=>{
                    if (this.writer !== writer) return;
                    this.blocks = blocks;
                    this.publish();
                };
                this.emit({document:this,label:tr('Edit Live Script'),undo:()=>restore(before),redo:()=>restore(after)});
                this.publish(origin,input.sequence);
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
        this.manager?.close(this.uri,this.runtime);
        this.updates.dispose();
        this.snapshot = undefined;
        this.message = undefined;
        this.writer = undefined;
    }
}

export class MlxEditorProvider implements vscode.CustomEditorProvider<MlxDocument> {
    private changes = new vscode.EventEmitter<Change>();
    readonly onDidChangeCustomDocument = this.changes.event;
    constructor(private readonly extensionUri:vscode.Uri,private readonly backups='',private manager?:RuntimeManager) {}
    dispose() { this.changes.dispose(); }
    openCustomDocument(uri:vscode.Uri,context?:vscode.CustomDocumentOpenContext) {
        return new MlxDocument(uri,e=>this.changes.fire(e),this.backups,context?.backupId,this.manager);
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
        const changes = doc.onChange(send);
        const messages = web.onDidReceiveMessage(input => doc.receive(input, send, panelId));
        const focus = panel.onDidChangeViewState(()=>this.manager?.render());
        panel.onDidDispose(() => { changes.dispose(); messages.dispose(); focus.dispose(); });
        web.html = `<!doctype html><html lang="${locale(vscode.env.language)}"><head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src ${web.cspSource} 'nonce-${nonce}'; style-src-attr 'unsafe-inline'; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="${asset('reader.css')}">
<title>MATLAB Live Script Editor</title></head>
<body><div id="root" data-nonce="${nonce}" data-panel="${panelId}">${tr('Reading Live Script…')}</div>
<script nonce="${nonce}" src="${asset('reader.js')}"></script></body></html>`;
    }
}
