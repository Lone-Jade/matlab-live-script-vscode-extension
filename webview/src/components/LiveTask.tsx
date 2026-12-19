import React from 'react';
import {methods,type LiveTask as Model,type TaskChange} from '../../../shared/model/LiveTask';
import type {Edit} from '../../../shared/model/Editing';
import {t} from '../i18n';

interface Props {
    id:number;task:Model;disabled:boolean;send:(edit:Edit)=>boolean;
    run:()=>void;running:boolean;
}
export function LiveTask({id,task,disabled,send,run,running}:Props) {
    const {input,column,method,amount,kind}=task;
    const change=(delta:Partial<TaskChange>)=>send({op:'task',id,change:{input,column,method,amount,...delta}});
    const onKey=(e:React.KeyboardEvent<HTMLInputElement>)=>{
        if(e.nativeEvent.isComposing)return;
        if(e.key==='Escape')e.currentTarget.value=e.currentTarget.defaultValue;
        if(e.key==='Enter'||e.key==='Escape')e.currentTarget.blur();
    };
    return <section className="live-task" aria-label={t.taskNames[kind]}>
        <header><strong>{t.taskNames[kind]}</strong>
            <button type="button" disabled={disabled||running} onClick={run}>▷ {t.run}</button>
        </header>
        <fieldset disabled={disabled}>
            <label>{t.taskInput}
                <input key={input} defaultValue={input} maxLength={63} onKeyDown={onKey} onBlur={e=>{
                    if(e.target.value!==input&&!change({input:e.target.value}))e.target.value=input;
                }}/>
            </label>
            {column&&<label>{t.taskColumn}
                <select value={column} onChange={e=>change({column:e.target.value})}>
                    {task.columns.map(c=><option key={c}>{c}</option>)}
                </select>
            </label>}
            <label>{t.taskMethod}
                <select value={method} onChange={e=>change({method:e.target.value})}>
                    {methods[kind].map(m=><option key={m} value={m}>{t.taskMethods[m]}</option>)}
                </select>
            </label>
            {(kind==='SmoothData'||kind==='RemoveTrends')&&<label>{kind==='SmoothData'?t.taskWindow:t.taskDegree}
                <input type="number" min={1} max={kind==='SmoothData'?10000:2} key={amount}
                    defaultValue={amount} onKeyDown={onKey} onBlur={e=>{
                        const n=e.target.valueAsNumber;
                        if(n!==amount&&!change({amount:n}))e.target.value=String(amount);
                    }}/>
            </label>}
        </fieldset>
        <div className="task-outputs">{t.taskOutput} {task.outputs.map(o=><code key={o}>{o}</code>)}</div>
        {kind==='CleanMissingData'&&method==='remove'&&
            <div className="hint">{column?t.taskRows:t.taskMask} <code>{task.outputs[1]}</code></div>}
    </section>;
}
