import {describe,expect,it} from 'vitest';
import {patchAction,type DocumentPatch} from '../../shared/protocol/EditorMessages';
import {RenderCache} from '../../webview/src/components/RenderCache';

describe('incremental editor',()=>{
    const p:DocumentPatch={type:'patch',base:3,revision:4,origin:'one',ack:7,edit:{op:'change',id:0,text:'x'}};
    it('accepts only contiguous remote updates or matching optimistic acknowledgements',()=>{
        expect(patchAction(p,3,3,'two')).toBe('apply');
        expect(patchAction(p,3,5,'one',8)).toBe('ack');
        expect(patchAction(p,3,4,'one',7)).toBe('ack');
        expect(patchAction(p,3,4,'one',12)).toBe('reload');
        expect(patchAction(p,3,4,'two',1)).toBe('reload');
        expect(patchAction(p,4,4,'two')).toBe('reload');
        expect(patchAction(p,2,2,'two')).toBe('reload');
        expect(patchAction({...p,revision:5},3,3,'two')).toBe('reload');
    });
    it('bounds the rendering cache by size and recency',()=>{
        const c=new RenderCache(6,2);
        c.set('a','1');c.set('b','22');c.get('a');c.set('c','3');
        expect(c.get('b')).toBeUndefined();
        c.set('d','4444');
        expect(c.get('a')).toBeUndefined();
        c.set('e','123456');
        expect(c.get('e')).toBeUndefined();
        expect(c.get('d')).toBe('4444');
    });
});
