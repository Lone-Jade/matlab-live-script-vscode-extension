import { useEffect, useState } from 'react';
import type { Block, Control } from '../../../shared/model/Document';
import type { Edit } from '../../../shared/model/Editing';

const names = { slider:'滑块',comboBox:'下拉框',checkBox:'复选框',editField:'输入框',button:'运行按钮' };
type Props = { block:Block; send:(edit:Edit)=>boolean; disabled:boolean };
function Field({value,disabled,commit}:{value:string;disabled:boolean;commit:(s:string)=>void}) {
    const [draft,set] = useState(value);
    useEffect(()=>set(value),[value]);
    return <input aria-label="输入框值" disabled={disabled} value={draft}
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
                {c.invalid ? <strong role="alert">定位失效，请撤销或解除绑定</strong> :
                c.type==='button' ? <button disabled>▷ 仅展示</button> :
                c.type==='slider' ? <><input aria-label={d.text} type="range" min={d.minimum} max={d.maximum}
                    step={d.step} value={value} disabled={disabled} onChange={e=>commit(e.target.value)}/><output>{value}</output></> :
                c.type==='checkBox' ? <input aria-label={d.text} type="checkbox" checked={value==='true'} disabled={disabled}
                    onChange={e=>commit(String(e.target.checked))}/> :
                c.type==='comboBox' ? <select aria-label={d.text} value={value} disabled={disabled} onChange={e=>commit(e.target.value)}>
                    {d.items?.map((item,i)=><option key={i} value={item.value}>{d.itemLabels?.[i] || item.label}</option>)}</select> :
                <Field value={value} disabled={disabled} commit={commit}/>}
                {!disabled && c.type!=='button' && <button className="detach" title="解除绑定，保留代码" aria-label="解除绑定"
                    onClick={()=>send({op:'detach',id,index})}>×</button>}
            </div>;
        })}
        {!disabled && <button className="add" onClick={()=>show(!adding)}>{adding?'取消':'+ 控件'}</button>}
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
            <label>类型<select value={type} onChange={e=>choose(e.target.value as Control['type'])}>
                {Object.entries(names).filter(([key])=>key!=='button').map(([key,n])=><option key={key} value={key}>{n}</option>)}
            </select></label>
            <label>变量名<input name="name" required defaultValue="param"/></label>
            <label>标签<input name="label" required defaultValue="参数"/></label>
            <label>初始值{type==='checkBox' ? <select name="value"><option>true</option><option>false</option></select> :
                <input name="value" key={type} required defaultValue={type==='slider'?'5':'1'}/>}</label>
            {type==='slider' && <>{[['min','最小值','0'],['max','最大值','10'],['step','步长','1']].map(([key,n,val])=>
                <label key={key}>{n}<input name={key} type="number" step="any" required defaultValue={val}/></label>)}</>}
            {type==='comboBox' && <label>每行一个选项，标签 | 值<textarea name="items" required defaultValue={'低 | 1\n高 | 2'}/></label>}
            <button className="primary" type="submit">插入到代码末尾</button>
        </form>}
    </div>;
}
