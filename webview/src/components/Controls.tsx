import { t } from '../i18n';
import { useEffect, useRef, useState } from 'react';
import type { Block, Control } from '../../../shared/model/Document';
import type { Edit } from '../../../shared/model/Editing';
import { nativePolicy, keyOf, persistentScope, type ControlScope, type ControlPolicy } from '../../../shared/model/ControlPolicy';
import { busy, type RuntimeState } from '../../../shared/protocol/Runtime';

const names = { slider:t.slider,comboBox:t.comboBox,checkBox:t.checkBox,editField:t.editField,button:t.button };
const scopes={none:t.noRun,cell:t.thisCell,section:t.thisSection,all:t.whole};
type Props = { block:Block; send:(edit:Edit)=>boolean; disabled:boolean; compact?:boolean;
    runtime?:RuntimeState; action:(index:number,policy?:ControlPolicy)=>void };
type Commit=(value:string,syncOnly?:boolean,gesture?:number)=>void;

function ScopeSelect({value}:{value:ControlScope}) {
    return <label>{t.scope}<select name="scope" defaultValue={value}>
        {Object.entries(scopes).map(([key,label])=><option key={key} value={key}>
            {label} · {persistentScope(key as ControlScope)?t.persist:t.temporary}
        </option>)}
    </select></label>;
}

function Field({value,disabled,commit}:{value:string;disabled:boolean;commit:Commit}) {
    const [draft,set]=useState(value);
    const leave=useRef<'commit'|'discard'|undefined>(undefined);
    useEffect(()=>set(value),[value]);
    return <input aria-label={t.inputValue} title={t.inputTip} disabled={disabled} value={draft}
        onChange={e=>set(e.target.value)}
        onBlur={()=>{
            if (leave.current!=='discard' && draft.trim() && draft!==value) commit(draft,leave.current!=='commit');
            else set(value);
            leave.current=undefined;
        }}
        onKeyDown={e=>{
            if (e.nativeEvent.isComposing || (e.key!=='Enter' && e.key!=='Escape')) return;
            e.preventDefault();
            leave.current=e.key==='Enter'?'commit':'discard';
            e.currentTarget.blur();
        }}/>;
}

let gestureId=0;
function Slider({c,disabled,commit,delay}:{c:Control;disabled:boolean;commit:Commit;delay:boolean}) {
    const d=c.data;
    const [draft,set]=useState<string>();
    const drag=useRef<number|undefined>(undefined);
    const finish=()=>{
        if (!drag.current) return;
        if (!delay && draft!==undefined && draft!==String(d.value)) commit(draft);
        drag.current=undefined;
        set(undefined);
    };
    return <><input type="range" aria-label={d.text||t.slider} min={d.minimum} max={d.maximum} step={d.step}
        value={draft??String(d.value)} disabled={disabled}
        onPointerDown={e=>{
            if (e.button!==0) return;
            drag.current=++gestureId;
            e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerUp={finish} onLostPointerCapture={finish} onBlur={finish}
        onPointerCancel={()=>{drag.current=undefined;set(undefined);}}
        onChange={e=>{
            const value=e.target.value;
            if (!drag.current || delay) commit(value,false,drag.current);
            else set(value);
        }}/><output>{draft??String(d.value)}</output></>;
}

export function Controls({block,send,disabled,compact,runtime,action}:Props) {
    const [adding,show] = useState(false);
    const [editing,configure] = useState(-1);
    const [type,choose] = useState<Control['type']>('slider');
    const id = block.id;
    const current=block.controls?.[editing];
    const getPolicy=(c:Control,i:number)=>runtime?.policies?.[keyOf(id,i)]??nativePolicy(c);
    const config=current && getPolicy(current,editing);
    return <div className="controls">
        {block.controls?.map((c,index)=>{
            const d=c.data, value=String(d.value);
            const policy=getPolicy(c,index);
            const title=scopes[policy.scope]+(persistentScope(policy.scope)?'':' · '+t.temporary);
            const commit:Commit=(value,syncOnly,gesture)=>send({op:'control',id,index,value,syncOnly,gesture});
            return <div className="control" key={index} title={title}>
                {c.type!=='button' && <span>{d.text || names[c.type]}</span>}
                {c.invalid ? <strong role="alert">{t.lost}</strong> :
                c.type==='button' ? <button className="primary native-run" title={title}
                    disabled={disabled||!runtime||busy(runtime.phase)||policy.scope==='none'}
                    onClick={()=>action(index)}>▷ {d.text||t.run}</button> :
                c.type==='slider' ? <Slider {...{c,disabled,commit}} delay={policy.trigger==='debounced'}/> :
                c.type==='checkBox' ? <input aria-label={d.text||t.checkBox} type="checkbox" checked={value==='true'}
                    disabled={disabled} onChange={e=>commit(String(e.target.checked))}/> :
                c.type==='comboBox' ? <select aria-label={d.text||t.comboBox} value={value} disabled={disabled} onChange={e=>commit(e.target.value)}>
                    {d.items?.map((item,i)=><option key={i} value={item.value}>{d.itemLabels?.[i] || item.label}</option>)}</select> :
                <Field value={value} disabled={disabled} commit={commit}/>}
                {!disabled && !compact && <>
                    {!c.invalid && <button className="gear" aria-label={t.controlSettings+' · '+d.text}
                        title={t.controlSettings+' · '+title} aria-expanded={editing===index}
                        onClick={()=>{show(false);configure(editing===index?-1:index);}}>⚙</button>}
                    <button className="detach" title={c.type==='button'?t.removeButton:t.detachTip}
                        aria-label={c.type==='button'?t.removeButton:t.detach}
                        onClick={()=>{configure(-1);send({op:'detach',id,index});}}>×</button>
                </>}
            </div>;
        })}
        {!disabled && !compact && <button className="add" onClick={()=>{configure(-1);show(!adding);}}>{adding?t.cancel:t.addControl}</button>}
        {!disabled && !compact && current && config && <form key={editing} className="policy" onSubmit={e=>{
            e.preventDefault();
            const data=new FormData(e.currentTarget);
            const scope=data.get('scope') as ControlScope;
            const label=String(data.get('label')).trim();
            const trigger=current.type==='slider'?(data.get('trigger')==='commit'?'commit':'debounced'):config.trigger;
            const persist=persistentScope(scope) && scope!==config.scope;
            if ((label!==current.data.text || persist) &&
                !send({op:'configure',id,index:editing,label,scope:persist?scope:undefined})) return;
            action(editing,{scope,trigger});
            configure(-1);
        }}>
            <label>{t.label}<input name="label" required defaultValue={current.data.text}/></label>
            <ScopeSelect value={config.scope}/>
            {current.type==='slider' && <label>{t.sliderTrigger} · {t.temporary}
                <select name="trigger" defaultValue={config.trigger}>
                    <option value="commit">{t.releaseSlider}</option>
                    <option value="debounced">{t.pauseSlider}</option>
                </select></label>}
            <button className="primary">{t.apply}</button>
            <button type="button" onClick={()=>configure(-1)}>{t.cancel}</button>
            <small>{!['Section','Nothing'].includes(current.data.executionModel??'')?t.unknownScope:t.scopeHelp}</small>
        </form>}
        {adding && !disabled && !compact && <form onSubmit={e=>{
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
            const scope=get('scope') as ControlScope;
            if (send({op:'attach',id,name:get('name'),scope:persistentScope(scope)?scope:'none',control:{type,data,start:0,end:0}})) {
                if (!persistentScope(scope)) action(block.controls?.length??0,{scope,trigger:type==='button'?'click':'commit'});
                show(false);
            }
        }}>
            <label>{t.controlType}<select value={type} onChange={e=>choose(e.target.value as Control['type'])}>
                {Object.entries(names).map(([key,n])=><option key={key} value={key}>{n}</option>)}
            </select></label>
            {type!=='button' && <label>{t.variableName}<input name="name" required defaultValue="param"/></label>}
            <label>{t.label}<input name="label" required key={type} defaultValue={type==='button'?t.run:t.param}/></label>
            <ScopeSelect value="section"/>
            {type!=='button' && <label>{t.initial}{type==='checkBox' ? <select name="value"><option>true</option><option>false</option></select> :
                <input name="value" key={type} required defaultValue={type==='slider'?'5':'1'}/>}</label>}
            {type==='slider' && <>{[['min',t.min,'0'],['max',t.max,'10'],['step',t.step,'1']].map(([key,n,val])=>
                <label key={key}>{n}<input name={key} type="number" step="any" required defaultValue={val}/></label>)}</>}
            {type==='comboBox' && <label>{t.options}<textarea name="items" required defaultValue={t.optionExample}/></label>}
            <button className="primary" type="submit">{t.insertControl}</button>
        </form>}
    </div>;
}
