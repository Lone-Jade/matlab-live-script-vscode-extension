import { useEffect, useRef } from 'react';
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

export function CodeCell({ content }: {content: string}) {
    const parent = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const editor = new EditorView({
            parent: parent.current!,
            doc: content,
            extensions: [
                EditorView.cspNonce.of(document.getElementById('root')!.dataset.nonce!),
                EditorState.readOnly.of(true), EditorView.editable.of(false),
                EditorView.contentAttributes.of({ tabindex: '0', 'aria-label': 'MATLAB 只读代码' }),
                lineNumbers(), matlab, syntaxHighlighting(colors)
            ]
        });
        return () => editor.destroy();
    }, [content]);
    return <div ref={parent} className="source" />;
}
