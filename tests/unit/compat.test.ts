import {it,expect} from 'vitest';
import {unzipSync,zipSync} from 'fflate';
import {join} from 'node:path';
import {mkdirSync,writeFileSync} from 'node:fs';
import {blankPackage} from '../../src/mlx/package/Blank';
import {Writer} from '../../src/mlx/codec/Writer';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {applyEdit} from '../../shared/model/Editing';
const reader=new TypeScriptMlxCodec();
const read=(bytes:Uint8Array)=>reader.readPackage(bytes);
export function sample(release:string,name:string,bytes:Uint8Array){
    const dir=process.env.MLX_GENERATE_ROUNDS;
    if(!dir)return;
    mkdirSync(join(dir,release),{recursive:true});
    writeFileSync(join(dir,release,'case'+name+'.mlx'),bytes,{flag:'wx'});
}
const releases=['R2024b','R2025a'] as const;
for(const release of releases)it(release+' saves clean verified layouts only',async()=>{
    const raw=blankPackage(release),d=await read(raw),w=await Writer.open(raw,d);
    expect(w.copyOnly).toBeUndefined();
    const code=applyEdit(d.blocks,{op:'change',id:0,text:'x = 2;\ndisp(x)'},1);
    const blocks=applyEdit(code,{op:'insert',kind:'text',id:-1},1);
    blocks[0].markdown='# 中文 Signal\n\n模型 $x^2$';
    const bytes=await w.encode(blocks);
    expect((await read(bytes)).blocks[1].markdown).toBe('模型 $x^2$');
    sample(release,'Clean',bytes);
    const parts=unzipSync(raw);
    delete parts['metadata/mwcorePropertiesReleaseInfo.xml'];
    const bad=zipSync(parts);
    expect((await Writer.open(bad,await read(bad))).copyOnly).toBeTruthy();
});
for(const release of releases)it(release+' remaps history and converts verified layouts',async()=>{
    const raw=blankPackage(release),d=await read(raw),w=await Writer.open(raw,d);
    let blocks=applyEdit(d.blocks,{op:'change',id:0,text:'x = 2;'},1);
    blocks=applyEdit(blocks,{op:'attach',id:0,name:'gain',control:{type:'slider',start:0,end:0,
        data:{value:2,minimum:0,maximum:5,step:1,text:'Gain'}}},1);
    for(const id of [1,2]){
        blocks=applyEdit(blocks,{op:'insert',kind:'code',id:id-1},id);
        blocks=applyEdit(blocks,{op:'change',id,text:'disp(x)'},id+1);
    }
    const uri='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const saved=await w.encodeWithResults(blocks,new Map([[1,[{text:'A\n'}]],[2,[{text:'B\n'},{uri,width:1,height:1}]]]));
    const original=await read(saved);
    const edit=await Writer.open(saved,original);
    const changed=applyEdit(original.blocks,{op:'insert',kind:'text',id:1},3);
    changed[2].markdown='# Signal\n\n$x=2$';
    const bytes=await edit.encode(changed);
    sample(release,'History',bytes);
    expect((await read(bytes)).blocks[4].outputIds).toEqual([1,2]);
    const target=releases.find(v=>v!==release)!;
    const converted=await edit.convert(changed,target);
    sample(target,'Converted',converted);
    expect((await read(converted)).images.get(2)).toBe(uri);
    expect((await read(converted)).release).toBe(target);
    const remove=applyEdit(changed,{op:'change',id:1,text:'disp(1)'},4);
    sample(release,'Pruned',await edit.encode(remove));
});
