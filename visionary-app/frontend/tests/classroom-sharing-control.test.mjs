import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {StaticRouter} from 'react-router-dom';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {screenServer} from './helpers/reactScreen.mjs';

test('the class route keeps a stop control during tab loading, errors and pending selection',async t=>{
  const server=await screenServer({});
  t.after(()=>server.close());
  const {ScreenShareNotice}=await server.ssrLoadModule('/src/components/dashboard/ClassStudio.jsx');
  const render=(media,hasRoom)=>renderToStaticMarkup(createElement(ScreenShareNotice,{studio:{media},hasRoom,t:key=>key}));
  assert.equal(render({},false),'');
  for(const hasRoom of [true,false]) assert.match(render({starting:true},hasRoom),/Cancel/);
  assert.match(render({source:true},false),/Sharing screen.*Stop sharing/);
  // The loaded classroom supplies its own sharing indicator.
  assert.equal(render({source:true},true),'');
});

test('the teacher overview reserves live actions for a running lesson and keeps group tools collapsed',async t=>{
  const server=await screenServer({});
  t.after(()=>server.close());
  const {default:ClassStudio,ClassSessionButton}=await server.ssrLoadModule('/src/components/dashboard/ClassStudio.jsx');
  const {classroomCopy}=await server.ssrLoadModule('/src/lib/classroomCopy.js');
  const client=new QueryClient();
  t.after(()=>client.clear());
  function render(session,locale='en'){
    const students=[{id:'learner',name:'Student',online:true,usage:{},device:'laptop'}];
    const studio={data:{students,session,groups:[],files:[]},media:{streams:new Map()}};
    const props={studio,teacher:true,overview:true,t:classroomCopy(locale)};
    return renderToStaticMarkup(createElement(QueryClientProvider,{client},createElement(StaticRouter,{location:'/dashboard/class'},
      createElement(ClassSessionButton,props),createElement(ClassStudio,props))));
  }
  const idle=render(0);
  assert.equal(idle.match(/Start class/g)?.length,1);
  assert.match(idle,/<details class="cs-audience"><summary>.*All students.*New group.*<\/details>/);
  assert.doesNotMatch(idle,/cs-live-tools|Share screen|End class|<dialog/);
  assert.ok(idle.indexOf('Files')<idle.indexOf('cs-people'));
  const live=render(1);
  assert.match(live,/End class/);
  for(const label of ['Share screen','Pause classwork','Mute class audio','Open content','Request screen']){
    assert.equal(live.split('aria-label="'+label+'"').length,2);
  }
  for(const locale of ['hi','bn']) assert.doesNotMatch(render(1,locale),/>Share<|>Mute<|>Pause<|>Request<|>Open</);
});
