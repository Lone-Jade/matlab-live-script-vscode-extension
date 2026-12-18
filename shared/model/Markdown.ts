import { ui } from '../i18n';
import MarkdownIt from 'markdown-it';
import type Token from 'markdown-it/lib/token.mjs';

export const md = new MarkdownIt({ html:false, linkify:false, breaks:true });
md.inline.ruler.before('escape','formula',(state,silent)=>{
    if (state.src[state.pos] !== '$') return false;
    const sep = state.src.startsWith('$$',state.pos) ? '$$' : '$';
    const start = state.pos+sep.length;
    let end = state.src.indexOf(sep,start);
    while (end > start && state.src[end-1] === '\\') end = state.src.indexOf(sep,end+1);
    if (end <= start || end >= state.posMax) return false;
    if (!silent) {
        const token = state.push('formula','',0);
        token.markup = sep;
        token.content = state.src.slice(start,end).trim();
    }
    state.pos = end+sep.length;
    return true;
});

md.inline.ruler.before('link','native_object',(state,silent)=>{
    if(state.src[state.pos]!=='[')return false;
    const match=/^\[\[mlx:\d+\.\d+\]\]/.exec(state.src.slice(state.pos,state.posMax));
    if(!match)return false;
    if(!silent)state.push('native_object','',0).content=match[0];
    state.pos+=match[0].length;
    return true;
});
md.renderer.rules.native_object=(tokens,i)=>'<code class="native-object">'+md.utils.escapeHtml(tokens[i].content)+'</code>';

export function checkObjects(text:string,objects:{token:string}[]=[]){
    const refs=text.match(/\[\[mlx:\d+\.\d+\]\]/g)??[];
    if(refs.length!==objects.length||refs.some((s,i)=>s!==objects[i].token))throw Error(ui.objectGuard);
    if(!refs.length)return;
    const nodes=md.parse(text,{}).flatMap(t=>t.children??[]).filter(t=>t.type==='native_object');
    if(nodes.length!==refs.length||nodes.some((n,i)=>n.content!==refs[i]))throw Error(ui.objectGuard);
}

export function xml(text:string) {
    return text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')
        .replaceAll('"','&quot;').replaceAll('\n','&#10;').replaceAll('\t','&#9;');
}
export const cdata = (s:string) => '<![CDATA[' + s.replaceAll(']]>',']]]]><![CDATA[>') + ']]>';
const run = (text:string, props='') => '<w:r>'+(props ? '<w:rPr>'+props+'</w:rPr>' : '')+
    '<w:t>'+text+'</w:t></w:r>';

function inline(tokens:Token[],resolve?:(token:string)=>string) {
    let strong = false, em = false, result = '';
    for (const t of tokens) {
        const style = (strong ? '<w:b/>' : '') + (em ? '<w:i/>' : '');
        switch (t.type) {
            case 'text': if (t.content) result += run(xml(t.content),style); break;
            case 'strong_open': case 'strong_close': strong = t.nesting === 1; break;
            case 'em_open': case 'em_close': em = t.nesting === 1; break;
            case 'softbreak': case 'hardbreak': result += run('&#10;'); break;
            case 'code_inline': result += run(xml(t.content),style+'<w:rFonts w:cs="monospace"/>'); break;
            case 'link_open': {
                const url = t.attrGet('href') ?? '';
                if (!/^https?:\/\//i.test(url) || t.attrGet('title')) throw Error(ui.linkOnly);
                result += '<w:hyperlink w:docLocation="'+xml(url)+'">';
                break;
            }
            case 'link_close': result += '</w:hyperlink>'; break;
            case 'native_object':
                if(!resolve || strong || em)throw Error(ui.objectGuard);
                result+=resolve(t.content);
                break;
            case 'formula':
                if (!t.content || t.content.length > 8192) throw Error(ui.formulaLength);
                if (t.markup === '$$' && tokens.length !== 1) throw Error(ui.formulaSpacing);
                result += '<w:customXml w:element="equation"><w:customXmlPr><w:attr w:name="displayStyle" w:val="'+
                    (t.markup === '$$')+'"/></w:customXmlPr>'+run(cdata(t.content))+'</w:customXml>';
                break;
            default: throw Error(ui.inlineOnly+' · '+t.type);
        }
    }
    return result || run('');
}

// Convert one editable Markdown cell into one or more native paragraphs.
export function richXml(source:string,resolve?:(token:string)=>string) {
    const tokens = md.parse(source,{});
    let list = 0, style = 'text', output = '';
    for (const t of tokens) {
        switch (t.type) {
            case 'bullet_list_open': case 'ordered_list_open':
                if (list || Number(t.attrGet('start')) > 1) throw Error(ui.flatList);
                list = t.type === 'bullet_list_open' ? 1 : 2;
                break;
            case 'bullet_list_close': case 'ordered_list_close': list = 0; break;
            case 'heading_open':
                style = ['','title','heading','heading2','heading3'][Number(t.tag.slice(1))];
                if (!style || list) throw Error(ui.headingLevel);
                break;
            case 'paragraph_open': style = list ? 'ListParagraph' : 'text'; break;
            case 'heading_close': case 'paragraph_close': case 'list_item_open': case 'list_item_close': break;
            case 'inline':
                output += '<w:p><w:pPr><w:pStyle w:val="'+style+'"/>'+
                    (list ? '<w:numPr><w:numId w:val="'+list+'"/></w:numPr>' : '')+
                    '</w:pPr>'+inline(t.children ?? [],resolve)+'</w:p>';
                break;
            default: throw Error(ui.previewOnly+' · '+t.type);
        }
    }
    if (!output && source.trim()) throw Error(ui.noText);
    return output || '<w:p><w:pPr><w:pStyle w:val="text"/></w:pPr>'+run('')+'</w:p>';
}
