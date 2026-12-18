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
    const {t} = data;
    if (!data.state) {
        element(main,'p',t.selectDoc);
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
    const phase = element(row,'strong',t[s.phase]);
    phase.dataset.phase = s.phase;
    element(row,'span',s.release ?? data.selected ?? '');
    if (s.message) element(main,'p',s.message,'notice');
    field(t.session,title);
    field(t.workspace,t.isolated);
    const versions=element(main,'div','','pair');
    button(versions,t.selectVersion,'version').disabled=['Starting','Running','Queued','Stopping'].includes(s.phase);
    button(versions,t.versionSettings,'settings').disabled=['Starting','Running','Queued','Stopping'].includes(s.phase);
    if(s.release && s.release!=='R2025a')element(main,'p',t.noNativeResults,'notice');
    if (s.directory) field(t.directory,s.directory);
    if (s.phase==='Ready') {
        button(main,t.changeDir,'change');
        button(main,t.rootDir,'root');
        const buttons = element(main,'div','','pair');
        button(buttons,t.restart,'restart');
        button(buttons,t.disconnect,'disconnect');
    } else if (s.phase==='Running' || s.phase==='Starting' || s.phase==='Queued') {
        button(main,t.stop,'stop',true);
    } else if (s.phase!=='Stopping') {
        element(main,'p',t.onDemand);
        button(main,t.start,'start',true);
    }
    if (!s.release) return;
    const header = element(main,'div','','row variables');
    element(header,'h3',t.variables+' · '+s.total);
    if (s.phase==='Ready') button(header,'↻ '+t.refresh,'refresh');
    if (!s.total) {element(main,'p',t.none);return;}
    const wrap = element(main,'div','','scroll');
    const table = element(wrap,'table');
    const head = element(table,'tr');
    for (const key of [t.name,t.size,t.kind,t.value]) element(head,'th',key);
    for (const v of s.variables) {
        const tr = element(table,'tr');
        tr.title = v.name+' · '+v.bytes+' '+t.bytes;
        const cell = element(tr,'td');
        const inspect = element(cell,'button',v.name);
        inspect.title = t.inspect+' · '+v.name;
        inspect.disabled = s.phase!=='Ready';
        inspect.onclick = ()=>api.postMessage({action:'inspect',token,name:v.name});
        for (const value of [v.size,v.kind,v.value]) element(tr,'td',value);
    }
    if (s.total>s.variables.length) element(main,'p',t.variableLimit.replace('{0}',s.variables.length));
});
api.postMessage({action:'ready'});
