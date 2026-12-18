import {it,expect} from 'vitest';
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
