import React,{useLayoutEffect,useRef,useState} from 'react';
import {md,richXml} from '../../../shared/model/Markdown';
import {t} from '../i18n';
import {CodeCell} from '../components/CodeCell';
import {Markdown} from '../components/Markdown';

function populate(root:HTMLElement,source:string){
    const stack:HTMLElement[]=[root];
    const top=()=>stack[stack.length-1];
    root.replaceChildren();
    for(const tok of md.parse(source,{}).flatMap(b=>b.children??[b])){
        if(tok.nesting<0){stack.pop();continue;}
        if(tok.type==='text'){top().append(tok.content);continue;}
        const node=document.createElement(tok.type==='link_open'?'span':tok.tag||'span');
        if(tok.type==='link_open'){
            node.className='link';
            node.dataset.link=tok.attrGet('href')??'';
        }
        if(tok.type==='formula'||tok.type==='native_object'){
            node.contentEditable='false';
            node.className='native-object';
            node.dataset.source=tok.markup+tok.content+tok.markup;
            node.textContent=node.dataset.source;
        }else if(tok.type==='code_inline')node.textContent=tok.content;
        top().append(node);
        if(tok.nesting>0)stack.push(node);
    }
}
function serialize(node:Node):string{
    if(node.nodeType===Node.TEXT_NODE)return (node.textContent??'').replace(/([\\!*_$[\]~#<>|\x60])/g,'\\$1');
    if(!(node instanceof HTMLElement))return '';
    if(node.dataset.source)return node.dataset.source;
    const body=Array.from(node.childNodes,serialize).join('');
    if(node.dataset.link)return '['+body+'](<'+node.dataset.link+'>)';
    const tag=node.tagName;
    if(/^H[1-4]$/.test(tag))return '#'.repeat(Number(tag[1]))+' '+body+'\n\n';
    switch(tag){
        case 'BR':return '\n';
        case 'P':case 'DIV':return body+'\n\n';
        case 'B':case 'STRONG':return '**'+body+'**';
        case 'I':case 'EM':return '*'+body+'*';
        case 'CODE':return '\x60'+node.textContent+'\x60';
        case 'LI':return (node.parentElement?.tagName==='OL'?'1. ':'- ')+body.trim()+'\n';
        case 'UL':case 'OL':return body+'\n';
        default:return body;
    }
}
import type {Target} from '../../../shared/protocol/Language';
type Props={source:string;change:(text:string)=>boolean;close:()=>void;match?:Target};
export function RichEditor({source,change,close,match}:Props){
    const [mode,switchMode]=useState(!!match);
    useLayoutEffect(()=>{if(match)switchMode(true);},[match]);
    const visual=useRef<HTMLDivElement>(null);
    const last=useRef<string|undefined>(undefined);
    const composing=useRef(false);
    let supported=true;
    try{richXml(source,()=>'<w:r/>');}catch{supported=false;}
    const raw=mode||!supported;
    useLayoutEffect(()=>{
        const el=visual.current;
        if(!el){last.current=undefined;return;}
        if(last.current===source)return;
        populate(el,source);
        if(last.current===undefined)el.focus();
        last.current=source;
    },[source,raw]);
    function emit(){
        const root=visual.current;
        if(!root||composing.current)return;
        const value=Array.from(root.childNodes,serialize).join('').replace(/\n+$/,'').replaceAll('\u00a0',' ');
        if(value===last.current)return;
        if(change(value))last.current=value;
        else populate(root,source);
    }
    function command(action:string,value?:string){
        visual.current?.focus();
        document.execCommand(action,false,value);
        emit();
    }
    return <section className="md-source">
        <div className="bar rich-tools" onMouseDown={e=>e.preventDefault()}>
            <button className="mode" disabled={!supported} onClick={()=>switchMode(!raw)}>{raw?t.visual:'Markdown'}</button>
            {!raw&&<>
                <button onClick={()=>command('formatBlock','p')}>¶</button>
                <button onClick={()=>command('formatBlock','h1')}>H1</button>
                <button onClick={()=>command('formatBlock','h2')}>H2</button>
                <button onClick={()=>command('bold')}><b>B</b></button>
                <button onClick={()=>command('italic')}><i>I</i></button>
                <button onClick={()=>command('insertUnorderedList')}>• {t.listItems}</button>
                <button onClick={()=>command('insertOrderedList')}>1.</button>
            </>}
            <button className="copy" onClick={close}>{t.done}</button>
        </div>
        {raw?<CodeCell content={source} md onChange={change} match={match}/>:<div className="visual preview" ref={visual}
            contentEditable role="textbox" aria-multiline="true" aria-label={t.visual} spellCheck={false}
            onCompositionStart={()=>{composing.current=true;}} onCompositionEnd={()=>{composing.current=false;emit();}}
            onInput={emit} onPaste={e=>{e.preventDefault();command('insertText',e.clipboardData.getData('text/plain'));}}
            onDrop={e=>e.preventDefault()}/>}
        {(raw||source.includes('$'))&&<Markdown source={source}/>}
    </section>;
}
