import {lex} from '../language/VirtualDocument';
import {tr} from '../l10n';
import type {Block} from '../../shared/model/Document';

const opens = /^(?:function|if|switch|for|parfor|while|try|spmd|arguments)\b/;

// A definition block may contain several functions. Never import executable
// statements from outside the requested cell or section.
function definitionsOnly(source:string) {
    if (!/^\s*function\b/m.test(source)) return false;
    let comment=false, depth=0, brackets=0, found=false, mixed=false;
    for (const line of source.split(/\r\n?|\n/)) {
        const token=lex(line,comment);
        comment=token.comment;
        const text=token.text;
        let start=0;
        for (let i=0;i<=text.length;i++) {
            const ch=text[i];
            if (ch && '([{'.includes(ch)) brackets++;
            if (ch && ')]}'.includes(ch)) brackets--;
            if (i<text.length && (brackets || (ch!==',' && ch!==';'))) continue;
            const statement=text.slice(start,i).trim();
            start=i+1;
            if (!statement) continue;
            const fn=/^function\b/.test(statement);
            if (fn) found=true;
            if (!depth && !fn) mixed=true;
            if (!brackets && opens.test(statement)) depth++;
            else if (!brackets && statement==='end') depth--;
            if (depth<0) mixed=true;
        }
    }
    if (found && (mixed || depth || brackets || comment))
        throw Error(tr('Keep local functions in separate code blocks and close each function with end.'));
    return found;
}

export function localFunctions(blocks:Block[]) {
    const definitions=blocks.filter(b=>b.kind==='code' && !b.locked && definitionsOnly(b.content));
    if (definitions.some(b=>b.controls?.length))
        throw Error(tr('Controls inside local functions are not supported.'));
    return {ids:new Set(definitions.map(b=>b.id)),source:definitions.map(b=>b.content).join('\n')};
}
