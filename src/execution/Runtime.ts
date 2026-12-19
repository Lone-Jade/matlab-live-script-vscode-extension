import type {AnalyzerItem} from '../language/Diagnostics';
import { ControlScheduler } from './ControlScheduler';
import type { ExecutionOrigin } from '../../shared/protocol/Runtime';
import { keyOf, type ControlPolicy } from '../../shared/model/ControlPolicy';
import { ui } from '../../shared/i18n';
import { tr } from '../l10n';
import { position, type Preview } from '../../shared/protocol/Data';
import { randomUUID } from 'node:crypto';
import {affected} from '../language/Dependencies';
import { isDeepStrictEqual } from 'node:util';
import type { Block } from '../../shared/model/Document';
import { busy, type CellResult, type RuntimeState, type Scope } from '../../shared/protocol/Runtime';
import type { Transport } from '../bridge/PythonBridge';
import {localFunctions} from './LocalFunctions';

import {selectedBlocks} from './ExecutionPlan';
import {executionSource} from './TaskAdapters';

export function plan(blocks:Block[], scope:Scope, id:number) {
    return planSelection(blocks,selectedBlocks(blocks,scope,id));
}

export function planSelection(blocks:Block[],selected:Block[]) {
    if (selected.some(b=>(b.kind==='unknown'&&!b.taskHeader) || (b.kind==='code' && b.locked)))
        throw Error(tr('The selection includes a task or an unknown object. Run individual code blocks or open the file in MATLAB.'));
    if (selected.some(b=>b.controls?.some(c=>c.invalid))) throw Error(ui.invalidControl);
    const definitions=localFunctions(blocks);
    const cells = selected.filter(b=>b.kind==='code' && b.content.trim() && !definitions.ids.has(b.id));
    if (!cells.length && selected.some(b=>definitions.ids.has(b.id)))
        throw Error(tr('Run a code block that calls these local functions.'));
    if (!cells.length) throw Error(tr('No runnable code.'));
    const ordinals = new Map(blocks.filter(b=>b.kind==='code').map((b,i)=>[b.id,i+1]));
    return cells.map(b=>({id:b.id,source:b.task?executionSource(b.task):definitions.scripts.get(b.id)??b.content,ordinal:ordinals.get(b.id)!,
        ...(definitions.source && !b.task ? {functions:definitions.source,locations:definitions.locations} : {})}));
}

import type {StartupQueue} from './StartupQueue';
export type Launch = (exit:(e:Error)=>void)=>{bridge:Transport;root:string};
export type Prepare = (signal:AbortSignal)=>Promise<Launch|undefined>;
const initial = ():RuntimeState=>({phase:'Not Started',variables:[],total:0,results:{},
    release:undefined,directory:undefined,autoRun:false,origin:undefined,current:undefined,
    pendingControl:false,message:undefined,since:undefined,openFigures:[]});
const reason = (e:unknown)=>e instanceof Error ? e.message : String(e);

// Each CustomDocument owns exactly one runtime. Its panels share the same queue.
export class Runtime {
    state = initial();
    private readonly images = new Map<string,Buffer>();
    private bridge?:Transport;
    private generation = 0;
    private revision = 0;
    private executable?:Block[];
    private stopRequested = false;
    private executionId?:string;
    private refreshing = false;
    private readonly scheduler = new ControlScheduler(
        ()=>!busy(this.state.phase) && !this.refreshing && !this.shuttingDown,
        pendingControl=>this.update({pendingControl})
    );

    setAutomatic(autoRun:boolean) {
        if (!autoRun) {
            this.scheduler.cancel();
            if (this.state.origin==='control') {
                this.stopRequested=true;
                this.pending?.abort();
            }
        }
        this.update({autoRun});
    }

    policies(policies:Record<string,ControlPolicy>) {
        this.scheduler.cancel();
        if(!isDeepStrictEqual(this.state.policies??{},policies)) {
            this.revision++;
            this.update({policies,results:this.invalidate()});
        } else this.update({policies});
    }

    schedule(resolve:()=>ReturnType<typeof plan>|undefined,debounce:boolean) {
        if (!this.state.autoRun || this.shuttingDown || this.state.phase==='Stopping'
            || (busy(this.state.phase) && this.state.origin!=='control')) return;
        const version=this.revision;
        this.scheduler.submit(()=>{
            if (version!==this.revision || !this.state.autoRun) return;
            try {
                const cells=resolve();
                if (cells?.length) void this.start(cells,'control');
            } catch(e) { this.update({message:reason(e)}); }
        },debounce);
    }
    private shuttingDown?:Promise<void>;

    private pending?:AbortController;
    constructor(readonly root:string,private launch:Launch|{queue:StartupQueue;prepare:Prepare},
        private notify:(s:RuntimeState)=>void, private documentPath?:string) {}

    private update(change:Partial<RuntimeState>) {
        this.state = {...this.state,...change};
        this.notify(this.state);
    }
    private invalidate() {
        const results = {...this.state.results};
        for (const [key,r] of Object.entries(results)) results[Number(key)] = {...r,stale:true,
            status:r.status==='running' && !this.bridge ? 'cancelled' : r.status};
        return results;
    }
    edited(revision:number,reload=false,blocks?:Block[]) {
        // Edits replace blocks immutably. Keep execution identity independent
        // of paragraph indexes, including when Markdown expands on save.
        const executable=blocks?.filter(b=>b.kind==='code'||b.kind==='break'||b.kind==='unknown'||b.locked);
        if (!reload && executable && isDeepStrictEqual(executable,this.executable)) return;
        const previous=this.executable;
        this.executable=executable;
        this.pending?.abort();
        this.scheduler.cancel();
        // Policy-only changes have no document revision of their own.
        this.revision = Math.max(revision,this.revision+1);
        if (reload) {
            this.policies({});
            this.setAutomatic(false);
        }
        if (reload) this.images.clear();
        else if (blocks && this.state.policies) {
            const keys=new Set(blocks.flatMap(b=>b.controls?.map((_,i)=>keyOf(b.id,i))??[]));
            const entries=Object.entries(this.state.policies);
            if (entries.some(([key])=>!keys.has(key)))
                this.policies(Object.fromEntries(entries.filter(([key])=>keys.has(key))));
        }
        if (!Object.keys(this.state.results).length) return;
        const results:RuntimeState['results'] = reload?{}:this.invalidate();
        if(!reload && previous && executable && !busy(this.state.phase)){
            const changed=affected(previous,executable);
            if(changed)for(const [id,result] of Object.entries(this.state.results)){
                if(!changed.has(+id))results[+id]=result;
            }
        }
        if (blocks) {
            const ids = new Set(blocks.filter(b=>b.kind==='code').map(b=>b.id));
            for (const [id,result] of Object.entries(results)) {
                if (ids.has(Number(id))) continue;
                for (const plot of result.figures??[]) this.images.delete(plot.id);
                delete results[Number(id)];
            }
        }
        this.update({results});
    }

    get idle(){
        return !!this.bridge && this.state.phase==='Ready' && !this.refreshing &&
            !this.shuttingDown && !this.state.pendingControl && !this.state.origin;
    }
    get canAnalyze(){ return this.idle; }

    // The bridge serializes calls. Never start an Engine for a diagnostic.
    async analyze(source:string) {
        if (!this.canAnalyze || !this.bridge) return;
        const bridge=this.bridge;
        const items=await bridge.call<AnalyzerItem[]>('analyzeCode',{source});
        if(this.bridge===bridge) return items;
    }

    async page(name:string,row:number,col:number) {
        const bridge = this.bridge;
        if (!bridge || this.state.phase!=='Ready' || !position(row) || !position(col) ||
            !this.state.variables.some(v=>v.name===name)) throw Error(tr('Variable unavailable.'));
        return bridge.call<Preview>('page',{name,row,col});
    }

    image(id:string) { return this.images.get(id); }

    async show(id:string) {
        const plot = Object.values(this.state.results).flatMap(r=>r.figures??[]).find(f=>f.id===id);
        if (!plot || !this.bridge || this.state.phase!=='Ready' || !this.state.openFigures?.includes(plot.key))
            return false;
        try { return await this.bridge.call<boolean>('showFigure',{key:plot.key}); }
        catch {
            this.update({openFigures:this.state.openFigures?.filter(k=>k!==plot.key)});
            return false;
        }
    }

    private async collect(bridge:Transport, result:CellResult, id:number) {
        const figures = [];
        const collected = new Map<string,Buffer>();
        let total = [...this.images.values()].reduce((n,b)=>n+b.length,0);
        const issues = new Set(result.issues);
        for (const f of result.figures??[]) {
            try {
                const bytes = await bridge.takeImage!(f.id);
                if (this.bridge!==bridge || !this.state.results[id]) continue;
                if (total+bytes.length>96*1024*1024) { issues.add('limit'); continue; }
                collected.set(f.id,bytes);
                total += bytes.length;
                figures.push(f);
            } catch { issues.add('export'); }
        }
        if (this.bridge===bridge && this.state.results[id])
            for (const [key,bytes] of collected) this.images.set(key,bytes);
        return {...result,figures,issues:[...issues]};
    }

    private fail(e:unknown) {
        this.scheduler.cancel();
        const old = this.bridge;
        this.bridge = undefined;
        this.generation++;
        this.executionId = undefined;
        this.update({...initial(),policies:this.state.policies,phase:'Error',message:reason(e),results:this.invalidate()});
        void old?.shutdown();
    }

    async start(cells:ReturnType<typeof plan>=[],origin:ExecutionOrigin='manual',replace?:Prepare,skipped:number[]=[]) {
        if (busy(this.state.phase) || this.refreshing || this.shuttingDown) return;
        this.scheduler.cancel();
        this.update({origin});
        const version = this.revision;
        const generation = this.generation;
        this.stopRequested = false;
        try {
            if (!this.bridge || replace) {
                let launch=this.launch;
                let release:(()=>void)|undefined;
                const request=this.pending=new AbortController();
                const previous=this.state.phase;
                const cancelled=()=>request.signal.aborted||generation!==this.generation;
                try {
                    if(typeof launch!=='function'){
                        this.update({phase:'Queued',message:undefined});
                        release=await launch.queue.acquire(request.signal);
                        if(!release||cancelled())return;
                        const target=await (replace??launch.prepare)(request.signal);
                        if(!target||cancelled())return;
                        launch=target;
                    }
                    this.pending=undefined;
                    if(replace && this.bridge){
                        const old=this.bridge;
                        this.bridge=undefined;
                        this.update({...initial(),phase:'Stopping',results:this.invalidate(),policies:this.state.policies});
                        this.images.clear();
                        this.shuttingDown=old.shutdown();
                        try {await this.shuttingDown;} finally {this.shuttingDown=undefined;}
                        if(cancelled())return;
                    }
                    this.update({phase:'Starting',message:undefined});
                    const {bridge,root} = launch(e=>{if (generation===this.generation) this.fail(e);});
                    this.bridge = bridge;
                    let timeout:NodeJS.Timeout|undefined;
                    try {
                        const info = await Promise.race([
                            bridge.call<{release:string;directory:string}>('connect',{root,directory:this.root}),
                            new Promise<never>((_,reject)=>{timeout=setTimeout(()=>reject(Error(ui.startTimeout)),180000);})
                        ]);
                        if (generation!==this.generation) return;
                        this.update(info);
                    } finally {clearTimeout(timeout);}
                } catch(e) {
                    if(this.pending===request && this.bridge) {
                        this.update({message:reason(e)});
                        return;
                    }
                    if(this.bridge && generation===this.generation){
                        const closing=this.bridge.shutdown();
                        this.bridge=undefined;
                        if(reason(e)!==ui.startTimeout)await closing;
                    }
                    throw e;
                } finally {
                    if(this.pending===request){
                        this.pending=undefined;
                        if(generation===this.generation)this.update({phase:previous,origin:undefined});
                    }
                    release?.();
                    this.scheduler.drain();
                }
            }
            const bridge = this.bridge;
            this.update({message:undefined});
            if(skipped.length){
                const results={...this.state.results};
                for(const id of skipped)if(results[id])results[id]={...results[id],stale:true};
                this.update({results});
            }
            for (const cell of cells) {
                if (this.stopRequested || version!==this.revision) break;
                const since = Date.now();
                this.executionId = randomUUID();
                const prior=this.state.results[cell.id];
                const running:CellResult = {status:'running',stdout:'',stderr:'',elapsed:0};
                this.update({phase:'Running',since,current:cell.ordinal,results:{...this.state.results,[cell.id]:running}});
                let raw:CellResult;
                try {
                    raw=await bridge.call<CellResult>('execute',{executionId:this.executionId,source:cell.source,
                        functions:cell.functions,documentPath:this.documentPath});
                } catch(e) {
                    for (const f of prior?.figures??[]) this.images.delete(f.id);
                    throw e;
                }
                // A repeat click may produce the same pixels. Only reuse a verified
                // snapshot of this very block, never a different block's open figure.
                if(raw.error&&cell.locations){
                    const rows=cell.source.split('\n').length;
                    raw.error=raw.error.replace(/mlxcell_[0-9a-f]{32}(?:>[\w.]+)?\s*\((?:line\s+|第\s*)(\d+)(?:\s*行)?\)/gi,
                        (original,line)=>{
                            const index=Number(line);
                            const loc=index<=rows?{id:cell.id,line:index}:cell.locations?.[index-rows-2];
                            return loc?tr('Block {0}, line {1}',String(loc.id+1),String(loc.line)):original;
                        });
                }
                const {unchangedFigures,...output}=raw;
                const reused=(prior?.figures??[]).filter(f=>!prior.stale && prior.status==='success' &&
                    raw.status==='success' && generation===this.generation && version===this.revision && unchangedFigures?.includes(f.id));
                for (const f of prior?.figures??[]) if (!reused.includes(f)) this.images.delete(f.id);
                const {openFigures,...result} = await this.collect(bridge,output,cell.id);
                if (reused.length) result.figures.push(...reused);
                if (generation!==this.generation) return;
                this.executionId = undefined;
                if (this.state.results[cell.id]) {
                    const done = {...result,release:this.state.release,elapsed:Date.now()-since,stale:version!==this.revision};
                    this.update({openFigures,results:{...this.state.results,[cell.id]:done}});
                }
                if (result.status!=='success') {
                    this.scheduler.cancel();
                    break;
                }
            }
            await this.sync(bridge);
            if (generation!==this.generation) return;
            this.update({phase:'Ready',origin:undefined,current:undefined,since:undefined,
                message:version!==this.revision && cells.length?tr('The document changed. Results are stale and remaining blocks were skipped.'):this.state.message});
            this.scheduler.drain();
        } catch(e) {
            if (generation===this.generation) this.fail(e);
        }
    }

    async stop() {
        this.scheduler.cancel();
        if(this.pending){this.pending.abort();return;}
        const bridge = this.bridge;
        if (!bridge || !busy(this.state.phase) || this.state.phase==='Stopping') return;
        this.stopRequested = true;
        const executionId = this.executionId;
        this.update({phase:'Stopping'});
        if (!executionId) return;
        try {
            const {accepted} = await bridge.call<{accepted:boolean}>('interrupt',{executionId});
            if (!accepted && executionId===this.executionId)
                this.update({message:tr('Could not interrupt this computation. Execution will stop after this block.')});
        } catch(e) {
            if (executionId===this.executionId) this.update({message:reason(e)});
        }
    }

    private async sync(bridge:Transport) {
        const directory = await bridge.call<string>('getCurrentDirectory');
        try {
            const workspace = await bridge.call<Pick<RuntimeState,'variables'|'total'>>('getWorkspace');
            if (bridge===this.bridge) this.update({directory,...workspace});
        } catch(e) {
            // A workspace inspection failure should not discard a successful computation.
            if (bridge===this.bridge) this.update({directory,variables:[],total:0,message:tr('Could not read variables · {0}',reason(e))});
        }
    }

    async refresh(directory?:string) {
        const bridge = this.bridge;
        if (!bridge || this.state.phase!=='Ready' || this.refreshing) return;
        this.refreshing = true;
        try {
            this.update({message:undefined});
            if (directory) await bridge.call('setCurrentDirectory',{directory});
            await this.sync(bridge);
        } catch(e) {
            if (bridge===this.bridge) this.update({message:reason(e)});
        } finally { this.refreshing = false; this.scheduler.drain(); }
    }

    async close() {
        this.scheduler.cancel();
        this.pending?.abort();
        this.pending=undefined;
        this.generation++;
        if (this.state.autoRun) this.setAutomatic(false);
        if (this.shuttingDown) return this.shuttingDown;
        const old = this.bridge;
        if (!old) {
            this.update({...initial(),policies:this.state.policies,phase:'Disconnected',results:this.invalidate()});
            return;
        }
        this.bridge = undefined;
        this.executionId = undefined;
        this.update({phase:'Stopping'});
        this.shuttingDown = old.shutdown();
        await this.shuttingDown;
        this.shuttingDown = undefined;
        this.update({...initial(),policies:this.state.policies,phase:'Disconnected',results:this.invalidate()});
    }
}
