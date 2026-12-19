import {xml} from '../../../shared/model/Markdown';
import {validGrid} from '../../../shared/model/Media';
import {child,W,type Element} from './Xml';
import {MC} from './Editable';
import {ui} from '../../../shared/i18n';

export function gridXml(rows:string[][]){
    if(!validGrid(rows))throw Error(ui.badGrid);
    const start='<mc:AlternateContent xmlns:mc="'+MC+'"><mc:Choice Requires="R2023b"><w:tbl>'+
        '<w:tblPr><w:tblStyle w:val="Table"/></w:tblPr><w:tblGrid>'+
        '<w:gridCol w:w="2400"/>'.repeat(rows[0].length)+'</w:tblGrid>';
    const cells=rows.map(row=>'<w:tr>'+row.map(s=>'<w:tc><w:tcPr/><w:p><w:pPr><w:pStyle w:val="text"/>'+
        '<w:jc w:val="left"/></w:pPr><w:r><w:t>'+xml(s)+'</w:t></w:r></w:p></w:tc>').join('')+'</w:tr>').join('');
    return start+cells+'</w:tbl></mc:Choice><mc:Fallback><w:p><w:pPr><w:pStyle w:val="text"/>'+
        '</w:pPr><w:r><w:t></w:t></w:r></w:p></mc:Fallback></mc:AlternateContent>';
}
export function readGrid(node:Element,source:string){
    const table=child(child(node,'Choice',MC),'tbl',W);
    if(!table)return;
    const rows=table.children.filter(n=>n.name==='tr').map(row=>row.children.map(c=>child(child(child(c,'p'),'r'),'t')?.text??''));
    if(!validGrid(rows))return;
    const normalize=(s:string)=>s.replace(/<w:t\/>/g,'<w:t></w:t>').replace(/<w:t>[^<]*<\/w:t>/g,'<w:t/>');
    const raw=source.slice(node.start,node.end);
    if(raw.includes('<mc:Fallback>')&&!raw.split('<mc:Fallback>')[1].match(/<w:t(?:\/>|><\/w:t>)/))return;
    if(normalize(raw)===normalize(gridXml(rows)))return rows;
}
