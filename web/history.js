export function createHistory(limit=100) {
  let current,undo=[],redo=[],lastGroup;
  const encode=value=>JSON.stringify(value);
  return {
    reset(value){current=encode(value);undo=[];redo=[];lastGroup=undefined;},
    record(value,group){const next=encode(value);if(current===undefined){current=next;return;}if(next===current)return;
      if(!group||group!==lastGroup){undo.push(current);if(undo.length>limit)undo.shift();}
      current=next;redo=[];lastGroup=group;
    },
    endGroup(){lastGroup=undefined;},
    undo(){if(!undo.length)return null;redo.push(current);current=undo.pop();lastGroup=undefined;return JSON.parse(current);},
    redo(){if(!redo.length)return null;undo.push(current);current=redo.pop();lastGroup=undefined;return JSON.parse(current);},
  };
}
