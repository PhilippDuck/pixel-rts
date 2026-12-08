const handler = {
  get(t, p) { if (p === Symbol.toPrimitive) return () => 0; if (p === Symbol.iterator) return function* () {}; if (p === 'then') return undefined; if (p in t) return t[p]; if (p === 'x' || p === 'y' || p === 'z' || p === 'w') return (t[p] = 0); return (t[p] = mk()); }, // Koordinaten wie bei echten Vektoren als Zahl (Spielstände müssen klonbar sein)
  set(t, p, v) { t[p] = v; return true; },
  apply() { return mk(); },
  construct() { return mk(); }
};
function mk() { const f = function () {}; return new Proxy(f, handler); }
const base = mk();
export const MathUtils = { clamp: (v, a, b) => Math.min(b, Math.max(a, v)), degToRad: d => d * Math.PI / 180, lerp: (a, b, t) => a + (b - a) * t, smoothstep: (x, a, b) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); }, euclideanModulo: (n, m) => ((n % m) + m) % m, damp: (x, y, l, dt) => x + (y - x) * (1 - Math.exp(-l * dt)) };
export class WebGLRenderer { constructor() { const c = document.createElement('canvas'); return new Proxy(Object.assign(function () {}, { domElement: c, getPixelRatio: () => 1, setAnimationLoop(cb) { const f = () => { try { cb(); } catch (e) { console.error('LOOP', e.stack); return; } requestAnimationFrame(f); }; requestAnimationFrame(f); } }), handler); } }
export class Clock { constructor() { this.t = performance.now(); } getDelta() { const n = performance.now(), d = (n - this.t) / 1000; this.t = n; return d; } }
export const Object3D = { DEFAULT_UP: mk() };
export default base;
const names = ['DataTexture','BufferGeometry','Float32BufferAttribute','CanvasTexture','NearestFilter','MeshToonMaterial','Scene','Color','HemisphereLight','DirectionalLight','Group','Matrix4','Quaternion','Vector3','Vector2','BoxGeometry','PlaneGeometry','CylinderGeometry','ConeGeometry','InstancedMesh','MeshBasicMaterial','Mesh','IcosahedronGeometry','SphereGeometry','RingGeometry','CircleGeometry','DoubleSide','MeshNormalMaterial','ShaderMaterial','OrthographicCamera','WebGLRenderTarget','HalfFloatType','DepthTexture','Raycaster','Plane','PCFShadowMap','Euler','Shape','ShapeGeometry'];
export const DataTexture = mk(); export const CanvasTexture = mk(); export const BufferGeometry = mk(); export const Float32BufferAttribute = mk();
export const NearestFilter = mk();
export const MeshToonMaterial = mk();
export const Scene = mk();
export const Color = mk();
export const HemisphereLight = mk();
export const DirectionalLight = mk();
export const Group = mk();
export const Matrix4 = mk();
export const Quaternion = mk();
export const BoxGeometry = mk();
export const PlaneGeometry = mk();
export const CylinderGeometry = mk();
export const ConeGeometry = mk();
export const InstancedMesh = mk();
export const MeshBasicMaterial = mk();
// Mesh: echte Position (Schüsse werden in der Simulation über m.position bewegt und gegen Barrieren geprüft), sonst Attrappe
export const Mesh = function () { const m = mk(); m.position = new Proxy(new Vector3(), { get: (t, k) => k in t ? t[k] : mk() }); return m; };
export const IcosahedronGeometry = mk();
export const SphereGeometry = mk();
export const RingGeometry = mk();
export const CircleGeometry = mk();
export const DoubleSide = mk();
export const MeshNormalMaterial = mk();
export const ShaderMaterial = mk();
export const OrthographicCamera = mk();
export const WebGLRenderTarget = mk();
export const HalfFloatType = mk();
export const DepthTexture = mk();
export const Raycaster = mk();
export const Plane = mk();
export const PCFShadowMap = mk();
export const Euler = mk();
export const Shape = mk();
export const ShapeGeometry = mk();

export class Vector3 { constructor(x=0,y=0,z=0){this.x=x;this.y=y;this.z=z;}
 set(x,y,z){this.x=x;this.y=y;this.z=z;return this;} copy(v){this.x=+v.x||0;this.y=+v.y||0;this.z=+v.z||0;return this;} clone(){return new Vector3(this.x,this.y,this.z);}
 add(v){this.x+=v.x;this.y+=v.y;this.z+=v.z;return this;} sub(v){this.x-=v.x;this.y-=v.y;this.z-=v.z;return this;}
 addScaledVector(v,s){this.x+=(+v.x||0)*s;this.y+=(+v.y||0)*s;this.z+=(+v.z||0)*s;return this;} multiplyScalar(s){this.x*=s;this.y*=s;this.z*=s;return this;} divideScalar(s){return this.multiplyScalar(1/s);}
 dot(v){return this.x*(+v.x||0)+this.y*(+v.y||0)+this.z*(+v.z||0);} setY(y){this.y=y;return this;} setFromMatrixColumn(){return this;} project(){return this;}
 lerpVectors(a,b,t){this.x=a.x+(b.x-a.x)*t;this.y=a.y+(b.y-a.y)*t;this.z=a.z+(b.z-a.z)*t;return this;} lerp(v,t){return this.lerpVectors(this,v,t);} length(){return Math.hypot(this.x,this.y,this.z);} }

export class Vector2 { constructor(x=0,y=0){this.x=x;this.y=y;} set(x,y){this.x=x;this.y=y;return this;} }
