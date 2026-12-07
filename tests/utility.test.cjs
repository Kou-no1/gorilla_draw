'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const get=id=>html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'))[1];
const ctx=vm.createContext({});
const core=vm.runInContext(get('draw-core')+'\ncreateDrawCore()',ctx);
const cc=vm.runInContext(get('classroom-core')+'\ncreateClassroomCore(createDrawCore())',ctx);
const util=vm.runInContext('createUtilityCore(createDrawCore())',ctx);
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
function utilityTests(core,util){
  let count=0;const ok=(x,m)=>{if(!x)throw Error(m);count++;};
  let seed=123456789;const fill=b=>{seed^=seed<<13;seed^=seed>>>17;seed^=seed<<5;b[0]=seed>>>0;};
  for(let total=1;total<=100;total++){
    let s=core.fresh(total),r=util.freshRotation(total);
    const size=Math.min(total,3);
    for(let round=0;round<total*2;round++){
      const result=util.nextRotation(s,r,'daily',size,fill);
      ok(result&&new Set(result.selected).size===size,'unique rotation '+total+'/'+round);
      r=result.rotation;
    }
    const tally=util.counts(r,'daily').slice(1);
    ok(Math.max(...tally)-Math.min(...tally)<=1,'balanced rotation '+total);
    ok(r.duty.length===0,'independent rotation '+total);
  }
  let s=core.fresh(6),r=util.freshRotation(6);
  s=core.toggleExcluded(s,2);
  const a=util.nextRotation(s,r,'daily',3,fill);
  ok(!a.selected.includes(2),'skip absent');
  const b=util.nextRotation(s,a.rotation,'daily',3,fill);
  ok(b.rotation.daily.length===2,'append history');
  ok(util.undoRotation(b.rotation,'daily').daily.length===1,'undo');
  ok(util.resetRotation(b.rotation,'daily').daily.length===0,'reset');
  ok(util.nextRotation(s,b.rotation,'daily',6,fill)===null,'reject over roster');
  ok(util.nextRotation(s,{total:6,daily:Array.from({length:1000},()=>[1]),duty:[]},'daily',1,fill)===null,'history cap');
  ok(util.restoreRotation({total:6,daily:[[1,1]],duty:[]})===null,'reject duplicate');
  ok(util.restoreRotation({total:6,daily:[[7]],duty:[]})===null,'reject range');
  const cards=util.makeCards(100,fill);
  ok(cards.length===100&&new Set(cards.map(x=>x.join(','))).size===100,'100 unique cards');
  cards.forEach((c,i)=>ok(util.validCard(c)&&c[12]===null,'valid card '+i));
  ok(util.restoreCards([cards[0],cards[0]])===null,'duplicate card restore rejected');
  ok(util.makeCards(0,fill)===null&&util.makeCards(101,fill)===null,'card count validation');
  ok(util.restoreCards([[...cards[0].slice(0,12),22,...cards[0].slice(13)]])===null,'invalid free');
  ok(util.keys(1).draw==='gorilla-draw:v2'&&util.keys(1).extra==='gorilla-draw:classroom:v1','legacy keys');
  ok(new Set(Array.from({length:10},(_,i)=>util.keys(i+1).draw)).size===10,'isolated slots');
  ok(util.classSlot('11')===1&&util.classSlot('4')===4,'slot validation');
  ok(util.restoreLabels('bad').length===10&&util.label('A\nB',null)===null,'class label validation');
  return count;
}
async function utilityUI(core,cc,util,ids,boot,fakeDOM){
  let count=0;const ok=(x,m)=>{if(!x)throw Error(m);count++;};
  const first={...core.fresh(12,{speed:'instant'}),history:[7]};
  const f=fakeDOM(ids,{'gorilla-draw:v2':JSON.stringify(first)});
  const {map:m,win,doc,data}=f;let prints=0;win.print=()=>prints++;
  boot(core,cc,doc,win);
  const current=()=>JSON.parse(data['gorilla-draw:classroom:v1']);
  await m.modes.children[4].click();
  await m['rotation-absence-grid'].children[6].click();
  ok(m['rotation-absence-status'].textContent.includes('当番専用'),'independent absence UI');
  await m['rotation-next'].click();ok(current().rotation.daily.length===1&&current().rotation.daily[0].length===2&&!current().rotation.daily[0].includes(7),'rotation UI with absence');
  ok(JSON.parse(data['gorilla-draw:v2']).history[0]===7&&JSON.parse(data['gorilla-draw:v2']).excluded.length===0,'rotation absence preserves draw');
  await m['rotation-absence-reset'].click();ok(m['rotation-absence-status'].textContent.includes('共通'),'rotation absence reset');
  await m['rotation-types'].children[1].click();await m['rotation-next'].click();ok(current().rotation.duty.length===1,'duty UI');
  await m['rotation-undo'].click();ok(current().rotation.duty.length===0&&current().rotation.daily.length===1,'undo independent');
  await m.modes.children[3].click();m['card-count'].value='7';await m['card-count'].emit('change');await m['card-make'].click();
  ok(current().cards.length===7&&m['card-preview'].children.length===4,'card generation UI');
  await m['card-print'].click();ok(prints===1&&m['print-root'].children.length===2&&doc.documentElement.dataset.printing==='on','4 cards per print sheet');
  await win.emit('afterprint');ok(!m['print-root'].children.length&&doc.documentElement.dataset.printing==='off','print cleanup');
  await m.modes.children[1].click();await m['group-make'].click();await m['role-make'].click();await m['group-print'].click();ok(prints===2&&m['print-root'].children.length===1,'group print');
  await win.emit('afterprint');await m.modes.children[2].click();await m['seat-make'].click();await m['seat-print'].click();ok(prints===3&&m['print-page-style'].textContent.includes('landscape'),'seat landscape print');
  await win.emit('afterprint');
  await m.modes.children[0].click();m['roster-input'].value='TEST_PRIVATE_NAME';await m['roster-apply'].click();await m['roster-show'].click();
  await m['class-slots'].children[1].click();
  ok(JSON.parse(data['gorilla-draw:active-class:v1'])===2&&JSON.parse(data['gorilla-draw:class:2:draw']).history.length===0,'new class separate');
  ok(m['roster-status'].textContent.startsWith('0人'),'class switch clears roster');
  ok(JSON.parse(data['gorilla-draw:v2']).history[0]===7&&current().cards.length===7,'old profile preserved');
  m['class-label'].value='5年2組';await m['class-name-save'].click();ok(m['class-current'].textContent==='5年2組','class rename');
  await m['class-slots'].children[0].click();ok(m['class-current'].textContent==='学級 1'&&m['drawn'].textContent===1&&current().rotation.daily.length===1,'switch restores legacy');
  await m.project.click();ok(m['class-picker'].hidden&&doc.documentElement.dataset.project==='on','projection hides class manager');
  await m.project.click();
  await m['class-slots'].children[1].click();
  const again=fakeDOM(ids,data);boot(core,cc,again.doc,again.win);ok(again.map['class-current'].textContent==='5年2組','reload active class');
  ok(!JSON.stringify(data).includes('TEST_PRIVATE_NAME'),'no name persisted');
  return count;
}
(async()=>{console.log(utilityTests(core,util)+' utility core assertions passed');console.log(await utilityUI(core,cc,util,ids,boot,fakeDOM)+' utility simulated UI assertions passed');})().catch(e=>{console.error(e);process.exitCode=1;});
