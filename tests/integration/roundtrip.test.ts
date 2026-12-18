import {expect,it} from 'vitest';
import {join} from 'node:path';
import {readFileSync,readdirSync} from 'node:fs';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';

const folder=process.env.MLX_NATIVE_DIR;
for(const release of ['R2024b','R2025a']){
    it.skipIf(!folder)('three native saves preserve '+release+' content and ownership',async()=>{
        const dir=join(folder!,release);
        const inputs=readdirSync(dir).filter(n=>/^(case\w*|seed)\.mlx$/.test(n)&&!n.includes('_round'));
        expect(inputs.length).toBeGreaterThan(0);
        for(const input of inputs){
            let before;
            for(let i=0;i<=3;i++){
                const file=i?input.replace('.mlx','_round'+i+'.mlx'):input;
                const d=await new TypeScriptMlxCodec().readPackage(readFileSync(join(dir,file)));
                expect(d.release).toBe(release);
                expect(d.unassigned).toEqual([]);
                expect(d.diagnostics).toEqual([]);
                const actual={blocks:d.blocks.map(b=>[b.kind,b.markdown??b.content,b.controls,b.outputIds]),
                    outputs:d.outputs,images:[...d.images],regions:d.regions};
                if(before)expect(actual,file).toEqual(before);
                before=actual;
            }
        }
    });
}
