import test from 'node:test';
import assert from 'node:assert/strict';
import { register, transform, transformedTrace } from '../src/registration.ts';

const p=(x,y)=>({x,y});
const old=[p(10,20),p(50,20),p(10,50)];
// 90 degrees clockwise on an upright page, scale 2, translate (100,50).
const incoming=[p(60,70),p(60,150),p(0,70)];
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-9,`${a} != ${b}`);

test('register solves rotation, scale and translation with held-out verification',()=>{
  const m=register(old,incoming);
  close(m.a,0);close(m.b,2);close(m.c,-2);close(m.d,0);
  close(m.e,100);close(m.f,50);close(m.error,0);
  assert.equal(m.pass,true);
  assert.deepEqual(transform(p(30,40),m),p(20,110));
});

test('held-out error is measured in incoming paper points with inclusive threshold',()=>{
  const within=register(old,[...incoming.slice(0,2),p(2,70)]);
  close(within.error,2);assert.equal(within.pass,true);
  const outside=register(old,[...incoming.slice(0,2),p(2.01,70)]);
  close(outside.error,2.01);assert.equal(outside.pass,false);
});

test('invalid, coincident and near-collinear landmarks are rejected',()=>{
  for(const bad of [
    [],[p(0,0),p(0,0),p(0,10)],
    [p(0,0),p(100,0),p(1,0)],
    [p(0,0),p(100,0),p(50,1)],
    [p(0,0),p(100,0),p(Infinity,30)]
  ]){
    assert.throws(()=>register(bad,incoming));
    assert.throws(()=>register(old,bad));
  }
});

test('trace transformation includes holes and preserves independent metadata',()=>{
  const m=register(old,incoming);
  const trace={id:'x',name:'Slab',kind:'area',unit:'m',points:[p(10,20),p(50,20),p(10,50)],
    holes:[[p(20,25),p(25,25),p(20,30)]],depth:.15,doors:1,material:'Concrete'};
  const result=transformedTrace(trace,m);
  assert.deepEqual(result.points,incoming);
  assert.deepEqual(result.holes,[[p(50,90),p(50,100),p(40,90)]]);
  assert.equal(result.id,trace.id);assert.equal(result.depth,.15);
  result.holes[0][0].x=0;
  assert.deepEqual(trace.holes[0][0],p(20,25));
});
