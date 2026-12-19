function roundTasks(folder)
% Use only isolated, self-authored fixtures. Opening a document is not a run.
release = version('-release');
file = fullfile(folder,['edited013' release '.mlx']);
for k=1:3
    target = fullfile(folder,sprintf('task%s_round%d.mlx',release,k));
    assert(isfile(file) && ~isfile(target));
    doc = matlab.desktop.editor.openDocument(file);
    cleanup = onCleanup(@()doc.closeNoPrompt());
    pause(10);
    text = string(doc.Text);
    disp(text)
    for token = ["movmedian","range","detrend","fillmissing"]
        assert(contains(text,token));
    end
    doc.saveAs(target);
    pause(3);
    assert(isfile(target));
    clear cleanup
    file = target;
end
disp('Three task rounds complete')
end
