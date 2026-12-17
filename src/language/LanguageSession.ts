import {merge} from './Diagnostics';
import * as vscode from 'vscode';
import {ui} from '../../shared/i18n';
import type {Block} from '../../shared/model/Document';
import type {LanguageRequest, LanguageResponse, Issue} from '../../shared/protocol/Language';
import type {Runtime} from '../execution/Runtime';
import {VirtualDocument} from './VirtualDocument';
import {SymbolIndex} from './SymbolIndex';
import {WorkspaceIndex} from './WorkspaceIndex';

export class LanguageServices {
    readonly workspace=new WorkspaceIndex();
    readonly diagnostics=vscode.languages.createDiagnosticCollection('matlabLiveScript');
    dispose(){this.workspace.dispose();this.diagnostics.dispose();}
}

export class LanguageSession {
    private revision=-1;
    private blocks:Block[]=[];
    private index?:SymbolIndex;
    private timer?:ReturnType<typeof setTimeout>;
    private deepTimer?:ReturnType<typeof setTimeout>;
    private active=false;
    private writable=false;
    private report?:Extract<LanguageResponse,{type:'issues'}>;
    constructor(private services:LanguageServices,private uri:vscode.Uri,
        private runtime:Runtime|undefined,private broadcast:(m:LanguageResponse)=>void) {}

    private symbols(){return this.index??=new SymbolIndex(new VirtualDocument(this.blocks));}

    edited(blocks:Block[],revision:number,writable:boolean) {
        this.writable=writable;
        clearTimeout(this.deepTimer);
        clearTimeout(this.timer);
        this.revision=revision;
        this.blocks=blocks;
        this.index=this.report=undefined;
        this.services.diagnostics.delete(this.uri);
        this.timer=setTimeout(()=>this.publish(this.basic(),ui.basic),300);
        if(writable){
            if(revision>1) void this.services.workspace.entries().catch(()=>[]);
            this.deepTimer=setTimeout(()=>void this.check(),1000);
        }
    }

    ready(send:(m:LanguageResponse)=>void){
        if(this.report) send(this.report);
    }

    private basic() {
        const {doc,marks}=this.symbols();
        const items:Issue[]=[];
        for(const m of marks) {
            const point=doc.point(m.row,m.column);
            const message=ui[m.code as keyof typeof ui];
            if(point && typeof message==='string')
                items.push({...point,length:m.length,severity:'error',message,code:m.code,source:'MLX'});
        }
        for(const b of this.blocks) for(const c of b.controls??[]) {
            if(!c.invalid) continue;
            const text=b.content.slice(0,c.start).split(/\r\n?|\n/);
            const row=doc.row(b.id,text.length-1);
            const point=row===undefined?undefined:doc.point(row,text.at(-1)!.length);
            if(point) items.push({...point,length:Math.max(1,c.end-c.start),severity:'warning',
                message:ui.invalidControl,code:'control',source:'MLX'});
        }
        return items;
    }

    private async check(){
        const r=this.runtime;
        if(!r || !this.writable || !vscode.workspace.isTrusted ||
            ['Not Started','Disconnected','Error','Stopping'].includes(r.state.phase)){
            this.publish(this.basic(),ui.basic);
            return;
        }
        const {doc}=this.symbols();
        if(!doc.source.trim()){this.publish(this.basic(),ui.basic);return;}
        if(doc.incomplete || Buffer.byteLength(doc.source)>4*1024*1024) {
            this.publish(this.basic(),doc.incomplete?ui.partialCheck:ui.checkLimit);
            return;
        }
        // Yield to any queued control gesture or currently executing block.
        if(this.active||!r.canAnalyze){
            if(this.report?.status!==ui.waiting) this.publish(this.basic(),ui.waiting);
            this.deepTimer=setTimeout(()=>void this.check(),200);
            return;
        }
        const revision=this.revision;
        this.active=true;
        this.publish(this.basic(),ui.checking);
        try {
            const items=await r.analyze(doc.source);
            if(this.revision!==revision) return;
            if(items) this.publish(merge(doc,this.basic(),items),ui.analyzed);
            else this.publish(this.basic(),ui.basic);
        } catch(e) {
            const reason=e instanceof Error ? e.message.split('\n')[0].slice(0,160):'';
            if(this.revision===revision) this.publish(this.basic(),reason?ui.fallback+' · '+reason:ui.fallback);
        } finally {this.active=false;}
    }

    private publish(items:Issue[],status:string) {
        items.sort((a,b)=>a.ordinal-b.ordinal||a.offset-b.offset);
        const levels={error:vscode.DiagnosticSeverity.Error,warning:vscode.DiagnosticSeverity.Warning,info:vscode.DiagnosticSeverity.Information};
        this.services.diagnostics.set(this.uri,items.map(i=>{
            const row=this.symbols().doc.row(i.id,i.line)!;
            const range=new vscode.Range(row,i.column,row,i.column+i.length);
            const d=new vscode.Diagnostic(range,'MATLAB '+i.ordinal+' · L'+(i.line+1)+'  '+i.message,levels[i.severity]);
            d.source=i.source;
            d.code=i.code;
            return d;
        }));
        this.report={type:'issues',revision:this.revision,items,status};
        this.broadcast(this.report);
    }

    async receive(m:LanguageRequest,send:(m:LanguageResponse)=>void){
        const current=()=>m.revision===this.revision;
        if(!current()) return;
        if(m.type==='check') {
            clearTimeout(this.timer);clearTimeout(this.deepTimer);
            if(this.report?.status!==ui.checking) await this.check();
            return;
        }
        const {id,line,column,request,revision}=m;
        const index=this.symbols();
        const row=index.doc.row(id,line);
        if(row===undefined || !index.doc.point(row,column)) return;
        if(m.type==='complete'){
            const variables=this.runtime?.state.variables.map(v=>v.name)??[];
            // A large cold workspace scan must not stall local suggestions.
            const entries=await Promise.race([
                this.services.workspace.entries().catch(()=>[]),
                new Promise<[]>(resolve=>setTimeout(()=>resolve([]),40))
            ]);
            if(current()) send({type:'suggest',revision,request,...index.complete(row,column,variables,
                entries.map(f=>f.name),ui)});
        } else {
            const name=index.word(row,column)?.name;
            if(!name) return;
            const symbol=index.visible(row,column).find(s=>s.name===name);
            if(symbol){
                const p=index.doc.point(symbol.row,symbol.column);
                if(p) send({type:'jump',revision,target:{id:p.id,offset:p.offset,length:name.length}});
            } else await this.services.workspace.jump(name,current).catch(()=>vscode.window.showInformationMessage(ui.noDefinition));
        }
    }
    dispose(){
        clearTimeout(this.timer);
        clearTimeout(this.deepTimer);
        this.revision=-1;
        this.services.diagnostics.delete(this.uri);
    }
}
