import {expect,it} from 'vitest';
import {VirtualDocument,lex} from '../../src/language/VirtualDocument';
import type {Block} from '../../shared/model/Document';
import {SymbolIndex} from '../../src/language/SymbolIndex';
import {merge} from '../../src/language/Diagnostics';
import {languageRequest} from '../../shared/protocol/Language';

const make=(...values:string[])=>new VirtualDocument(values.map((content,id):Block=>({
    id,content,kind:content==='%%'?'break':content==='md'?'text':content==='?'?'unknown':'code',
    style:'',runs:[],outputIds:[]
})));

it('maps normalized UTF-16 offsets through blank lines, sections, Markdown and moves',()=>{
    const d=make('中😀x\r\n','md','%%','','disp(x)');
    expect(d.source).toBe('中😀x\n\n%%\n\ndisp(x)');
    expect(d.point(0,3)).toMatchObject({id:0,offset:3});
    expect(d.point(1,0)?.offset).toBe(5);
    expect(d.point(2,0)).toBeUndefined();
    expect(d.row(4,0)).toBe(4);
    expect(d.row(3,1)).toBeUndefined();
    expect(new VirtualDocument([...d.blocks].reverse()).row(4,0)).toBe(0);
});
it('masks strings, escapes and comments but recognizes transpose and continuation',()=>{
    expect(lex("x=A.'; y=A';").string).toBeUndefined();
    const l=lex("s='😀it''s )'; x = ... % comment");
    expect(l.continued).toBe(true);
    expect(l.text).not.toContain(')');
    expect(l.text.indexOf('x')).toBe(15);
    expect(lex(' %} ',lex('%{').comment).comment).toBe(false);
    expect(lex('a="foo').string).toBe(2);
    expect(make('a','?','b').incomplete).toBe(true);
});
it('resolves prior assignments and isolates local variables, functions and unsupported cells',()=>{
    const index=new SymbolIndex(make('alpha=3;','%%','al','later=1;','function y = calc(x)','inside=x;','end','?','other=1;'));
    expect(index.visible(2,2).map(s=>s.name)).toEqual(['alpha','calc']);
    expect(index.visible(5,0).map(s=>s.name)).toEqual(['inside','x','y','calc']);
    expect(index.complete(2,2,['alpha','alt'],['alias'],{}).options.map(o=>o.label)).toEqual(['alpha','alt','alias','all']);
    expect(index.word(4,14)?.name).toBe('calc');
    expect(index.marks).toEqual([]);
});
it('checks unambiguous syntax only and skips quoted names',()=>{
    const i=new SymbolIndex(make("a=A(end)'; % x =","if x", "b = ...", "  'end';", 'c = ;','d=(1]','s="open'));
    expect(i.marks.map(x=>x.code)).toEqual(['assignment','bracket','literal','missingEnd']);
    expect(i.word(0,14)).toBeUndefined();
    expect(i.word(3,4)).toBeUndefined();
    expect(new SymbolIndex(make('for i=1:3','a(i) = i;','end','end')).marks[0].code).toBe('extraEnd');
});
it('maps R2025a inclusive columns and clips a multi-line range at its own cell',()=>{
    const doc=make('a=1;','%%','disp("中😀"); x = ;','next=2;');
    const issue={line:3,lastLine:3,column:18,lastColumn:18,severity:'error' as const,code:'SYNER',message:'bad'};
    const result=merge(doc,[],[issue,{...issue,line:2},{...issue,column:1,lastColumn:4,lastLine:4}]);
    expect(result).toHaveLength(2);
    expect(result[0]).toMatchObject({id:2,offset:17,length:1});
    expect(result[1]).toMatchObject({id:2,offset:0,length:18});
    expect(languageRequest({type:'complete',line:-1,column:0,id:2,revision:1,request:0})).toBe(false);
});
it('keeps the closest binding and remaps its location after delete, move and undo',()=>{
    const original=make('x=1;','md','x=2;','plot(x)');
    const locate=(doc:VirtualDocument)=>{
        const row=doc.row(3,0)!;
        const match=new SymbolIndex(doc).visible(row,6).find(s=>s.name==='x');
        return match && doc.point(match.row,match.column)?.id;
    };
    expect(locate(original)).toBe(2);
    const [a,b,c,d]=original.blocks;
    expect(locate(new VirtualDocument([c,b,a,d]))).toBe(0);
    expect(locate(new VirtualDocument([a,b,d]))).toBe(0);
    expect(locate(original)).toBe(2);
    expect(locate(new VirtualDocument([d,a,b,c]))).toBeUndefined();
});
it('offers snippets and function hints without suggesting inside a string or line comment',()=>{
    const index=new SymbolIndex(make('fo','pl', 'a = "fo"; % fo'));
    expect(index.complete(0,2,[],[],{}).options.find(o=>o.type==='snippet')?.template).toContain('end');
    expect(index.complete(1,2,[],[],{plot:'绘制曲线'}).options[0].detail).toContain('绘制曲线');
    expect(index.complete(2,7,[],[],{}).options).toEqual([]);
    expect(index.complete(2,14,[],[],{}).options).toEqual([]);
});
it('supports nested flow without confusing end indexing',()=>{
    const index=new SymbolIndex(make('for k=1:5','if A(end)>k','y = A(1:end-1);','else','y = [];','end','end'));
    expect(index.marks).toEqual([]);
    expect(new SymbolIndex(make('%{','x=1;')).marks[0].code).toBe('comment');
    expect(new SymbolIndex(make('a=(1;')).marks[0].code).toBe('bracket');
});
