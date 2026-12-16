function result = figures(action, folder, token, dpi)
% Private to an extension-owned session. Do not use gcf or create figures.
persistent handles keys
if isempty(handles)
    handles = gobjects(0);
    keys = {};
end
valid = isgraphics(handles,'figure');
handles = handles(valid);
keys = keys(valid);
if strcmp(action,'show')
    i = find(strcmp(keys,token),1);
    if isempty(i), error('mlxbridge:closed','Figure is closed'); end
    set(handles(i),'Visible','on');
    figure(handles(i));
    result = 'true';
    return
end
drawnow;
current = get(groot,'CurrentFigure');
restore = onCleanup(@()restoreCurrent(current)); %#ok<NASGU>
windows = flipud(findall(groot,'Type','figure'));
items = {};
for n = 1:numel(windows)
    f = windows(n);
    if ~isgraphics(f), continue; end
    index = find(handles == f,1);
    if isempty(index)
        handles(end+1) = f;
        keys{end+1} = [token '-' num2str(n)];
        index = numel(keys);
    end
    item = struct('key',keys{index},'label',num2str(f.Number),'file','','error','');
    if strcmp(action,'capture')
        try
            if ~isempty(findall(f,'Type','uicontrol','-or','Type','uibutton','-or','Type','uitable'))
                item.error = 'ui';
            end
            if ~isempty(f.Children)
                name = [token '-' num2str(n) '.png'];
                dest = fullfile(folder,name);
                try
                    exportgraphics(f,dest,'Resolution',dpi);
                catch
                    print(f,dest,'-dpng',['-r' num2str(dpi)]);
                end
                item.file = name;
            end
        catch
            item.error = 'export';
        end
    end
    items{end+1} = item; %#ok<AGROW>
end
result = jsonencode(items);
end

function restoreCurrent(current)
if isempty(current) || isgraphics(current,'figure')
    set(groot,'CurrentFigure',current);
end
end
