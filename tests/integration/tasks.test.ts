import {it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {Writer} from '../../src/mlx/codec/Writer';

for(const release of ['2024b','2025a'])it.skipIf(!process.env.MLX_TASK_DIR)(
    release+' keeps all eight bindings and statements across three desktop saves',async()=>{
    const read=(base:string)=>readFileSync(join(process.env.MLX_TASK_DIR!,base+'.mlx'));
    const parse=async(base:string)=>{
        const bytes=read(base);
        const doc=await new TypeScriptMlxCodec().readPackage(bytes);
        expect(doc.release).toBe('R'+release);
        expect(doc.diagnostics).toEqual([]);
        const tasks=doc.blocks.filter(b=>b.task);
        expect(tasks.length).toBe(8);
        expect((await Writer.open(bytes,doc)).copyOnly).toBeFalsy();
        return tasks.map(b=>[b.task,b.content]);
    };
    const expected=await parse('edited013'+release);
    for(let i=1;i<=3;i++)expect(await parse('task'+release+'_round'+i)).toEqual(expected);
});
