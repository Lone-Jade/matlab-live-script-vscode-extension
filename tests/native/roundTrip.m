% Dedicated desktop only. Do not evaluate code in documents under test.
folder=getenv('MLX_NATIVE_DIR');
assert(isfolder(folder));
release=['R' version('-release')];
folder=fullfile(folder,release);
if ~isfolder(folder), mkdir(folder); end
inputs=dir(fullfile(folder,'case*.mlx'));
inputs=inputs(~contains({inputs.name},'_round'));
if isempty(inputs)
    source=fullfile(folder,'seed.m');
    assert(~isfile(source));
    fid=fopen(source,'w'); assert(fid>=0);
    fprintf(fid,'x = 2;\ndisp(x)\n%%%% Next\ny = twice(x);\nfunction r = twice(t)\nr = 2*t;\nend\n');
    fclose(fid);
    target=fullfile(folder,'seed.mlx');
    matlab.internal.liveeditor.openAndSave(source,target);
    assert(isfile(target));
    inputs=dir(target);
end
for j=1:numel(inputs)
    [~,name]=fileparts(inputs(j).name);
    source=fullfile(folder,inputs(j).name);
    for k=1:3
        target=fullfile(folder,[name '_round' num2str(k) '.mlx']);
        assert(~isfile(target));
        d=matlab.desktop.editor.openDocument(source);
        pause(2);
        assert(contains(d.Text,'x = 2;'));
        d.saveAs(target); pause(1); d.closeNoPrompt();
        assert(isfile(target));
        disp(target); source=target;
    end
end
disp('MLX NATIVE PASS')
