% Run in a dedicated R2025a desktop from the repository root. Never evaluate the copies.
folder = getenv('MLX_RESULTS_NATIVE');
assert(~isempty(folder) && isfolder(folder));
names = {'SignalResults','PartialResults'};
if isfile(fullfile(folder,'DampedResponse-results.mlx'))
    names{end+1} = 'DampedResponse-results';
end
for name = names
    source = fullfile(folder,[name{1} '.mlx']);
    for k = 1:3
        target = fullfile(folder,[name{1} 'Round' num2str(k) '.mlx']);
        assert(~isfile(target));
        doc = matlab.desktop.editor.openDocument(source);
        pause(3);
        if strcmp(name{1},'DampedResponse-results')
            assert(contains(doc.Text,'plot(t,y'));
        else
            assert(contains(doc.Text,'magic(3)'));
        end
        doc.saveAs(target);
        pause(1);
        doc.closeNoPrompt();
        assert(isfile(target));
        disp(target);
        source = target;
    end
end
disp('NATIVE ROUNDS PASS');
source = fullfile(folder,'SignalResults.mlx');
doc = matlab.desktop.editor.openDocument(source);
pause(3);
matlab.desktop.editor.internal.exportDocumentByID(char(doc.Editor.RtcId),fullfile(folder,'SignalResults.pdf'));
doc.closeNoPrompt();
disp('EXPORT PASS');
