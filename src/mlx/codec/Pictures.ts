import type {Block,Picture} from '../../../shared/model/Document';
import {validPicture} from '../../../shared/model/Media';
import {parseXml,child} from '../parser/Xml';
import {properties} from '../parser/Editable';
import type {OpcPackage} from '../package/OpcPackage';
import {ui} from '../../../shared/i18n';
const rel='matlab/_rels/document.xml.rels',ct='[Content_Types].xml';
const type='http://schemas.mathworks.com/matlab/code/2013/relationships/image';

export async function loadPictures(pkg:OpcPackage,blocks:Block[],source:string){
    if(!pkg.entries.has(rel)||!source.includes('w:element="image"'))return;
    const body=child(parseXml(source),'body');
    if(body?.children.length!==blocks.length)return;
    const links=parseXml(await pkg.xml(rel)).children;
    let budget=24*1024*1024;
    for(const b of blocks){
        const p=body.children[b.id];
        const el=child(p,'customXml');
        if(b.kind!=='text'||p.children.length!==2||el?.attrs.get('element')!=='image'||el.children.length!==1)continue;
        const attrs=properties(el);
        const matches=links.filter(r=>r.attrs.get('Id')===attrs.get('relationshipId'));
        const link=matches[0],target=link?.attrs.get('Target')??'';
        if(matches.length!==1||link.attrs.has('TargetMode')||link.attrs.get('Type')!==type||
            !/^\.\.\/media\/[\w-]+\.(png|jpe?g)$/i.test(target))continue;
        const path=target.slice(3);
        const size=pkg.entries.get(path)?.uncompressedSize;
        if(!size||size>budget||size>6*1024*1024)continue;
        budget-=size;
        const mime=/png$/i.test(path)?'png':'jpeg';
        const pic={uri:'data:image/'+mime+';base64,'+(await pkg.bytes(path)).toString('base64'),
            width:Number(attrs.get('width')),height:Number(attrs.get('height'))};
        if(!validPicture(pic))continue;
        b.picture=pic;
        if([...attrs.keys()].every(k=>k&&['height','width','verticalAlign','altText','relationshipId'].includes(k))
            &&attrs.get('verticalAlign')==='baseline'&&child(p,'pPr')?.children.every(n=>['pStyle','jc'].includes(n.name))){
            delete b.locked;
        }
    }
}
export function pictureWriter(parts:Record<string,Uint8Array>){
    const seen=new Map<string,string>();
    let i=0;
    return (pic:Picture)=>{
        if(!validPicture(pic))throw Error(ui.badPicture);
        let id=seen.get(pic.uri);
        if(!id){
            const ext=pic.uri.startsWith('data:image/png')?'png':'jpeg';
            const r=parts[rel]?Buffer.from(parts[rel]).toString():'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>';
            const used=new Set(parseXml(r).children.map(e=>e.attrs.get('Id')));
            do{id='rId'+(++i);}while(used.has(id)||parts['media/image'+i+'.'+ext]);
            const name='media/image'+i+'.'+ext;
            parts[name]=Buffer.from(pic.uri.split(',')[1],'base64');
            if(!r.includes('</Relationships>'))throw Error(ui.badPicture);
            parts[rel]=Buffer.from(r.replace('</Relationships>','<Relationship Id="'+id+'" Target="../'+name+'" Type="'+type+'"/></Relationships>'));
            const types=Buffer.from(parts[ct]).toString();
            const def=parseXml(types).children.find(e=>e.attrs.get('Extension')?.toLowerCase()===ext);
            if(def&&def.attrs.get('ContentType')!=='image/'+ext)throw Error(ui.badPicture);
            if(!def)parts[ct]=Buffer.from(types.replace('</Types>','<Default ContentType="image/'+ext+'" Extension="'+ext+'"/></Types>'));
            seen.set(pic.uri,id);
        }
        const attrs={height:pic.height,width:pic.width,verticalAlign:'baseline',altText:'Figure',relationshipId:id};
        return '<w:p><w:pPr><w:pStyle w:val="text"/></w:pPr><w:customXml w:element="image"><w:customXmlPr>'+
            Object.entries(attrs).map(([key,val])=>'<w:attr w:name="'+key+'" w:val="'+val+'"/>').join('')+
            '</w:customXmlPr></w:customXml></w:p>';
    };
}
