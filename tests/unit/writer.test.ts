import '../environment.mjs';
import { expect,it } from 'vitest';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, zipSync } from 'fflate';
import { blankPackage } from '../../src/mlx/package/Blank';
import { Writer } from '../../src/mlx/codec/Writer';
import { TypeScriptMlxCodec } from '../../src/mlx/codec/TypeScriptMlxCodec';
import { applyEdit } from '../../shared/model/Editing';
import type { Control } from '../../shared/model/Document';

const read = (bytes:Uint8Array) => new TypeScriptMlxCodec().readPackage(bytes);
const controls:Control[] = [
    {type:'slider',data:{text:'幅值',value:3,minimum:0,maximum:10,step:1},start:0,end:0},
    {type:'comboBox',data:{text:'频率',value:'2',items:[{label:'1',value:'1'},{label:'2',value:'2'}],itemLabels:['低','高']},start:0,end:0},
    {type:'checkBox',data:{text:'显示图例',value:true},start:0,end:0},
    {type:'editField',data:{text:'相位',value:'0.25'},start:0,end:0}
];
it('四类控件与 Markdown 经原生 XML 回读',async()=>{
    const bytes = blankPackage(), doc = await read(bytes);
    const w = await Writer.open(bytes,doc);
    expect(await w.encode(doc.blocks)).toBe(bytes);
    let blocks = applyEdit(doc.blocks,{op:'insert',kind:'text',id:-1},1);
    blocks = applyEdit(blocks,{op:'change',id:1,text:'# 正弦信号分析\n\n调整**幅值**与频率，观察 $y(t)=A\\sin(2\\pi ft+\\phi)$ 的变化。\n\n$$\\int_0^T y^2(t)\\,dt = \\frac{A^2 T}{2}$$'},2);
    controls.forEach((control,i)=>{
        blocks = applyEdit(blocks,{op:'attach',id:0,name:['A','f','showLegend','phi'][i],control},2);
    });
    blocks = applyEdit(blocks,{op:'change',id:0,text:blocks[1].content+'\n\nt = 0:0.01:1;\ny = A * sin(2*pi*f*t + phi);\nplot(t, y);'},2);
    const out = await w.encode(blocks);
    const d = await read(out);
    expect(d.blocks.at(-1)?.controls).toHaveLength(4);
    expect(d.blocks[0].markdown).toBe('# 正弦信号分析');
    if (process.env.MLX_WRITE_TEST) {
        mkdirSync('test-results',{recursive:true});
        writeFileSync('test-results/Signal.mlx',out);
        writeFileSync('test-results/Empty.mlx',bytes);
    }
});
it('保留未知部件、处理 CDATA 终止符，拒绝非法 XML',async()=>{
    const parts = unzipSync(blankPackage());
    parts['future/blob.bin'] = Buffer.from([0,255,254]);
    const bytes = zipSync(parts), d = await read(bytes);
    const w = await Writer.open(bytes,d);
    const out = await w.encode(applyEdit(d.blocks,{op:'change',id:0,text:'% ]]>\n你好'},1));
    expect(unzipSync(out)['future/blob.bin']).toEqual(new Uint8Array([0,255,254]));
    await expect(w.encode(applyEdit(d.blocks,{op:'change',id:0,text:'\0'},1))).rejects.toThrow();
});
for (const [sample,type,value] of [['SolarPanelEstimator','slider','22'],['RealTimeDashboard','checkBox','true']]) {
    const file = join(process.env.MATLAB_ROOT ?? '','toolbox/matlab/demos',sample+'.mlx');
    it.skipIf(!existsSync(file))('带结果的原件仅允许另存 · '+sample, async()=>{
        const bytes = readFileSync(file), d = await read(bytes), w = await Writer.open(bytes,d);
        const b = d.blocks.find(b=>b.controls?.some(c=>c.type===type))!;
        const index = b.controls!.findIndex(c=>c.type===type);
        const blocks = applyEdit(d.blocks,{op:'control',id:b.id,index,value},d.blocks.length);
        await expect(w.encode(blocks)).rejects.toThrow('另存');
        const out = await w.encode(blocks,true);
        const copy = await read(out);
        expect(copy.outputs).toHaveLength(0);
        expect(String(copy.blocks[b.id].controls![index].data.value)).toBe(value);
        expect(copy.blocks.flatMap(x=>x.controls ?? []).some(c=>c.type==='button')).toBe(true);
        expect(readFileSync(file).equals(bytes)).toBe(true);
    });
}
