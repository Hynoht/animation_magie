import * as THREE from 'three';
import { NOISE, PALETTE, FULLSCREEN_VERT } from './glsl.js';
import { BONES } from './hands.js';

const v4 = n => Array.from({ length: n }, () => new THREE.Vector4());
const v3 = n => Array.from({ length: n }, () => new THREE.Vector3());
const ADD = { transparent: true, depthTest: false, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor };

// ---- Fond : webcam rééclairée + rendu du fluide (feu, eau réfractante, brume, nébuleuse) ----
export function createBackdrop() {
  const uniforms = {
    tCam: { value: null }, uCam: { value: 0 }, uCover: { value: new THREE.Vector2(1, 1) },
    tDye: { value: null }, tVel: { value: null }, uPx: { value: new THREE.Vector2() },
    uTime: { value: 0 }, uAspect: { value: 1 },
    uLight: { value: v4(3) }, uLightCol: { value: v3(3) },
    uLens: { value: v4(3) }, uWave: { value: v4(4) }, uWaveCol: { value: v3(4) },
  };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
    uniforms, depthTest: false, depthWrite: false, vertexShader: FULLSCREEN_VERT,
    fragmentShader: /* glsl */`
      varying vec2 vUv;
      uniform sampler2D tCam,tDye,tVel; uniform vec2 uCover,uPx; uniform float uCam,uTime,uAspect;
      uniform vec4 uLight[3],uLens[3],uWave[4]; uniform vec3 uLightCol[3],uWaveCol[4];
      ${NOISE} ${PALETTE}
      vec3 cam(vec2 p){ vec2 c=.5+p/vec2(uAspect,1.)*.5*uCover*vec2(-1.,1.); vec3 k=texture2D(tCam,clamp(c,0.,1.)).rgb; return k*k*(.3*k+.7); }
      float lum(vec3 c){ return dot(c,vec3(.25,.65,.1)); }
      float surf(vec2 uv){ return smoothstep(.10,.62,texture2D(tDye,uv).g); }
      void main(){
        vec2 D=.5+(vUv-.5)*.97; // écarte la bordure du solveur
        vec2 A=vec2(uAspect,1.),p=(vUv*2.-1.)*A,off=vec2(0.); vec3 glow=vec3(0.);
        vec4 dye=texture2D(tDye,D); vec2 vel=texture2D(tVel,vUv).xy;

        for(int i=0;i<4;i++){ vec4 w=uWave[i]; if(w.w<=0.) continue;
          vec2 d=p-w.xy; float r=length(d)+1e-4,front=1.-exp(-w.z*2.2); front*=3.2;
          float width=.05+.10*w.z,k=exp(-pow((r-front)/width,2.))*w.w*exp(-w.z*2.2);
          off-=d/r*k*.16; glow+=uWaveCol[i]*k*(.5+.5*vnoise(d*6.))*.9; }
        for(int i=0;i<3;i++){ vec4 l=uLens[i]; if(l.z<=0.) continue;
          vec2 d=p-l.xy; float r=length(d); off-=d*l.w*exp(-pow(r/(l.z*1.5),2.)); }

        // eau : la teinture sert de hauteur, son gradient de normale
        float hL=surf(D-vec2(uPx.x,0)),hR=surf(D+vec2(uPx.x,0)),hB=surf(D-vec2(0,uPx.y)),hT=surf(D+vec2(0,uPx.y));
        float water=(hL+hR+hB+hT)*.25; vec2 n=vec2(hL-hR,hB-hT);
        float r1=vnoise(p*7.+vec2(uTime*.8,-uTime*.5)+vel*.3),r2=vnoise(p*7.+31.-vec2(uTime*.6,uTime*.7));
        n+=(vec2(r1,r2)-.5)*.35*water;
        off+=n*.17;
        off+=(vec2(vnoise(p*9.-vec2(0,uTime*4.)),vnoise(p*9.+9.-vec2(0,uTime*4.)))-.5)*dye.r*.035;
        off-=vel*dye.b*.012;

        vec2 q=p+off; vec3 img=vec3(0.),base;
        if(uCam>.001){
          img=vec3(cam(q+off*.10).r,cam(q).g,cam(q-off*.10).b);
          float L=lum(img); vec2 e=vec2(.012,0.);
          vec2 g=vec2(lum(cam(q+e.xy))-lum(cam(q-e.xy)),lum(cam(q+e.yx))-lum(cam(q-e.yx)));
          vec3 al=mix(vec3(L),img,.45); base=al*vec3(.27,.30,.36);
          for(int i=0;i<3;i++){ vec2 d=uLight[i].xy-p; float r2=dot(d,d);
            float relief=1.+clamp(dot(g,d/(sqrt(r2)+.1))*5.,-.7,1.2);
            base+=al*uLightCol[i]*uLight[i].z*relief*1.5/(1.+r2*4.5); }
          for(int i=0;i<4;i++) base+=al*uWaveCol[i]*uWave[i].w*exp(-uWave[i].z*3.5)*.8;
        } else base=vec3(0.);
        if(uCam<.999){
          float f=fbm(q*1.3+vec2(uTime*.03,-uTime*.02)); f=fbm(q*1.6+f*2.2);
          vec3 v=mix(vec3(.003,.006,.012),vec3(.022,.034,.050),f*f*1.6);
          for(int i=0;i<3;i++){ vec2 d=uLight[i].xy-p; v+=uLightCol[i]*uLight[i].z*f*f*.30/(1.+dot(d,d)*5.); }
          base=mix(v,base,uCam);
        }
        vec3 col=base;

        // brume / vapeur
        if(dye.b>.004){ float s=fbm(p*3.2-vel*.10+vec2(uTime*.12,-uTime*.25)); float m=dye.b*(.25+1.15*s*s*1.6);
          vec3 lit=vec3(.05,.075,.07); for(int i=0;i<3;i++){ vec2 d=uLight[i].xy-p; lit+=uLightCol[i]*uLight[i].z*.30/(1.+dot(d,d)*4.); }
          col=mix(col,lit*(.5+s),clamp(m*.8,0.,.75)); }
        // nébuleuse
        if(dye.a>.004){ float s=fbm(p*2.6+vel*.08+uTime*.08),d=dye.a*smoothstep(.15,.8,s+dye.a*.3);
          vec3 neb=palette(4,s*s*1.2)*d*.30+vec3(.02,.12,.34)*dye.a*(1.-s)*.8;
          vec2 g=p*26.,id=floor(g); vec4 h=hash42(id); vec2 c=fract(g)-.2-.6*h.xy;
          float star=step(.72,h.z)*exp(-dot(c,c)*160.)*(.5+.5*sin(uTime*(2.+4.*h.w)+h.x*30.));
          col=col*(1.-.55*min(1.,dye.a))+neb+vec3(2.,1.8,2.2)*star*min(1.,dye.a*1.6); }
        // eau
        if(water>.003){ float rim=length(n);
          vec3 N=normalize(vec3(n*3.2,1.)); float spec=pow(max(dot(N,normalize(vec3(-.45,.65,.75))),0.),48.);
          float ca=pow(1.-abs(r1-r2),9.);
          vec3 body=col*vec3(.45,.86,1.05)+vec3(.004,.035,.085)*(.6+water)+vec3(.05,.22,.34)*ca*.35;
          body+=palette(1,.62)*smoothstep(.05,.75,rim)*.42+vec3(1.3,1.7,1.9)*spec*1.1;
          col=mix(col,body,smoothstep(0.,.5,water)); }
        // feu
        if(dye.r>.004){ vec2 w=vec2(vnoise(p*4.-vec2(0,uTime*2.6)),vnoise(p*4.+13.-vec2(0,uTime*2.2)))-.5;
          float s=fbm(p*vec2(5.2,3.0)+w*1.5-vec2(0.,uTime*3.4)-vel*.12);
          float heat=texture2D(tDye,D+w*.035).r; float fl=smoothstep(.06,1.05,heat*(.30+1.5*s));
          col=col*(1.-.7*fl)+palette(0,pow(fl,1.7)*.92)*fl*.85+vec3(.16,.022,.0)*smoothstep(0.,.5,heat)*.5; }
        gl_FragColor=vec4(col+glow,1.);
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, u: uniforms };
}

// ---- Orbe : sphère analytique + bruit 3D ; mélange possible de deux éléments ----
export function createOrb() {
  const u = { uTime: { value: 0 }, uA: { value: 0 }, uB: { value: 0 }, uPower: { value: 0 }, uSeed: { value: Math.random() * 20 } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), new THREE.ShaderMaterial({
    ...ADD, blendDst: THREE.OneMinusSrcAlphaFactor, uniforms: u,
    vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */`
      varying vec2 vP; uniform float uTime,uPower,uSeed; uniform int uA,uB; ${NOISE} ${PALETTE}
      mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
      void main(){
        float r=length(vP); if(r>3.) discard; vec3 col=vec3(0.); float al=0.; float t=uTime+uSeed;
        float edge=smoothstep(1.,.95,r);
        if(r<1.){ float z=sqrt(1.-r*r); vec3 n=vec3(vP,z);
          vec3 q=n; q.xz=rot(t*.9)*q.xz; q.xy=rot(t*.35)*q.xy;
          float w=fbm3(q*1.9+t*.3),f=fbm3(q*2.6+w*2.4-t*.5); vec3 k=n*.45; k.xz=rot(-t*1.6)*k.xz; float g=fbm3(k*5.+w*2.+t);
          float m=uA==uB?0.:smoothstep(.42,.58,fbm3(q*1.4+9.)+.12*sin(t));
          float vein=pow(1.-abs(f*2.-1.),7.),fres=pow(1.-z,2.6);
          float v=clamp(f*f*1.1+vein*.5+uPower*.08,0.,1.);
          col=mix(palette(uA,v),palette(uB,v),m)*(.12+.75*vein+g*g*.6*uPower);
          col+=mix(palette(uA,.75),palette(uB,.75),m)*fres*.6; al=.78; col*=edge; al*=edge; }
        float a=atan(vP.y,vP.x),n1=vnoise3(vec3(cos(a)*2.2,sin(a)*2.2,r*1.7-t*2.4));
        float cor=exp(-max(r-1.,0.)*(4.6-2.6*n1*(.4+uPower)))*(.25+.9*n1)*(1.-edge)*smoothstep(3.,1.6,r);
        col+=mix(palette(uA,.42),palette(uB,.42),step(0.,vP.x*sin(t)+vP.y*cos(t)))*cor*(.28+.42*uPower);
        float I=smoothstep(0.,.12,uPower); gl_FragColor=vec4(col*I,al*I);
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false;
  return { mesh, u };
}

// ---- Sceau magique orienté selon la paume ----
export function createSigil() {
  const u = { uTime: { value: 0 }, uE: { value: 0 }, uI: { value: 0 } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 2.1), new THREE.ShaderMaterial({
    ...ADD, side: THREE.DoubleSide, uniforms: u,
    vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */`
      varying vec2 vP; uniform float uTime,uI; uniform int uE; ${NOISE} ${PALETTE}
      const float TAU=6.2831853;
      float line(float d,float w){ float a=fwidth(d)*1.1+w; return smoothstep(a,a*.25,abs(d)); }
      float poly(vec2 p,float n,float R,float rt){ float a=atan(p.y,p.x)+rt,s=TAU/n; a=mod(a,s)-s*.5; return length(p)*cos(a)-R*cos(s*.5); }
      void main(){
        float r=length(vP),a=atan(vP.y,vP.x),open=smoothstep(0.,1.,uI),t=uTime; if(r>1.04) discard;
        float n= uE==0?3.: uE==1?6.: uE==2?4.: uE==3?5.: 7.; float g=0.;
        float draw=step(fract(a/TAU+.25),open*1.02);
        g+=(line(r-.98,.004)+line(r-.80,.003))*draw+line(r-.42,.003)*.8;
        g+=line(poly(vP,n,.80,t*.35),.003)*step(r,.81)+line(poly(vP,n,.80,-t*.35+TAU/n*.5),.003)*step(r,.81)*.7;
        g+=line(poly(vP,n,.42,-t*.8),.003)*step(r,.43);
        // couronne de glyphes tirés d'une grille 3×5
        float ga=(a+t*.18)/TAU*30.,id=floor(ga); vec2 c=vec2(fract(ga),(r-.83)/.12);
        if(c.y>0.&&c.y<1.&&c.x>.18&&c.x<.82){ vec2 k=floor(vec2((c.x-.18)/.64*3.,c.y*5.)); g+=step(.48,hash21(k+id*7.3+float(uE)*31.))*.75*draw; }
        float ti=(a-t*.5)/TAU*48.; g+=step(abs(fract(ti)-.5),.10)*step(.45,r)*step(r,.45+.05*(1.+step(fract(ti/4.),.25)))*.8;
        float haze=exp(-r*r*3.)*.05;
        gl_FragColor=vec4((palette(uE,.62)*g*.85+palette(uE,.45)*haze)*open*(.85+.15*sin(t*7.)),1.);
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.visible = false;
  return { mesh, u };
}

// ---- Mandala de Tao (kind 0 : rond, carrés entrelacés) et sceau carré (kind 1), en étincelles ambrées ----
export function createMandala(kind) {
  const u = { uTime: { value: 0 }, uI: { value: 0 }, uKind: { value: kind } };
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6), new THREE.ShaderMaterial({
    ...ADD, side: THREE.DoubleSide, uniforms: u,
    vertexShader: 'varying vec2 vP; void main(){ vP=position.xy; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: /* glsl */`
      varying vec2 vP; uniform float uTime,uI; uniform int uKind; ${NOISE}
      const float TAU=6.2831853;
      vec2 rot(vec2 p,float a){ float c=cos(a),s=sin(a); return vec2(c*p.x-s*p.y,s*p.x+c*p.y); }
      float line(float d,float w){ float a=fwidth(d)*1.1+w; return smoothstep(a,a*.2,abs(d))+.035*exp(-abs(d)*30.); }
      float box(vec2 p){ return max(abs(p.x),abs(p.y)); }
      float glyph(vec2 c,float id){ if(c.y<=0.||c.y>=1.||c.x<=.15||c.x>=.85) return 0.;
        vec2 k=floor(vec2((c.x-.15)/.7*3.,c.y*5.)); return step(.46,hash21(k+id*7.3)); }
      void main(){
        float r=length(vP),a=atan(vP.y,vP.x),t=uTime,g=0.;
        // le sceau se dessine d'un trait, puis ses pièces se mettent à tourner
        float draw=step(fract(a/TAU+.25),smoothstep(0.,.8,uI)*1.02),in_=smoothstep(.35,1.,uI);
        if(uKind==0){ if(r>1.25) discard;
          g+=(line(r-.99,.005)+line(r-.84,.003))*draw+line(r-.36,.004)*in_+line(r-.12,.003)*in_;
          for(int i=0;i<2;i++){ float s=i==0?1.:-1.; vec2 q=rot(vP,t*.3*s+float(i)*.7854);
            float b=box(q); g+=(line(b-.594,.004)+.6*line(b-.55,.002))*in_*step(r,.85);
            vec2 m=rot(vP,-t*.55*s+float(i)*.7854); g+=line(box(m)-.255,.003)*in_; }
          float n=36.,ga=(a+t*.15)/TAU*n; g+=glyph(vec2(fract(ga),(r-.865)/.10),floor(ga))*.7*draw;
          vec2 k=rot(vP,t*.3); float sp=abs(sin(atan(k.y,k.x)*4.)); g+=smoothstep(.06,.0,sp*r)*step(.36,r)*step(r,.84)*.45*in_;
        } else { float b=box(vP); if(b>1.25) discard;
          g+=(line(b-1.,.006)+line(b-.83,.003))*draw+line(b-.62,.003)*in_;
          vec2 e=abs(vP.x)>abs(vP.y)?vec2(vP.y,abs(vP.x)):vec2(vP.x,abs(vP.y)); // bandeau de glyphes sur chaque côté
          float gx=e.x*8.+t*.5; g+=glyph(vec2(fract(gx),(e.y-.855)/.12),floor(gx)+floor(sign(vP.x+vP.y))*9.)*.7*draw;
          for(int i=0;i<3;i++){ float f=float(i); vec2 q=rot(vP,(i==1?-1.:1.)*t*(.25+f*.2)+f*.5236); g+=line(box(q)-(.44-f*.12),.0035)*in_; }
          vec2 q=abs(vP); g+=line(abs(q.x-q.y),.003)*step(.62,b)*step(b,.83)*in_; // onglets des angles
          vec2 c=fract(vP*5.)-.5; g+=.10*smoothstep(.04,.0,min(abs(c.x),abs(c.y)))*step(b,.62)*in_;
        }
        float fire=.55+.9*vnoise(vP*14.+vec2(0.,-t*5.)),R=uKind==0?r:box(vP);
        vec3 col=mix(vec3(1.7,.34,.03),vec3(2.4,1.25,.35),clamp(g*fire*.6,0.,1.))*g*fire*.62;
        col+=vec3(.5,.14,.02)*(exp(-R*R*2.5)*.04+exp(-abs(R-1.)*16.)*.22*fire);
        gl_FragColor=vec4(col*smoothstep(0.,.5,uI)*smoothstep(1.25,1.1,R),1.);
      }`,
  }));
  mesh.frustumCulled = false; mesh.renderOrder = 2; mesh.visible = false;
  return { mesh, u };
}

// ---- Rubans lumineux : os des mains et éclairs (un seul appel de dessin) ----
const MAX_SEG = 3200;
export class Ribbons {
  constructor() {
    const g = this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(MAX_SEG * 12); this.col = new Float32Array(MAX_SEG * 12);
    const uv = new Float32Array(MAX_SEG * 8), idx = new Uint16Array(MAX_SEG * 6);
    for (let i = 0; i < MAX_SEG; i++) {
      uv.set([-1, -1, 1, -1, -1, 1, 1, 1], i * 8);
      const k = i * 4; idx.set([k, k + 1, k + 2, k + 2, k + 1, k + 3], i * 6);
    }
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      ...ADD, side: THREE.DoubleSide,
      vertexShader: 'attribute vec3 color; varying vec3 vC; varying float vX; void main(){ vC=color; vX=uv.x; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'varying vec3 vC; varying float vX; void main(){ float x=abs(vX); gl_FragColor=vec4(vC*(exp(-x*x*60.)*1.6+exp(-x*4.5)*.22*(1.-x)),1.); }',
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4; this.n = 0;
    this.bolts = []; this.layers = []; // layers : dessins ajoutés par les sorts à chaque image
  }

  seg(ax, ay, az, bx, by, bz, w, c, k) {
    if (this.n >= MAX_SEG) return;
    let nx = ay - by, ny = bx - ax; const l = Math.hypot(nx, ny) || 1; nx = (nx / l) * w; ny = (ny / l) * w;
    const ex = (ny / w) * w * 0.12, ey = (-nx / w) * w * 0.12; // léger recouvrement aux jonctions
    const o = this.n++ * 12;
    this.pos.set([ax - nx - ex, ay - ny - ey, az, ax + nx - ex, ay + ny - ey, az, bx - nx + ex, by - ny + ey, bz, bx + nx + ex, by + ny + ey, bz], o);
    for (let i = 0; i < 4; i++) { this.col[o + i * 3] = c[0] * k; this.col[o + i * 3 + 1] = c[1] * k; this.col[o + i * 3 + 2] = c[2] * k; }
  }

  bolt(from, to, { width = 0.03, power = 1, life = 0.09, color = [0.7, 0.75, 2.4], jag = 0.16, forks = 2 } = {}) {
    if (this.bolts.length > 40) return;
    const N = 16, L = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z), pts = [];
    let ox = 0, oy = 0, oz = 0;
    for (let i = 0; i <= N; i++) {
      const t = i / N, env = Math.sin(Math.PI * t);
      ox = ox * 0.72 + (Math.random() - 0.5) * L * jag; oy = oy * 0.72 + (Math.random() - 0.5) * L * jag; oz = oz * 0.72 + (Math.random() - 0.5) * L * jag;
      pts.push({ x: from.x + (to.x - from.x) * t + ox * env, y: from.y + (to.y - from.y) * t + oy * env, z: from.z + (to.z - from.z) * t + oz * env });
    }
    this.bolts.push({ pts, width, power, life, max: life, color });
    for (let f = 0; f < forks; f++) {
      const s = pts[3 + Math.floor(Math.random() * 9)], r = () => (Math.random() - 0.5) * L * 0.55;
      this.bolt(s, { x: s.x + (to.x - from.x) * 0.25 + r(), y: s.y + (to.y - from.y) * 0.25 + r(), z: s.z + r() }, { width: width * 0.6, power: power * 0.55, life: life * 0.8, color, jag, forks: 0 });
    }
  }

  // trait d'une seule image (météores)
  streak(a, b, width, color) { this.bolts.push({ pts: [a, b], width, power: 1, life: 1e-4, max: 1e-4, color, once: true }); }

  update(dt, hands, looks, time) {
    this.n = 0;
    hands.forEach((h, i) => {
      if (h.presence < 0.03) return;
      const { color, gain } = looks[i];
      BONES.forEach(([p, q], j) => {
        const A = h.lm[p], B = h.lm[q], k = h.presence * gain * (0.55 + 0.45 * Math.sin(time * 7 - j * 1.3));
        this.seg(A.x, A.y, A.z, B.x, B.y, B.z, h.size * 0.10, color, k);
      });
    });
    this.bolts = this.bolts.filter(b => (b.once ? !b.drawn && (b.drawn = true) : (b.life -= dt) > 0));
    for (const b of this.bolts) {
      const k = b.once ? b.power : b.power * (0.35 + 0.65 * (b.life / b.max));
      for (let i = 1; i < b.pts.length; i++) {
        const A = b.pts[i - 1], B = b.pts[i]; this.seg(A.x, A.y, A.z, B.x, B.y, B.z, b.width, b.color, k);
      }
    }
    for (const draw of this.layers) draw(this);
    this.geo.setDrawRange(0, this.n * 6);
    for (const [name, arr] of [['position', this.pos], ['color', this.col]]) {
      const at = this.geo.attributes[name]; at.clearUpdateRanges(); at.addUpdateRange(0, Math.min(arr.length, this.n * 12)); at.needsUpdate = this.n > 0;
    }
  }
}

// ---- Passe finale : aberration chromatique, secousse, vignette, grain ----
export const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uShake: { value: new THREE.Vector2() }, uTime: { value: 0 }, uAb: { value: 0 }, uAspect: { value: 1 }, uMirror: { value: 0 }, uChrono: { value: 0 }, uClone: { value: new THREE.Vector4() },
    tMask: { value: null }, uHasMask: { value: 0 }, uCover: { value: new THREE.Vector2(1, 1) } },
  vertexShader: FULLSCREEN_VERT,
  fragmentShader: /* glsl */`varying vec2 vUv; uniform sampler2D tDiffuse; uniform vec2 uShake; uniform float uTime,uAb,uAspect,uMirror,uChrono; uniform vec4 uClone; // centre, présence, armée, âge
    uniform sampler2D tMask; uniform float uHasMask; uniform vec2 uCover;
    float hash(vec2 p){ return fract(sin(dot(p,vec2(41.3,289.1)))*43758.5453); }
    // le joueur détouré, avec la lumière de ses pouvoirs
    vec4 body(vec2 q){
      if(q.x<0.||q.x>1.||q.y<0.||q.y>1.) return vec4(0.);
      vec3 c=texture2D(tDiffuse,q).rgb; float a=smoothstep(.35,.7,texture2D(tMask,.5-(q-.5)*uCover).r)*uHasMask;
      a=max(a,smoothstep(.55,1.3,dot(c,vec3(.3,.6,.1))));
      return vec4(c,a*smoothstep(0.,.03,q.x)*smoothstep(1.,.97,q.x)*smoothstep(1.,.96,q.y)); }
    // une rangée de clones : taille, écart, hauteur du sol, décalage, éclairage, numéro
    vec3 row(vec3 k,vec2 uv,float s,float gap,float y0,float shift,float shade,float id){
      float g=(uv.x-uClone.x-shift)/gap,first=floor(g)-1.;
      for(int j=0;j<4;j++){ float n=first+float(j); if(id>3.5&&(n==0.||(uClone.z<.5&&abs(n)>1.))) continue;
        float h=hash(vec2(n,id)),pop=smoothstep(0.,.16,uClone.w-h*(uClone.z>.5?1.3:.12)-(4.-id)*.22); if(pop<=0.) continue;
        float flip=uClone.z>.5&&h>.5?-1.:1.,z=s*(.75+.25*pop)*(.95+.1*h);
        vec2 q=vec2(uClone.x+(uv.x-uClone.x-shift-n*gap)/z*flip,(uv.y-y0-(id>3.5?0.:.03*(h-.5)))/z);
        vec4 b=body(q); float foot=id>3.5?1.:smoothstep(0.,.22,q.y);
        k=mix(k,b.rgb*shade+vec3(.012,.018,.028)*(4.-id),b.a*pop*foot*uClone.y); }
      return k; }
    // dimension miroir : le monde se replie en kaléidoscope de verre autour du centre
    vec2 fold(vec2 uv,out float seam){
      vec2 p=(uv-.5)*vec2(uAspect,1.); float r=length(p),k=uMirror*smoothstep(.10,.42,r+uMirror*.12);
      float n=3.14159/4.,a=atan(p.y,p.x)+uTime*.12; float m=mod(a,2.*n); m=abs(m-n);
      float band=floor(r*5.-uTime*.25),f=fract(r*5.-uTime*.25);
      vec2 q=vec2(cos(m+uTime*.05+band*.35),sin(m+uTime*.05+band*.35))*mix(r,.12+.38*abs(fract(r*1.4-uTime*.03)*2.-1.),.6);
      float s=min(abs(m)*r,min(abs(n-m)*r,min(f,1.-f)*.2)); seam=smoothstep(.006,.0,s)*k*step(.02,uMirror);
      return .5+mix(p,q,k)/vec2(uAspect,1.); }
    void main(){ float seam=0.; vec2 w=uMirror>.004?fold(vUv,seam):vUv; w=1.-abs(1.-abs(w));
      vec2 c=vUv-.5,uv=.5+(w-.5)*(1.-length(uShake)*1.5)+uShake,d=c*dot(c,c)*(.010+uAb+uMirror*.05);
      vec3 k=vec3(texture2D(tDiffuse,uv+d).r,texture2D(tDiffuse,uv).g,texture2D(tDiffuse,uv-d).b);
      k/=1.+uMirror*.65*max(0.,dot(k,vec3(.3,.6,.1))-.45); // les reflets se cumulent : on retient les hautes lumières
      // clones d'ombre : du plus lointain au plus proche, puis le joueur par-dessus
      if(uClone.y>.01){
        if(uClone.z>.5){ k*=1.-.45*uClone.y;
          k=row(k,uv,.22,.105,.70,.05,.50,1.); k=row(k,uv,.31,.150,.53,.0,.62,2.); k=row(k,uv,.43,.205,.31,.10,.76,3.); }
        k=row(k,uv,uClone.z>.5?.60:.94,uClone.z>.5?.29:.33,0.,0.,.92,4.);
        vec4 me=body(uv); k=mix(k,me.rgb,me.a*uClone.y); }
      k+=vec3(.30,.42,.55)*seam*(.3+dot(k,vec3(.5)));
      k=mix(k,dot(k,vec3(.3,.6,.1))*vec3(.45,1.12,.68),uChrono*.62*smoothstep(.12,.6,length(c)));
      k*=1.-.75*smoothstep(.25,.95,length(c)*1.25);
      float g=fract(sin(dot(gl_FragCoord.xy+fract(uTime)*61.,vec2(12.9898,78.233)))*43758.5453);
      gl_FragColor=vec4(max(k*(1.+(g-.5)*.07)+(g-.5)*.0025,0.),1.); }`,
};
