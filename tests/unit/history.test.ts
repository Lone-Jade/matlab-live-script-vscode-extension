import {it,expect} from 'vitest';
import {affected} from '../../src/language/Dependencies';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {Writer} from '../../src/mlx/codec/Writer';
import {blankPackage} from '../../src/mlx/package/Blank';
import {applyEdit} from '../../shared/model/Editing';
const read=(raw:Uint8Array)=>new TypeScriptMlxCodec().readPackage(raw);
export async function fixture(){
    const bytes=blankPackage(),d=await read(bytes);
    const w=await Writer.open(bytes,d);
    let blocks=applyEdit(d.blocks,{op:'change',id:0,text:'x = 2;'},1);
    for(const [i,text] of ['y = x+1;','disp(x)','disp(x)'].entries()){
        blocks=applyEdit(blocks,{op:'insert',kind:'code',id:i},i+1);
        blocks=applyEdit(blocks,{op:'change',id:i+1,text},i+2);
    }
    const saved=await w.encodeWithResults(blocks,new Map(blocks.map(b=>[b.id,[{text:'result '+b.id}]])));
    return Writer.open(saved,await read(saved));
}
it('retains separate histories for identical code after paragraph expansion',async()=>{
    const w=await fixture();
    expect(w.copyOnly).toBeUndefined();
    const blocks=applyEdit(w.doc.blocks,{op:'insert',kind:'text',id:2},4);
    blocks[3].markdown='First\n\nSecond';
    const saved=await read(await w.encode(blocks));
    expect(saved.regions.map(r=>r.start)).toEqual([0,1,2,5]);
    expect(saved.blocks[5].outputIds).toEqual([3]);
    expect(saved.outputs).toEqual(w.doc.outputs);
});
it('keeps unrelated outputs and renumbers surviving regions',async()=>{
    const w=await fixture();
    const blocks=applyEdit(w.doc.blocks,{op:'change',id:1,text:'y = x+2;'},4);
    expect(w.assessSave(blocks).drop).toEqual(new Set([1]));
    expect((await read(await w.encode(blocks))).outputs.map(o=>o.kind==='text'&&o.text)).toEqual(['result 0','result 2','result 3']);
    const risky=applyEdit(blocks,{op:'change',id:1,text:"eval('x=1')"},4);
    await expect(w.encode(risky)).rejects.toThrow();
});
it('follows local functions back to callers and propagates through assignments',async()=>{
    const w=await fixture();
    const blocks=w.doc.blocks.map((b,i)=>({...b,content:['v = calc(x);','u = v*2;','disp(x)','function z=calc(p)\nz=p;\nend'][i]}));
    const next=applyEdit(blocks,{op:'change',id:3,text:'function z=calc(p)\nz=p+1;\nend'},4);
    expect(affected(blocks,next)).toEqual(new Set([0,1,3]));
    expect(affected(blocks,next.reverse())).toBeUndefined();
});
it('separates independent plots with their own new figures',async()=>{
    const w=await fixture();
    const blocks=w.doc.blocks.map((b,i)=>({...b,content:['x = 2;','a = 5;','figure; plot(x*a);','figure; plot(x);'][i]}));
    expect(affected(blocks,applyEdit(blocks,{op:'change',id:1,text:'a = 8;'},4))).toEqual(new Set([1,2]));
});
