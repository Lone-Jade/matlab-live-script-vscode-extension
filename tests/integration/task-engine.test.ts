import {expect,it} from 'vitest';
import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {PythonBridge} from '../../src/bridge/PythonBridge';
import {detect} from '../../src/bridge/Environment';
import {Runtime,plan} from '../../src/execution/Runtime';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {applyEdit} from '../../shared/model/Editing';

it.skipIf(!process.env.MLX_TASK_DIR||!process.env.MLX_ENGINE_CHECK)('executes only the generated task statements in the matching isolated session',async()=>{
    for(const release of ['R2024B','R2025A']){
        const pythonPath=process.env['MLX_PYTHON_'+release],matlabRoot=process.env['MLX_ROOT_'+release];
        if(!pythonPath||!matlabRoot)throw Error('Set both MATLAB and Python paths.');
        const env=detect({pythonPath,matlabRoot});
        const root=resolve(process.env.MLX_TASK_DIR!);
        const runtime=new Runtime(root,exit=>({root:env.matlabRoot,bridge:new PythonBridge(resolve('python/bridge'),env,exit)}),()=>{});
        const name=release==='R2024B'?'2024b':'2025a';
        try{
            const file=resolve(root,'task'+name+'_round3.mlx');
            const {blocks}=await new TypeScriptMlxCodec().readPackage(readFileSync(file));
            const tasks=blocks.filter(b=>b.task);
            expect(tasks).toHaveLength(8);
            const execute=async(source:string)=>{
                await runtime.start([{id:100,ordinal:1,source}]);
                const result=runtime.state.results[100];
                expect(result?.status,result?.error??runtime.state.message).toBe('success');
            };
            await execute("x=(1:8)'; T=table(x,2*x,'VariableNames',{'A','B'});");
            expect(runtime.state.release).toBe('R'+name);
            for(const block of tasks){
                const t=block.task!;
                for(const method of t.kind==='CleanMissingData'?['none','fill','remove']:t.kind==='RemoveTrends'?['find','remove']:[t.method]){
                    const current=applyEdit(blocks,{id:block.id,op:'task',change:{...t,method}},100);
                    const edited=current.find(b=>b.id===block.id)!.task!;
                    const out=edited.outputs[0],table=!!t.column;
                    const x=table?'T.B':'x';
                    if(t.kind==='CleanMissingData')await execute('x(3)=NaN; T.B(3)=NaN;');
                    await runtime.start(plan(current,'cell',block.id));
                    const result=runtime.state.results[block.id];
                    expect(result?.status,result?.error).toBe('success');
                    const y=table&&method!=='none'?out+'.B':out;
                    const expected=t.kind==='SmoothData'?'movmedian('+x+',5)':
                        t.kind==='NormalizeData'?'rescale('+x+')':
                        t.kind==='RemoveTrends'?(method==='find'?x+'-':'')+'detrend('+x+',2)':
                        method==='none'?'isnan('+x+')':method==='fill'?'fillmissing('+x+',"linear")':'rmmissing('+x+')';
                    await execute('assert(isequaln('+y+','+expected+'));');
                    if(edited.outputs.length===2)await execute('assert(isequal('+edited.outputs[1]+',isnan('+x+')));');
                }
            }
        }finally{await runtime.close();}
    }
},300000);
