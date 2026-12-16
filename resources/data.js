const api = acquireVsCodeApi();
const main = document.querySelector('main');
let t, page, selection, anchor, grid, nav, info, status, refresh, copy, copyAll, size;
function el(parent,tag,text='',cls='') {
    const item = document.createElement(tag);
    item.className = cls;
    item.textContent = text;
    parent.append(item);
    return item;
}
function button(parent,label,action,title=label) {
    const b = el(parent,'button',label);
    b.title = title;
    b.setAttribute('aria-label',title);
    b.onclick = action;
    return b;
}
function copyValues(all=false) {
    if (!page?.values?.[0]?.length || (!all && !selection)) return;
    api.postMessage({action:'copy',selection:all?[0,0,page.values.length-1,page.headers.length-1]:selection});
}
function init(data) {
    t = data.t;
    main.replaceChildren();
    const header = el(main,'header');
    el(header,'strong',data.name);
    size = el(header,'span');
    el(header,'small',t.ro);
    el(main,'div',data.source,'source');
    const tools = el(main,'div','','tools');
    refresh = button(tools,t.refresh,()=>api.postMessage({action:'refresh'}));
    copy = button(tools,t.copy,()=>copyValues());
    copyAll = button(tools,t.copyAll,()=>copyValues(true));
    copy.disabled = copyAll.disabled = true;
    status = el(main,'div','','status');
    status.setAttribute('role','status');
    nav = el(main,'nav');
    grid = el(main,'div','','grid');
    grid.tabIndex = 0;
    grid.setAttribute('aria-label',data.name+' · '+t.ro);
    info = el(main,'footer',t.range);
    info.setAttribute('aria-live','polite');
}
function navigate(row,col) {
    if (Number.isSafeInteger(row) && Number.isSafeInteger(col) &&
        row>0 && col>0 && row<=page.rows && col<=page.cols) {
        api.postMessage({action:'page',row,col});
    }
}
function axis(label,start,total,count,step,prev,next,go) {
    const wrap = el(nav,'div');
    el(wrap,'span',label);
    button(wrap,'‹',()=>go(Math.max(1,start-step)),prev).disabled = start===1;
    const input = el(wrap,'input');
    input.type = 'number';
    input.min = '1';
    input.max = String(total);
    input.value = String(start);
    input.setAttribute('aria-label',label);
    input.onkeydown = e=>{if (e.key==='Enter' && input.reportValidity()) go(input.valueAsNumber);};
    el(wrap,'span','– '+(start+count-1)+' / '+total);
    button(wrap,'›',()=>go(start+count),next).disabled = start+count>total;
    return input;
}
function render(p) {
    page = p;
    selection = anchor = null;
    grid.replaceChildren();
    nav.replaceChildren();
    grid.scrollTop = grid.scrollLeft = 0;
    copy.disabled = copyAll.disabled = true;
    size.textContent = p.kind+' · '+(p.size || p.rows+' × '+p.cols);
    info.textContent = p.truncated?t.truncated:t.range;
    if (p.summary || !p.rows || !p.cols) {
        el(grid,'p',p.summary?t.summary:t.empty);
        info.textContent = '';
        return;
    }
    const row = axis(t.rows,p.row,p.rows,p.values.length,100,t.prevRow,t.nextRow,r=>navigate(r,p.col));
    const col = axis(t.cols,p.col,p.cols,p.headers.length,20,t.prevCol,t.nextCol,c=>navigate(p.row,c));
    button(nav,t.go,()=>{
        if (row.reportValidity() && col.reportValidity()) navigate(row.valueAsNumber,col.valueAsNumber);
    });
    const table = el(grid,'table');
    const head = el(el(table,'thead'),'tr');
    el(head,'th','#');
    p.headers.forEach((name,j)=>{
        const th = el(head,'th',name);
        el(th,'small',p.types[j]);
    });
    const body = el(table,'tbody');
    p.values.forEach((values,i)=>{
        const tr = el(body,'tr');
        el(tr,'th',p.labels[i]);
        values.forEach((value,j)=>{
            const td = el(tr,'td',value);
            td.title = value;
            td.onmousedown = e=>{
                if (e.button!==0) return;
                e.preventDefault();
                grid.focus({preventScroll:true});
                anchor = [i,j];
                select(i,j);
            };
            td.onmouseenter = e=>{if (anchor && e.buttons===1) select(i,j);};
        });
    });
    copyAll.disabled = false;
}
function select(i,j) {
    const [r,c] = anchor;
    selection = [Math.min(i,r),Math.min(j,c),Math.max(i,r),Math.max(j,c)];
    const [top,left,bottom,right] = selection;
    const rows = grid.querySelector('tbody').rows;
    for (let y=0;y<rows.length;y++) {
        const cells = rows[y].cells;
        for (let x=1;x<cells.length;x++)
            cells[x].classList.toggle('selected',y>=top && y<=bottom && x-1>=left && x-1<=right);
    }
    copy.disabled = false;
    info.textContent = (bottom-top+1)+' × '+(right-left+1)+' · Ctrl+C';
}
window.addEventListener('mouseup',()=>{anchor=null;});
window.addEventListener('keydown',e=>{
    if (e.target instanceof HTMLInputElement || !selection) return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase()==='c') {
        e.preventDefault();
        copyValues();
    }
});
window.addEventListener('message',({data})=>{
    if (data.type==='init') return init(data);
    if (!t) return;
    if (data.type==='page') render(data.page);
    if (data.type==='info') info.textContent = data.text;
    if (data.type==='status') {
        const locked = data.offline || data.busy || data.stale;
        nav.inert = locked;
        refresh.disabled = data.offline || data.busy;
        status.textContent = data.offline?t.offline:data.busy?t.loading:data.stale?t.stale:'';
    }
});
api.postMessage({action:'ready'});
