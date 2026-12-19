import {identifier,taskSource,updateTask,type LiveTask} from '../../shared/model/LiveTask';
import {ui} from '../../shared/i18n';

// Check the live workspace at this step, not before earlier blocks have produced
// their values. A missing variable must not be interpreted as a function call.
export function executionSource(task:LiveTask) {
    const t=updateTask(task,task);
    if(!t.outputs.every(identifier)||!t.outputs.length||t.outputs.length>2||
        (t.column&&!identifier(t.column)))throw Error(ui.objectGuard);
    const x=t.input;
    const data=t.column?x+'.'+t.column:x;
    const table=t.column?"istable("+x+") && ismember('"+t.column+"',"+x+".Properties.VariableNames) && ":'';
    const test="exist('"+x+"','var') == 1 && "+table+"isnumeric("+data+") && isvector("+data+")";
    return "assert("+test+", 'Live Task: "+data+"');\n"+taskSource(t);
}
