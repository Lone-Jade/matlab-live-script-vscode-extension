import * as vscode from 'vscode';
import {lex} from './VirtualDocument';
import {ui} from '../../shared/i18n';

const excluded=/^(?:private|node_modules|dist|build|out|target|vendor|coverage|test-results|__pycache__|[.@].*)$/i;
export function exportedFunction(relative:string,text:string) {
    const parts=relative.replaceAll('\\','/').split('/');
    const base=parts.pop()!.replace(/\.m$/i,'');
    if(parts.some(p=>excluded.test(p))) return;
    const packages=parts.filter(p=>p.startsWith('+')).map(p=>p.slice(1));
    if(packages.some(p=>!/^[a-zA-Z]\w*$/.test(p))) return;
    let comment=false,line=0;
    for(const raw of text.replace(/^\uFEFF/,'').split(/\r\n?|\n/)){
        const l=lex(raw,comment);
        comment=l.comment;
        if(!l.text.trim()){line++;continue;}
        const match=/^\s*function\s+(?:(?:\[[^\]]*\]|\w+)\s*=\s*)?([a-zA-Z]\w*)\b/.exec(l.text);
        if(!match||match[1]!==base) return;
        return {name:[...packages,base].join('.'),line,column:match[0].length-base.length,length:base.length};
    }
}

type Entry=NonNullable<ReturnType<typeof exportedFunction>>&{uri:vscode.Uri;relative:string};
const maxBytes=2*1024*1024;
export class WorkspaceIndex {
    private files:Entry[]=[];
    private version=0;
    private dirty=new Map<string,vscode.Uri>();
    private known=new Set<string>();
    private closed=false;
    private loaded=-1;
    private scan?:Promise<void>;
    private disposables:vscode.Disposable[]=[];
    private watch() {
        if(this.disposables.length) return;
        const ws=vscode.workspace,watcher=ws.createFileSystemWatcher('**/*.m');
        const reset=()=>{this.version++;this.dirty.clear();};
        const dirty=(uri:vscode.Uri)=>{
            if(uri.scheme!=='file'||!ws.getWorkspaceFolder(uri))return;
            this.dirty.set(uri.toString(),uri);
            if(this.dirty.size>5000)reset();
        };
        const changed=(d:vscode.TextDocument)=>{if(d.uri.path.endsWith('.m')) dirty(d.uri);};
        this.disposables=[watcher,watcher.onDidChange(dirty),watcher.onDidCreate(dirty),watcher.onDidDelete(dirty),
            ws.onDidChangeTextDocument(e=>changed(e.document)),ws.onDidCloseTextDocument(changed),
            ws.onDidChangeWorkspaceFolders(reset),ws.onDidChangeConfiguration(e=>{
                if(e.affectsConfiguration('files.exclude')) reset();
            })];
    }
    private async rebuild() {
        const ws=vscode.workspace;
        const version=this.version;
        const full=this.loaded!==version;
        const changes=this.dirty;
        this.dirty=new Map();
        const files:Entry[]=full?[]:this.files.filter(f=>!changes.has(f.uri.toString()));
        const uris=full?await ws.findFiles('**/*.m',undefined,5000):[...changes.values()];
        const known=full?new Set<string>():new Set(this.known);
        const open=new Map(ws.textDocuments.map(d=>[d.uri.toString(),d]));
        const read=async(uri:vscode.Uri)=>{
            if(uri.scheme!=='file'||!ws.isTrusted) return;
            const relative=ws.asRelativePath(uri,false);
            if(relative.split(/[\\/]/).slice(0,-1).some(p=>excluded.test(p))) return;
            try {
                const doc=open.get(uri.toString());
                const key=uri.toString();
                if(!full && !known.has(key)){
                    if(known.size>=5000 || /[?*{}[\]]/.test(relative))return;
                    const found=await ws.findFiles(new vscode.RelativePattern(ws.getWorkspaceFolder(uri)!,relative.replaceAll('\\','/')),undefined,1);
                    if(!found.length)return;
                }
                const stat=await ws.fs.stat(uri);
                known.add(key);
                if(stat.size>maxBytes || stat.type & vscode.FileType.SymbolicLink) return;
                const text=doc?.getText()??Buffer.from(await ws.fs.readFile(uri)).toString('utf8');
                const match=exportedFunction(relative,text);
                if(match) files.push({...match,uri,relative:ws.asRelativePath(uri,true)});
            } catch {known.delete(uri.toString());}
        };
        for(let i=0;i<uris.length;i+=12) {
            if(version!==this.version) return;
            await Promise.all(uris.slice(i,i+12).map(read));
        }
        if(version!==this.version) return;
        this.known=known;
        this.files=files.sort((a,b)=>a.relative.localeCompare(b.relative));
        this.loaded=version;
    }
    cached(){
        if(!vscode.workspace.isTrusted || !vscode.workspace.workspaceFolders?.length || this.closed)return [];
        if(this.loaded!==this.version || this.dirty.size)void this.entries().catch(()=>[]);
        return !this.scan && this.loaded===this.version?this.files.filter(f=>!this.dirty.has(f.uri.toString())):[];
    }
    async entries(){
        if(!vscode.workspace.isTrusted||!vscode.workspace.workspaceFolders?.length) return [];
        this.watch();
        while(!this.closed && (this.loaded!==this.version || this.dirty.size)) {
            this.scan??=this.rebuild().finally(()=>{this.scan=undefined;});
            await this.scan;
        }
        return this.loaded===this.version?this.files:[];
    }
    async jump(name:string,current:()=>boolean) {
        const candidates=(await this.entries()).filter(f=>f.name===name);
        if(!current()) return;
        if(!candidates.length) return void vscode.window.showInformationMessage(ui.noDefinition);
        const chosen=candidates.length===1?candidates[0]:(await vscode.window.showQuickPick(
            candidates.map(file=>({label:name,description:file.relative,file})),{placeHolder:ui.definition}))?.file;
        if(this.dirty.size||!chosen||!current()||!vscode.workspace.isTrusted||this.loaded!==this.version) return;
        const {uri,line,column,length}=chosen;
        await vscode.window.showTextDocument(uri,{selection:new vscode.Range(line,column,line,column+length)});
    }
    dispose(){this.closed=true;this.version++;this.dirty.clear();this.known.clear();this.disposables.forEach(d=>d.dispose());this.files=[];}
}
