import React,{createContext,useLayoutEffect,useRef,useState} from 'react';

export interface BlockViewState {
    height?:number;
    selection?:{anchor:number;head:number};
    horizontal?:number;
    zoom:Map<string,number>;
}
export const BlockState=createContext<BlockViewState|undefined>(undefined);

// One pair of observers per reader. Chromium's native scroll anchoring keeps
// the visible block fixed while measured placeholders above it change size.
export class ViewportManager {
    constructor(private readonly overscan=1) {}
    private nodes=new Map<Element,{state:BlockViewState;show:(value:boolean)=>void}>();
    private observer?:IntersectionObserver;
    private sizes=new ResizeObserver(entries=>{
        for(const e of entries){
            const node=this.nodes.get(e.target);
            if(node && e.target.hasAttribute('data-live')) node.state.height=e.contentRect.height;
        }
    });
    private reset=()=>{
        this.observer?.disconnect();
        this.observer=new IntersectionObserver(entries=>{
            for(const e of entries) this.nodes.get(e.target)?.show(e.isIntersecting);
        },{rootMargin:Math.round(innerHeight*this.overscan)+'px 0px'});
        for(const el of this.nodes.keys()) this.observer.observe(el);
    };
    watch(el:Element,state:BlockViewState,show:(value:boolean)=>void){
        if(!this.nodes.size){
            this.reset();
            window.addEventListener('resize',this.reset);
        }
        this.nodes.set(el,{state,show});
        this.observer!.observe(el);
        this.sizes.observe(el);
        return ()=>{
            this.nodes.delete(el);
            this.observer?.unobserve(el);
            this.sizes.unobserve(el);
            if(!this.nodes.size){
                this.observer?.disconnect();
                this.sizes.disconnect();
                window.removeEventListener('resize',this.reset);
            }
        };
    }
}
export function WindowBlock({manager,pin,initial,estimate,preview,children}:{
    manager?:ViewportManager;pin:boolean;initial:boolean;estimate:number;preview?:string;children:()=>React.ReactNode
}){
    const ref=useRef<HTMLDivElement>(null);
    const state=useRef<BlockViewState>({zoom:new Map()}).current;
    const [near,show]=useState<boolean|'preview'>(initial);
    const [focused,focus]=useState(false);
    const [held,hold]=useState(false);
    useLayoutEffect(()=>{
        if(!manager)return;
        let timer:number|undefined;
        const stop=manager.watch(ref.current!,state,visible=>{
            clearTimeout(timer);
            // Moving through the overscan band should not allocate an editor
            // just to destroy it on the next frame. Keep a readable preview.
            if(!visible || !preview){show(visible);return;}
            show(previous=>previous===true?true:'preview');
            timer=window.setTimeout(()=>show(true),64);
        });
        return ()=>{stop();clearTimeout(timer);};
    },[manager,state,!!preview]);
    useLayoutEffect(()=>{
        if(!held)return;
        const release=()=>hold(false);
        window.addEventListener('pointerup',release,true);
        window.addEventListener('pointercancel',release,true);
        window.addEventListener('blur',release);
        return ()=>{
            window.removeEventListener('pointerup',release,true);
            window.removeEventListener('pointercancel',release,true);
            window.removeEventListener('blur',release);
        };
    },[held]);
    if(!manager)return children();
    const live=pin||near===true||held||focused;
    return <div ref={ref} data-live={live?'':undefined}
        onFocusCapture={()=>focus(true)} onBlurCapture={e=>focus(e.currentTarget.contains(e.relatedTarget))}
        onPointerDownCapture={()=>hold(true)}
        style={{display:'flow-root',height:live?undefined:state.height??estimate}}>
        {!live && near && <pre aria-hidden="true" style={{margin:0,padding:"38px 20px",height:"100%",overflow:"hidden"}}>{preview?.slice(0,2048)}</pre>}
        {live&&<BlockState.Provider value={state}>{children()}</BlockState.Provider>}
    </div>;
}
