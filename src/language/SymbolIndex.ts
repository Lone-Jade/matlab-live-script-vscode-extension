import {lex, type Lexed, type Mark, type VirtualDocument} from './VirtualDocument';
import type {Suggestion} from '../../shared/protocol/Language';

export type SymbolInfo={name:string;row:number;column:number;scope:number;fn:boolean};
const keywords='arguments break case catch classdef continue else elseif end enumeration events for function global if methods otherwise parfor persistent properties return spmd switch try while'.split(' ');
const starts=new Set('if for while switch try parfor spmd classdef'.split(' '));
const builtins='abs acos all any asin atan atan2 axis bar cell char clc clear close cos cosd cumsum diag diff double eig error exp eye false fft figure find floor fprintf full grid hold imag inf input int32 interp1 inv isempty isequal isfield isnan length load log log10 logical max min nan numel pi polyfit polyval rand randi randn readmatrix readtable real repmat reshape round save scatter sin sind sort sparse sprintf sqrt std string struct subplot sum surf table tan tiledlayout title transpose true unique warning writetable xlabel xlim ylabel ylim'.split(' ');
const signatures=['plot(x,y)','disp(value)','linspace(start,stop,n)','zeros(m,n)','ones(m,n)','mean(A,dim)','size(A,dim)','legend(labels)','meshgrid(x,y)','strcmp(s1,s2)'];
const templates=[
    'if #{condition}\n    #{}\nend','for #{i} = #{1:n}\n    #{}\nend',
    'while #{condition}\n    #{}\nend','switch #{value}\n    case #{1}\n        #{}\nend',
    'try\n    #{}\ncatch ME\n    disp(ME.message)\nend',
    'function #{out} = #{name}(#{x})\n    #{}\nend'
];

export class SymbolIndex {
    readonly symbols:SymbolInfo[]=[];
    readonly lines:Lexed[]=[];
    readonly scopes:number[]=[];
    readonly marks:Mark[]=[];
    constructor(readonly doc:VirtualDocument,cache=new Map<string,Lexed>()) {
        const braces:Mark[]=[],blocks:Mark[]=[];
        let comment:Mark|undefined,scope=0;
        for (const [row,r] of doc.rows.entries()) {
            if(row && r.segment!==doc.rows[row-1].segment) {
                braces.length=blocks.length=0;
                scope=0; comment=undefined;
            }
            const key=(comment?'1':'0')+r.text;
            const l=cache.get(key)??lex(r.text,!!comment);
            if(cache.size>=4096)cache.clear();
            if(key.length<=1024)cache.set(key,l);
            this.lines.push(l);
            const mark=(column:number,code:string,length=1)=>({row,column,code,length});
            if(l.comment && !comment) comment=mark(r.text.indexOf('%'),'comment',2);
            if(!l.comment) comment=undefined;
            if(l.string!==undefined) this.marks.push(mark(l.string,'literal'));
            const source=l.text;
            const fn=/^\s*function\s+(?:(\[[^\]]*\]|\w+)\s*=\s*)?([a-zA-Z]\w*)\s*(?:\(([^)]*)\))?/.exec(source);
            const add=(name:string,column:number,fn=false)=>{
                this.symbols.push({name,column,row,scope:fn?0:scope,fn});
            };
            if(fn) {
                scope=row+1;
                const col=source.indexOf(fn[2],source.includes('=')?source.indexOf('=')+1:source.indexOf('function')+8);
                add(fn[2],col,true);
                for(const m of source.matchAll(/[A-Za-z]\w*/g))
                    if(m.index!==col && m[0]!=='function') add(m[0],m.index);
            }
            this.scopes[row]=scope;
            let boundary=0;
            for (const m of source.matchAll(/[a-zA-Z]\w*|[()[\]{};,]/g)) {
                const word=m[0],i=m.index;
                if(word===';'||word===','){boundary=i+1;continue;}
                if('([{'.includes(word)) braces.push(mark(i,word));
                else if(')]}'.includes(word)) {
                    const open=braces.pop();
                    const expected='([{'.charAt(')]}'.indexOf(word));
                    if(open?.code!==expected) this.marks.push(mark(i,'bracket'));
                } else if(!braces.length && (starts.has(word)||word==='end'||word==='function'||word==='arguments') && !source.slice(boundary,i).trim()) {
                    if(starts.has(word)||word==='function'||(word==='arguments'&&scope && !/^\s*=/.test(source.slice(i+word.length)))) {
                        blocks.push(mark(i,word,word.length));
                    } else if(word==='end') {
                        const block=blocks.pop();
                        if(!block) this.marks.push(mark(i,'extraEnd',3));
                        if(block?.code==='function'){
                            const outer=[...blocks].reverse().find(b=>b.code==='function');
                            scope=outer?outer.row+1:0;
                        }
                    }
                }
            }
            if(!fn) for(const m of source.matchAll(/(?:^|[;,])\s*(?:(?:for|parfor)\s+)?([a-zA-Z]\w*|\[[\w\s,~]+\])\s*=(?!=)/g)) {
                const start=m.index+m[0].indexOf(m[1]);
                for(const n of m[1].matchAll(/[a-zA-Z]\w*/g)) add(n[0],start+n.index);
            }
            const missing=/(?:^|[^=<>~])(=)\s*(?:;|$)/.exec(source);
            if(missing&&!l.continued) this.marks.push(mark(missing.index+missing[0].indexOf('='),'assignment'));
        }
        if(!doc.incomplete){
            if(comment) this.marks.push(comment);
            for(const b of braces) this.marks.push({...b,code:'bracket'});
            for(const b of blocks) if(b.code!=='function') this.marks.push({...b,code:'missingEnd'});
        }
    }

    word(row:number,column:number) {
        const l=this.lines[row];
        if(!l || !this.doc.point(row,column) || l.blocked.some(([a,b])=>column>=a&&column<b)) return;
        const prefix=l.text.slice(0,column).match(/[a-zA-Z]\w*(?:\.\w*)*$/)?.[0]??'';
        const tail=l.text.slice(column).match(/^\w*/)?.[0]??'';
        return {prefix,name:prefix+tail,from:column-prefix.length};
    }

    visible(row:number,column:number) {
        const vars:SymbolInfo[]=[],fns:SymbolInfo[]=[];
        for(const s of this.symbols) {
            if(this.doc.rows[s.row].segment!==this.doc.rows[row].segment) continue;
            if(s.fn) fns.push(s);
            else if(s.scope===this.scopes[row] && (s.row<row || s.row===row && s.column<=column)) vars.push(s);
        }
        return vars.reverse().concat(fns);
    }

    complete(row:number,column:number,variables:string[],files:string[],details:Record<string,unknown>) {
        const word=this.word(row,column);
        const options:Suggestion[]=[];
        if(!word) return {from:column,options};
        const prefix=word.prefix.toLowerCase();
        const seen=new Set<string>();
        function add(label:string,type:Suggestion['type'],detail?:string,template?:string) {
            if(!label.toLowerCase().startsWith(prefix)||seen.has(label)||options.length>=150) return;
            seen.add(label);
            options.push({label,type,detail,template});
        }
        for(const s of this.visible(row,column)) add(s.name,s.fn?'function':'variable','MATLAB '+this.doc.rows[s.row].point?.ordinal);
        for(const v of variables) add(v,'variable','Workspace');
        for(const f of files) add(f,'function','.m');
        for(const signature of signatures) {
            const name=signature.split('(')[0];
            add(name,'function',details[name]?signature+' · '+details[name]:signature);
        }
        for(const f of builtins) add(f,'function','MATLAB');
        for(const k of keywords) add(k,'keyword');
        for(const template of templates) add(template.split(/[\s]/)[0]+' …','snippet','MATLAB',template);
        return {from:word.from,options};
    }
}
