import { t } from '../i18n';
import { memo } from 'react';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';
import { md, richXml } from '../../../shared/model/Markdown';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const formulas = mathjax.document('',{
    InputJax:new TeX({ packages:['base','ams'], maxBuffer:8192, maxMacros:500 }),
    OutputJax:new SVG({fontCache:'none'})
});
md.renderer.rules.formula = (tokens,i)=>{
    const {content,markup} = tokens[i];
    try {
        if (content.length > 8192) throw Error();
        const node = formulas.convert(content,{ display:markup === '$$' });
        return adaptor.outerHTML(node);
    } catch { return '<code>'+md.utils.escapeHtml(content)+'</code>'; }
};
// No embedded HTML, network images, navigable links or TeX HTML extensions.
md.renderer.rules.image = (tokens,i)=>md.utils.escapeHtml(tokens[i].content);
md.renderer.rules.link_open = () => '<span class="link">';
md.renderer.rules.link_close = () => '</span>';
export const Markdown = memo(function Markdown({source}:{source:string}) {
    let warning = '';
    try { richXml(source); } catch (error) { warning = (error as Error).message; }
    return <div className="preview">
        {source ? <div dangerouslySetInnerHTML={{__html:md.render(source)}}/> : <span className="hint">{t.mdHint}</span>}
        {warning && <small role="alert">{warning}</small>}
    </div>;
});
