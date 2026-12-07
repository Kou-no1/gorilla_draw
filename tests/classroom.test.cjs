'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const get=id=>html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'))[1];
const ctx=vm.createContext({});
const draw=vm.runInContext(get('draw-core')+'\ncreateDrawCore()',ctx);
const cc=vm.runInContext(get('classroom-core')+'\ncreateClassroomCore(createDrawCore())',ctx);
const ui=get('draw-ui');
new vm.Script(ui);
const boot=vm.runInContext(ui.slice(0,ui.indexOf('const drawCore=createDrawCore();'))+'\nbootClassroom',ctx);
const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(x=>x[1]);assert.equal(new Set(ids).size,ids.length);
for(const m of ui.matchAll(/\$\('([^']+)'\)/g))assert.ok(ids.includes(m[1]),'missing '+m[1]);
function classroomTests(core,cc){
  let count=0;const ok=(x,m)=>{if(!x)throw Error(m);count++;};const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
  const fill=n=>b=>{b[0]=n;};
  const expectError=(f,m)=>{let caught=false;try{f();}catch{caught=true;}ok(caught,m);};
  for(let n=1;n<=100;n++){
    let s=core.fresh(n);
    if(n>1)s=core.toggleExcluded(s,n);
    const roster=cc.eligible(s);
    const all=cc.drawMany(s,roster.length,fill(5));
    ok(eq(all.numbers.slice().sort((a,b)=>a-b),roster),'batch permutation '+n);
    ok(s.history.length===0&&core.candidates(all.state).length===0,'immutable/exhaustion '+n);
    for(const v of [1,2,3,5,8,100]){
      const g=cc.groups(s,'size',v,fill(7));const sizes=g.groups.map(x=>x.length);
      ok(cc.validGroups(g)===g&&Math.max(...sizes)<=v&&Math.max(...sizes)-Math.min(...sizes)<=1,'size balance '+n+'/'+v);
      if(v<=roster.length){
        const g2=cc.groups(s,'count',v,fill(4));
        ok(cc.validGroups(g2)===g2&&g2.groups.length===v,'group count '+n+'/'+v);
      }
    }
    const cols=Math.ceil(Math.sqrt(roster.length)),rows=Math.ceil(roster.length/cols);
    const seat=cc.seats(s,rows,cols,fill(7));
    ok(cc.validSeats(seat)===seat&&seat.cells.filter(x=>x===null).length===rows*cols-roster.length,'seat permutation '+n);
  }
  let s=core.fresh(35);s=core.toggleExcluded(s,3);
  const first=cc.drawMany(s,5,fill(1));const second=cc.drawMany(first.state,4,fill(2));
  ok(new Set(second.state.history).size===9&&!second.state.history.includes(3),'multiple batches no repeat');
  ok(cc.drawMany(s,0,fill(0))===null&&cc.drawMany(s,35,fill(0))===null&&cc.drawMany(s,1.5,fill(0))===null,'invalid batch');
  ok(cc.groups(s,'count',35,fill(0))===null&&cc.groups(s,'count',0,fill(0))===null,'invalid group count');
  ok(cc.seats(s,1,1,fill(0))===null&&cc.seats(s,11,10,fill(0))===null,'invalid seats');
  ok(cc.signature(s)===cc.signature(first.state),'assignment ignores lottery history');
  const g=cc.groups(s,'count',6,fill(0)),seat=cc.seats(s,6,6,fill(2));
  const x={...cc.fresh(),groups:g,seats:seat,theme:'plain'};
  ok(eq(cc.restore(JSON.stringify(x)),x),'assignment restore');
  ok(cc.restore('bad').bingo.total===75,'invalid extra state');
  ok(cc.validGroups({...g,groups:[[1,1]]})===null,'corrupt group result');
  ok(cc.validSeats({...seat,cells:seat.cells.map(()=>1)})===null,'corrupt seat result');
  ok(cc.restore(JSON.stringify({...x,bingo:core.fresh(35)})).bingo.total===75,'reject invalid bingo state');
  let b=cc.fresh().bingo;for(let i=0;i<75;i++){b=core.draw(b,fill(i)).state;ok(new Set(b.history).size===i+1,'bingo unique '+i);}
  ok(core.draw(b,fill(0))===null,'bingo exhaustion');
  ok(eq([1,15,16,30,31,45,46,60,61,75].map(cc.bingoLabel),['B-1','B-15','I-16','I-30','N-31','N-45','G-46','G-60','O-61','O-75']),'bingo boundaries');
  ok(eq(cc.parseRoster('氏名\n山田\n\n佐藤',5),{1:'山田',3:'佐藤'}),'paste one column with blank');
  ok(eq(cc.parseRoster('番号\t氏名\n2\t山田\n5\t佐藤',5),{2:'山田',5:'佐藤'}),'paste spreadsheet two columns');
  ok(eq(cc.parseRoster('\ufeff番号,氏名\r\n2,"山田, 太郎"\r\n5,"佐藤 ""A"""',5,'csv'),{2:'山田, 太郎',5:'佐藤 "A"'}),'quoted CSV');
  ok(eq(cc.parseRoster('氏名\n山田\n山田',5),{1:'山田',2:'山田'}),'same name distinct numbers');
  expectError(()=>cc.parseRoster('2\tA\n2\tB',5),'reject duplicate number');
  expectError(()=>cc.parseRoster('6\tA',5),'reject out of range');
  expectError(()=>cc.parseRoster('1,A,B',5,'csv'),'reject invalid column count');
  expectError(()=>cc.parseRoster('1,"A',5,'csv'),'reject invalid quote');
  expectError(()=>cc.parseRoster('',5),'reject empty');
  expectError(()=>cc.parseRoster('1\t'+('x'.repeat(81)),5),'reject long name');
  ok(cc.csv([['=1','a"b',null]])==='\ufeff"\'=1","a""b",""\r\n','CSV injection guard and escaping');
  ok(cc.assignmentRows(seat,'seats').length===37&&cc.assignmentRows(g,'groups').length===35,'assignment exports');
  return count;
}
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
async function integrationTests(core,cc,ids,boot){
  let checks=0;const ok=(v,m)=>{if(!v)throw Error(m);checks++;};
  const prior={...core.fresh(35,{speed:'instant'}),excluded:[3],history:[7]};
  const f=fakeDOM(ids,{'gorilla-draw:v2':JSON.stringify(prior)});const {map:m,doc,win,data}=f;
  boot(core,cc,doc,win);
  const state=()=>JSON.parse(data['gorilla-draw:v2']),extra=()=>JSON.parse(data['gorilla-draw:classroom:v1']);
  ok(state().history[0]===7&&m.remaining.textContent===33,'legacy state restored');
  ok(m['view-draw'].hidden===false&&m['view-bingo'].hidden===true,'initial mode');
  await m['batch-presets'].children[2].click();await m.draw.click();
  ok(m.result.open&&state().history.length===4&&m['result-batch'].children.length===3,'batch dialog');
  ok(!state().history.includes(3)&&new Set(state().history).size===4,'batch excludes absence');
  await m['result-back'].click();ok(m['result-batch'].children.length===0&&m['result-person'].textContent==='','closed dialog clears names and cards');await m.undo.click();ok(state().history.length===3,'undo only one');
  await m['modes'].children[1].click();ok(!m['view-groups'].hidden&&m['view-draw'].hidden,'group mode');
  await m['group-make'].click();ok(extra().groups.groups.length===6&&extra().groups.groups.flat().length===34,'group render');
  const preserved=state().history.slice();
  await m['modes'].children[2].click();await m['seat-make'].click();ok(extra().seats.cells.length===36&&extra().seats.cells.filter(x=>x===null).length===2,'seat render');
  ok(JSON.stringify(state().history)===JSON.stringify(preserved),'independent assignment history');
  await m['modes'].children[3].click();ok(m.shared.hidden&&!m['view-bingo'].hidden,'bingo independent view');
  await m['bingo-draw'].click();await m['bingo-draw'].click();ok(extra().bingo.history.length===2&&state().history.length===3,'bingo independent draw');
  await m['bingo-undo'].click();ok(extra().bingo.history.length===1,'bingo undo');
  await m['modes'].children[0].click();m['roster-input'].value='番号\t氏名\n1\tTEST_PRIVATE_NAME\n7\tTEST_OTHER_NAME';
  await m['roster-apply'].click();ok(m['roster-status'].textContent.startsWith('2人')&&!m['roster-show'].disabled,'roster import');
  ok(!JSON.stringify(data).includes('TEST_PRIVATE_NAME')&&!JSON.stringify(data).includes('TEST_OTHER_NAME'),'names never saved');
  await m['roster-show'].click();ok(m['roster-show'].attributes['aria-pressed']==='true','names explicit opt in');
  await m.reset.click();await m.edit.click();await m.numbers.children[0].click();ok(state().excluded.includes(1),'shared exclusion update');
  await m['modes'].children[1].click();ok(m['group-export'].disabled&&m['group-result-note'].textContent.includes('以前'),'stale result detected');
  await m['group-make'].click();ok(!m['group-export'].disabled&&!extra().groups.groups.flat().includes(1),'regenerate valid result');
  await m.theme.click();ok(doc.documentElement.dataset.theme==='plain','theme switch');
  await win.emit('pagehide');ok(m['roster-status'].textContent.startsWith('0人')&&!JSON.stringify(data).includes('TEST_PRIVATE_NAME'),'pagehide clears names');
  const second=fakeDOM(ids,data);boot(core,cc,second.doc,second.win);
  ok(second.map['roster-status'].textContent.startsWith('0人')&&second.doc.documentElement.dataset.theme==='plain','reload privacy/theme');
  ok(JSON.parse(second.data['gorilla-draw:classroom:v1']).bingo.history.length===1,'reload bingo');
  await second.map['modes'].children[0].click();await second.map['batch-all'].click();await second.map.draw.click();
  ok(second.map.result.open&&second.map.next.hidden&&second.map['result-batch'].children.length===33,'all remaining batch and final');
  await second.map['result-back'].click();ok(second.map.draw.disabled&&JSON.parse(second.data['gorilla-draw:v2']).history.length===33,'final result retained');
  const tiny=fakeDOM(ids,{'gorilla-draw:v2':JSON.stringify(core.fresh(2))});boot(core,cc,tiny.doc,tiny.win);await tiny.map.modes.children[1].click();ok(!tiny.map['group-make'].disabled&&tiny.map['group-value'].value===2,'small roster default group count');
  const big=fakeDOM(ids,{'gorilla-draw:v2':JSON.stringify(core.fresh(100))});boot(core,cc,big.doc,big.win);await big.map.modes.children[2].click();ok(!big.map['seat-make'].disabled&&big.map['seat-rows'].value===10&&big.map['seat-cols'].value===10,'large roster default seats');
  return checks;
}
(async()=>{console.log(classroomTests(draw,cc)+' classroom core assertions passed');console.log(await integrationTests(draw,cc,ids,boot)+' simulated UI assertions passed');})().catch(e=>{console.error(e);process.exitCode=1;});
