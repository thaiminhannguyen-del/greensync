"""Host-side tests of firmware's camera-only logic; no board or broker involved."""
import ast
from pathlib import Path
import types
root=Path(__file__).resolve().parents[1]
p=root/'firmware/GreenSync_YOLO_UNO_GS1_AI_Vision.py'
tree=ast.parse(p.read_text())
keep={'camera_label','camera_accept','camera_snapshot','number'}
vars={'CAMERA_LABELS','CAMERA_CONFIDENCE_THRESHOLD','CAMERA_HOLD_MS','camera_result','camera_last_read','camera_last_confirmed','camera_episode','RELAY_MAP','COMMANDS'}
subset=[n for n in tree.body if isinstance(n,ast.FunctionDef) and n.name in keep or isinstance(n,ast.Assign) and any(isinstance(t,ast.Name) and t.id in vars for t in n.targets)]
clock=types.SimpleNamespace(ticks_ms=lambda: 0,ticks_diff=lambda a,b:a-b)
ns={'time':clock};exec(compile(ast.Module(body=subset,type_ignores=[]),str(p),'exec'),ns)
assert ns['RELAY_MAP']=={'light':2,'fan':3,'pump':4}
assert {k:ns['COMMANDS'][k] for k in ('V5','V6','V7')}=={'V5':'light','V6':'pump','V7':'fan'}
accept=ns['camera_accept']; snapshot=ns['camera_snapshot']; count=2
def check(raw,conf,expected_status,expected_label,expected_event,now=100):
    global count
    clock.ticks_ms=lambda:now
    accept(raw,conf,now)
    data=snapshot()
    assert (data['status'],data['label'],data['event'])==(expected_status,expected_label,expected_event),data
    count+=1
check('Khoe manh',99,'confirmed','healthy',None)
check('Dom la',90,'uncertain','leaf_spot',None)
check('Dom la',91,'confirmed','leaf_spot','1')
check('Đốm lá',99,'confirmed','leaf_spot','1')
check('Dom la',89,'uncertain','leaf_spot',None)
check('Dom la',99,'confirmed','leaf_spot','1')
check('THOI_DEN',95,'confirmed','black_rot','2')
check('Sương mai',96,'confirmed','downy_mildew','3')
check('Khỏe mạnh',98,'confirmed','healthy',None)
check('Suong mai',97,'confirmed','downy_mildew','4')
check('unknown',100,'uncertain',None,None)
check('Dom la',99,'confirmed','leaf_spot','5')
clock.ticks_ms=lambda:2101
assert snapshot()['status']=='no_data';count+=1
# Bad confidence is never accepted.
accept('Suong mai',101,2101);assert snapshot()['status']=='no_data';count+=1
print(f'Firmware camera logic + fixed relay mapping: {count}/{count} passed')
