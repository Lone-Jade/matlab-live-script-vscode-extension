import React,{useEffect,useRef,useState} from 'react';
import type {Block} from '../../../shared/model/Document';
import type {Edit} from '../../../shared/model/Editing';
import {validPicture} from '../../../shared/model/Media';
import {t} from '../i18n';

type Send=(edit:Edit)=>boolean;
export function MediaTools({id,send}:{id:number;send:Send}){
    const input=useRef<HTMLInputElement>(null);
    const [error,warn]=useState(false);
    function add(file?:File){
        if(!file)return;
        warn(false);
        if(!['image/png','image/jpeg'].includes(file.type)||file.size>6*1024*1024)return warn(true);
        const reader=new FileReader();
        reader.onerror=()=>warn(true);
        reader.onload=()=>{
            const uri=String(reader.result);
            if(!validPicture({uri,width:1,height:1}))return warn(true);
            const image=new Image();
            image.onerror=()=>warn(true);
            image.onload=()=>{
                const scale=Math.min(1,720/image.width,4096/image.height);
                send({op:'media',id,picture:{uri,width:Math.max(1,Math.round(image.width*scale)),height:Math.max(1,Math.round(image.height*scale))}});
            };
            image.src=uri;
        };
        reader.readAsDataURL(file);
    }
    useEffect(()=>{
        const paste=(e:ClipboardEvent)=>{
            const file=e.clipboardData?.files[0];
            if(file){e.preventDefault();e.stopPropagation();add(file);}
        };
        const over=(e:DragEvent)=>{if(e.dataTransfer?.types.includes('Files'))e.preventDefault();};
        const drop=(e:DragEvent)=>{
            const file=e.dataTransfer?.files[0];
            if(file){e.preventDefault();e.stopPropagation();add(file);}
        };
        window.addEventListener('paste',paste,true);
        window.addEventListener('dragover',over,true);
        window.addEventListener('drop',drop,true);
        return ()=>{
            window.removeEventListener('paste',paste,true);
            window.removeEventListener('dragover',over,true);
            window.removeEventListener('drop',drop,true);
        };
    });
    return <>
        <input hidden type="file" ref={input} accept="image/png,image/jpeg" onChange={e=>{add(e.target.files?.[0]);e.target.value='';}}/>
        <button onClick={()=>input.current?.click()}>+ {t.picture}</button>
        <button onClick={()=>send({op:'media',id,grid:[['',''],['','']]})}>+ {t.tableInsert}</button>
        {error&&<button role="alert" onClick={()=>warn(false)}>{t.badPicture}</button>}
    </>;
}
export function Media({block,disabled,send}:{block:Block;disabled:boolean;send:Send}){
    const {id,grid,picture}=block;
    if(picture)return <figure>
        <img src={picture.uri} width={picture.width} height={picture.height} style={{maxWidth:'100%',objectFit:'contain'}} alt={t.picture}/>
        {!disabled&&<figcaption>{t.picture} {(['width','height'] as const).map(k=>
            <label key={k}>{k==='width'?'↔':'↕'} <input style={{width:'6em'}} type="number" min={1} max={8192} value={picture[k]}
                onChange={e=>send({op:'media',id,update:true,picture:{...picture,[k]:e.target.valueAsNumber}})}/></label>)}</figcaption>}
    </figure>;
    if(!grid)return null;
    const apply=(grid:string[][])=>send({op:'media',id,update:true,grid});
    return <div className="grid-editor">
        {!disabled&&<div className="rich-tools">
            <button onClick={()=>apply([...grid,grid[0].map(()=>'')])}>+ {t.rowLabel}</button>
            <button disabled={grid.length<2} onClick={()=>apply(grid.slice(0,-1))}>− {t.rowLabel}</button>
            <button onClick={()=>apply(grid.map(r=>[...r,'']))}>+ {t.colLabel}</button>
            <button disabled={grid[0].length<2} onClick={()=>apply(grid.map(r=>r.slice(0,-1)))}>− {t.colLabel}</button>
        </div>}
        <table><tbody>{grid.map((row,i)=><tr key={i}>{row.map((s,j)=><td key={j}>
            <input readOnly={disabled} aria-label={(i+1)+','+(j+1)} value={s} onChange={e=>{
                const next=grid.slice();next[i]=row.slice();next[i][j]=e.target.value;apply(next);
            }}/>
        </td>)}</tr>)}</tbody></table>
    </div>;
}
