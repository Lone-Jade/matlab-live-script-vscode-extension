import * as vscode from 'vscode';
import { randomBytes } from 'node:crypto';
import { messages, locale } from '../../shared/i18n';
import { tsv, type Preview } from '../../shared/protocol/Data';
import type { Runtime } from './Runtime';

export class DataViewer {
    private panel:vscode.WebviewPanel;
    private page?:Preview;
    private stale = false;
    private disconnected = false;
    private fetching = false;
    private epoch = 0;
    private disposed = false;
    private visible = true;

    constructor(root:vscode.Uri,public runtime:Runtime|undefined,readonly name:string,source:string,onClose:()=>void,render:()=>void,beside:boolean) {
        const t = messages(vscode.env.language);
        const panel = this.panel = vscode.window.createWebviewPanel('matlabLiveScript.data',
            name+' · '+source,{viewColumn:beside?vscode.ViewColumn.Beside:vscode.ViewColumn.Active,preserveFocus:true},
            {enableScripts:true,retainContextWhenHidden:true,localResourceRoots:[root]});
        const web = panel.webview;
        const nonce = randomBytes(24).toString('base64');
        const asset = (name:string)=>web.asWebviewUri(vscode.Uri.joinPath(root,name));
        const listener = web.onDidReceiveMessage(async msg=>{
            if (msg?.action==='ready') {
                await web.postMessage({type:'init',t,name,source});
                if (this.page) {
                    await web.postMessage({type:'page',page:this.page});
                    return this.status();
                }
                if (this.disconnected || this.stale) return this.status();
                return this.fetch(1,1);
            }
            if (msg?.action==='copy' && this.page && !this.page.summary) {
                const value = tsv(this.page,msg.selection);
                if (value===undefined) return;
                try {
                    await vscode.env.clipboard.writeText(value);
                    await web.postMessage({type:'info',text:t.copied});
                } catch { if (!this.disposed) void web.postMessage({type:'info',text:t.copyError}); }
            }
            if (msg?.action==='page' && !this.stale) return this.fetch(msg.row,msg.col);
            if (msg?.action==='refresh') return this.fetch(1,1);
        });
        panel.onDidChangeViewState(()=>{
            render();
            const wasVisible = this.visible;
            this.visible = panel.visible;
            if (!wasVisible && this.visible && this.page && !this.disposed) {
                void web.postMessage({type:'page',page:this.page});
                this.status();
            }
        });
        panel.onDidDispose(()=>{ this.disposed=true; listener.dispose(); onClose(); });
        web.html = `<!doctype html><html lang="${locale(vscode.env.language)}"><head>
<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${web.cspSource}; base-uri 'none'; form-action 'none'">
<link rel="stylesheet" href="${asset('data.css')}"></head>
<body><main></main><script nonce="${nonce}" src="${asset('data.js')}"></script></body></html>`;
    }

    reveal() { this.panel.reveal(); }
    dispose() { this.panel.dispose(); }
    get active() { return this.panel.active; }
    get live() { return !this.disconnected; }

    update() {
        if (!this.runtime) return;
        const phase = this.runtime.state.phase;
        if (phase==='Running' || phase==='Stopping') { this.stale=true; this.epoch++; }
        if (phase==='Disconnected' || phase==='Error') { this.disconnected=true; this.runtime=undefined; this.epoch++; }
        this.status();
    }

    private status() {
        if (!this.disposed) void this.panel.webview.postMessage({type:'status',offline:this.disconnected,
            stale:this.stale,busy:this.fetching || this.runtime?.state.phase!=='Ready'});
    }

    private async fetch(row:number,col:number) {
        if (this.disconnected || this.fetching || !vscode.workspace.isTrusted || this.runtime?.state.phase!=='Ready')
            return this.status();
        this.fetching = true;
        this.status();
        const epoch = this.epoch;
        try {
            const page = await this.runtime.page(this.name,row,col);
            if (this.disposed || epoch!==this.epoch) return;
            this.stale = false;
            this.page = page;
            void this.panel.webview.postMessage({type:'page',page});
        } catch {
            if (!this.disposed && epoch===this.epoch)
                void this.panel.webview.postMessage({type:'info',text:messages(vscode.env.language).error});
        } finally { this.fetching=false; this.status(); }
    }
}
