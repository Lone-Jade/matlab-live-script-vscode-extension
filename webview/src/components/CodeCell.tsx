import {setDiagnostics} from '@codemirror/lint';
import {hints} from './Hints';
import type {Issue} from '../../../shared/protocol/Language';
import {intelligence,register,type Context} from './Language';
import { t } from '../i18n';
import { useLayoutEffect } from 'react';
import { defaultKeymap, indentWithTab } from '@codemirror/commands';
import { keymap, highlightActiveLine } from '@codemirror/view';
import { bracketMatching, indentUnit, indentService } from '@codemirror/language';
import { closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';
import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';
import { StateEffect } from '@codemirror/state';
import { useRef } from 'react';
import { EditorView, lineNumbers } from '@codemirror/view';
import { EditorState } from '@codemirror/state';
import { HighlightStyle, StreamLanguage, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';

const keywords = new Set('arguments break case catch classdef continue else elseif end enumeration events for function global if methods otherwise parfor persistent properties return spmd switch try while'.split(' '));
const matlab = StreamLanguage.define({
    name: 'matlab',
    startState: () => ({ comment: false, transpose: false }),
    token(stream, state) {
        if (stream.sol()) state.transpose = false;
        if (state.comment || stream.match(/^\s*%\{\s*$/)) {
            state.comment = !stream.match(/^\s*%\}\s*$/);
            stream.skipToEnd();
            return 'comment';
        }
        if (stream.eatSpace()) { state.transpose = false; return null; }
        if (stream.match(/^(%|\.\.\.).*/)) return 'comment';
        if (state.transpose && stream.match(/^\.?'/)) return 'operator';
        state.transpose = false;
        if (stream.match(/^'(?:[^']|'')*'/) || stream.match(/^"(?:[^"]|"")*"/)) return 'string';
        if (stream.match(/^(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?[ij]?/)) {
            state.transpose = true;
            return 'number';
        }
        if (stream.match(/^[a-zA-Z_]\w*/)) {
            if (keywords.has(stream.current())) return 'keyword';
            state.transpose = true;
            if (/^(true|false|NaN|Inf|pi)$/.test(stream.current())) return 'atom';
            return stream.match(/^\s*\(/, false) ? 'variableName.function' : 'variableName';
        }
        const char = stream.next()!;
        state.transpose = ')]}'.includes(char);
        return null;
    }
});
const colors = HighlightStyle.define([
    { tag: tags.comment, color: 'var(--comment)' },
    { tag: tags.keyword, color: 'var(--keyword)', fontWeight: '600' },
    { tag: tags.string, color: 'var(--string)' },
    { tag: [tags.number, tags.atom], color: 'var(--number)' },
    { tag: tags.function(tags.variableName), color: 'var(--fn)' }
]);

const matlabIndent = indentService.of((ctx,pos)=>{
    const line = ctx.state.doc.lineAt(pos);
    if (line.number < 2) return 0;
    const last = ctx.state.doc.line(line.number-1);
    const extra = /^\s*(if|else|elseif|for|while|function|try|catch|switch|parfor|classdef|methods|properties)\b/.test(last.text);
    const out = /^\s*(end|else|elseif|catch)\b/.test(line.text);
    return Math.max(0,ctx.lineIndent(last.from)+ctx.unit*(Number(extra)-Number(out)));
});

import {useContext} from 'react';
import {BlockState} from './Viewport';

export function CodeCell({content,onChange,md=false,language,issues,match}:{
    language?:Context;issues?:Issue[];
    match?:{offset:number;length:number};
    content:string; onChange?:(s:string)=>void|boolean; md?:boolean;
}) {
    const parent = useRef<HTMLDivElement>(null);
    const view = useRef<EditorView | null>(null);
    const emit = useRef(onChange);
    emit.current = onChange;
    const context=useRef(language);
    context.current=language;
    const saved=useContext(BlockState);
    const last=useRef(content);
    const hasIssues=useRef(false);
    const editable = !!onChange;
    const applying = useRef(false);
    useLayoutEffect(()=>{
        const editor = new EditorView({
            parent:parent.current!,doc:content,
            selection:saved?.selection && Math.max(saved.selection.anchor,saved.selection.head)<=content.length?saved.selection:undefined,
            extensions:[
                EditorState.phrases.of(t.cm),
                EditorView.cspNonce.of(document.getElementById('root')!.dataset.nonce!),
                EditorState.readOnly.of(!editable),EditorView.editable.of(editable),
                EditorView.contentAttributes.of({tabindex:'0','aria-label':md ? t.mdSource : t.matlabCode}),
                md ? EditorView.lineWrapping : [lineNumbers(),matlabIndent,matlab],
                syntaxHighlighting(colors),bracketMatching(),highlightSelectionMatches(),
                editable ? [closeBrackets(),indentUnit.of('    '),highlightActiveLine()] : [],
                language?[hints,intelligence(()=>context.current!,editable)]:[],
                keymap.of([...closeBracketsKeymap,...searchKeymap,...defaultKeymap,indentWithTab]),
                EditorView.updateListener.of(update=>{
                    if(update.docChanged&&!applying.current){
                        const previous=last.current;
                        const next=update.state.doc.toString();
                        last.current=next;
                        if(emit.current?.(next)===false)queueMicrotask(()=>{
                            if(view.current!==editor||last.current!==next)return;
                            applying.current=true;
                            try{
                                editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:previous}});
                                last.current=previous;
                            }finally{applying.current=false;}
                        });
                    }
                })
            ]
        });
        view.current = editor;
        // Keep input available while the optional Markdown grammar loads offline.
        if(md) void import('./MarkdownLanguage').then(({grammar})=>{
            if(view.current===editor) editor.dispatch({effects:StateEffect.appendConfig.of(grammar)});
        }).catch(()=>{ /* Plain text editing still works. */ });
        last.current=content;
        if(saved?.horizontal) editor.scrollDOM.scrollLeft=saved.horizontal;
        const remove=language && register(language.id,editor);
        return ()=>{
            if(saved){
                const {anchor,head}=editor.state.selection.main;
                saved.selection={anchor,head};
                saved.horizontal=editor.scrollDOM.scrollLeft;
            }
            remove?.(); editor.destroy(); view.current = null; };
    },[editable,md]);
    useLayoutEffect(()=>{
        const editor = view.current;
        if (!editor || last.current===content) return;
        last.current=content;
        applying.current = true;
        try {
            editor.dispatch({changes:{from:0,to:editor.state.doc.length,insert:content},
                selection:{anchor:Math.min(editor.state.selection.main.head,content.length)}});
        } finally { applying.current = false; }
    },[content,editable,md]);
    useLayoutEffect(()=>{
        const v=view.current;
        if(!v||!match||match.offset+match.length>v.state.doc.length)return;
        v.focus();
        v.dispatch({selection:{anchor:match.offset,head:match.offset+match.length},scrollIntoView:true});
    },[match]);
    useLayoutEffect(()=>{
        const v=view.current;
        if(!v||!language||(!issues?.length&&!hasIssues.current)) return;
        hasIssues.current=!!issues?.length;
        const length=v.state.doc.length;
        v.dispatch(setDiagnostics(v.state,(issues??[]).filter(i=>i.offset<=length).map(i=>({
            from:i.offset,to:Math.min(i.offset+i.length,length),severity:i.severity,
            message:i.message,source:i.source+' · '+i.code
        }))));
    },[issues,editable,content]);
    return <div ref={parent} className="source"/>;
}
