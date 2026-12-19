import type {Block} from '../../shared/model/Document';
import type {Scope} from '../../shared/protocol/Runtime';
import {tr} from '../l10n';

export function selectedBlocks(blocks:Block[],scope:Scope,id:number) {
    if(scope==='all')return blocks;
    const i=blocks.findIndex(b=>b.id===id&&b.kind==='code');
    if(i<0)throw Error(tr('Select a code block first.'));
    let from=i,to=i+1;
    if(scope==='section'){
        while(from>0&&blocks[from-1].kind!=='break')from--;
        while(to<blocks.length&&blocks[to].kind!=='break')to++;
    }
    return blocks.slice(from,to);
}

export function preflight(blocks:Block[],scope:Scope,id:number){
    const selected=selectedBlocks(blocks,scope,id);
    const i=selected.findIndex(b=>b.kind==='unknown'&&!b.taskHeader&&b.content.startsWith('Live Task · '));
    if(i<0)return {selected,skipped:[]};
    return {selected:selected.slice(0,i),blocked:selected[i],skipped:selected.slice(i).map(b=>b.id)};
}
