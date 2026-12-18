import {it,expect} from 'vitest';
import {scan,indentCode} from '../../shared/model/Search';
import {applyEdit} from '../../shared/model/Editing';
import type {Block} from '../../shared/model/Document';

it('previews 1000 blocks and replaces only writable matches as one guarded edit',()=>{
    const blocks:Block[]=Array.from({length:1000},(_,id)=>({id,kind:'code',style:'code',runs:[],outputIds:[],content:'x=1; % 你好'}));
    blocks[2].locked='protected';
    const result=scan(blocks,'你好|x=1',true,'ok');
    expect(result.hits.length).toBe(2000);
    expect(result.changes.length).toBe(999);
    const edit={op:'batch',id:0,changes:result.changes} as const;
    const changed=applyEdit(blocks,edit,1000);
    expect(changed[999].content).toBe('ok; % ok');
    expect(changed[2]).toBe(blocks[2]);
    expect(()=>applyEdit(changed,edit,1000)).toThrow();
    expect(scan(blocks,'^',true,'x').hits).toEqual([]);
    expect(scan(blocks,'[x]',false,'x').hits).toEqual([]);
});
it('preserves literals, continuations, comments and transpose',()=>{
    const code="if x\na = 'end';\nA = b';\n% exact\nz=...\n  42;\nend";
    expect(indentCode(code)).toBe("if x\n    a = 'end';\n    A = b';\n% exact\nz=...\n  42;\nend");
});
