import React, { useEffect, useLayoutEffect, useState, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import type { Block, Output, ReaderView } from '../../shared/model/Document';
import type { Request, Response } from '../../shared/protocol/EditorMessages';
import { CodeCell } from './components/CodeCell';
import './styles/reader.css';

type State = { hidden: boolean; folded: number[]; scroll: number };
declare function acquireVsCodeApi(): {
    getState(): State | undefined;
    setState(state: State): void;
    postMessage(message: Request): void;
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
function Figure({ item, id, revision }: { item: Extract<Output, { kind: 'figure' }>; id: number; revision: number }) {
    const ref = useRef<HTMLDivElement>(null);
    const [uri, setUri] = useState('');
    const [zoom, setZoom] = useState(100);
    const [error, setError] = useState(false);
    useEffect(() => {
        const receive = ({ data }: MessageEvent<Response>) => {
            if (data.type === 'image' && data.revision === revision && data.id === id) setUri(data.uri);
        };
        window.addEventListener('message', receive);
        const observer = new IntersectionObserver(entries => {
            if (entries.some(item => item.isIntersecting)) {
                observer.disconnect();
                api.postMessage({ type: 'image', id, revision });
            }
        }, { rootMargin: '500px' });
        observer.observe(ref.current!);
        return () => { observer.disconnect(); window.removeEventListener('message', receive); };
    }, [revision, id]);
    return <figure>
        <figcaption><span>Figure · {item.width} × {item.height}</span>
            <button aria-label="缩小图形" disabled={zoom <= 50} onClick={() => setZoom(zoom - 25)}><Icon name="minus"/></button>
            <button title="恢复原始大小" onClick={() => setZoom(100)}>{zoom}%</button>
            <button aria-label="放大图形" disabled={zoom >= 300} onClick={() => setZoom(zoom + 25)}><Icon name="plus"/></button>
        </figcaption>
        <div className="image" ref={ref}>
            {error ? <p>图形数据无法解码。</p> :
                <div style={{ width: 'min(' + item.width * zoom / 100 + 'px, ' + zoom + '%)', aspectRatio: String(item.width / item.height), maxHeight: uri ? undefined : '85vh' }}>
                    {uri && <img src={uri} alt={'历史图形 ' + (id + 1)} onError={() => setError(true)} />}
                </div>}
        </div>
    </figure>;
}

function Outputs({ ids, view, revision, other = false }: {
    ids: number[]; view: ReaderView; revision: number; other?: boolean;
}) {
    if (!ids.length) return null;
    return <section className="results">
        <div className="result-label"><Icon name="output"/>{other ? '其他历史输出 · 未确定对应代码' : '历史输出'}</div>
        {ids.map(id => {
            const item = view.outputs[id];
            if (item.kind === 'text') return <pre key={id}>{item.text}</pre>;
            if (item.kind === 'figure') return <Figure key={id} {...{ id, item, revision }} />;
            return <p key={id} className="hint">暂不支持此输出 · {item.type}</p>;
        })}
    </section>;
}
function TextBlock({ block }: { block: Block }) {
    if (block.kind === 'break') return <hr/>;
    const Tag = block.kind === 'title' ? 'h1' : block.kind === 'heading' ? 'h2' : block.kind === 'subheading' ? 'h3' : 'p';
    return <Tag>{block.runs.map((run, key) =>
        <span key={key} className={[run.bold && 'bold', run.italic && 'italic', run.link && 'link'].filter(Boolean).join(' ')}>{run.text}</span>)}
        {block.kind === 'unknown' && <small className="hint"> 暂不支持此格式 · {block.style}</small>}
    </Tag>;
}

function Reader({ view, revision, copied, refresh }: {
    view: ReaderView; revision: number; copied: number; refresh: () => void;
}) {
    const [hidden, hide] = useState(state.hidden);
    const [folded, fold] = useState(state.folded);
    const codes = view.blocks.filter(b => b.kind === 'code');
    const toggle = (id: number) => fold(folded.includes(id) ? folded.filter(n => n !== id) : [...folded, id]);
    useLayoutEffect(() => {
        const y = state.scroll;
        const frame = requestAnimationFrame(() => window.scrollTo(0, y));
        const scroll = () => save({ scroll: window.scrollY });
        window.addEventListener('scroll', scroll, { passive: true });
        return () => { cancelAnimationFrame(frame); window.removeEventListener('scroll', scroll); };
    }, []);
    useEffect(() => save({ hidden, folded }), [hidden, folded]);
    let ordinal = 0;
    return <>
        <header><div className="tools">
            <span className="read"><Icon name="lock"/>只读</span>
            <button disabled={!codes.length} onClick={() => hide(!hidden)}><Icon name="code"/>{hidden ? '显示代码' : '隐藏代码'}</button>
            <button disabled={!folded.length && !hidden} onClick={() => { fold([]); hide(false); }}><Icon name="expand"/>展开全部</button>
            <button title="重新读取文件" aria-label="刷新" onClick={refresh}><Icon name="refresh"/><span className="long">刷新</span></button>
            <span className="release" title={view.version}>{view.release}</span>
        </div></header>
        <main>
            {!view.blocks.length && <p className="hint">这份 Live Script 没有正文。</p>}
            {hidden && !view.outputs.length && codes.length === view.blocks.length && <p>代码已隐藏。选择“显示代码”查看内容。</p>}
            {view.blocks.map(block => {
                const id = block.id;
                if (block.kind !== 'code') return <TextBlock key={id} block={block}/>;
                const open = !folded.includes(id);
                ordinal++;
                return <React.Fragment key={id}>
                    {!hidden && <section className="cell">
                        <div className="bar">
                            <button aria-expanded={open} onClick={() => toggle(id)}>
                                <Icon name="arrow"/>MATLAB <span className="count">{String(ordinal).padStart(2, '0')}</span>
                            </button>
                            {!open && <span className="summary">{block.content.trim().split('\n', 1)[0]}</span>}
                            <button className="copy" onClick={() => api.postMessage({ type: 'copy', id, revision })}>
                                <Icon name={copied === id ? 'check' : 'copy'}/>{copied === id ? '已复制' : '复制'}
                            </button>
                        </div>
                        {open && <CodeCell content={block.content}/>}
                    </section>}
                    <Outputs ids={block.outputIds} {...{ view, revision }}/>
                </React.Fragment>;
            })}
            <Outputs ids={view.unassigned} {...{ view, revision }} other/>
            {view.diagnostics.map((text, i) => <p className="hint" key={i}>{text}</p>)}
        </main>
    </>;
}

function App() {
    const [doc, setDoc] = useState<Extract<Response, {type:'document'}>>();
    const [error, setError] = useState('');
    const [notice, setNotice] = useState('');
    const [copied, setCopied] = useState(-1);
    useEffect(() => {
        let revision = 0;
        let timer: number;
        function receive({ data }: MessageEvent<Response>) {
            if (data.type === 'document') {
                revision = data.revision;
                setDoc(data); setError(''); setNotice(''); setCopied(-1);
            } else if (data.type === 'error') {
                setError(data.text); setNotice(''); setDoc(undefined);
            } else if (data.type === 'notice') setNotice(data.text);
            else if (data.type === 'copied' && revision === data.revision) {
                setCopied(data.id);
                window.clearTimeout(timer);
                timer = window.setTimeout(() => setCopied(-1), 1400);
            }
        }
        window.addEventListener('message', receive);
        api.postMessage({ type: 'ready' });
        return () => { window.removeEventListener('message', receive); window.clearTimeout(timer); };
    }, []);
    function refresh() { setNotice('正在刷新…'); api.postMessage({ type: 'refresh' }); }
    return <>
        {notice && <aside role="status">{notice}</aside>}
        {doc ? <Reader key={doc.revision} {...doc} {...{ copied, refresh }}/> :
            <main>{error ? <div role="alert"><h2>无法预览 Live Script</h2><p>{error}</p>
                <button onClick={refresh}><Icon name="refresh"/>重新读取</button></div> : '正在读取 Live Script…'}</main>}
    </>;
}
createRoot(document.getElementById('root')!).render(<App/>);
