// Fluide 2D (Navier-Stokes, « stable fluids ») sur GPU, couvrant l'écran.
// Vitesse en unités monde/s (hauteur d'écran = 2). Teinture : r feu, g eau, b brume, a nébuleuse.
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FULLSCREEN_VERT, NOISE } from './glsl.js';

export const MAX_SPLATS = 24;

const SPLAT = /* glsl */`
uniform int uCount; uniform float uAspect, uDt;
uniform vec4 uSeg[${MAX_SPLATS}];   // segment parcouru : départ.xy, arrivée.xy
uniform vec4 uPush[${MAX_SPLATS}];  // vitesse.xy, rayon, poussée radiale
uniform vec4 uInk[${MAX_SPLATS}];   // teinture ajoutée par seconde
uniform float uSwirl[${MAX_SPLATS}];
vec2 toSeg(vec2 p, vec4 s){ vec2 a=p-s.xy,b=s.zw-s.xy; return a-b*clamp(dot(a,b)/max(dot(b,b),1e-6),0.,1.); }
`;

const mat = (fragmentShader, uniforms) => new THREE.ShaderMaterial({
  vertexShader: FULLSCREEN_VERT, fragmentShader, uniforms,
  depthTest: false, depthWrite: false, blending: THREE.NoBlending,
});
const u = value => ({ value });

export class Fluid {
  constructor(renderer, aspect, { simH, dyeH, pressure }) {
    this.simH = simH; this.dyeH = dyeH; this.pressure = pressure;
    this.renderer = renderer;
    this.quad = new FullScreenQuad();
    const vecs = () => Array.from({ length: MAX_SPLATS }, () => new THREE.Vector4());
    this.splat = {
      uCount: u(0), uAspect: u(aspect), uDt: u(0), uSeg: u(vecs()), uPush: u(vecs()), uInk: u(vecs()),
      uSwirl: u(new Array(MAX_SPLATS).fill(0)),
    };
    const px = u(new THREE.Vector2());
    this.px = px;
    this.tVel = u(null); this.tDye = u(null);

    this.mCurl = mat(`varying vec2 vUv; uniform sampler2D tVel; uniform vec2 px;
      void main(){ float L=texture2D(tVel,vUv-vec2(px.x,0)).y,R=texture2D(tVel,vUv+vec2(px.x,0)).y,
        B=texture2D(tVel,vUv-vec2(0,px.y)).x,T=texture2D(tVel,vUv+vec2(0,px.y)).x;
        gl_FragColor=vec4(.5*(R-L-T+B),0,0,1); }`, { tVel: this.tVel, px });

    this.mVel = mat(`varying vec2 vUv; uniform sampler2D tVel,tCurl,tDye; uniform vec2 px; ${SPLAT}
      void main(){
        vec2 dim=vec2(2.*uAspect,2.);
        vec2 v=texture2D(tVel,vUv-texture2D(tVel,vUv).xy*uDt/dim).xy*exp(-.55*uDt);
        // confinement de vorticité : redonne les petits tourbillons
        float L=abs(texture2D(tCurl,vUv-vec2(px.x,0)).x),R=abs(texture2D(tCurl,vUv+vec2(px.x,0)).x),
              B=abs(texture2D(tCurl,vUv-vec2(0,px.y)).x),T=abs(texture2D(tCurl,vUv+vec2(0,px.y)).x);
        vec2 g=vec2(T-B,L-R); g/=length(g)+1e-3;
        v+=g*texture2D(tCurl,vUv).x*14.*uDt;
        vec4 d=texture2D(tDye,vUv);
        v.y+=(d.r*3.4-d.g*2.4+d.b*.25)*uDt;
        vec2 p=(vUv*2.-1.)*vec2(uAspect,1.);
        for(int i=0;i<${MAX_SPLATS};i++){ if(i>=uCount) break;
          vec2 q=toSeg(p,uSeg[i]); float r=uPush[i].z; float f=exp(-dot(q,q)/(r*r));
          v=mix(v,uPush[i].xy,f*min(1.,12.*uDt)*step(.001,dot(uPush[i].xy,uPush[i].xy)));
          vec2 n=q/(length(q)+.02);
          v+=(n*uPush[i].w+vec2(-n.y,n.x)*uSwirl[i])*f*uDt;
        }
        gl_FragColor=vec4(clamp(v,-9.,9.),0,1); }`,
      { tVel: this.tVel, tCurl: u(null), tDye: this.tDye, px, ...this.splat });

    this.mDiv = mat(`varying vec2 vUv; uniform sampler2D tVel; uniform vec2 px;
      void main(){ float L=texture2D(tVel,vUv-vec2(px.x,0)).x,R=texture2D(tVel,vUv+vec2(px.x,0)).x,
        B=texture2D(tVel,vUv-vec2(0,px.y)).y,T=texture2D(tVel,vUv+vec2(0,px.y)).y;
        gl_FragColor=vec4(.5*(R-L+T-B),0,0,1); }`, { tVel: this.tVel, px });

    this.mPre = mat(`varying vec2 vUv; uniform sampler2D tP,tDiv; uniform vec2 px; uniform float uKeep;
      void main(){ float s=texture2D(tP,vUv-vec2(px.x,0)).x+texture2D(tP,vUv+vec2(px.x,0)).x
        +texture2D(tP,vUv-vec2(0,px.y)).x+texture2D(tP,vUv+vec2(0,px.y)).x;
        gl_FragColor=vec4((s*uKeep-texture2D(tDiv,vUv).x)*.25,0,0,1); }`,
      { tP: u(null), tDiv: u(null), px, uKeep: u(1) });

    this.mGrad = mat(`varying vec2 vUv; uniform sampler2D tVel,tP; uniform vec2 px;
      void main(){ vec2 g=.5*vec2(texture2D(tP,vUv+vec2(px.x,0)).x-texture2D(tP,vUv-vec2(px.x,0)).x,
        texture2D(tP,vUv+vec2(0,px.y)).x-texture2D(tP,vUv-vec2(0,px.y)).x);
        vec2 e=smoothstep(vec2(0.),px*3.,vUv)*smoothstep(vec2(0.),px*3.,1.-vUv);
        gl_FragColor=vec4((texture2D(tVel,vUv).xy-g)*e.x*e.y,0,1); }`, { tVel: this.tVel, tP: u(null), px });

    this.mDye = mat(`varying vec2 vUv; uniform sampler2D tVel,tDye; uniform float uTime; ${SPLAT} ${NOISE}
      void main(){
        vec2 dim=vec2(2.*uAspect,2.);
        vec4 d=texture2D(tDye,vUv-texture2D(tVel,vUv).xy*uDt/dim);
        d*=exp(-vec4(1.9,.75,.7,1.15)*uDt);
        d=max(d-vec4(.10,.05,.03,.06)*uDt,0.);
        // le feu et l'eau s'annihilent en vapeur
        float m=min(d.r,d.g)*min(1.,9.*uDt); d.r-=m; d.g-=m; d.b+=m*2.2;
        vec2 p=(vUv*2.-1.)*vec2(uAspect,1.);
        float n=.35+1.3*vnoise(p*9.+vec2(uTime*2.,-uTime*5.));
        for(int i=0;i<${MAX_SPLATS};i++){ if(i>=uCount) break;
          vec2 q=toSeg(p,uSeg[i]); float r=uPush[i].z; d+=uInk[i]*exp(-dot(q,q)/(r*r*.45))*uDt*n; }
        gl_FragColor=min(d,vec4(1.25,1.2,1.,1.)); }`,
      { tVel: this.tVel, tDye: this.tDye, uTime: u(0), ...this.splat });

    this.resize(aspect);
  }

  resize(aspect) {
    this.dispose();
    const SIM_H = this.simH, DYE_H = this.dyeH;
    const rt = h => new THREE.WebGLRenderTarget(Math.round(h * aspect), h, {
      type: THREE.HalfFloatType, depthBuffer: false,
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
    });
    this.vel = [rt(SIM_H), rt(SIM_H)]; this.pre = [rt(SIM_H), rt(SIM_H)]; this.dye = [rt(DYE_H), rt(DYE_H)];
    this.curl = rt(SIM_H); this.div = rt(SIM_H);
    this.targets = [...this.vel, ...this.pre, ...this.dye, this.curl, this.div];
    for (const t of this.targets) { this.renderer.setRenderTarget(t); this.renderer.clear(); }
    this.renderer.setRenderTarget(null);
    this.px.value.set(1 / this.vel[0].width, 1 / this.vel[0].height);
    this.splat.uAspect.value = aspect;
  }

  dispose() { this.targets?.forEach(t => t.dispose()); }

  pass(material, target) {
    this.quad.material = material;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  // splats : [{x,y,px,py,vx,vy,radius,radial,swirl,ink:[r,g,b,a]}]
  step(dt, time, splats) {
    const s = this.splat, n = Math.min(splats.length, MAX_SPLATS);
    s.uCount.value = n; s.uDt.value = dt;
    for (let i = 0; i < n; i++) {
      const q = splats[i];
      s.uSeg.value[i].set(q.px ?? q.x, q.py ?? q.y, q.x, q.y);
      s.uPush.value[i].set(q.vx ?? 0, q.vy ?? 0, q.radius, q.radial ?? 0);
      s.uInk.value[i].fromArray(q.ink ?? [0, 0, 0, 0]);
      s.uSwirl.value[i] = q.swirl ?? 0;
    }
    this.tVel.value = this.vel[0].texture; this.tDye.value = this.dye[0].texture;
    this.pass(this.mCurl, this.curl);
    this.mVel.uniforms.tCurl.value = this.curl.texture;
    this.pass(this.mVel, this.vel[1]); this.vel.reverse(); this.tVel.value = this.vel[0].texture;
    this.pass(this.mDiv, this.div);
    this.mPre.uniforms.tDiv.value = this.div.texture;
    for (let i = 0; i < this.pressure; i++) {
      this.mPre.uniforms.uKeep.value = i ? 1 : 0.8;
      this.mPre.uniforms.tP.value = this.pre[0].texture;
      this.pass(this.mPre, this.pre[1]); this.pre.reverse();
    }
    this.mGrad.uniforms.tP.value = this.pre[0].texture;
    this.pass(this.mGrad, this.vel[1]); this.vel.reverse(); this.tVel.value = this.vel[0].texture;
    this.mDye.uniforms.uTime.value = time;
    this.pass(this.mDye, this.dye[1]); this.dye.reverse(); this.tDye.value = this.dye[0].texture;
    this.renderer.setRenderTarget(null);
  }
}
