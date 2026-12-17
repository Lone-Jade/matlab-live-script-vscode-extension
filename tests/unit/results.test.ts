import '../environment.mjs';
import { expect,it } from 'vitest';
import { existsSync,mkdirSync,writeFileSync,readFileSync } from 'node:fs';
import { join,resolve } from 'node:path';
import { unzipSync,zipSync } from 'fflate';
import { blankPackage } from '../../src/mlx/package/Blank';
import { TypeScriptMlxCodec } from '../../src/mlx/codec/TypeScriptMlxCodec';
import { Writer } from '../../src/mlx/codec/Writer';
import { applyEdit } from '../../shared/model/Editing';
import { prepareResults } from '../../src/execution/ResultSnapshot';
import { plan,Runtime } from '../../src/execution/Runtime';
import { detect } from '../../src/bridge/Environment';
import { PythonBridge } from '../../src/bridge/PythonBridge';
import { child,parseXml,value } from '../../src/mlx/parser/Xml';

const codec=new TypeScriptMlxCodec();
const read=(bytes:Uint8Array)=>codec.readPackage(bytes);
async function fixture() {
    const bytes=blankPackage(),doc=await read(bytes);
    const writer=await Writer.open(bytes,doc);
    let blocks=applyEdit(doc.blocks,{op:'insert',id:-1,kind:'text'},1);
    blocks=applyEdit(blocks,{op:'change',id:1,text:'# 信号实验 · Signal lab\n\n静态快照 $y=\\sin(t)$'},2);
    blocks=applyEdit(blocks,{op:'change',id:0,text:"disp('Signal <A> & 中文')\ndisp(magic(3))"},2);
    for(const [index,text] of [
        "disp('Signal <A> & 中文')\ndisp(magic(3))",
        '',"t=0:0.05:6;\ndisp('Sine and cosine')\nfigure; plot(t,sin(t)); grid on\nfigure; plot(t,cos(t)); grid on",
        "warning('Check amplitude')\nerror('Test failure')",
        "disp('Not run')"
    ].entries()) {
        const id=index+2;
        blocks=applyEdit(blocks,{op:'insert',id:id===2?0:id-1,kind:id===3?'break':'code'},id);
        if(text) blocks=applyEdit(blocks,{op:'change',id,text},id+1);
    }
    return {doc,writer,blocks};
}
const ok={status:'success',elapsed:1,stdout:'test',stderr:''} as const;
it('checks PNG CRC and native references independently of the reader',async()=>{
    const {doc,writer,blocks}=await fixture();
    const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64');
    const corrupt=Buffer.from(png);
    corrupt[43]^=1;
    const figures=['bad','good'].map(id=>({id,label:id,key:id}));
    const {items,summary}=prepareResults(doc,blocks,{
        2:{...ok,stdout:'',figures},4:{...ok,figures:figures.slice(1)}
    },id=>id==='bad'?corrupt:png);
    expect(summary).toContain('Figure 1');
    expect(items.get(2)).toHaveLength(1);
    const parts=unzipSync(await writer.encodeWithResults(blocks,items));
    const root=parseXml(Buffer.from(parts['matlab/output.xml']).toString());
    const outputs=child(root,'outputArray')!.children;
    expect(outputs.map(el=>value(child(el,'lineNumbers'),'element'))).toEqual(['4','8','8']);
    const ids=new Set<string>();
    for(const [index,region] of [[0,'0'],[2,'1']] as const) {
        const data=child(outputs[index],'outputData');
        expect(value(child(data,'regionNumbers'),'element')).toBe(region);
        expect(value(data,'originalRegionNumber')).toBe(region);
        ids.add(value(data,'figureId'));
    }
    expect(ids.size).toBe(2);
    const original=unzipSync(writer.original);
    for(const key of Object.keys(parts)) {
        if(!['matlab/document.xml','matlab/output.xml'].includes(key)) expect(parts[key]).toEqual(original[key]);
    }
});
it('excludes malformed text and avoids duplicating a failure echoed to stderr',async()=>{
    const {doc,blocks}=await fixture();
    const {items}=prepareResults(doc,blocks,{
        0:{...ok,stdout:'a\0b'},2:{...ok,stdout:'',stderr:'failed\n',status:'failed',error:'failed'}
    },()=>undefined);
    expect(items.has(0)).toBe(false);
    expect(items.get(2)).toEqual([{text:'[Error] failed'}]);
});
it('maps repeated code after Markdown expansion and excludes stale, cancelled, corrupt and unexecuted items',async()=>{
    const {doc,writer,blocks}=await fixture();
    const {items,summary}=prepareResults(doc,blocks,{
        0:{...ok,stdout:'a<&>🙂\nWarning: check\n',truncated:true,figures:[{id:'bad',key:'',label:''}]},
        2:{...ok,status:'failed',stderr:'diagnostic',error:'sample'},
        4:{...ok,stale:true},5:{...ok,status:'cancelled'}
    },()=>Buffer.from('bad'));
    expect(items.size).toBe(2);
    expect(summary).toMatch(/Stale.*\n.*Cancelled.*\n.*Not run/);
    const saved=await writer.encodeWithResults(blocks,items);
    const copy=await read(saved);
    expect(copy.regions.map(r=>[r.start,r.end])).toEqual([[2,3],[4,5]]);
    expect(copy.blocks.map(b=>b.outputIds).filter(ids=>ids.length)).toEqual([[0],[1]]);
    expect(copy.outputs[0]).toMatchObject({text:expect.stringMatching(/a<&>🙂.*\n\[Warning\].*\n\[Output truncated\]/)});
    expect(copy.outputs[1]).toMatchObject({text:expect.stringContaining('[Error] sample')});
    const reopened=await Writer.open(saved,copy);
    const next=prepareResults(copy,copy.blocks,{2:ok},()=>undefined);
    expect(next.summary).toContain('Historical outputs · 2');
    expect((await read(await reopened.encodeWithResults(copy.blocks,next.items))).outputs).toEqual([{kind:'text',text:'test'}]);
    expect((await read(await reopened.encode(copy.blocks,true))).outputs).toEqual([]);
    expect(await writer.encode(doc.blocks)).toBe(writer.original);
});
it('blocks empty results, unknown layouts, and releases outside R2025a',async()=>{
    const {doc,writer,blocks}=await fixture();
    await expect(writer.encodeWithResults(blocks,new Map())).rejects.toThrow();
    const {items}=prepareResults(doc,blocks,{0:ok},()=>undefined);
    for(const path of ['metadata/mwcoreProperties.xml','matlab/output.xml']){
        const parts=unzipSync(writer.original);
        parts[path]=Buffer.from(Buffer.from(parts[path]).toString().replace('R2025a','R2019a').replace('>code<','>hidden<'));
        const bytes=zipSync(parts);
        const w=await Writer.open(bytes,await read(bytes));
        await expect(w.encodeWithResults(blocks,items)).rejects.toThrow();
    }
});
it('keeps completed output across prose edits but never revives invalidated results',async()=>{
    const {blocks}=await fixture();
    const runtime=new Runtime('',()=>{throw Error();},()=>{});
    runtime.edited(1,true,blocks);
    runtime.state.results={0:ok};
    const edited=applyEdit(blocks,{op:'change',id:1,text:'## New heading'},7);
    runtime.edited(2,false,edited);
    expect(runtime.state.results[0].stale).toBeFalsy();
    runtime.edited(3,false,edited.filter(b=>b.kind!=='break'));
    runtime.edited(4,false,blocks);
    expect(runtime.state.results[0].stale).toBe(true);
});
const folder=process.env.MLX_RESULTS_DIR;
it.skipIf(!folder)('creates R2025a result copies using a dedicated Engine',async()=>{
    const {doc,blocks,writer}=await fixture();
    const root=resolve(folder!);
    mkdirSync(root,{recursive:true});
    const env=detect({pythonPath:process.env.MLX_PYTHON,matlabRoot:process.env.MATLAB_ROOT});
    const runtime=new Runtime(root,exit=>({bridge:new PythonBridge(resolve('python/bridge'),env,exit),root:env.matlabRoot}),()=>{});
    runtime.edited(1,true,blocks);
    try {
        await runtime.start(plan(blocks,'all',-1));
        expect(runtime.state.phase,runtime.state.message).toBe('Ready');
        const {items,summary}=prepareResults(doc,blocks,runtime.state.results,id=>runtime.image(id));
        console.log(summary,items.get(5));
        expect(items.get(4)).toHaveLength(3);
        expect(items.get(5)).toHaveLength(1);
        writeFileSync(join(root,'SignalResults.mlx'),await writer.encodeWithResults(blocks,items),{flag:'wx'});
        const controls=applyEdit(blocks,{op:'attach',id:0,name:'gain',control:{type:'slider',start:0,end:0,
            data:{text:'Gain',value:2,minimum:1,maximum:4,step:1}}},7);
        runtime.edited(2,false,controls);
        await runtime.start(plan(controls,'cell',0));
        const partial=prepareResults(doc,controls,runtime.state.results,id=>runtime.image(id));
        writeFileSync(join(root,'PartialResults.mlx'),await writer.encodeWithResults(controls,partial.items),{flag:'wx'});
    } finally {await runtime.close();}
},240000);
const native=process.env.MLX_RESULTS_NATIVE;
it.skipIf(!native)('preserves text and PNG through three Live Editor round trips',async()=>{
    const names=['SignalResults','PartialResults'];
    if(existsSync(join(native!,'DampedResponse-results.mlx'))) names.push('DampedResponse-results');
    for(const name of names){
        const load=(suffix:string)=>read(readFileSync(join(native!,name+suffix+'.mlx')));
        const source=await load('');
        if(name==='DampedResponse-results') expect(source.outputs.map(o=>o.kind)).toEqual(['figure']);
        for(const n of [1,2,3]){
            const copy=await load('Round'+n);
            expect(copy.outputs).toEqual(source.outputs);
            expect(copy.images).toEqual(source.images);
            expect(copy.regions).toEqual(source.regions);
            expect(copy.unassigned).toEqual([]);
            const code=(d:typeof copy)=>d.blocks.filter(b=>b.kind==='code').map(b=>b.content).join('\n');
            expect(code(copy)).toEqual(code(source));
            const controls=(d:typeof copy)=>d.blocks.flatMap(b=>b.controls??[]).map(c=>[c.type,c.data.value]);
            expect(controls(copy)).toEqual(controls(source));
        }
    }
});
