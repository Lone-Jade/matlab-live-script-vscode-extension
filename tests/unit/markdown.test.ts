import { expect, it } from 'vitest';
import { richXml, md } from '../../shared/model/Markdown';
import { parseDocument } from '../../src/mlx/parser/DocumentParser';
import { W } from '../../src/mlx/parser/Xml';

it('富文本、列表和公式保存为 MATLAB 段落',()=>{
    const text = '# 结果\n\n**粗体** 与 *斜体*、`x` [文档](https://example.org) $x^2$\n\n$$\n\\frac{1}{2}\n$$\n\n- 项目\n\n1. 步骤';
    const xml = richXml(text);
    expect(xml).toContain('w:docLocation="https://example.org"');
    expect(xml).toContain('w:cs="monospace"');
    expect(xml).toContain('w:name="displayStyle" w:val="true"');
    const blocks = parseDocument('<w:document xmlns:w="'+W+'"><w:body>'+xml+'</w:body></w:document>').blocks;
    expect(blocks.map(b=>b.markdown)).toEqual(['# 结果','**粗体** 与 *斜体*、`x` [文档](<https://example.org>) $x^2$','$$\\frac{1}{2}$$','- 项目','1. 步骤']);
});
it('预览不解释 HTML，保存拒绝无映射的表格',()=>{
    expect(md.render('<script>alert(1)</script>')).not.toContain('<script>');
    expect(()=>richXml('a | b\n---|---\n1|2')).toThrow();
});
