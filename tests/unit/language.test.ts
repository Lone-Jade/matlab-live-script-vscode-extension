import {expect,it} from 'vitest';
import {VirtualDocument,lex} from '../../src/language/VirtualDocument';
import type {Block} from '../../shared/model/Document';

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
