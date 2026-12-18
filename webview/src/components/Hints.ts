import {hoverTooltip,showTooltip,type Tooltip} from '@codemirror/view';
import {StateField,type EditorState} from '@codemirror/state';
const signatures=['plot(x,y)','disp(value)','linspace(start,stop,n)','zeros(m,n)','ones(m,n)','mean(A,dim)','size(A,dim)','legend(labels)','meshgrid(x,y)','strcmp(s1,s2)','sin(x)','cos(x)','fft(X,n,dim)','sum(A,dim)'];
function hint(name:string,pos:number,argument?:number):Tooltip|null{
    const text=signatures.find(s=>s.startsWith(name+'('));
    if(!text)return null;
    return {pos,above:true,create(){
        const dom=document.createElement('div');
        dom.style.padding='4px 8px';
        dom.textContent=text+(argument?'  ·  '+argument:'');
        return {dom};
    }};
}
function parameter(s:EditorState){
    const pos=s.selection.main.head;
    const call=/(\w+)\(([^()%\n]*)$/.exec(s.sliceDoc(Math.max(0,pos-256),pos));
    return call?hint(call[1],pos,call[2].split(',').length):null;
}
export const hints=[
    hoverTooltip((v,pos)=>{
        const word=v.state.wordAt(pos);
        return word?hint(v.state.sliceDoc(word.from,word.to),word.from):null;
    }),
    StateField.define<Tooltip|null>({
        create:parameter,
        update:(last,tr)=>tr.docChanged||tr.selection?parameter(tr.state):last,
        provide:f=>showTooltip.from(f)
    })
];
