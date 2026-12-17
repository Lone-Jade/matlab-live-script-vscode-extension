import type {RenderCache} from './RenderCache';
import { mathjax } from 'mathjax-full/js/mathjax.js';
import { TeX } from 'mathjax-full/js/input/tex.js';
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js';
import { SVG } from 'mathjax-full/js/output/svg.js';
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js';
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js';

const adaptor = liteAdaptor();
RegisterHTMLHandler(adaptor);
const formulas = mathjax.document('',{
    InputJax:new TeX({ packages:['base','ams'], maxBuffer:8192, maxMacros:500 }),
    OutputJax:new SVG({fontCache:'none'})
});
export function renderFormula(cache:RenderCache,content:string,markup:string){
    try {
        if (content.length > 8192) throw Error();
        const key=JSON.stringify([markup,content]);
        const cached=cache.get(key);
        if(cached)return cached;
        const node = formulas.convert(content,{ display:markup === '$$' });
        const svg=adaptor.outerHTML(node);
        cache.set(key,svg);
        return svg;
    } catch { return undefined; }
};
