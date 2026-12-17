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
    private report?:Extract<LanguageResponse,{type:'issues'}>;
    constructor(private services:LanguageServices,private uri:vscode.Uri,
        private runtime:Runtime|undefined,private broadcast:(m:LanguageResponse)=>void) {}

    private symbols(){return this.index??=new SymbolIndex(new VirtualDocument(this.blocks));}

    edited(blocks:Block[],revision:number) {
        clearTimeout(this.timer);
        this.revision=revision;
        this.blocks=blocks;
        this.index=this.report=undefined;
        this.services.diagnostics.delete(this.uri);
        this.timer=setTimeout(()=>this.check(),300);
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

    private check(){
        this.publish(this.basic(),ui.basic);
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
        if(m.type==='check') {clearTimeout(this.timer);this.check();return;}
        const {id,line,column,request,revision}=m;
        const index=this.symbols();
        const row=index.doc.row(id,line);
        if(row===undefined || !index.doc.point(row,column)) return;
        if(m.type==='complete'){
            const variables=this.runtime?.state.variables.map(v=>v.name)??[];
            const entries=await this.services.workspace.entries().catch(()=>[]);
            if(current()) send({type:'suggest',revision,request,...index.complete(row,column,variables,
                entries.map(f=>f.name),ui as unknown as Record<string,string>)});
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
        this.revision=-1;
        this.services.diagnostics.delete(this.uri);
    }
}
