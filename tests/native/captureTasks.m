% Opt-in test in a disposable MATLAB process with its own base workspace.
% Native UI state stays in the local test folder, outside the package.
folder = getenv('MLX_NATIVE_DIR');
assert(isfolder(folder));
x=(1:8)'; T=table(x,x*2,'VariableNames',{'A','B'});
for cls=["dataSmoother","NormalizeDataTask","trendRemover","missingDataCleaner"]
    f=uifigure('Visible','off');
    a=feval("matlab.internal.dataui."+cls,f);
    orig=a.State;
    for col=0:1
        s=orig;
        s.InputDataDropDownValue='x'; s.InputSize=[8 1];
        if col
            s.InputDataDropDownValue='T'; s.InputSize=[8 2]; s.AllTableVarNames={'A','B'}; s.NumericVarInd=[true true];
            s.InputDataTableVarDropDownVisible=true; s.InputDataTableVarNames={'.A','.B'}; s.SupportedTableVars={'A','B'};
            s.InputDataTableVarDropDownValue='.A'; s.InputDataTableVarDropDownValues={'.A'};
        end
        for k=string(fieldnames(s))'
            if startsWith(k,'Plot') && endsWith(k,'CheckBoxValue'), s.(k)=false; end
        end
        if cls=="dataSmoother", s.WindowOrSmoothingFactorDropdownValue='window';s.WindowSizeSpinner1Value=3;end
        if cls=="missingDataCleaner",s.CleanMethodDropDownValue='remove';end
        a.State=s;
        [code,outputs]=a.generateCode();
        assert(strlength(string(code))>0 && ~isempty(outputs));
        st=a.State;
        if cls=="trendRemover", st.SelectedTask='trendRemover';end
        target=fullfile(folder,"state"+version('-release')+cls+col+".json");
        assert(~isfile(target));
        fid=fopen(target,'w','n','UTF-8');
        assert(fid>=0);
        fprintf(fid,'%s',jsonencode(struct('state',jsonencode(st,'ConvertInfAndNaN',false),'code',string(code),'outputs',{outputs})));
        fclose(fid);
    end
    delete(f)
end
