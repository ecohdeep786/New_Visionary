import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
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
