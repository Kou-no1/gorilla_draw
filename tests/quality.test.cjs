'use strict';
const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),assert=require('node:assert/strict');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const get=id=>html.match(new RegExp('<script id="'+id+'">([\\s\\S]*?)<\\/script>'))[1];
const ctx=vm.createContext({});
const core=vm.runInContext(get('draw-core')+'\ncreateDrawCore()',ctx);
const cc=vm.runInContext(get('classroom-core')+'\ncreateClassroomCore(createDrawCore())',ctx);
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
async function qualityTests(core,cc,ids,boot,fakeDOM){
  let count=0;const ok=(x,m)=>{if(!x)throw Error(m);count++;};
  const f=fakeDOM(ids,{'gorilla-draw:v2':JSON.stringify(core.fresh(12,{speed:'instant'}))});
  const {map:m,win,doc,data}=f;const set=win.localStorage.setItem;let blocked=true;
  win.localStorage.setItem=(k,v)=>{if(blocked)throw Error('quota');set(k,v);};
  boot(core,cc,doc,win);
  ok(m.storage.textContent.includes('未保存')&&!m['save-retry'].hidden,'failure visible');
  await m.draw.click();await m['result-back'].click();ok(m.drawn.textContent===1,'draw despite storage failure');
  await m['class-slots'].children[1].click();ok(m.drawn.textContent===0,'other class independent');
  await m.speeds.children[0].click();await m.draw.click();await m['result-back'].click();ok(m.drawn.textContent===1,'second class draw');
  await m['class-slots'].children[0].click();ok(m.drawn.textContent===1,'restore unsaved class');
  await m.draw.click();await m['result-back'].click();ok(m.drawn.textContent===2,'independent history');
  blocked=false;await m['save-retry'].click();
  ok(JSON.parse(data['gorilla-draw:v2']).history.length===2&&JSON.parse(data['gorilla-draw:class:2:draw']).history.length===1,'retry all classes');
  ok(m['save-retry'].hidden&&!m.storage.textContent.includes('未保存'),'warning cleared');
  await m['class-slots'].children[1].click();ok(m.drawn.textContent===1,'restore second class');
  const labelKey='gorilla-draw:class-labels:v1',metaKey='gorilla-draw:active-class:v1';
  data[metaKey]='7';const labels=JSON.parse(data[labelKey]);labels[0]='3年1組';data[labelKey]=JSON.stringify(labels);
  await win.emit('storage',{key:labelKey});ok(m['class-slots'].children[0].textContent==='3年1組','rename sync');
  await m.draw.click();await m['result-back'].click();ok(data[metaKey]==='7'&&JSON.parse(data[labelKey])[0]==='3年1組','no unrelated metadata overwrite');
  const again=fakeDOM(ids,{...data,[metaKey]:'2'});boot(core,cc,again.doc,again.win);ok(again.map.drawn.textContent===2,'reload persisted profile');
  return count;
}
qualityTests(core,cc,ids,boot,fakeDOM).then(n=>console.log(n+' quality regression assertions passed')).catch(e=>{console.error(e);process.exitCode=1;});
