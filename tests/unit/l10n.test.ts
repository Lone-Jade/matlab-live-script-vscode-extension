import { afterEach, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { configure, tr } from '../../src/l10n';
import { bridgeError } from '../../src/bridge/Errors';
import { messages, setLanguage } from '../../shared/i18n';
import { applyEdit } from '../../shared/model/Editing';
import { blankPackage } from '../../src/mlx/package/Blank';
import { TypeScriptMlxCodec } from '../../src/mlx/codec/TypeScriptMlxCodec';
import { Writer } from '../../src/mlx/codec/Writer';

const json = (file:string)=>JSON.parse(readFileSync(file,'utf8'));
const placeholders = (s:string)=>(s.match(/\{\d+\}|\$/g)??[]).sort();
function parity(en:any,zh:any) {
    if (typeof en==='string') {
        expect(typeof zh).toBe('string');
        expect(zh.trim()).not.toBe('');
        expect(placeholders(zh)).toEqual(placeholders(en));
        return;
    }
    expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort());
    for (const key of Object.keys(en)) parity(en[key],zh[key]);
}
afterEach(()=>{configure('en');setLanguage('en');});

it('keeps manifest, host, UI and CodeMirror translation keys and arguments aligned',()=>{
    const manifest=json('package.json');
    const defaults=json('package.nls.json');
    const refs=[...JSON.stringify(manifest).matchAll(/%([\w.]+)%/g)].map(m=>m[1]);
    expect([...new Set(refs)].sort()).toEqual(Object.keys(defaults).sort());
    parity(defaults,json('package.nls.zh-cn.json'));
    const en=json(manifest.l10n+'/bundle.l10n.json');
    expect(Object.entries(en).every(([key,value])=>key===value)).toBe(true);
    parity(en,json(manifest.l10n+'/bundle.l10n.zh-cn.json'));
    parity(json('shared/i18n/en.json'),json('shared/i18n/zh-cn.json'));
});

it('uses host localization and preserves inserted paths, raw errors and unknown codes',()=>{
    const translate=vi.fn((key:string)=>key);
    configure('zh-Hans',translate);
    const path='文件/$&/{1}/MATLAB';
    expect(bridgeError({key:'root',params:[path],message:''})).toBe('Engine 绑定的 MATLAB 为 '+path+'，与配置目录不一致');
    expect(translate).toHaveBeenCalled();
    expect(bridgeError({key:'offline',message:''})).toBe('尚未启动 MATLAB');
    expect(bridgeError({key:'toString',message:'原始 MATLAB error'})).toBe('原始 MATLAB error');
    expect(bridgeError({message:'Undefined variable x'})).toBe('Undefined variable x');
    configure('fr');
    expect(tr('Save cancelled.')).toBe('Save cancelled.');
    expect(messages('zh-TW')).toEqual(messages('en'));
});

it('switches validation messages without changing MATLAB source or Markdown',async()=>{
    const codec=new TypeScriptMlxCodec();
    const bytes=blankPackage();
    const original=await codec.readPackage(bytes);
    const source="disp('中文 · Ready');";
    const md='**中文** $E=mc^2$';
    const run=async(language:string)=>{
        configure(language);
        setLanguage(language);
        const writer=await Writer.open(bytes,original);
        let blocks=applyEdit(original.blocks,{op:'change',id:0,text:source},1);
        expect(()=>applyEdit(blocks,{op:'remove',id:0},1)).toThrow(messages(language).lastBlock);
        blocks=applyEdit(blocks,{op:'insert',id:0,kind:'text'},1);
        blocks=applyEdit(blocks,{op:'change',id:1,text:md},2);
        const doc=await codec.readPackage(await writer.encode(blocks));
        return doc.blocks.map(({content,markdown})=>({content,markdown}));
    };
    const en=await run('en');
    expect(en[0].content).toBe(source);
    expect(en[1].markdown).toBe(md);
    expect(await run('zh-cn')).toEqual(en);
});
