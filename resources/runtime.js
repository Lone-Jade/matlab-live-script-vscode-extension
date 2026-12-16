const api = acquireVsCodeApi();
const main = document.querySelector('main');
function element(parent,tag,text='',className='') {
    const el = document.createElement(tag);
    el.className = className;
    el.textContent = text;
    parent.append(el);
    return el;
}
window.addEventListener('message',({data})=>{
    main.replaceChildren();
    if (!data) {
        element(main,'p','请选择受信任工作区中的本地 Live Script。');
        return;
    }
    const {state:s,title,token} = data;
    function button(parent,label,action,primary=false) {
        const b = element(parent,'button',label,primary?'primary':'');
        b.onclick = ()=>api.postMessage({action,token});
        return b;
    }
    function field(name,text) {
        element(main,'h3',name);
        element(main,'div',text,'value');
    }
    const row = element(main,'div','','row');
    const phase = element(row,'strong',s.phase);
    phase.dataset.phase = s.phase;
    element(row,'span',s.release ?? '');
    if (s.message) element(main,'p',s.message,'notice');
    field('Session',title);
    field('Workspace','Isolated');
    if (s.directory) field('Current Directory',s.directory);
    if (s.phase==='Ready') {
        button(main,'Change Directory','change');
        button(main,'Reset to Workspace Root','root');
        const buttons = element(main,'div','','pair');
        button(buttons,'Restart MATLAB','restart');
        button(buttons,'Disconnect','disconnect');
    } else if (s.phase==='Running' || s.phase==='Starting') {
        button(main,'Stop','stop',true);
    } else if (s.phase!=='Stopping') {
        element(main,'p','首次运行代码时将启动独立 MATLAB。');
        button(main,'Start MATLAB','start',true);
    }
    if (!s.release) return;
    const header = element(main,'div','','row variables');
    element(header,'h3','Variables · '+s.total);
    if (s.phase==='Ready') button(header,'↻ Refresh','refresh');
    if (!s.total) {element(main,'p','暂无变量');return;}
    const wrap = element(main,'div','','scroll');
    const table = element(wrap,'table');
    const head = element(table,'tr');
    for (const key of ['Name','Size','Class','Value']) element(head,'th',key);
    for (const v of s.variables) {
        const tr = element(table,'tr');
        tr.title = v.name+' · '+v.bytes+' bytes';
        const cell = element(tr,'td');
        const inspect = element(cell,'button',v.name);
        inspect.title = data.inspect+' · '+v.name;
        inspect.disabled = s.phase!=='Ready';
        inspect.onclick = ()=>api.postMessage({action:'inspect',token,name:v.name});
        for (const value of [v.size,v.kind,v.value]) element(tr,'td',value);
    }
    if (s.total>s.variables.length) element(main,'p','仅显示前 '+s.variables.length+' 个变量');
});
api.postMessage({action:'ready'});
