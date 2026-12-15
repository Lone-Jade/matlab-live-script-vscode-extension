% Run from the repository root in a dedicated R2025a desktop session.
% Only open generated test documents. Never execute Live Script cells.
folder = fullfile(pwd,'test-results');
for name = {'Signal','Empty','Formatted','EditLight'}
    source = fullfile(folder,[name{1} '.mlx']);
    assert(isfile(source));
    for k = 1:3
        target = fullfile(folder,[name{1} 'Round' num2str(k) '.mlx']);
        assert(~isfile(target),'Choose a fresh test output directory before running again');
        doc = matlab.desktop.editor.openDocument(source);
        pause(2);
        if startsWith(name{1},'Edit')
            assert(contains(doc.Text,'saved from VS Code'));
        end
        doc.saveAs(target);
        pause(1);
        doc.closeNoPrompt();
        assert(isfile(target));
        disp(target);
        source = target;
    end
end
disp('NATIVE PASS')
