import { it, expect } from 'vitest';
import { applyEdit } from '../../shared/model/Editing';
import { parseXml } from '../../src/mlx/parser/Xml';
import { blankPackage } from '../../src/mlx/package/Blank';
import { TypeScriptMlxCodec } from '../../src/mlx/codec/TypeScriptMlxCodec';

it('保留 XML 原始范围以及空标签与 Unicode 边界',()=>{
    const x = '<root>🙂\r\n<a foo="&lt;">x</a><b/></root>';
    expect(parseXml(x).children.map(c=>x.slice(c.start,c.end))).toEqual(['<a foo="&lt;">x</a>','<b/>']);
});

it('插入、排序、复制、删除与非破坏性控件定位', async()=>{
    const base = (await new TypeScriptMlxCodec().readPackage(blankPackage())).blocks;
    const a = applyEdit(base,{op:'attach',id:0,name:'n',control:{
        type:'slider',start:0,end:0,data:{text:'幅值',minimum:0,maximum:100,step:1,value:5}
    }},1);
    const b = applyEdit(a,{op:'change',id:0,text:'% 🙂\n'+a[0].content},1);
    const c = applyEdit(b,{op:'control',id:0,index:0,value:'12'},1);
    expect(c[0].content).toBe('% 🙂\nn = 12;');
    expect(a[0].content).toBe('n = 5;');
    expect(base[0].content).toBe('');
    const d = applyEdit(c,{op:'insert',kind:'text',id:0},1);
    const e = applyEdit(d,{op:'move',id:1,to:0},2);
    const f = applyEdit(e,{op:'duplicate',id:0},2);
    expect(applyEdit(f,{op:'remove',id:0},3).map(b=>b.id)).toEqual([1,2]);
    expect(applyEdit(c,{op:'change',id:0,text:'% 🙂\nn = x;'},1)[0].controls![0].invalid).toBe(true);
});
