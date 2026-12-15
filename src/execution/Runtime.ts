import { randomUUID } from 'node:crypto';
import type { Block } from '../../shared/model/Document';
import { busy, type CellResult, type RuntimeState, type Scope } from '../../shared/protocol/Runtime';
import type { Transport } from '../bridge/PythonBridge';

export function plan(blocks:Block[], scope:Scope, id:number) {
    let selected = blocks;
    if (scope!=='all') {
        const i = blocks.findIndex(b=>b.id===id && b.kind==='code');
        if (i<0) throw Error('请先选择一个代码块');
        let from = i, to = i+1;
        if (scope==='section') {
            while (from>0 && blocks[from-1].kind!=='break') from--;
            while (to<blocks.length && blocks[to].kind!=='break') to++;
        }
        selected = blocks.slice(from,to);
    }
    if (selected.some(b=>b.kind==='unknown' || (b.kind==='code' && (b.locked || /^\s*function\b/m.test(b.content)))))
        throw Error('所选范围含任务、未知对象或局部函数。请单独运行可识别的代码块，或使用 MATLAB 打开。');
    const cells = selected.filter(b=>b.kind==='code' && b.content.trim());
    if (!cells.length) throw Error('没有可运行的代码');
    const ordinals = new Map(blocks.filter(b=>b.kind==='code').map((b,i)=>[b.id,i+1]));
    return cells.map(b=>({id:b.id,source:b.content,ordinal:ordinals.get(b.id)!}));
}

type Launch = (exit:(e:Error)=>void)=>{bridge:Transport;root:string};
const initial = ():RuntimeState=>({phase:'Not Started',variables:[],total:0,results:{}});
const reason = (e:unknown)=>e instanceof Error ? e.message : String(e);

// Each CustomDocument owns exactly one runtime. Its panels share the same queue.
export class Runtime {
    state = initial();
    private bridge?:Transport;
    private generation = 0;
    private revision = 0;
    private stopRequested = false;
    private executionId?:string;
    private refreshing = false;
    private shuttingDown?:Promise<void>;

    constructor(readonly root:string,private launch:Launch,private notify:(s:RuntimeState)=>void) {}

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
    edited(revision:number,reload=false) {
        this.revision = revision;
        if (Object.keys(this.state.results).length)
            this.update({results:reload?{}:this.invalidate()});
    }

    private fail(e:unknown) {
        const old = this.bridge;
        this.bridge = undefined;
        this.generation++;
        this.executionId = undefined;
        this.update({...initial(),phase:'Error',message:reason(e),results:this.invalidate()});
        void old?.shutdown();
    }

    async start(cells:ReturnType<typeof plan>=[]) {
        if (busy(this.state.phase) || this.refreshing || this.shuttingDown) return;
        const version = this.revision;
        const generation = this.generation;
        this.stopRequested = false;
        try {
            if (!this.bridge) {
                this.update({phase:'Starting',message:undefined});
                const {bridge,root} = this.launch(e=>{if (generation===this.generation) this.fail(e);});
                this.bridge = bridge;
                const info = await bridge.call<{release:string;directory:string}>('connect',{root,directory:this.root});
                if (generation!==this.generation) return;
                this.update(info);
            }
            const bridge = this.bridge;
            this.update({message:undefined});
            for (const cell of cells) {
                if (this.stopRequested || version!==this.revision) break;
                const since = Date.now();
                this.executionId = randomUUID();
                const running:CellResult = {status:'running',stdout:'',stderr:'',elapsed:0};
                this.update({phase:'Running',since,current:cell.ordinal,results:{...this.state.results,[cell.id]:running}});
                const result = await bridge.call<CellResult>('execute',{executionId:this.executionId,source:cell.source});
                if (generation!==this.generation) return;
                this.executionId = undefined;
                if (this.state.results[cell.id]) {
                    const done = {...result,elapsed:Date.now()-since,stale:version!==this.revision};
                    this.update({results:{...this.state.results,[cell.id]:done}});
                }
                if (result.status!=='success') break;
            }
            await this.sync(bridge);
            if (generation!==this.generation) return;
            this.update({phase:'Ready',current:undefined,since:undefined,
                message:version!==this.revision && cells.length?'文档已修改，结果过期。后续代码块已停止。':this.state.message});
        } catch(e) {
            if (generation===this.generation) this.fail(e);
        }
    }

    async stop() {
        const bridge = this.bridge;
        if (!bridge || !busy(this.state.phase) || this.stopRequested) return;
        this.stopRequested = true;
        const executionId = this.executionId;
        this.update({phase:'Stopping'});
        if (!executionId) return;
        try {
            const {accepted} = await bridge.call<{accepted:boolean}>('interrupt',{executionId});
            if (!accepted && executionId===this.executionId)
                this.update({message:'未能中断当前计算，等待完成后停止。'});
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
            if (bridge===this.bridge) this.update({directory,variables:[],total:0,message:'变量读取失败 · '+reason(e)});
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
        } finally { this.refreshing = false; }
    }

    async close() {
        if (this.shuttingDown) return this.shuttingDown;
        const old = this.bridge;
        if (!old) return;
        this.generation++;
        this.bridge = undefined;
        this.executionId = undefined;
        this.update({phase:'Stopping'});
        this.shuttingDown = old.shutdown();
        await this.shuttingDown;
        this.shuttingDown = undefined;
        this.update({...initial(),phase:'Disconnected',results:this.invalidate()});
    }
}
