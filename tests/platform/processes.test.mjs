import {expect,it} from 'vitest';
import {runtimeProcesses} from './processes.cjs';

it('隔离窗口只统计自己的运行进程，保留对孤立 MATLAB 的跟踪',()=>{
    let table='1 0 Code.exe\n2 1 Code.exe\n3 8 python.exe\n4 3 MATLAB.exe';
    const inspect=runtimeProcesses(1,()=>table);
    expect(inspect()).toEqual([]);
    table+='\n5 2 python.exe\n6 5 MATLAB.exe\n7 2 /opt/test env/bin/python3.11';
    expect(inspect()).toEqual([5,6,7]);
    table='6 0 MATLAB.exe\n9 8 python.exe';
    expect(inspect()).toEqual([6]);
    table='9 8 python.exe';
    expect(inspect()).toEqual([]);
    table='';
    expect(inspect).toThrow();
});
