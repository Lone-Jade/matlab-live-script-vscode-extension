import {autocompletion,acceptCompletion,snippet,type CompletionResult} from '@codemirror/autocomplete';
import {EditorView,keymap} from '@codemirror/view';
import {Prec} from '@codemirror/state';
import type {LanguageRequest,LanguageResponse,Target} from '../../../shared/protocol/Language';

let sequence=0;
const pending=new Map<number,(v:Extract<LanguageResponse,{type:'suggest'}>)=>void>();
export function suggest(m:Extract<LanguageResponse,{type:'suggest'}>){pending.get(m.request)?.(m);}
export type Context={id:number;revision:number;send:(m:LanguageRequest)=>void};
const editors=new Map<number,EditorView>();
export function register(id:number,editor:EditorView) {
    editors.set(id,editor);
    return ()=>editors.delete(id);
}
export function reveal(target:Target) {
    const view=editors.get(target.id);
    if(!view||target.offset>view.state.doc.length) return;
    const anchor=target.offset,head=Math.min(anchor+target.length,view.state.doc.length);
    view.focus();
    view.dispatch({selection:{anchor,head},effects:EditorView.scrollIntoView(anchor,{y:'center'})});
}
export function intelligence(get:()=>Context,editable:boolean){
    function go(view:EditorView,pos=view.state.selection.main.head) {
        const {id,revision,send}=get(),line=view.state.doc.lineAt(pos);
        send({type:'definition',id,revision,line:line.number-1,column:pos-line.from,request:++sequence});
        return true;
    }
    return [
        Prec.highest(keymap.of([{key:'F12',run:v=>go(v)},{key:'Tab',run:acceptCompletion}])),
        EditorView.domEventHandlers({mousedown(e,view){
            if(!(e.ctrlKey||e.metaKey)||e.button!==0) return false;
            const pos=view.posAtCoords({x:e.clientX,y:e.clientY});
            if(pos===null) return false;
            e.preventDefault();
            return go(view,pos);
        }}),
        editable?autocompletion({activateOnTypingDelay:40,interactionDelay:0,override:[ctx=>{
            if(!ctx.explicit && !ctx.matchBefore(/[A-Za-z]\w+$/)) return null;
            const {id,revision,send}=get(),line=ctx.state.doc.lineAt(ctx.pos),request=++sequence;
            return new Promise<CompletionResult|null>(resolve=>{
                function finish(value:CompletionResult|null) {
                    clearTimeout(timeout);
                    pending.delete(request);
                    resolve(value);
                }
                const timeout=setTimeout(()=>finish(null),3000);
                ctx.addEventListener('abort',()=>finish(null),{onDocChange:true});
                pending.set(request,m=>{
                    if(ctx.aborted||m.revision!==revision||get().revision!==revision||!m.options.length) return finish(null);
                    finish({from:line.from+m.from,filter:false,options:m.options.map(o=>({
                        ...o,apply:o.template?snippet(o.template):o.label
                    }))});
                });
                send({type:'complete',id,revision,line:line.number-1,column:ctx.pos-line.from,request});
            });
        }]}):[]
    ];
}
