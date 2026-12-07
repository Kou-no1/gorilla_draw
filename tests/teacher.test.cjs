'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const get=id=>html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'))[1];
const ctx=vm.createContext({});
const core=vm.runInContext(get('draw-core')+'\ncreateDrawCore()',ctx);
const cc=vm.runInContext(get('classroom-core')+'\ncreateClassroomCore(createDrawCore())',ctx);
const teacher=vm.runInContext('createTeacherCore(createDrawCore(),createClassroomCore(createDrawCore()))',ctx);
const ui=get('draw-ui');new vm.Script(ui);
const boot=vm.runInContext(ui.slice(0,ui.indexOf('const drawCore=createDrawCore();'))+'\nbootClassroom',ctx);
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);assert.equal(new Set(ids).size,ids.length);
function fakeDOM(ids,seed={}){
  class E{
    constructor(tag='div'){this.tagName=tag;this.children=[];this.events={};this.attributes={};this.style={};this.dataset={};this.value='';this.textContent='';this.hidden=false;this.disabled=false;this.open=false;this.className='';const c=new Set();this.classList={toggle:(n,v)=>{if(v===undefined)v=!c.has(n);if(v)c.add(n);else c.delete(n);return v;},remove:n=>c.delete(n),add:n=>c.add(n),contains:n=>c.has(n)};}
    append(...nodes){this.children.push(...nodes);}
    prepend(...nodes){this.children.unshift(...nodes);}
    replaceChildren(...nodes){this.children=[...nodes];}
    setAttribute(k,v){this.attributes[k]=v;}
    addEventListener(k,fn){(this.events[k]??=[]).push(fn);}
    async emit(k,e={}){for(const f of this.events[k]??[])await f({target:this,preventDefault(){},...e});}
    click(){if(!this.disabled)return this.emit('click');}
    focus(){}
    remove(){}
    showModal(){this.open=true;}
    close(){this.open=false;return this.emit('close');}
  }
  const map=Object.fromEntries(ids.map(id=>[id,new E()]));
  const doc=new E();doc.body=new E('body');doc.documentElement=new E('html');doc.fullscreenEnabled=false;doc.getElementById=id=>{if(!map[id])throw Error('missing '+id);return map[id];};doc.createElement=tag=>new E(tag);
  const data={...seed},win=new E();
  let rng=0;win.crypto={getRandomValues:b=>{b[0]=rng++;return b;}};
  win.localStorage={getItem:k=>data[k]??null,setItem:(k,v)=>{data[k]=v;}};
  win.confirm=()=>true;win.matchMedia=()=>({matches:true});win.setTimeout=f=>{f();return 0;};
  return {doc,win,map,data};
}
function teacherTests(core,cc,teacher){
  let count=0;const ok=(x,m)=>{if(!x)throw Error(m);count++;};
  let rng=0;const fill=b=>{b[0]=rng++*137>>>0;};
  const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  let s=core.fresh(35);s=core.toggleExcluded(s,3);
  const pairs=[[1,2],[2,4],[4,5],[1,5],[3,8]];
  for(let n=2;n<=100;n++){
    const x=core.fresh(n),p=[[1,2]];
    for(const k of [2,Math.min(6,n),n]){
      const out=teacher.constrainedGroups(x,'count',k,p,fill);
      ok(out.status==='ok'&&teacher.groupFits(out.result,p)&&Boolean(cc.validGroups(out.result)),'constrained balance '+n+'/'+k);
    }
    const cols=Math.ceil(Math.sqrt(n)),rows=Math.ceil(n/cols);
    const fixed=[{n:1,row:rows,col:cols}];
    const result=teacher.lockedSeats(x,rows,cols,fixed,fill);
    ok(Boolean(cc.validSeats(result))&&result.cells.at(-1)===1,'lock preserved '+n);
    ok(teacher.swapSeats(x,result,fixed,result.cells.length-1,0)===null,'cannot move locked '+n);
    const roles=teacher.assignRoles(cc.groups(x,'count',Math.min(n,5),fill),fill);
    ok(teacher.validRoles(roles)&&roles.groups.every((g,i)=>roles.roles[i].length===Math.min(4,g.length)),'distinct roles '+n);
  }
  const out=teacher.constrainedGroups(s,'count',6,pairs,fill);
  ok(out.status==='ok'&&teacher.groupFits(out.result,pairs),'multi constraints');
  ok(teacher.constrainedGroups(s,'count',1,pairs,fill).status==='impossible','one group impossible');
  ok(teacher.constrainedGroups(core.fresh(3),'count',2,[[1,2],[1,3],[2,3]],fill).status==='impossible','triangle impossible');
  ok(teacher.constrainedGroups(s,'count',6,pairs,fill,0).status==='limit','search cap distinct');
  ok(eq(teacher.pairAdd([],5,1,35),[[1,5]])&&teacher.pairAdd([[1,5]],5,1,35)===null,'pair normalize duplicate');
  ok(teacher.pairAdd([],1,1,35)===null&&teacher.pairAdd([],1,36,35)===null,'invalid pairs');
  ok(teacher.constrainedGroups(s,'count',1,[[3,4]],fill).status==='ok','absent pair ignored');
  let locks=teacher.addLock([],7,1,2,35,6,6);
  ok(teacher.addLock(locks,8,1,2,35,6,6)===null,'seat collision rejected');
  locks=teacher.addLock(locks,7,6,6,35,6,6);
  ok(locks.length===1&&locks[0].row===6,'update lock');
  ok(teacher.checkLocks(s,5,6,locks)==='outside','out of bounds');
  const seat=teacher.lockedSeats(s,6,6,[...locks,{n:3,row:1,col:1}],fill);
  ok(seat.cells.at(-1)===7&&!seat.cells.includes(3)&&teacher.seatFits(s,seat,locks),'absent lock ignored');
  const swap=teacher.swapSeats(s,seat,locks,0,1);
  ok(swap&&swap.cells[0]===seat.cells[1]&&swap.cells[1]===seat.cells[0]&&teacher.seatFits(s,swap,locks),'unlocked swap');
  ok(teacher.swapSeats(s,seat,locks,0,35)===null,'fixed swap rejection');
  ok(teacher.swapSeats(core.fresh(35),seat,locks,0,1)===null,'stale roster swap rejection');
  const roles=teacher.assignRoles(out.result,fill);
  ok(teacher.validRoles(roles)&&teacher.roleRows(roles).length===35,'role export');
  ok(teacher.validRoles(cc.restore(JSON.stringify({...cc.fresh(),groups:roles})).groups),'role persistence');
  const broken={...roles,roles:roles.roles.map(r=>r.map(()=>999))};
  ok(!teacher.validRoles(cc.restore(JSON.stringify({...cc.fresh(),groups:broken})).groups),'reject bad restored roles');
  return count;
}
async function teacherUI(core,cc,teacher,ids,boot,fakeDOM){
  let count=0;const ok=(x,m)=>{if(!x)throw Error(m);count++;};
  const f=fakeDOM(ids,{'gorilla-draw:v2':JSON.stringify(core.fresh(12,{speed:'instant'}))});
  const {map:m,win,data,doc}=f;boot(core,cc,doc,win);
  const ex=()=>JSON.parse(data['gorilla-draw:classroom:v1']);
  await m.modes.children[1].click();m['pair-a'].value='1';m['pair-b'].value='2';await m['pair-add'].click();
  ok(m['pair-list'].children.length===1,'pair UI add');
  await m['group-make'].click();ok(teacher.groupFits(ex().groups,[[1,2]]),'constraint UI');
  await m['role-make'].click();ok(teacher.validRoles(ex().groups),'assign roles UI');
  await m['role-clear'].click();ok(!ex().groups.roles,'clear roles');
  await m['role-make'].click();
  await m.modes.children[2].click();
  m['lock-n'].value='1';m['lock-row'].value='1';m['lock-col'].value='1';await m['lock-add'].click();
  await m['seat-make'].click();
  ok(ex().seats.cells[0]===1&&m['seat-results'].children[0].disabled,'fixed seat UI');
  const before=ex().seats.cells;
  await m['seat-results'].children[1].click();
  await m['seat-results'].children[2].click();
  ok(ex().seats.cells[1]===before[2]&&ex().seats.cells[2]===before[1],'tap swap');
  await m['seat-undo-swap'].click();ok(JSON.stringify(ex().seats.cells)===JSON.stringify(before),'undo swap');
  await m['seat-results'].children[1].emit('dragstart');await m['seat-results'].children[2].emit('drop');
  ok(ex().seats.cells[1]===before[2],'drag swap');
  await m.project.click();ok(doc.documentElement.dataset.project==='on'&&m.shared.hidden&&m['seat-results'].children[1].disabled,'projection UI');
  await m.project.click();ok(doc.documentElement.dataset.project==='off'&&!m.shared.hidden,'exit projection');
  ok(!Object.keys(ex()).includes('pairs')&&!Object.keys(ex()).includes('locks'),'no private rules saved');
  await win.emit('pagehide');ok(m['lock-list'].children.length===0&&m['pair-list'].children.length===0,'private rules cleared');
  ok(ex().seats.cells[0]===1&&teacher.validRoles(ex().groups),'results preserved on leaving');
  const again=fakeDOM(ids,data);boot(core,cc,again.doc,again.win);ok(again.map['lock-list'].children.length===0&&again.map['pair-list'].children.length===0,'reload no private rules');
  return count;
}
(async()=>{console.log(teacherTests(core,cc,teacher)+' teacher core assertions passed');console.log(await teacherUI(core,cc,teacher,ids,boot,fakeDOM)+' teacher simulated UI assertions passed');})().catch(e=>{console.error(e);process.exitCode=1;});
