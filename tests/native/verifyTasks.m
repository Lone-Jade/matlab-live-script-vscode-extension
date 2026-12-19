% Numerical reference data only. Never evaluate code from a document here.
function verifyTasks
release = ['R' version('-release')];
assert(ismember(string(release), ["R2024b","R2025a"]));
x = [4; 6; 8; 13; 16; 18; 23; 27];
t = (0:numel(x)-1)';
T = table(t,x);
for op = {@(a) smoothdata(a,'movmean',3), @(a) normalize(a,'zscore'), @(a) detrend(a,1)}
    y = op{1}(x);
    assert(isequal(size(y),size(x)) && all(isfinite(y)));
end
S = smoothdata(T,'movmean',3,'DataVariables',{'x'});
N = normalize(T,'zscore','DataVariables',{'x'});
D = detrend(T,1,'DataVariables',{'x'});
assert(isequal(S.t,t) && isequal(N.t,t) && isequal(D.t,t));
assert(isequal(S.x,smoothdata(x,'movmean',3)));
assert(norm(N.x-normalize(x))<1e-12 && norm(D.x-detrend(x))<1e-12);
x = [4; NaN; 8]; t = (0:2)'; T = table(t,x);
[clean,removed] = rmmissing(x);
assert(isequal(removed,ismissing(x)) && isequal(clean,[4;8]));
assert(isequal(t(~removed),[0;2]) && isequal(fillmissing(x,'linear'),[4;6;8]));
[cleanTable,rows] = rmmissing(T,'DataVariables',{'x'});
filled = fillmissing(T,'linear','DataVariables',{'x'});
assert(isequal(rows,removed) && isequal(cleanTable, T(~removed,:)));
assert(isequal(filled.x,[4;6;8]) && isequal(filled.t,t));
disp([release ' numerical references passed']);
end
