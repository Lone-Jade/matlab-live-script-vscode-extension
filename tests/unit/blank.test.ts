import { expect, it } from 'vitest';
import { blankPackage } from '../../src/mlx/package/Blank';
import { TypeScriptMlxCodec } from '../../src/mlx/codec/TypeScriptMlxCodec';

it('空白包有独立标识和一个可编辑代码块', async () => {
    const a = blankPackage();
    expect(a).not.toEqual(blankPackage());
    const d = await new TypeScriptMlxCodec().readPackage(a);
    expect(d.release).toBe('R2025a');
    expect(d.blocks).toMatchObject([{ kind: 'code', content: '' }]);
    expect(d.outputs).toHaveLength(0);
});
