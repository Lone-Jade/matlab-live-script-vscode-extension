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
