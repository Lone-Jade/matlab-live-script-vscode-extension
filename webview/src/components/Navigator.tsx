import React,{useEffect,useState} from 'react';
import {t} from '../i18n';
import type {ReaderView} from '../../../shared/model/Document';
import type {Edit} from '../../../shared/model/Editing';
import type {Target} from '../../../shared/protocol/Language';
import {scan,indentCode,type Scan} from '../../../shared/model/Search';

export function Navigator({view,navigate,send}:{view:ReaderView;navigate:(t:Target)=>void;send:(e:Edit)=>boolean}){
    const [q,query]=useState(''),[withText,replace]=useState(''),[regex,pattern]=useState(false);
    const [result,show]=useState<Scan>(),[page,move]=useState(0);
    const {blocks}=view;
    useEffect(()=>{
        move(0);show(undefined);
        if(!q)return;
        let worker:Worker|undefined;
        const failed=()=>{worker?.terminate();show({hits:[],changes:[],limited:true});};
        const start=setTimeout(()=>{
            const code='self.onmessage=e=>self.postMessage(('+scan.toString()+')(...e.data))';
            const url=URL.createObjectURL(new Blob([code],{type:'text/javascript'}));
            try{
                worker=new Worker(url);
                worker.onmessage=e=>{clearTimeout(deadline);worker?.terminate();show(e.data);};
                worker.onerror=failed;
                worker.postMessage([blocks.map(({id,content,kind,markdown,controls,locked,objects,grid})=>
                    ({id,content,kind,markdown,controls,locked,objects,grid})),q,regex,withText]);
            }catch{failed();}finally{URL.revokeObjectURL(url);}
        },150);
        const deadline=setTimeout(failed,1800);
        return ()=>{clearTimeout(start);clearTimeout(deadline);worker?.terminate();};
    },[q,regex,withText,blocks]);
    const format=()=>{
        const changes=blocks.flatMap(b=>{
            if(b.locked||b.kind!=='code'||b.controls?.length)return [];
            const text=indentCode(b.content);
            return text===b.content?[]:[{id:b.id,before:b.content,text}];
        });
        if(changes.length)send({op:'batch',id:changes[0].id,changes});
    };
    const hits=result?.hits??[];
    return <section className="problems nav-search">
        <div><input autoFocus type="search" value={q} placeholder={t.docSearch} onChange={e=>query(e.target.value)}/>
            <label><input type="checkbox" checked={regex} onChange={e=>pattern(e.target.checked)}/> .*</label>
            {!view.readOnly&&<>
                <input value={withText} placeholder={t.docWith} onChange={e=>replace(e.target.value)}/>
                <button disabled={!result?.changes.length} onClick={()=>result&&send({op:'batch',id:result.changes[0].id,changes:result.changes})}>{t.docReplace}</button>
                <button onClick={format}>{t.docFormat}</button>
            </>}
            {result?.limited?t.docTimeout:q&&hits.length}
            {hits.length>50&&<><button disabled={!page} onClick={()=>move(page-1)}>←</button>
                {page+1}<button disabled={50*(page+1)>=hits.length} onClick={()=>move(page+1)}>→</button></>}
        </div>
        {q?hits.slice(50*page,50*(page+1)).map((h,i)=><button key={i} onClick={()=>navigate(h)}>
            {h.locked?'🔒 ':''}{h.excerpt}{!h.locked&&!view.readOnly?' → '+withText:''}</button>):
            blocks.map((b,i)=>b.kind==='break'||/^#{1,4} /.test(b.markdown??'')||/^\s*function\b/.test(b.content)?
                <button key={b.id} onClick={()=>navigate({id:b.id,offset:0,length:0})}>{i+1} · {(b.markdown||b.content||t.section).split('\n')[0]}</button>:null)}
    </section>;
}
