// Höhenabhängige Deckung und schnelle Geschosse ohne Renderer.
import assert from 'node:assert/strict';
import {traceBarrier,makeBarrierHeights} from '../../terrain/occlusion.js';
import {createPathfindingSystem} from '../../pathfinding.js';
const N=10, half=5, TH=new Float32Array(N*N).fill(1), WALL=new Uint8Array(N*N);
const idx=(x,z)=>Math.floor(x+half)+N*Math.floor(z+half);
const p=(x,z=0,y=1)=>({x,z,y});
WALL[idx(0,0)]=1; TH[idx(0,0)]=3;
const house={x:2.5,z:2.5,w:1,d:1,height:3};
const urban={buildings:[house]};
const h=makeBarrierHeights(N,half,TH,WALL,urban,1.7,b=>b.height+1);
const ray=(a,b)=>traceBarrier(h,N,half,a,b);
assert.equal(ray(p(-3,.5),p(3,.5)),.5); // schnelle Granate
assert.equal(ray(p(-3,.5,6),p(3,.5,6)),null); // über Fels
assert.equal(ray(p(-3,1.5),p(3,1.5)),null); // seitlich vorbei
assert.equal(ray(p(3,.5),p(-3,.5)),1/3);
assert.equal(ray(p(2.5,2.5,9),p(2.5,2.5,1)),5/8); // Bombenabwurf auf Dach
assert(Math.abs(ray(p(-6,.5),p(3,.5))-2/3)<1e-9); // außerhalb starten
assert.equal(ray(p(-3,2.5,5),p(4,2.5,5)),null); // über Haus
assert.notEqual(ray(p(-3,2.5),p(4,2.5)),null);
assert.equal(makeBarrierHeights(N,half,TH,new Uint8Array(N*N),null,1.7,()=>0),null);
const empty=new Uint8Array(N*N);
const pf=createPathfindingSystem({getMap:()=>({N,TH,WALL,BLOCK:empty,FOREST:empty}),inMap:(i,j)=>i>=0&&j>=0&&i<N&&j<N,tileAt:idx,tc:i=>i-half+.5,ti:x=>Math.floor(x+half),getUnits:()=>[],Vector2:class{constructor(x,y){this.x=x;this.y=y;}}});
const unit={def:{dom:'ground'},pos:p(-1.5,.5)},target=p(1.5,.5);
const route=pf.findPath(unit,target.x,target.z,unit.pos.x,unit.pos.z,null,4,(x,z)=>ray(p(x,z),target)===null);
assert(route?.length);const last=route.at(-1);assert.equal(ray(p(last.x,last.y),target),null);
console.log('Fels, Häuser, Dach, Höhenvorteil, schnelle Geschosse, Umgehung und freie Feuerposition geprüft.');
