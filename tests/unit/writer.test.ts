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
        await expect(w.encode(blocks)).rejects.toThrow('Save a copy');
        const out = await w.encode(blocks,true);
        const copy = await read(out);
        expect(copy.outputs).toHaveLength(0);
        expect(String(copy.blocks[b.id].controls![index].data.value)).toBe(value);
        expect(copy.blocks.flatMap(x=>x.controls ?? []).some(c=>c.type==='button')).toBe(true);
        expect(readFileSync(file).equals(bytes)).toBe(true);
    });
}

it('Live Task 只能展示，编辑其他代码时逐字保留任务 XML',async()=>{
    const parts = unzipSync(blankPackage());
    const task = '<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'+
        '<mc:Choice Requires="R2019b"><w:p><w:customXml w:element="LiveAppIntegratedInline">'+
        '<w:customXmlPr><w:attr w:name="taskID" w:val="Example"/><w:attr w:name="appState" w:val="{}"/>'+
        '</w:customXmlPr></w:customXml></w:p></mc:Choice><mc:Fallback/></mc:AlternateContent>';
    const key = 'matlab/document.xml';
    parts[key] = Buffer.from(Buffer.from(parts[key]).toString().replace('</w:body>',task+'</w:body>'));
    const bytes = zipSync(parts), doc = await read(bytes);
    const writer = await Writer.open(bytes,doc);
    expect(doc.blocks[1].content).toContain('Live Task · Example');
    expect(()=>applyEdit(doc.blocks,{op:'remove',id:1},2)).toThrow();
    const next = applyEdit(doc.blocks,{op:'change',id:0,text:'y=1;'},2);
    await expect(writer.encode(next)).rejects.toThrow('copy');
    expect(Buffer.from(unzipSync(await writer.encode(next,true))[key]).toString()).toContain(task);
});

it('分节、链接与列表可重开',async()=>{
    const bytes = blankPackage(), doc = await read(bytes);
    const w = await Writer.open(bytes,doc);
    let blocks = applyEdit(doc.blocks,{op:'insert',kind:'text',id:-1},1);
    blocks = applyEdit(blocks,{op:'change',id:1,text:'# 示例\n\n## 参数\n\n**设置** 与 *说明*，`x` [链接](https://example.org)\n\n- A\n- B\n\n1. 第一步\n2. 第二步'},2);
    blocks = applyEdit(blocks,{op:'insert',id:1,kind:'break'},2);
    blocks = applyEdit(blocks,{op:'change',id:0,text:'x = 1;'},3);
    const out = await w.encode(blocks);
    const d = await read(out);
    expect(d.blocks.map(b=>b.kind)).toContain('break');
    if (process.env.MLX_WRITE_TEST) writeFileSync('test-results/Formatted.mlx',out);
});

it.skipIf(!process.env.MLX_NATIVE_CHECK)('R2025a 桌面编辑器三轮另存后可继续编辑',async()=>{
    for (const name of ['Signal','Empty','Formatted','EditLight']) {
        const bytes = readFileSync('test-results/'+name+'Round3.mlx');
        const doc = await read(bytes);
        const writer = await Writer.open(bytes,doc);
        expect(writer.copyOnly).toBeUndefined();
        const code = doc.blocks.find(b=>b.kind==='code')!;
        if (name==='Formatted') {
            expect(doc.blocks.filter(b=>b.style==='ListParagraph')).toHaveLength(4);
            expect(doc.blocks.some(b=>b.markdown?.includes('https://example.org'))).toBe(true);
            expect(doc.blocks.some(b=>b.kind==='break')).toBe(true);
        }
        if (name==='Signal'||name==='EditLight') {
            expect(code.controls?.slice(0,4).map(c=>c.type)).toEqual(['slider','comboBox','checkBox','editField']);
            expect(doc.blocks.some(b=>b.markdown?.includes('\\frac'))).toBe(true);
        }
        if (name==='EditLight') {
            expect(code.content).toContain('saved from VS Code');
            expect(doc.blocks.some(b=>b.markdown?.includes('能量'))).toBe(true);
        }
        const changed = applyEdit(doc.blocks,{op:'change',id:code.id,text:'% 回读\n'+code.content},doc.blocks.length);
        const out = await writer.encode(changed);
        expect((await read(out)).blocks[code.id].content).toBe('% 回读\n'+code.content);
    }
});
