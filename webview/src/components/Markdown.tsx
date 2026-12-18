import {RenderCache} from './RenderCache';
const cache=new RenderCache(1024*1024,128);
import { t } from '../i18n';
import { memo,useState,useEffect } from 'react';
import { md, richXml } from '../../../shared/model/Markdown';

let render:typeof import('./Formula').renderFormula|undefined;
md.renderer.rules.formula=(tokens,i)=>render?.(cache,tokens[i].content,tokens[i].markup)??'<code>'+md.utils.escapeHtml(tokens[i].content)+'</code>';
// No embedded HTML, network images, navigable links or TeX HTML extensions.
md.renderer.rules.image = (tokens,i)=>md.utils.escapeHtml(tokens[i].content);
md.renderer.rules.link_open = () => '<span class="link">';
md.renderer.rules.link_close = () => '</span>';
export const Markdown = memo(function Markdown({source}:{source:string}) {
    const [,refresh]=useState(false);
    useEffect(()=>{
        if(!source.includes('$'))return;
        if(render){refresh(true);return;}
        let active=true;
        void import('./Formula').then(m=>{render=m.renderFormula;if(active)refresh(true);}).catch(()=>{ /* Keep escaped TeX. */ });
        return ()=>{active=false;};
    },[source]);
    let warning = '';
    try { richXml(source,()=>'<w:r/>'); } catch (error) { warning = (error as Error).message; }
    return <div className="preview">
        {source ? <div dangerouslySetInnerHTML={{__html:md.render(source)}}/> : <span className="hint">{t.mdHint}</span>}
        {warning && <small role="alert">{warning}</small>}
    </div>;
});
