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
                // MATLAB merges adjacent code paragraphs. Compare the code stream,
                // exact region spans and owner groups independently of this split.
                const blocks:{kind:string;text:string;controls:unknown[];outputs:number[]}[]=[];
                for(const b of d.blocks){
                    const prev=blocks.at(-1);
                    const merge=b.kind==='code'&&prev?.kind==='code';
                    const part=merge?prev:{kind:b.kind,text:'',controls:[] as unknown[],outputs:[] as number[]};
                    if(!merge)blocks.push(part);
                    else part.text+='\n';
                    for(const c of b.controls??[]){
                        const data:Record<string,unknown>={...c.data};
                        if(c.type==='slider'){
                            for(const key of ['min','max','step','defaultValue'])
                                if(data[key+'LinkedVariable']==='')delete data[key+'LinkedVariable'];
                            if(data.defaultValue===data.value)delete data.defaultValue;
                            if(data.executionOn==='ValueChanging')delete data.executionOn;
                        }
                        part.controls.push([part.text.length+c.start,part.text.length+c.end,c.type,data]);
                    }
                    const md=b.markdown??b.content;
                    part.text+=b.kind==='text'?md.replace(/^\$([^$]+)\$$/,(_,eq)=>'$$'+eq+'$$'):md;
                    part.outputs.push(...b.outputIds);
                }
                const actual={blocks,media:d.blocks.filter(b=>b.grid||b.picture).map(b=>b.grid??b.picture),
                    outputs:d.outputs,images:[...d.images],regions:d.regions};
                if(before)expect(actual,file).toEqual(before);
                before=actual;
            }
        }
    });
}
