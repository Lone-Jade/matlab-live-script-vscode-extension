import {BlockState,ViewportManager,WindowBlock} from './components/Viewport';
import {RenderCache} from './components/RenderCache';
import {reveal,suggest} from './components/Language';
import type {LanguageResponse,Target} from '../../shared/protocol/Language';
type Report=Extract<LanguageResponse,{type:'issues'}>;
import { t } from './i18n';
import type { ControlPolicy } from '../../shared/model/ControlPolicy';
import type { Snapshot } from '../../shared/protocol/Runtime';
import { applyEdit, type Edit } from '../../shared/model/Editing';
import { busy, writableResults, type RuntimeRequest, type RuntimeState, type Scope, type CellResult } from '../../shared/protocol/Runtime';
import {LiveTask} from './components/LiveTask';
import { Controls } from './components/Controls';
import { Markdown } from './components/Markdown';
import { RichEditor } from './editors/RichEditor';
import {Media,MediaTools} from './editors/Media';
import {Navigator} from './components/Navigator';
import React, { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Block, Output, ReaderView } from '../../shared/model/Document';
import {patchAction,type Request,type Response} from '../../shared/protocol/EditorMessages';
import { CodeCell } from './components/CodeCell';
import './styles/reader.css';

type State = { hidden: boolean; folded: number[]; scroll: number };
declare function acquireVsCodeApi(): {
    getState(): State | undefined;
    setState(state: State): void;
    postMessage(message: Request|RuntimeRequest): void;
};
const api = acquireVsCodeApi();
const state = api.getState() ?? { hidden: false, folded: [], scroll: 0 };
function save(change: Partial<State>) {
    Object.assign(state, change);
    api.setState(state);
}
const paths = {
    code: 'M8 5 1 12l7 7m8-14 7 7-7 7M14 3l-4 18',
    expand: 'M6 9l6-6 6 6M6 15l6 6 6-6',
    refresh: 'M20 10a8.5 8.5 0 1 0-1 7M20 4v6h-6',
    copy: 'M9 9h12v12H9zM15 6V3H3v12h3',
    arrow: 'm5 9 7 7 7-7',
    minus: 'M5 12h14', plus: 'M5 12h14M12 5v14',
    lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3',
    output: 'm2 12 4 0 3-8 5 16 3-8h5',
    check: 'm4 13 5 5L20 6'
};
function Icon({ name }: { name: keyof typeof paths }) {
    return <svg width="16" height="16" aria-hidden="true" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>;
}
const images=new RenderCache(6*1024*1024,16);
function useZoom(key:string){
    const state=React.useContext(BlockState);
    const [zoom,set]=useState(()=>state?.zoom.get(key)??100);
    return [zoom,(n:number)=>{state?.zoom.set(key,n);set(n);}] as const;
}
function Figure({ item, id, revision }: { item: Extract<Output, { kind: 'figure' }>; id: number; revision: number }) {
    const ref = useRef<HTMLDivElement>(null);
    const [uri, setUri] = useState('');
    const [zoom, setZoom] = useZoom('saved'+id);
    const [error, setError] = useState(false);
    useEffect(() => {
        const key=revision+':'+id;
        const receive = ({ data }: MessageEvent<Response>) => {
            if (data.type === 'image' && data.revision === revision && data.id === id) {images.set(key,data.uri);setUri(data.uri);}
        };
        window.addEventListener('message', receive);
        const observer = new IntersectionObserver(entries => {
            if (!uri && entries.some(item => item.isIntersecting)) {
                observer.disconnect();
                const cached=images.get(key);
                if(cached)setUri(cached);
                else api.postMessage({ type: 'image', id, revision });
            }
        }, { rootMargin: '500px' });
        observer.observe(ref.current!);
        return () => { observer.disconnect(); window.removeEventListener('message', receive); };
    }, [revision, id]);
    return <figure>
        <figcaption><span>{t.figure} · {item.width} × {item.height}</span>
            <button aria-label={t.minus} disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}><Icon name="minus"/></button>
            <button title={t.reset} onClick={() => setZoom(100)}>{zoom}%</button>
            <button aria-label={t.plus} disabled={zoom >= 300} onClick={() => setZoom(zoom + 25)}><Icon name="plus"/></button>
        </figcaption>
        <div className="image" ref={ref}>
            {error ? <p>{t.invalid}</p> :
                <div style={{ width: 'min(' + item.width * zoom / 100 + 'px, ' + zoom + '%)', aspectRatio: String(item.width / item.height), maxHeight: uri ? undefined : '85vh' }}>
                    {uri && <img src={uri} alt={t.savedFigure+' ' + (id + 1)} onError={() => setError(true)} />}
                </div>}
        </div>
    </figure>;
}

function Outputs({ ids, view, revision, other = false }: {
    ids: number[]; view: ReaderView; revision: number; other?: boolean;
}) {
    if (!ids.length) return null;
    return <section className="results">
        <div className="result-label"><Icon name="output"/>{other ? t.extraOutputs : t.savedOutputs}</div>
        {ids.map(id => {
            const item = view.outputs[id];
            if (item.kind === 'text') return <pre key={id}>{item.text}</pre>;
            if (item.kind === 'figure') return <Figure key={id} {...{ id, item, revision }} />;
            return <p key={id} className="hint">{t.unknownOutput} · {item.type}</p>;
        })}
    </section>;
}
function TextBlock({ block }: { block: Block }) {
    if (block.kind === 'unknown' && block.content) return <p className="task">{block.content} · {t.displayOnly}</p>;
    if (block.kind === 'break') return <hr/>;
    const Tag = block.kind === 'title' ? 'h1' : block.kind === 'heading' ? 'h2' : block.kind === 'subheading' ? 'h3' : 'p';
    return <Tag>{block.runs.map((run, key) =>
        <span key={key} className={[run.bold && 'bold', run.italic && 'italic', run.link && 'link'].filter(Boolean).join(' ')}>{run.text}</span>)}
        {block.kind === 'unknown' && <small className="hint"> {t.unknownStyle} · {block.style}</small>}
    </Tag>;
}

type DocumentMessage = Extract<Response,{type:'document'}>;
function Plot({plot,open}:{plot:Snapshot;open:boolean}) {
    const {id,label} = plot;
    const ref = useRef<HTMLElement>(null);
    const [uri,setUri] = useState('');
    const [failed,setFailed] = useState(false);
    const [zoom,setZoom] = useZoom('live'+id);
    const request = (action:'load'|'show'|'save')=>api.postMessage({type:'plot',action,id});
    useEffect(()=>{
        const receive = ({data}:MessageEvent<Response>)=>{
            if (data.type==='plot' && data.id===id) setUri(data.uri);
        };
        window.addEventListener('message',receive);
        const observer = new IntersectionObserver(entries=>{
            if (entries.some(e=>e.isIntersecting)) {
                observer.disconnect();
                request('load');
            }
        },{rootMargin:'500px'});
        observer.observe(ref.current!);
        return ()=>{observer.disconnect();window.removeEventListener('message',receive);};
    },[id]);
    const caption = t.figure+' '+label;
    return <figure ref={ref}>
        <figcaption>
            <span>{caption}</span>
            <button disabled={!open} title={open?t.current:t.closed} onClick={()=>request('show')}>{t.show}</button>
            <button onClick={()=>request('save')}>{t.save}</button>
            <button aria-label={t.minus} disabled={zoom<=50} onClick={()=>setZoom(zoom-25)}><Icon name="minus"/></button>
            <button title={t.reset} onClick={()=>setZoom(100)}>{zoom}%</button>
            <button aria-label={t.plus} disabled={zoom>=300} onClick={()=>setZoom(zoom+25)}><Icon name="plus"/></button>
        </figcaption>
        <div className="image">
            {failed ? t.invalid : uri ?
                <div style={{width:'min('+zoom+'%, '+7.2*zoom+'px)'}}>
                    <img src={uri} alt={caption} onError={()=>setFailed(true)}/>
                </div> : t.loading}
        </div>
    </figure>;
}

function Result({result:r,runtime}:{result:CellResult;runtime:RuntimeState}) {
    const label = {running:t.Running,failed:t.failed,success:t.success,cancelled:t.cancelled}[r.status];
    return <section className={'results live '+r.status+(r.stale?' stale':'')}>
        <div className="result-label"><Icon name="output"/>{label}
            {r.status!=='running' && <span>{(r.elapsed/1000).toFixed(3)} s</span>}
            {r.stale && <span>{t.expired}</span>}
        </div>
        {r.issues?.map(issue=><p key={issue} className="warning">{t[issue]}</p>)}
        {r.figures?.map(plot=><Plot key={plot.id} plot={plot}
            open={runtime.phase==='Ready' && !!runtime.openFigures?.includes(plot.key)}/>)}
        {r.stdout && <pre>{r.stdout}</pre>}
        {r.truncated && <p className="warning">{t.textTruncated}</p>}
        {r.stderr && <pre className="warning">{r.stderr}</pre>}
        {r.error && !r.stderr.includes(r.error) && <pre role="alert">{r.error}</pre>}
    </section>;
}
function Reader({view,revision,copied,refresh,send,runtime,controlAction,report,jump}:DocumentMessage & {
    runtime?:RuntimeState;
    report?:Report; jump?:Target;
    controlAction:(id:number,index:number,policy?:ControlPolicy)=>void;
    copied:number; refresh:()=>void; send:(e:Edit)=>boolean;
}) {
    const [hidden,hide] = useState(state.hidden);
    const [problems,expand]=useState(false);
    const [finding,find]=useState(false);
    useEffect(()=>{
        function key(e:KeyboardEvent){
            if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='f'){e.preventDefault();e.stopPropagation();find(true);}
            if(e.key==='Escape')find(false);
        }
        window.addEventListener('keydown',key,true);
        return ()=>window.removeEventListener('keydown',key,true);
    },[]);
    const issues=React.useMemo(()=>{
        const map=new Map<number,Report['items']>();
        for(const i of report?.items??[]){
            if(!map.has(i.id)) map.set(i.id,[]);
            map.get(i.id)!.push(i);
        }
        return map;
    },[report]);
    const [folded,fold] = useState(state.folded);
    const [active,select] = useState(-1);
    const [editing,setEditing] = useState(-1);
    const [textMatch,matchText]=useState<Target>();
    const [drag,dragging] = useState<number>();
    const codes = view.blocks.filter(b=>b.kind==='code');
    const large=codes.length>100 || (view.byteLength??0)>1024*1024;
    const compact=!large && codes.length>5;
    const viewport=React.useMemo(()=>large?new ViewportManager():compact?new ViewportManager(0.15):undefined,[large,compact]);
    const running = !!runtime && busy(runtime.phase);
    function run(scope:Scope,id=-1) {
        if (!running && !view.readOnly) api.postMessage({type:'run',scope,id,revision});
    }
    useEffect(()=>{
        function shortcut(event:KeyboardEvent) {
            if (event.isComposing || event.key!=='Enter' || !(event.target instanceof Element) ||
                !event.target.closest('.cell .cm-content') || (!event.ctrlKey && !event.shiftKey)) return;
            const id = Number(event.target.closest('article')?.id.slice(6));
            event.preventDefault();
            event.stopPropagation();
            if (running || view.readOnly) return;
            run(event.ctrlKey && event.altKey?'all':event.ctrlKey && event.shiftKey?'section':'cell',id);
            if (!event.ctrlKey && event.shiftKey) {
                const next = codes[codes.findIndex(b=>b.id===id)+1];
                if (next) {
                    fold(folded.filter(k=>k!==next.id));
                    window.dispatchEvent(new CustomEvent('focusBlock',{detail:{id:next.id,md:false}}));
                }
            }
        }
        window.addEventListener('keydown',shortcut,true);
        return ()=>window.removeEventListener('keydown',shortcut,true);
    });
    // A frame can fire before React commits a distant, previously unmounted
    // cell. Child layout effects register CodeMirror before this effect runs.
    const [destination,arrive]=useState<{id:number;target?:Target}>();
    useLayoutEffect(()=>{
        if(!destination)return;
        const el=document.getElementById('block-'+destination.id);
        if(destination.target&&el?.querySelector('.cell .cm-content'))return reveal(destination.target);
        el?.scrollIntoView({block:'center'});
        el?.querySelector<HTMLElement>('.cm-content')?.focus();
    },[destination]);
    function navigate(target:Target){
        hide(false);select(target.id);fold(old=>old.filter(id=>id!==target.id));
        const block=view.blocks.find(b=>b.id===target.id);
        if(target.length&&block?.markdown!==undefined&&!block.locked&&!view.readOnly){
            setEditing(target.id);
            matchText({...target});
        }else matchText(undefined);
        arrive({id:target.id,target});
    }
    useEffect(()=>{if(jump) navigate(jump);},[jump]);
    const toggle = (id:number)=>fold(folded.includes(id)?folded.filter(n=>n!==id):[...folded,id]);
    const insert = (kind:'text'|'code'|'break')=>{
        const id = view.blocks.some(b=>b.id===active) ? active : view.blocks.at(-1)?.id ?? -1;
        if (send({op:'insert',id,kind})) {
            if (kind==='code') hide(false);
        }
    };
    useLayoutEffect(()=>{
        const y = state.scroll;
        const frame = requestAnimationFrame(()=>window.scrollTo(0,y));
        const scroll = ()=>save({scroll:window.scrollY});
        window.addEventListener('scroll',scroll,{passive:true});
        return ()=>{cancelAnimationFrame(frame);window.removeEventListener('scroll',scroll);};
    },[]);
    useEffect(()=>save({hidden,folded}),[hidden,folded]);
    useEffect(()=>{
        function focus(event:Event) {
            const {detail} = event as CustomEvent<{id:number;md:boolean}>;
            const {id,md} = detail;
            select(id); setEditing(md?id:-1);
            arrive({id});
        }
        window.addEventListener('focusBlock',focus);
        return ()=>window.removeEventListener('focusBlock',focus);
    },[]);
    let ordinal = 0;
    return <>
        <header><div className="tools">
            {view.readOnly ? <span title={view.readOnly} className="read"><Icon name="lock"/>{t.ro}</span> : <>
                <button className="primary" onClick={()=>insert('code')}><Icon name="plus"/>{t.code}</button>
                <button onClick={()=>insert('text')}><Icon name="plus"/>Markdown</button>
                <MediaTools id={view.blocks.some(b=>b.id===active)?active:view.blocks.at(-1)?.id??-1} send={send}/>
                <button onClick={()=>insert('break')}><Icon name="plus"/>{t.section}</button>
                <span className="divider"/>
                <button className="run" disabled={running || !codes.length} title="Ctrl+Alt+Enter" onClick={()=>run('all')}>▷ {t.runAll}</button>
                <button disabled={(!running && !runtime?.pendingControl) || runtime?.phase==='Stopping'} onClick={()=>api.postMessage({type:'stop'})}>■ {t.stop}</button>
                {writableResults(view.release,view.release)&&<button onClick={()=>api.postMessage({type:'convert',revision})}>{t.convert}</button>}
                {writableResults(view.release,view.release) && <button className="save-results"
                    title={runtime?.release && runtime.release!==view.release?t.noNativeResults:undefined}
                    disabled={!writableResults(view.release,runtime?.release) || running || runtime?.pendingControl || !Object.values(runtime?.results??{}).some(r=>
                        !r.stale && (r.status==='success'||r.status==='failed') && !!(r.stdout||r.stderr||r.error||r.figures?.length))}
                    onClick={()=>api.postMessage({type:'saveResults',revision})}>{t.saveResults}</button>}
                <span className="divider"/>
            </>}
            <button className="check" onClick={()=>{expand(true);api.postMessage({type:'check',revision});}}>{t.checkCode}</button>
            <button aria-expanded={finding} onClick={()=>find(!finding)}>{t.docFind}</button>
            <button className="issue-count" aria-expanded={problems} onClick={()=>expand(!problems)}>
                {t.problems} <b>{report?.items.length??0}</b>
            </button>
            {runtime && !view.readOnly && <button className="auto" role="switch" aria-checked={!!runtime.autoRun}
                title={t.autoHint} onClick={()=>api.postMessage({type:'autoRun',revision,enabled:!runtime.autoRun})}>
                <span aria-hidden="true"/>{t.autoControls} · {runtime.autoRun?t.on:t.off}</button>}
            {runtime?.pendingControl && <small role="status">{t.pendingControl}</small>}
            <button disabled={!codes.length} onClick={()=>hide(!hidden)}><Icon name="code"/>{hidden?t.showCode:t.hideCode}</button>
            <button disabled={!folded.length && !hidden} onClick={()=>{fold([]);hide(false);}}><Icon name="expand"/>{t.expandAll}</button>
            <button title={t.reread} aria-label={t.refresh} onClick={refresh}><Icon name="refresh"/><span className="long">{t.refresh}</span></button>
            {runtime ? <button className="release" title={t.runtime} onClick={()=>api.postMessage({type:'showRuntime'})}>
                {runtime.release || 'MATLAB'} · {t[runtime.phase]}</button> :
                <span className="release" title={view.version}>{view.release}</span>}
        </div>
        {finding&&<Navigator {...{view,send,navigate}}/>}
        {problems && <section className="problems" aria-label={t.problems}>
            <small role="status">{report?.status??t.checking}{report && !report.items.length && report.status!==t.checking && ' · '+t.noIssues}</small>
            {report?.items.map((i,n)=><button key={n} data-severity={i.severity} onClick={()=>navigate(i)}>
                <b>{i.severity==='error'?'⊗':i.severity==='warning'?'△':'ⓘ'}</b>
                <span>MATLAB {String(i.ordinal).padStart(2,'0')} · L{i.line+1}:{i.column+1}</span>
                {i.message}<small>{i.source} · {i.code}</small>
            </button>)}
        </section>}
        </header>
        <main>
            {runtime?.message && <div className="guard" role="status">{runtime.message}</div>}
            {view.copyOnly && <div className="guard">{view.copyOnly} · {t.keepOriginal}
                <button onClick={()=>api.postMessage({type:'saveCopy'})}>{t.saveCopy}</button></div>}
            {view.readOnly && <small className="hint">{view.readOnly}</small>}
            {hidden && !codes.some(b=>b.controls?.length) && !view.outputs.length && codes.length===view.blocks.length && <p>{t.hidden}</p>}
            {view.blocks.map((block,index)=>{
                const {id,kind,markdown} = block;
                if(block.taskHeader)return null;
                const open = !folded.includes(id);
                const disabled = !!view.readOnly || !!block.locked;
                const change = (text:string)=>send({op:'change',id,text});
                const isCode = kind==='code';
                if (isCode) ordinal++;
                const action=(index:number,policy?:ControlPolicy)=>controlAction(id,index,policy);
                const number=ordinal;
                const estimate=(isCode?(hidden?block.controls?.length?60:1:open?80+22*block.content.split('\n').length:62):54)
                    +block.outputIds.reduce((n,i)=>n+(view.outputs[i]?.kind==='figure'?view.outputs[i].height+70:80),0);
                return <WindowBlock key={id} manager={viewport} preview={isCode && !hidden && open?block.content:undefined} initial={compact?number<3:index<8} estimate={estimate}
                    pin={id===active||id===editing||id===drag}>{()=><>
                    {block.task&&<LiveTask task={block.task} {...{id,send,disabled,running}} run={()=>run('cell',id)}/>}
                    {isCode && hidden && !!block.controls?.length && <div className="compact-controls">
                        <Controls compact {...{block,send,disabled,runtime,action}}/>
                    </div>}
                    {(!isCode || !hidden) && <article id={'block-'+id} className={active===id?'selected':''}
                        onMouseDown={()=>select(id)} onFocus={()=>select(id)}
                        onDragOver={e=>{if (drag!=null) e.preventDefault();}}
                        onDrop={e=>{if (drag!=null) {e.preventDefault();send({op:'move',id:drag,to:index});dragging(undefined);}}}>
                        {!disabled && !block.task && <div className="actions">
                            <button draggable title={t.drag} onDragStart={e=>{dragging(id);e.dataTransfer.setData('text/plain','');}}
                                onDragEnd={()=>dragging(undefined)}>⠿</button>
                            <button aria-label={t.up} disabled={!index} onClick={()=>send({op:'move',id,to:index-1})}>↑</button>
                            <button aria-label={t.down} disabled={index===view.blocks.length-1} onClick={()=>send({op:'move',id,to:index+1})}>↓</button>
                            <button aria-label={t.duplicate} onClick={()=>send({op:'duplicate',id})}><Icon name="copy"/></button>
                            <button aria-label={t.remove} disabled={view.blocks.length===1} onClick={()=>send({op:'remove',id})}>×</button>
                        </div>}
                        {isCode ? <section className="cell">
                            <div className="bar">
                                <button aria-expanded={open} onClick={()=>toggle(id)}><Icon name="arrow"/>MATLAB
                                    <span className="count">{String(number).padStart(2,'0')}</span></button>
                                {!open && <span className="summary">{block.content.trim().split('\n',1)[0]}</span>}
                                {!disabled && <>
                                    {!block.task&&<button className="run" disabled={running} title="Ctrl+Enter" onClick={()=>run('cell',id)}>▷ {t.run}</button>}
                                    <button disabled={running} title="Ctrl+Shift+Enter" onClick={()=>run('section',id)}>{t.runSection}</button>
                                </>}
                                <button className="copy" onClick={()=>api.postMessage({type:'copy',id,revision})}>
                                    <Icon name={copied===id?'check':'copy'}/>{copied===id?t.copied:t.copyCode}</button>
                            </div>
                            {open && <>
                                {!block.task&&<Controls {...{block,send,disabled,runtime,action}}/>}
                                <CodeCell language={!block.locked&&!block.task?{id,revision,send:m=>api.postMessage(m)}:undefined}
                                    issues={issues.get(id)} content={block.content} onChange={disabled||block.task?undefined:change}/>
                            </>}
                        </section> : markdown!==undefined ? <>
                            {!disabled && editing===id ?
                                <RichEditor source={markdown} change={change} match={textMatch?.id===id?textMatch:undefined}
                                    close={()=>{setEditing(-1);matchText(undefined);}}/> :
                            <div tabIndex={disabled?-1:0} className={disabled?'':'editable'} onClick={()=>{if (!disabled) setEditing(id);}}
                                onKeyDown={e=>{if (!disabled && e.key==='Enter') setEditing(id);}}>
                                <Markdown source={markdown}/>
                            </div>}
                        </> : block.picture||block.grid ? <Media {...{block,disabled,send}}/> : <TextBlock block={block}/>}
                        {block.locked && !block.content.startsWith('Live Task') && <small className="hint">{block.locked}</small>}
                    </article>}
                    {runtime?.results[id] && <Result result={runtime.results[id]} runtime={runtime}/>}
                    <Outputs ids={block.outputIds} {...{view,revision}}/>
                </>}</WindowBlock>;
            })}
            <Outputs ids={view.unassigned} {...{view,revision}} other/>
            {view.diagnostics.map(text=><p className="hint" key={text}>{text}</p>)}
        </main>
    </>;
}

function App() {
    const [report,setReport]=useState<Report>();
    const [jump,setJump]=useState<Target>();
    const [doc,setDoc] = useState<DocumentMessage>();
    const [runtime,setRuntime] = useState<RuntimeState>();
    const current = useRef<DocumentMessage|undefined>(undefined);
    const sequence = useRef(0);
    const pending = useRef<number|undefined>(undefined);
    const [error,setError] = useState('');
    const [notice,setNotice] = useState('');
    const [copied,setCopied] = useState(-1);
    useEffect(()=>{
        let timer:number,confirmed=-1;
        const panel=document.getElementById('root')!.dataset.panel!;
        function recover(){
            confirmed=-1;
            pending.current=undefined;
            current.current=undefined;
            api.postMessage({type:'ready'});
        }
        function receive({data}:MessageEvent<Response>) {
            if(data.type==='suggest') suggest(data);
            else if(data.type==='issues'){if(data.revision===current.current?.revision) setReport(data);}
            else if(data.type==='jump'){if(data.revision===current.current?.revision) setJump(data.target);}
            else if (data.type==='runtime') setRuntime(data.state);
            else if(data.type==='patch'){
                const d=current.current;
                if(!d)return;
                const action=patchAction(data,confirmed,d.revision,panel,pending.current);
                if(action==='reload')return recover();
                confirmed=data.revision;
                if(action==='ack'){
                    if(pending.current===data.ack)pending.current=undefined;
                    return;
                }
                try {
                    const blocks=applyEdit(d.view.blocks,data.edit,d.nextId);
                    current.current={...d,revision:data.revision,view:{...d.view,blocks}};
                    setDoc(current.current);
                } catch {recover();}
            }
            else if (data.type==='document') {
                confirmed=data.revision;
                if (data.origin===document.getElementById('root')!.dataset.panel && data.ack!=null &&
                    data.ack<sequence.current && data.revision<(current.current?.revision ?? 0)) return;
                pending.current = undefined;
                current.current = data;
                setDoc(data);setError('');setNotice('');setCopied(-1);
            } else if (data.type==='error') {
                current.current = undefined;setError(data.text);setDoc(undefined);setNotice('');
            } else if (data.type==='notice') setNotice(data.text);
            else if (data.type==='copied') {
                setCopied(data.id); window.clearTimeout(timer);
                timer = window.setTimeout(()=>setCopied(-1),1400);
            }
        }
        window.addEventListener('message',receive);
        api.postMessage({type:'ready'});
        return ()=>{ window.removeEventListener('message',receive); window.clearTimeout(timer); };
    },[]);
    function send(edit:Edit) {
        const d = current.current;
        if (!d) return false;
        try {
            const blocks = applyEdit(d.view.blocks,edit,d.nextId);
            const added = blocks.length>d.view.blocks.length;
            const next = {...d,view:{...d.view,blocks},revision:d.revision+1,nextId:d.nextId+Number(added)};
            current.current = next;
            setDoc(next);
            api.postMessage({type:'edit',revision:d.revision,edit,sequence:++sequence.current,parent:pending.current});
            pending.current = sequence.current;
            if (added) window.dispatchEvent(new CustomEvent('focusBlock',{detail:{id:d.nextId,md:edit.op==='insert'&&edit.kind==='text'}}));
            return true;
        } catch(e) {setNotice((e as Error).message);return false;}
    }
    function controlAction(id:number,index:number,policy?:ControlPolicy) {
        const revision=current.current?.revision;
        if (revision!==undefined) api.postMessage(policy?{type:'policy',id,index,revision,policy}:{type:'button',id,index,revision});
    }
    function refresh(){ setNotice(t.refreshing); api.postMessage({type:'refresh'}); }
    return <>
        {notice && <aside role="status" onClick={()=>setNotice('')}>{notice}</aside>}
        {doc ? <Reader {...doc} report={report?.revision===doc.revision?report:undefined} jump={jump} {...{copied,refresh,send,runtime,controlAction}}/> :
            <main>{error ? <div role="alert"><h2>{t.previewError}</h2><p>{error}</p>
                <button onClick={refresh}><Icon name="refresh"/>{t.retry}</button></div> : t.reading}</main>}
    </>;
}
createRoot(document.getElementById('root')!).render(<App/>);
