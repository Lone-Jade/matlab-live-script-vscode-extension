import {it,expect} from 'vitest';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {blankPackage} from '../../src/mlx/package/Blank';
import {TypeScriptMlxCodec} from '../../src/mlx/codec/TypeScriptMlxCodec';
import {Writer} from '../../src/mlx/codec/Writer';
import {applyEdit} from '../../shared/model/Editing';
import {VirtualDocument} from '../../src/language/VirtualDocument';
import {SymbolIndex} from '../../src/language/SymbolIndex';

it('generates a runnable cross-cell example with a workspace function',async()=>{
    const bytes=blankPackage(),codec=new TypeScriptMlxCodec(),doc=await codec.readPackage(bytes);
    const writer=await Writer.open(bytes,doc);
    let blocks=applyEdit(doc.blocks,{op:'insert',id:-1,kind:'text'},1);
    blocks=applyEdit(blocks,{op:'change',id:1,text:'# 信号分析 · Smart Editing\n\n在第二块输入 signal 试用补全，按 F12 查看定义。'},2);
    blocks=applyEdit(blocks,{op:'change',id:0,text:"signalTime = linspace(0, 4, 401);\nsignalAmplitude = 3;\nsignalFrequency = 2;"},2);
    blocks=applyEdit(blocks,{op:'insert',kind:'code',id:0},2);
    blocks=applyEdit(blocks,{op:'change',id:2,text:"signalWave = dampedWave(signalTime, signalFrequency);\nplot(signalTime, signalAmplitude * signalWave);\ngrid on"},3);
    const file=await writer.encode(blocks),result=await codec.readPackage(file);
    const d=new VirtualDocument(result.blocks);
    const index=new SymbolIndex(d);
    expect(index.marks).toEqual([]);
    expect(index.visible(3,0).some(s=>s.name==='signalTime')).toBe(true);
    const folder=process.env.MLX_SMART_DIR;
    if(folder){
        mkdirSync(folder,{recursive:true});
        writeFileSync(join(folder,'SmartEditingDemo.mlx'),file);
        writeFileSync(join(folder,'dampedWave.m'),'function y = dampedWave(t, f)\ny = exp(-0.4*t) .* cos(2*pi*f*t);\nend\n');
    }
});
