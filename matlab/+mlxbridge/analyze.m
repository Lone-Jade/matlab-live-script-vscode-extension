function result = analyze(filename)
% Analyze a bridge-owned temporary script without evaluating it.
report = codeIssues(filename);
items = report.Issues;
n = min(height(items), 1000);
rows = cell(1,n);
for k = 1:n
    rows{k} = struct('code',char(string(items.CheckID(k))), ...
        'severity',char(string(items.Severity(k))), ...
        'message',char(string(items.Description(k))), ...
        'line',items.LineStart(k),'lastLine',items.LineEnd(k), ...
        'column',items.ColumnStart(k),'lastColumn',items.ColumnEnd(k));
end
result = jsonencode(rows);
end
