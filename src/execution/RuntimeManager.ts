import { tr } from '../l10n';
import { DataViewer } from './DataViewer';
import { locale, messages } from '../../shared/i18n';
import * as vscode from 'vscode';
import { basename, dirname, join } from 'node:path';
import { randomBytes, randomUUID } from 'node:crypto';
import { diagnosticReport } from '../bridge/Environment';
import type {Installation} from '../bridge/Catalog';
import {VersionSelector} from './VersionSelector';
import {StartupQueue} from './StartupQueue';
import { diagnose, PythonBridge } from '../bridge/PythonBridge';
import { Runtime, type Launch } from './Runtime';
import { busy, type RuntimeState } from '../../shared/protocol/Runtime';

interface Entry {
    uri:vscode.Uri;
    runtime:Runtime;
    token:string;
    selected?:Installation;
}

export class RuntimeManager {
    private readonly startup=new StartupQueue();
    private readonly versions:VersionSelector;
    private readonly t = messages(vscode.env.language);
    private viewers = new Set<DataViewer>();
    private resources:vscode.Uri;
    private entries = new Map<string,Entry>();
    private closing = new Set<Promise<void>>();
    private status = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right,85);
    private stop = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right,84);
    private sidebar?:vscode.WebviewView;
    private folder:string;
    private timer?:NodeJS.Timeout;

    constructor(context:vscode.ExtensionContext) {
        this.resources = vscode.Uri.joinPath(context.extensionUri,'resources');
        this.folder = join(context.extensionPath,'python','bridge');
        this.versions=new VersionSelector(context,this.folder);
        this.status.name = this.t.runtime;
        this.status.command = 'matlabLiveScript.runtime.focus';
        this.stop.text = '$(debug-stop) '+this.t.stop;
        this.stop.name = tr('Stop MATLAB');
        this.stop.command = 'matlabLiveScript.stop';
        const tabs = vscode.window.tabGroups;
        context.subscriptions.push(this.status,this.stop,
            vscode.commands.registerCommand('matlabLiveScript.selectVersion',()=>this.switchVersion()),
            vscode.commands.registerCommand('matlabLiveScript.stop',()=>this.active()?.runtime.stop()),
            tabs.onDidChangeTabs(()=>this.render()),tabs.onDidChangeTabGroups(()=>this.render()),
            vscode.window.registerWebviewViewProvider('matlabLiveScript.runtime',{
                resolveWebviewView:view=>{
                    this.sidebar = view;
                    const web = view.webview;
                    const root = vscode.Uri.joinPath(context.extensionUri,'resources');
                    web.options = {enableScripts:true,localResourceRoots:[root]};
                    const nonce = randomBytes(24).toString('base64');
                    const asset = (name:string)=>web.asWebviewUri(vscode.Uri.joinPath(root,name));
                    const listen = web.onDidReceiveMessage(msg=>this.action(msg).catch(e=>vscode.window.showErrorMessage(String(e))));
                    view.onDidDispose(()=>{listen.dispose();if(this.sidebar===view) this.sidebar=undefined;});
                    web.html = `<!doctype html><html lang="${locale(vscode.env.language)}"><head>
<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src ${web.cspSource}; base-uri 'none'; form-action 'none'">
<link rel="stylesheet" href="${asset('runtime.css')}"></head>
<body><main>${this.t.selectDoc}</main><script nonce="${nonce}" src="${asset('runtime.js')}"></script></body></html>`;
                }
            }),
            vscode.commands.registerCommand('matlabLiveScript.diagnose',async()=>{
                if(!vscode.workspace.isTrusted){
                    void vscode.window.showErrorMessage(tr('Use MATLAB in a trusted workspace.'));
                    return;
                }
                let report;
                try {
                    const env=await this.versions.select(this.active()?.selected,false,undefined,true);
                    if(!env)return;
                    report=diagnosticReport(await diagnose(this.folder,env));
                } catch {
                    report=this.t.checkEnvironment+' · '+diagnosticReport();
                }
                const selected=await vscode.window.showInformationMessage(report,this.t.copyDiagnostic);
                if(selected===this.t.copyDiagnostic)await vscode.env.clipboard.writeText(report);
            })
        );
    }

    private async switchVersion() {
        const entry=this.active();
        if(!entry||!vscode.workspace.isTrusted||busy(entry.runtime.state.phase))return;
        const target=await this.versions.select(entry.selected,true);
        const r=entry.runtime;
        if(!target||this.active()!==entry||busy(r.state.phase)||!vscode.workspace.isTrusted)return;
        if(r.state.phase!=='Ready'){
            entry.selected=target;
            this.render();
            return;
        }
        if(target.id===entry.selected?.id && target.pythonPath===entry.selected.pythonPath)return;
        if(!r.idle)return;
        await r.start([],'manual',async signal=>{
            if(signal.aborted||this.active()!==entry||!vscode.workspace.isTrusted)return;
            await diagnose(this.folder,target);
            if(signal.aborted||this.active()!==entry)return;
            const answer=await vscode.window.showWarningMessage(
                entry.runtime.state.release+' → '+target.release+' · '+this.t.switchWarning,
                {modal:true},tr('Continue'));
            if(!answer||signal.aborted||entry!==this.active()||!vscode.workspace.isTrusted)return;
            return this.launch(entry,target);
        });
    }

    private launch(entry:Entry,env:Installation):Launch {
        return exit=>{
            if(!vscode.workspace.isTrusted||this.entries.get(entry.uri.toString())!==entry)
                throw Error(tr('Use MATLAB in a trusted workspace.'));
            entry.selected=env;
            return {bridge:new PythonBridge(this.folder,env,exit,vscode.workspace.getConfiguration('matlabLiveScript',entry.uri)
                .get<number>('figureDpi')),root:env.matlabRoot};
        };
    }

    open(uri:vscode.Uri,notify:(state:RuntimeState)=>void) {
        if (uri.scheme!=='file' || !vscode.workspace.isTrusted) return;
        const root = vscode.workspace.getWorkspaceFolder(uri)?.uri.fsPath ?? dirname(uri.fsPath);
        const runtime:Runtime = new Runtime(root,{queue:this.startup,prepare:async signal=>{
            const target=await this.versions.select(entry.selected,false,signal);
            return target?this.launch(entry,target):undefined;
        }},state=>{
            notify(state);
            for (const viewer of this.viewers) if (viewer.runtime===runtime) viewer.update();
            this.render();
        },uri.fsPath);
        const entry:Entry={uri,runtime,token:randomUUID()};
        this.entries.set(uri.toString(),entry);
        this.render();
        return runtime;
    }

    close(uri:vscode.Uri,runtime?:Runtime) {
        if (!runtime) return;
        if (this.entries.get(uri.toString())?.runtime===runtime) this.entries.delete(uri.toString());
        const wait = runtime.close();
        this.closing.add(wait);
        void wait.finally(()=>this.closing.delete(wait));
        this.render();
    }

    private active() {
        const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
        if (input instanceof vscode.TabInputCustom && input.viewType==='matlabLiveScript.reader')
            return this.entries.get(input.uri.toString());
        if (input instanceof vscode.TabInputWebview) {
            for (const viewer of this.viewers) if (viewer.live && viewer.active)
                return [...this.entries.values()].find(entry=>entry.runtime===viewer.runtime);
        }
    }

    render() {
        const entry = this.active();
        if (this.timer) clearInterval(this.timer);
        this.stop.hide();
        if (!entry) {
            this.status.hide();
            void this.sidebar?.webview.postMessage({t:this.t});
            return;
        }
        const {uri,runtime,token} = entry;
        const {results,...state} = runtime.state;
        const title = basename(uri.fsPath);
        const update = ()=>{
            const elapsed = state.since ? ' · '+((Date.now()-state.since)/1000).toFixed(1)+' s' : '';
            const icon = busy(state.phase)?'$(sync~spin)':state.phase==='Ready'?'$(pass-filled)':state.phase==='Error'?'$(warning)':'$(circle-outline)';
            this.status.text = icon+' MATLAB '+(state.release ?? '')+' · '+this.t[state.phase]+(state.current?' '+state.current:'')+elapsed+
                (state.phase==='Ready'?' · '+this.t.isolated+' · '+this.t.variables+' '+state.total:'');
            this.status.tooltip = [title,state.directory,state.message,tr('Open MATLAB Runtime')].filter(Boolean).join('\n');
            this.status.show();
        };
        update();
        if (state.pendingControl||state.phase==='Running'||state.phase==='Starting'||state.phase==='Queued') this.stop.show();
        if (state.since) this.timer = setInterval(update,500);
        void this.sidebar?.webview.postMessage({state,title,token,t:this.t,selected:entry.selected?.release});
    }

    private async action(msg:{action:string;token?:string;name?:string}) {
        if (msg?.action==='ready') return this.render();
        const entry = this.active();
        if (!entry || entry.token!==msg?.token || !vscode.workspace.isTrusted) return;
        const r = entry.runtime;
        if (msg.action==='stop') return r.stop();
        if (busy(r.state.phase)) return;
        switch(msg.action) {
            case 'version': return this.switchVersion();
            case 'settings': return vscode.commands.executeCommand('workbench.action.openSettings','@ext:xiwei.matlab-live-script');
            case 'inspect': {
                const name = msg.name;
                if (!name || r.state.phase!=='Ready' || !r.state.variables.some(v=>v.name===name)) return;
                for (const viewer of this.viewers)
                    if (viewer.live && viewer.runtime===r && viewer.name===name) return viewer.reveal();
                const viewer = new DataViewer(this.resources,r,name,basename(entry.uri.fsPath),
                    ()=>this.viewers.delete(viewer),()=>this.render(),
                    vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputCustom);
                this.viewers.add(viewer);
                break;
            }
            case 'start': return r.start();
            case 'refresh': return r.refresh();
            case 'root': return r.refresh(r.root);
            case 'change': {
                const dirs = await vscode.window.showOpenDialog({canSelectFiles:false,canSelectFolders:true,
                    canSelectMany:false,defaultUri:vscode.Uri.file(r.state.directory ?? r.root)});
                if (dirs?.[0]?.scheme==='file' && entry===this.active()) await r.refresh(dirs[0].fsPath);
                break;
            }
            case 'disconnect':
            case 'restart': {
                const answer = await vscode.window.showWarningMessage(tr('The MATLAB variables for this document will be lost.'),{modal:true},tr('Continue'));
                if (!answer || entry!==this.active() || busy(r.state.phase)) return;
                await r.close();
                if (msg.action==='restart' && this.entries.get(entry.uri.toString())===entry) await r.start();
            }
        }
    }

    async shutdown() {
        for (const viewer of this.viewers) viewer.dispose();
        for (const {uri,runtime} of this.entries.values()) this.close(uri,runtime);
        if (this.timer) clearInterval(this.timer);
        await Promise.all(this.closing);
    }
}
