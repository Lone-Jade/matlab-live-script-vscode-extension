import {isDeepStrictEqual as same} from 'node:util';
import type {Block} from '../../shared/model/Document';
import {localFunctions} from '../execution/LocalFunctions';
import {lex} from './VirtualDocument';

// Over-approximate reads, including both sides of a reassignment. Unknown
// effects must never turn into proof that a stored result is independent.
const pure=new Set('abs acos asin atan atan2 ceil cos diff disp exp filter floor fprintf inv length linspace log log10 magic max mean median min mod norm numel ones pi power reshape round sin size sqrt std sum tan zeros plot figure grid title xlabel ylabel legend subplot hold'.split(' '));
const unsafe=/\b(eval\w*|feval|assignin|global|persistent|clear\w*|load|save|run|addpath|cd|delete|system|builtin|import|java\w*|rng|rand\w*|ans|who|whos|nargin|nargout|if|while|switch|try|for|parfor)\b|@|\.\s*\(|\.\s*[a-zA-Z]/;
const executable=(bs:Block[])=>bs.filter(b=>b.kind==='code'||b.kind==='break'||b.locked||b.kind==='unknown');
export function affected(before:Block[],after:Block[]):Set<number>|undefined {
    const a=executable(before),b=executable(after);
    if(same(a,b))return new Set();
    if(!same(a.map(x=>[x.kind,x.id]),b.map(x=>[x.kind,x.id])))return;
    const touched=new Set<number>(),symbols=new Set<string>(),functions=new Set<string>();
    const nodes=[];
    for(const [i,x] of a.entries()){
        if(x.kind==='break'||(x.taskHeader&&b[i].taskHeader))continue;
        if(x.locked||x.kind!=='code'||b[i].locked)return;
        if(!same(x,b[i]))touched.add(x.id);
        const writes=new Set<string>(),reads=new Set<string>(),calls=new Set<string>();
        for(const block of [x,b[i]]){
            if(block.task){
                reads.add(block.task.input);
                block.task.outputs.forEach(output=>writes.add(output));
                continue;
            }
            // A script statement after a function would otherwise be mistaken
            // for a local assignment. Fall back to invalidating all results.
            if(/\bfunction\b/.test(block.content)){
                try {
                    const parsed=localFunctions([block]);
                    if(parsed.source&&!parsed.ids.has(block.id))return;
                } catch {return;}
            }
            let comment=false,local=false,newFigure=false;
            for(const line of block.content.split('\n')){
                const token=lex(line,comment);
                comment=token.comment;
                const text=token.text.trim();
                if(!text)continue;
                if(token.continued||token.string!==undefined||unsafe.test(text)||/[^\x00-\x7f]/.test(text))return;
                if(/^function\b/.test(text)){
                    const name=/^function\s+(?:(?:\[[^\]]*\]|\w+)\s*=\s*)?([a-zA-Z]\w*)/.exec(text)?.[1];
                    if(!name)return;
                    writes.add(name);functions.add(name);local=true;
                }else if(!local){
                    const assign=/^([a-zA-Z]\w*)\s*=(?!=)/.exec(text);
                    if(assign)writes.add(assign[1]);
                    if(/(^|[^<>=~])=(?!=)/.test(text.slice(assign?.[0].length??0)))return;
                    if(/^[a-zA-Z]\w*\s+[a-zA-Z]/.test(text)&&! /^(hold|grid)\b/.test(text))return;
                }
                for(const m of text.matchAll(/[A-Za-z]\w*/g))reads.add(m[0]);
                for(const m of text.matchAll(/([a-zA-Z]\w*)\s*\(/g))calls.add(m[1]);
                // Shared figure state can connect otherwise independent plots.
                if(/\b(plot|figure|grid|title|xlabel|ylabel|legend|subplot|hold)\b/.test(text)){
                    if(/^figure\s*;/.test(text))newFigure=true;
                    if(!newFigure)reads.add('#figure');
                    writes.add('#figure');
                }
            }
            if(comment)return;
        }
        nodes.push({id:x.id,writes,reads,calls});
    }
    const defined=new Set(nodes.flatMap(n=>[...n.writes]));
    const consumers=new Map<string,number[]>();
    const byId=new Map(nodes.map(n=>[n.id,n]));
    for(const node of nodes){
        for(const name of node.calls)if(!pure.has(name)&&!functions.has(name)&&!defined.has(name))return;
        for(const name of node.reads){
            const users=consumers.get(name)??[];
            users.push(node.id);consumers.set(name,users);
        }
    }
    for(const id of touched)for(const name of byId.get(id)!.writes){
        if(symbols.has(name))continue;
        symbols.add(name);
        for(const user of consumers.get(name)??[])touched.add(user);
    }
    return touched;
}
