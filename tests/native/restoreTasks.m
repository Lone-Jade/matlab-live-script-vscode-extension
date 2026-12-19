% Reconstruct the saved UI state in each installed task class. Only the
% self-authored test file is accepted. Do not execute document source here.
function restoreTasks(folder)
root = tempname;
mkdir(root);
cleanup=onCleanup(@()rmdir(root,'s'));
file = fullfile(folder,['task' version('-release') '_round3.mlx']);
unzip(file,root);
tree = xmlread(fullfile(root,'matlab','document.xml'));
attrs = tree.getElementsByTagName('w:attr');
count=0;
for i=0:attrs.getLength-1
    node=attrs.item(i);
    if ~strcmp(char(node.getAttribute('w:name')),'appState'), continue; end
    count=count+1;
    classes=["dataSmoother","NormalizeDataTask","trendRemover","missingDataCleaner"];
    f=uifigure('Visible','off');
    c=onCleanup(@()delete(f));
    app=feval("matlab.internal.dataui."+classes(ceil(count/2)),f);
    raw=char(node.getAttribute('w:val'));
    state=jsondecode(strrep(raw,'Infinity','1e308'));
    if isfield(state,'numElements') && state.numElements==1e308, state.numElements=Inf; end
    if isfield(state,'MinNumMissingSpinnerLimits')
        limits = reshape(state.MinNumMissingSpinnerLimits,1,[]);
        assert(isequal(limits,[1 1e308]) && state.MaxGapSpinnerValue==1e308);
        state.MinNumMissingSpinnerLimits=[1 Inf];
        state.MaxGapSpinnerValue=Inf;
    end
    app.State=state;
    [code,outputs]=app.generateCode();
    disp(code);disp(outputs);
    expected=["movmedian","range","detrend","fillmissing"];
    assert(contains(string(code),expected(ceil(count/2))));
    if mod(count,2)==0, assert(contains(string(code),'"B"')); end
    clear c
end
assert(count==8);
disp('Task UI restore passed');
end
