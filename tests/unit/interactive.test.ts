import { it,expect } from 'vitest';
import { mkdirSync,readFileSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { blankPackage } from '../../src/mlx/package/Blank';
import { TypeScriptMlxCodec } from '../../src/mlx/codec/TypeScriptMlxCodec';
import { Writer } from '../../src/mlx/codec/Writer';
import { applyEdit } from '../../shared/model/Editing';
import { nativePolicy } from '../../shared/model/ControlPolicy';
import type { Control } from '../../shared/model/Document';

const read=(bytes:Uint8Array)=>new TypeScriptMlxCodec().readPackage(bytes);
const name='InteractiveDampedResponse';
const folder=process.env.MLX_INTERACTIVE_DIR;
const controls:Control[]=[
    {type:'slider',start:0,end:0,data:{text:'振幅 A',value:3,minimum:1,maximum:10,step:1}},
    {type:'comboBox',start:0,end:0,data:{text:'频率 Hz',value:'1',
        items:['1','2','3'].map(value=>({label:value,value})),itemLabels:['1','2','3']}},
    {type:'slider',start:0,end:0,data:{text:'阻尼',value:0.4,minimum:0,maximum:1,step:0.1}},
    {type:'editField',start:0,end:0,data:{text:'相位',value:'0'}},
    {type:'checkBox',start:0,end:0,data:{text:'图例',value:true}},
    {type:'button',start:0,end:0,data:{text:'更新图形',value:' '}}
];
const names=['A','f','beta','phi','showLegend',''];
async function make(scope:'section'|'none') {
    const bytes=blankPackage(), doc=await read(bytes);
    const w=await Writer.open(bytes,doc);
    let blocks=applyEdit(doc.blocks,{op:'insert',id:-1,kind:'text'},1);
    blocks=applyEdit(blocks,{op:'change',id:1,text:'# 阻尼振荡 · Damped response\n\n$y(t)=A e^{-\\beta t}\\cos(2\\pi f t+\\phi)$'},2);
    controls.forEach((control,i)=>{
        blocks=applyEdit(blocks,{op:'attach',id:0,name:names[i],control,scope},2);
    });
    blocks=applyEdit(blocks,{op:'insert',id:0,kind:'code'},2);
    blocks=applyEdit(blocks,{op:'change',id:2,text:`t = (0:0.01:4)';
y = A*exp(-beta*t).*cos(2*pi*f*t+phi);
plot(t,y,'LineWidth',1.8); grid on
xlabel('Time (s)'); ylabel('Amplitude'); ylim([-10 10])
if showLegend, legend('y(t)'); else, legend off; end
fprintf('A = %g, f = %g, beta = %g, phi = %g\\n',A,f,beta,phi);`},3);
    return w.encode(blocks);
}
it('round trips all five controls, updates button metadata and detaches its anchor',async()=>{
    for (const scope of ['section','none'] as const) {
        const bytes=await make(scope), doc=await read(bytes),w=await Writer.open(bytes,doc);
        const code=doc.blocks.find(b=>b.controls)!;
        expect(code.controls!.map(c=>nativePolicy(c).scope)).toEqual(controls.map(()=>scope));
        const button=code.controls![5];
        expect(code.content.slice(button.start,button.end)).toBe(' ');
        const blocks=applyEdit(doc.blocks,{op:'configure',id:code.id,index:5,label:'Update',scope:'none'},9);
        const saved=await read(await w.encode(blocks));
        expect(saved.blocks.find(b=>b.controls)?.controls?.[5].data).toMatchObject({text:'Update',executionModel:'Nothing'});
        const detached=applyEdit(blocks,{op:'detach',id:code.id,index:5},9);
        expect(detached.find(b=>b.id===code.id)?.content).toEqual(code.content.slice(0,-1));
        expect((await read(await w.encode(detached))).blocks.find(b=>b.controls)?.controls).toHaveLength(5);
        if (folder) {
            mkdirSync(folder,{recursive:true});
            writeFileSync(join(folder,(scope==='section'?name:'NoRun')+'.mlx'),bytes);
        }
    }
});
it.skipIf(!process.env.MLX_CONTROL_NATIVE)('three R2025a desktop round trips preserve native controls',async()=>{
    for (const base of [name,'NoRun']) for(let round=1;round<=3;round++){
        const bytes=readFileSync(join(process.env.MLX_CONTROL_NATIVE!,base+'Round'+round+'.mlx'));
        const doc=await read(bytes);
        const code=doc.blocks.find(b=>b.controls)!;
        expect(code.controls?.map(c=>c.type)).toEqual(controls.map(c=>c.type));
        expect(code.controls?.map(c=>c.data.executionModel)).toEqual(controls.map(()=>base===name?'Section':'Nothing'));
        const writer=await Writer.open(bytes,doc);
        expect(writer.copyOnly).toBeUndefined();
        await writer.encode(applyEdit(doc.blocks,{op:'control',id:code.id,index:0,value:'4'},12));
    }
});
