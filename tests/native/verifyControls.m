function verifyControls(folder)
% Run only in a dedicated MATLAB desktop. Never execute the sample scripts.
for name = {'InteractiveDampedResponse','NoRun'}
    source = fullfile(folder,[name{1} '.mlx']);
    assert(isfile(source));
    for k = 1:3
        target = fullfile(folder,[name{1} 'Round' num2str(k) '.mlx']);
        assert(~isfile(target));
        doc = matlab.desktop.editor.openDocument(source);
        pause(3);
        assert(contains(doc.Text,'showLegend'));
        doc.saveAs(target);
        pause(1);
        doc.closeNoPrompt();
        assert(isfile(target));
        disp(target);
        source = target;
    end
end
disp('CONTROL NATIVE PASS')
end
