import { t } from '../i18n';
import { useEffect, useState } from 'react';
import type { Block, Control } from '../../../shared/model/Document';
import type { Edit } from '../../../shared/model/Editing';

const names = { slider:t.slider,comboBox:t.comboBox,checkBox:t.checkBox,editField:t.editField,button:t.button };
type Props = { block:Block; send:(edit:Edit)=>boolean; disabled:boolean };
function Field({value,disabled,commit}:{value:string;disabled:boolean;commit:(s:string)=>void}) {
    const [draft,set] = useState(value);
    useEffect(()=>set(value),[value]);
    return <input aria-label={t.inputValue} disabled={disabled} value={draft}
        onChange={e=>{
            const next = e.target.value;
            set(next);
            if (next.trim()) commit(next);
        }} onBlur={()=>{ if (!draft.trim()) set(value); }}
        onKeyDown={e=>{ if (e.key==='Enter') e.currentTarget.blur(); if (e.key==='Escape') set(value); }}/>;
}

export function Controls({block,send,disabled}:Props) {
    const [adding,show] = useState(false);
    const [type,choose] = useState<Control['type']>('slider');
    const id = block.id;
    return <div className="controls">
        {block.controls?.map((c,index)=>{
            const d = c.data, value = String(d.value);
            const commit = (value:string)=>send({op:'control',id,index,value});
            return <div className="control" key={index}>
                <span>{d.text || names[c.type]}</span>
                {c.invalid ? <strong role="alert">{t.lost}</strong> :
                c.type==='button' ? <button disabled>▷ {t.displayOnly}</button> :
                c.type==='slider' ? <><input aria-label={d.text || names[c.type]} type="range" min={d.minimum} max={d.maximum}
                    step={d.step} value={value} disabled={disabled} onChange={e=>commit(e.target.value)}/><output>{value}</output></> :
                c.type==='checkBox' ? <input aria-label={d.text || names[c.type]} type="checkbox" checked={value==='true'} disabled={disabled}
                    onChange={e=>commit(String(e.target.checked))}/> :
                c.type==='comboBox' ? <select aria-label={d.text || names[c.type]} value={value} disabled={disabled} onChange={e=>commit(e.target.value)}>
                    {d.items?.map((item,i)=><option key={i} value={item.value}>{d.itemLabels?.[i] || item.label}</option>)}</select> :
                <Field value={value} disabled={disabled} commit={commit}/>}
                {!disabled && c.type!=='button' && <button className="detach" title={t.detachTip} aria-label={t.detach}
                    onClick={()=>send({op:'detach',id,index})}>×</button>}
            </div>;
        })}
        {!disabled && <button className="add" onClick={()=>show(!adding)}>{adding?t.cancel:t.addControl}</button>}
        {adding && !disabled && <form onSubmit={e=>{
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            const get = (key:string)=>String(form.get(key) ?? '').trim();
            const data:Control['data'] = {text:get('label'),value:get('value')};
            if (type==='slider') Object.assign(data,{minimum:Number(get('min')),maximum:Number(get('max')),step:Number(get('step'))});
            if (type==='comboBox') {
                const pairs = get('items').split('\n').filter(s=>s.trim()).map(s=>s.split('|').map(x=>x.trim()));
                data.items = pairs.map(([label,value])=>({label,value:value ?? label}));
                data.itemLabels = pairs.map(([label])=>label);
            }
            if (send({op:'attach',id,name:get('name'),control:{type,data,start:0,end:0}})) show(false);
        }}>
            <label>{t.controlType}<select value={type} onChange={e=>choose(e.target.value as Control['type'])}>
                {Object.entries(names).filter(([key])=>key!=='button').map(([key,n])=><option key={key} value={key}>{n}</option>)}
            </select></label>
            <label>{t.variableName}<input name="name" required defaultValue="param"/></label>
            <label>{t.label}<input name="label" required defaultValue={t.param}/></label>
            <label>{t.initial}{type==='checkBox' ? <select name="value"><option>true</option><option>false</option></select> :
                <input name="value" key={type} required defaultValue={type==='slider'?'5':'1'}/>}</label>
            {type==='slider' && <>{[['min',t.min,'0'],['max',t.max,'10'],['step',t.step,'1']].map(([key,n,val])=>
                <label key={key}>{n}<input name={key} type="number" step="any" required defaultValue={val}/></label>)}</>}
            {type==='comboBox' && <label>{t.options}<textarea name="items" required defaultValue={t.optionExample}/></label>}
            <button className="primary" type="submit">{t.insertControl}</button>
        </form>}
    </div>;
}
