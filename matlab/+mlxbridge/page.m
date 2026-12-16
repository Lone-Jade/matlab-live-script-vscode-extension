function result = page(name, row, col)
% Resolve an existing variable only. Keep indexing in this function's scope.
assert(isvarname(name) && ismember(name,evalin('base','builtin(''who'')')));
assert(isscalar(row) && isscalar(col) && all([row col] >= 1) && ...
    all([row col] <= flintmax) && all(fix([row col]) == [row col]));
a = evalin('base',name);
isTable = strcmp(class(a),'table');
p = struct('row',row,'col',col,'rows',size(a,1),'cols',size(a,2),'kind',class(a), ...
    'headers',{{}},'types',{{}},'labels',{{}},'values',{{}},'truncated',false);
if ndims(a)>2 || (~isTable && ~supported(a))
    p.summary = true;
    result = jsonencode(p);
    return
end
p.row = min(row,max(1,p.rows));
p.col = min(col,max(1,p.cols));
rr = p.row:min(p.row+99,p.rows);
cc = p.col:min(p.col+19,p.cols);
for i = 1:numel(rr)
    r = rr(i);
    p.labels{i} = num2str(r);
    if isTable && ~isempty(a.Properties.RowNames)
        p.labels{i} = a.Properties.RowNames{r};
    end
    p.values{i} = cell(1,numel(cc));
end
for j = 1:numel(cc)
    c = cc(j);
    if isTable
        header = a.Properties.VariableNames{c};
        v = a.(header);
    else
        header = num2str(c);
        v = a(rr,c);
    end
    p.headers{j} = header;
    p.types{j} = class(v);
    for i = 1:numel(rr)
        k = i;
        if isTable, k = rr(i); end
        if ~supported(v)
            text = ['<' class(v) '>'];
        elseif isTable && ischar(v)
            text = v(k,:);
        elseif ~ismatrix(v) || size(v,2) ~= 1
            text = ['<' class(v) '[]>'];
        elseif iscell(v)
            text = displayValue(v{k});
        else
            text = displayValue(v(k));
        end
        if numel(text)>256
            text = [text(1:255) '…'];
            p.truncated = true;
        end
        p.values{i}{j} = text;
    end
end
result = jsonencode(p);
end

function ok = supported(v)
ok = any(strcmp(class(v),{'double','single','int8','uint8','int16','uint16', ...
    'int32','uint32','int64','uint64','char','string','logical','cell','datetime','duration','categorical'}));
end

function text = displayValue(x)
if ~supported(x)
    text = ['<' class(x) '>'];
elseif ischar(x) && (isrow(x) || isempty(x))
    text = x;
elseif isempty(x)
    text = '[]';
elseif ~isscalar(x) || iscell(x)
    text = ['<' strjoin(stringArray(size(x)),'×') ' ' class(x) '>'];
elseif islogical(x)
    if x, text = 'true'; else, text = 'false'; end
elseif isfloat(x)
    x = full(x);
    if isreal(x), text = sprintf('%.16g',x);
    else, text = sprintf('%.16g%+.16gi',real(x),imag(x)); end
elseif isinteger(x)
    text = char(string(x));
elseif ismissing(x)
    text = '<missing>';
else
    text = char(string(x));
end
end

function parts = stringArray(dims)
parts = arrayfun(@num2str,dims,'UniformOutput',false);
end
