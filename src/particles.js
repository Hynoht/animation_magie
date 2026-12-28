// Particules 3D (size², selon la qualité) simulées sur GPU (position + vitesse dans deux textures flottantes).
import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { NOISE, PALETTE } from './glsl.js';

export const ROPE = 24;
export const MODE = { NONE: 0, OPEN: 1, CHARGE: 2, FORM: 3, SERPENT: 4, FUSION: 5 };

const SIM = /* glsl */`
precision highp float; precision highp int;
in vec2 vUv;
layout(location=0) out vec4 oPos; layout(location=1) out vec4 oVel;
uniform sampler2D tPos,tVel,tFluid;
uniform float uDt,uTime,uAspect;
uniform vec4 uHand[2];   // centre.xyz, taille
uniform vec4 uHandV[2];  // vitesse.xyz, débit d'émission
uniform vec4 uState[2];  // mode, élément, charge, roulis
uniform vec4 uForm[2];   // forme, échelle, lacet, -
uniform vec3 uTips[12];  // 5 bouts de doigts + paume, par main
uniform vec3 uRope[${ROPE * 2}];
uniform vec4 uBlast[2];  // centre.xyz, force (une seule image)
uniform vec4 uTor[2];    // x, base y, force, élément
uniform vec4 uPortal;    // x, y, rayon, force
${NOISE}
const float TAU=6.2831853;
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
vec3 onSphere(vec2 h){ float z=h.x*2.-1.,a=h.y*TAU,r=sqrt(max(0.,1.-z*z)); return vec3(r*cos(a),z,r*sin(a)); }

vec3 shape(int id, vec4 h){
  if(id==0){ // papillon qui bat des ailes
    float t=h.x*TAU*6.; float r=exp(sin(t))-2.*cos(4.*t)+pow(sin((2.*t-3.14159)/12.),5.);
    vec2 q=vec2(sin(t),cos(t))*r*.29*mix(1.,sqrt(h.y),step(.45,h.z));
    float f=.95*sin(uTime*4.5)*.8+.25; return vec3(q.x*cos(f),q.y,abs(q.x)*sin(f)); }
  if(id==1){ // galaxie spirale
    float r=pow(h.x,.7)*1.35; float a=floor(h.y*3.)/3.*TAU+r*3.6-uTime*(.9/(r+.35));
    vec3 q=vec3(cos(a)*r,0.,sin(a)*r)+(h.zwx-.5)*vec3(.24,.30*exp(-r*2.5)+.03,.24);
    q.yz=rot(.95)*q.yz; return q; }
  if(id==2){ // arêtes d'un hypercube en rotation 4D
    float e=floor(h.x*32.); int ax=int(mod(e,4.)); float b=floor(e/4.);
    vec3 s=vec3(mod(b,2.),mod(floor(b/2.),2.),floor(b/4.))*2.-1.; float t=h.y*2.-1.;
    vec4 q= ax==0?vec4(t,s): ax==1?vec4(s.x,t,s.yz): ax==2?vec4(s.xy,t,s.z): vec4(s,t);
    q.xw=rot(uTime*.7)*q.xw; q.yz=rot(uTime*.45)*q.yz; q.xz=rot(.5+uTime*.2)*q.xz;
    return q.xyz*(1.45/(2.7-q.w))+(h.zwx-.5)*.025; }
  if(id==3){ // double hélice
    float y=h.x*2.-1.,a=y*5.+uTime*1.6; float k=h.y;
    if(k<.72){ a+=step(.36,k)*3.14159; return vec3(cos(a)*.48,y*1.25,sin(a)*.48)+(h.zwx-.5)*.07; }
    y=(floor(h.x*22.)+.5)/11.-1.; a=y*5.+uTime*1.6; float s=h.z*2.-1.; return vec3(cos(a)*.48*s,y*1.25,sin(a)*.48*s); }
  float t=h.x*TAU*2.+uTime*.25; float a=h.y*TAU; // noeud torique
  float r=.72+.3*cos(1.5*t); vec3 c=vec3(r*cos(t),.42*sin(1.5*t),r*sin(t));
  vec3 q=c+vec3(cos(a)*cos(t),sin(a),cos(a)*sin(t))*.12; q.yz=rot(1.1)*q.yz; return q;
}

void main(){
  vec4 P=texture(tPos,vUv),V=texture(tVel,vUv);
  vec3 p=P.xyz,v=V.xyz; float life=P.w,elem=V.w;
  vec4 h=hash42(vUv*913.7+3.1);
  vec4 rnd=hash42(vUv*517.3+fract(uTime*7.13)*91.);
  int o=h.w<.5?0:1; h.w=fract(h.w*2.);
  vec4 H=uHand[o],HV=uHandV[o],S=uState[o];
  int mode=int(S.x+.5);
  float dt=uDt;

  // tornades : elles recrutent une partie des particules
  int tor=-1;
  for(int i=0;i<2;i++) if(uTor[i].z>.01 && fract(h.x*7.7+float(i)*.5)<.55*uTor[i].z) tor=i;

  bool gate=tor<0&&fract(h.y*5.3+h.x)<.55*uPortal.w; // étincelles du portail
  bool held=mode>=2||tor>=0;
  if(gate&&life<=.03){
    if(rnd.x>7.*dt){ oPos=vec4(0,-50,0,0); oVel=vec4(0); return; }
    float a=rnd.y*TAU; vec2 n=vec2(cos(a),sin(a));
    p=vec3(uPortal.xy+n*uPortal.z*(1.+(rnd.z-.5)*.03),(rnd.w-.5)*.05);
    v=vec3(vec2(-n.y,n.x)*(1.1+1.6*rnd.z)+n*(.15+.9*rnd.w*rnd.w),(rnd.x/dt/7.-.4)*.9); life=.45+.5*rnd.w; elem=0.;
  }
  if(life<=0.){
    float rate= tor>=0?6.: held?5.: mode==1?HV.w:0.;
    int hit=-1; for(int i=0;i<2;i++) if(uBlast[i].w>0.&&rnd.w<.45) hit=i;
    if(hit>=0){ p=uBlast[hit].xyz+(rnd.xyz-.5)*.16; v=vec3(0.); life=.7+.3*rnd.z; elem=S.y; } // une explosion crée sa propre matière
    else if(rnd.x<rate*dt){
      int k=int(rnd.y*6.); if(k==5&&rnd.z<.5) k=int(rnd.w*5.);
      p=uTips[o*6+min(k,5)]+(rnd.zwx-.5)*.05;
      v=HV.xyz*(.25+.45*rnd.w)+(rnd.yzw-.5)*.5;
      life=.55+.45*rnd.z; elem=S.y;
      if(tor>=0){ p=vec3(uTor[tor].x+(rnd.y-.5)*.5,uTor[tor].y+rnd.z*.4,(rnd.w-.5)*.4); elem=uTor[tor].w; }
    } else { oPos=vec4(0,-50,0,0); oVel=vec4(0,0,0,elem); return; }
  }

  // changement d'élément : conversion grain par grain (fondu)
  if(!gate&&(held||mode==1)){ float want=tor>=0?uTor[tor].w:S.y; if(abs(elem-want)>.5&&rnd.w<3.2*dt) elem=want; }
  int e=int(elem+.5);

  bool spring=false; vec3 target=p,ride=vec3(0.); float K=70.,D=10.; // ride : vitesse de la cible
  if(gate){ v.y-=1.6*dt; v*=exp(-1.3*dt); life-=dt*.35; }
  else if(tor>=0){
    float y=fract(h.y+uTime*(.16+.14*h.z)); float r=.05+.55*pow(y,1.6)*(.75+.5*h.z);
    float a=h.w*TAU+uTime*(9.-5.*y);
    target=vec3(uTor[tor].x+sin(uTime*1.7+y*4.)*.09*y+cos(a)*r,uTor[tor].y+y*2.1,sin(a)*r);
    if(abs(target.y-p.y)>1.2) p=target; // retour discret du sommet à la base
    K=130.;D=13.;spring=true;
  } else if(mode==2){
    float R=H.w*(.62+.55*S.z)*(.75+.5*h.z); vec3 n=onSphere(h.xy);
    float a=uTime*(2.5+5.*S.z)*(.6+h.w); n.xz=rot(a)*n.xz; n.xy=rot(h.w*TAU)*n.xy;
    target=H.xyz+n*R; ride=HV.xyz; K=60.+90.*S.z; D=11.; spring=true;
  } else if(mode==3){
    vec3 q=shape(int(uForm[o].x+.5),h); q.xz=rot(uForm[o].z)*q.xz; q.xy=rot(S.w)*q.xy;
    target=H.xyz+q*uForm[o].y; ride=HV.xyz; K=38.+60.*h.w; D=10.5; spring=true;
  } else if(mode==4){ // serpent le long de la corde
    float s=pow(h.x,.85)*${(ROPE - 1).toFixed(1)}; int i=int(s); i=min(i,${ROPE - 2});
    vec3 a=uRope[o*${ROPE}+i],b=uRope[o*${ROPE}+i+1]; vec3 c=mix(a,b,s-float(i));
    vec3 t=normalize(a-b+vec3(1e-4)); vec3 n=normalize(cross(t,vec3(.1,.2,1.))),m=cross(t,n);
    float u=s/${(ROPE - 1).toFixed(1)}; float R=(.02+.085*sin(3.14159*pow(1.-u,.6)))*(h.y<.75?1.:1.7);
    float w=h.z*TAU+u*26.-uTime*6.; float wave=sin(u*13.-uTime*5.)*.07*u;
    target=c+n*(cos(w)*R+wave)+m*sin(w)*R; ride=HV.xyz*(1.-u)*(1.-u); K=170.; D=17.; spring=true;
  } else if(mode==5){
    float R=uForm[o].y*(1.+.25*h.z*h.z); vec3 n=onSphere(h.xy);
    float dir=o==0?1.:-1.; n.xz=rot(dir*uTime*(1.8+2.*h.w))*n.xz; n.xy=rot(dir*(.7+.5*sin(uTime*.6)))*n.xy;
    if(h.w>.8) { float a=h.y*TAU+uTime*3.; n=vec3(cos(a),.18*cos(a),sin(a))*(1.45+h.x*.5); }
    target=H.xyz+n*R; ride=HV.xyz; K=75.; D=10.; spring=true;
  } else if(mode==1&&e!=0&&e!=3&&h.y<.6){ // main ouverte : l'élément orbite autour de la paume
    float a=h.x*TAU,R=H.w; vec3 q;
    if(e==1){ a+=uTime*2.6; q=vec3(cos(a),.32*sin(a*2.+uTime),sin(a))*R*(1.35+.25*h.z)+(h.zwx-.5)*R*.35; q.xy=rot(.5*sin(uTime*.7)+(o==0?.5:-.5))*q.xy; }
    else if(e==2){ float y=fract(h.z+uTime*.35); a+=uTime*7.; float r=R*(.35+1.7*y); q=vec3(cos(a)*r,(y*3.-.9)*R,sin(a)*r); if(abs(H.y+q.y-p.y)>R*2.) p=H.xyz+q; }
    else { float ring=floor(h.z*3.); a+=uTime*(2.4-ring*.6); q=vec3(cos(a),0.,sin(a))*R*(1.1+ring*.42+h.w*.1); q.yz=rot(.5+ring*.8)*q.yz; q.xy=rot(ring*1.1+uTime*.25)*q.xy; }
    target=H.xyz+q; ride=HV.xyz; K=42.; D=8.; spring=true;
  }

  if(spring){
    // ressort implicite : stable à toute cadence, et sans traîner derrière une main en mouvement
    v=(v+((target-p)*K+ride*D*.85)*dt)/(1.+D*dt+K*dt*dt);
    life=min(1.,life+dt*2.5);
  } else {
    vec2 uv=p.xy/vec2(uAspect,1.)*.5+.5;
    vec2 f=texture(tFluid,clamp(uv,0.,1.)).xy;
    float q=2.6,tt=uTime*.6;
    vec3 c=vec3(vnoise3(vec3(p.yz*q,tt))-vnoise3(vec3(p.zy*q+9.,tt)),vnoise3(vec3(p.zx*q+4.,tt))-vnoise3(vec3(p.xz*q+17.,tt)),vnoise3(vec3(p.xy*q+31.,tt))-.5);
    float T=1.5;
    if(gate) T=1.4;
    else if(e==0){ v.y+=2.6*dt; v+=c*9.*dt; v.xy+=(f-v.xy)*2.6*dt; v*=exp(-1.1*dt); T=1.0+1.1*h.z; }
    else if(e==1){ v.y-=2.5*dt; v+=c*1.5*dt; v.xy+=(f-v.xy)*1.2*dt; v*=exp(-.35*dt); T=1.9;
      if(p.y<-.97&&v.y<0.){ v.y*=-.35; v.xz+=(rnd.xy-.5)*.7; p.y=-.97; } }
    else if(e==2){ v+=c*11.*dt; v.xy+=(f*1.3-v.xy)*3.2*dt; v*=exp(-.6*dt); T=2.4; }
    else if(e==3){ if(rnd.y<9.*dt) v+=(rnd.zwx-.5)*7.; v*=exp(-3.2*dt); T=.55+.5*h.z; }
    else { v+=c*3.*dt; v.xy+=(f-v.xy)*1.1*dt; v*=exp(-.8*dt); T=3.2; }
    life-=dt/T;
  }

  for(int i=0;i<2;i++) if(uBlast[i].w>0.){
    vec3 d=p-uBlast[i].xyz; float r=length(d); vec3 n=normalize(d+onSphere(rnd.xy)*(.08+r*.25));
    v+=n*uBlast[i].w*(.35+1.1*rnd.z*rnd.z)*exp(-r*r*.9); life=max(life,.6+.4*rnd.w);
  }
  float sp=length(v); v*=min(1.,12./max(sp,1e-3));
  p+=v*dt;
  oPos=vec4(p,life); oVel=vec4(v,elem);
}`;

export class Particles {
  constructor(renderer, SIZE) {
    this.renderer = renderer;
    const COUNT = this.count = SIZE * SIZE;
    const type = renderer.extensions.has('EXT_color_buffer_float') ? THREE.FloatType : THREE.HalfFloatType;
    const rt = () => new THREE.WebGLRenderTarget(SIZE, SIZE, {
      count: 2, type, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter,
    });
    this.rt = [rt(), rt()];
    const v4 = n => Array.from({ length: n }, () => new THREE.Vector4());
    const v3 = n => Array.from({ length: n }, () => new THREE.Vector3());
    this.u = {
      tPos: { value: null }, tVel: { value: null }, tFluid: { value: null },
      uDt: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 },
      uHand: { value: v4(2) }, uHandV: { value: v4(2) }, uState: { value: v4(2) }, uForm: { value: v4(2) },
      uTips: { value: v3(12) }, uRope: { value: v3(ROPE * 2) }, uBlast: { value: v4(2) }, uTor: { value: v4(2) }, uPortal: { value: new THREE.Vector4() },
    };
    this.quad = new FullScreenQuad(new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3, uniforms: this.u, fragmentShader: SIM,
      vertexShader: 'out vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      depthTest: false, depthWrite: false, blending: THREE.NoBlending,
    }));

    const ref = new Float32Array(COUNT * 3);
    // ordre mélangé : réduire drawRange allège uniformément
    for (let i = 0; i < COUNT; i++) {
      const j = (i * 40507) % COUNT;
      ref[i * 3] = ((j % SIZE) + 0.5) / SIZE; ref[i * 3 + 1] = (Math.floor(j / SIZE) + 0.5) / SIZE;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(ref, 3));
    this.draw = { tPos: { value: null }, tVel: { value: null }, uH: { value: 900 }, uTime: this.u.uTime, uGain: { value: Math.min(2, 256 / SIZE) },
      uDense: { value: new THREE.Vector2(1, 1) }, uTor: this.u.uTor };
    this.points = new THREE.Points(geo, new THREE.ShaderMaterial({
      uniforms: this.draw, transparent: true, depthTest: false, depthWrite: false,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      vertexShader: /* glsl */`
        uniform sampler2D tPos,tVel; uniform float uH,uTime,uGain; uniform vec2 uDense; uniform vec4 uTor[2]; varying vec4 vCol; varying vec3 vDir;
        ${NOISE} ${PALETTE}
        void main(){
          vec4 P=texture2D(tPos,position.xy),V=texture2D(tVel,position.xy);
          vec4 h=hash42(position.xy*331.); int e=int(V.w+.5); float life=P.w,sp=length(V.xyz);
          vec4 mv=modelViewMatrix*vec4(P.xyz,1.); gl_Position=projectionMatrix*mv;
          if(life<=0.||mv.z>-.25){ gl_Position=vec4(2,2,2,1); gl_PointSize=0.; return; }
          float s,a,o=0.,t; vec3 c;
          float fade=smoothstep(0.,.25,life);
          // les amas denses (orbe, serpent, tornade) sont atténués pour garder couleur et relief
          vec4 g=hash42(position.xy*913.7+3.1); float dense=g.w<.5?uDense.x:uDense.y;
          for(int i=0;i<2;i++) if(fract(g.x*7.7+float(i)*.5)<.55*uTor[i].z) dense=.17;
          float held=1.-smoothstep(.3,1.,dense); life=mix(life,.25+.75*fract(h.w+uTime*.5),held);
          if(e==0){ t=pow(life,1.5)*(.55+.45*h.x); c=palette(0,t); s=mix(.007,.026,h.y*h.y)*(.45+.55*life); a=.30; }
          else if(e==1){ t=.35+.35*h.x+.12*sp; c=palette(1,t); s=mix(.007,.021,h.y*h.y); a=.34; o=.22; }
          else if(e==2){ t=.35+.4*h.x; c=palette(2,t); s=mix(.005,.014,h.y); a=.24; }
          else if(e==3){ t=.4+.6*h.x; c=palette(3,t); s=mix(.005,.016,h.y); a=.42*(.35+.65*step(.4,hash11(h.z*77.+floor(uTime*24.)))); }
          else { t=h.x; c=h.z<.18?vec3(.25,.9,1.5):palette(4,.25+t*.75); s=mix(.005,.018,h.y*h.y*h.y); a=.42*(.45+.55*sin(uTime*(3.+h.w*6.)+h.x*40.)); }
          float st=1.+clamp(sp*(e==2?1.3:e==1?.9:.6),0.,4.5);
          vec4 q=projectionMatrix*modelViewMatrix*vec4(P.xyz+V.xyz*.01,1.);
          vec2 d=q.xy/q.w-gl_Position.xy/gl_Position.w; d.x*=projectionMatrix[1][1]/projectionMatrix[0][0];
          vDir=vec3(length(d)>1e-5?normalize(d):vec2(1,0),st);
          vCol=vec4(c*a*fade*uGain*dense/sqrt(st),o*fade*dense);
          gl_PointSize=clamp(s*st*uH*.5*projectionMatrix[1][1]/-mv.z,1.5,90.);
        }`,
      fragmentShader: /* glsl */`
        varying vec4 vCol; varying vec3 vDir;
        void main(){ vec2 c=(gl_PointCoord-.5)*vec2(2.,-2.);
          c=vec2(dot(c,vDir.xy),dot(c,vec2(-vDir.y,vDir.x))*vDir.z);
          float r=dot(c,c); if(r>1.) discard; float f=(1.-r); f*=f;
          gl_FragColor=vec4(vCol.rgb*(f+.8*exp(-r*14.)),vCol.a*f); }`,
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 5;
  }

  dispose() {
    this.rt.forEach(t => t.dispose()); this.quad.material.dispose(); this.quad.dispose();
    this.points.geometry.dispose(); this.points.material.dispose(); this.points.removeFromParent();
  }

  step(dt, time, fluidTexture) {
    this.u.uDt.value = dt; this.u.uTime.value = time; this.u.tFluid.value = fluidTexture;
    this.u.tPos.value = this.rt[0].textures[0]; this.u.tVel.value = this.rt[0].textures[1];
    this.renderer.setRenderTarget(this.rt[1]); this.quad.render(this.renderer); this.renderer.setRenderTarget(null);
    this.rt.reverse();
    this.draw.tPos.value = this.rt[0].textures[0]; this.draw.tVel.value = this.rt[0].textures[1];
    for (const b of this.u.uBlast.value) b.w = 0;
  }
}
