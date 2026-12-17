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
        },{rootMargin:innerHeight+'px 0px'});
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
export function WindowBlock({manager,pin,initial,estimate,children}:{
    manager?:ViewportManager;pin:boolean;initial:boolean;estimate:number;children:()=>React.ReactNode
}){
    const ref=useRef<HTMLDivElement>(null);
    const state=useRef<BlockViewState>({zoom:new Map()}).current;
    const [near,show]=useState(initial);
    const [focused,focus]=useState(false);
    const [held,hold]=useState(false);
    useLayoutEffect(()=>manager?.watch(ref.current!,state,show),[manager,state]);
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
    const live=pin||near||held||focused;
    return <div ref={ref} data-live={live?'':undefined}
        onFocusCapture={()=>focus(true)} onBlurCapture={e=>focus(e.currentTarget.contains(e.relatedTarget))}
        onPointerDownCapture={()=>hold(true)}
        style={{display:'flow-root',height:live?undefined:state.height??estimate}}>
        {live&&<BlockState.Provider value={state}>{children()}</BlockState.Provider>}
    </div>;
}
