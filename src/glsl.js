// Morceaux GLSL partagés par tous les shaders.
export const NOISE = /* glsl */`
float hash11(float p){ p=fract(p*.1031); p*=p+33.33; p*=p+p; return fract(p); }
float hash21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
vec4 hash42(vec2 p){ vec4 q=fract(vec4(p.xyxy)*vec4(.1031,.1030,.0973,.1099)); q+=dot(q,q.wzxy+33.33); return fract((q.xxyz+q.yzzw)*q.zywx); }
float hash31(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash21(i),hash21(i+vec2(1,0)),f.x),mix(hash21(i+vec2(0,1)),hash21(i+vec2(1,1)),f.x),f.y); }
float vnoise3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(hash31(i),hash31(i+vec3(1,0,0)),f.x),mix(hash31(i+vec3(0,1,0)),hash31(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(hash31(i+vec3(0,0,1)),hash31(i+vec3(1,0,1)),f.x),mix(hash31(i+vec3(0,1,1)),hash31(i+vec3(1,1,1)),f.x),f.y),f.z); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise(p); p=mat2(1.6,1.2,-1.2,1.6)*p+3.1; a*=.5; } return s; }
float fbm3(vec3 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*vnoise3(p); p=p*2.03+7.7; a*=.5; } return s; }
`;

// Rampe HDR de chaque élément : t=0 froid/sombre, t=1 coeur incandescent.
export const PALETTE = /* glsl */`
vec3 ramp(vec3 a, vec3 b, vec3 c, float t){ t=clamp(t,0.,1.); return t<.5 ? mix(a,b,t*2.) : mix(b,c,t*2.-1.); }
vec3 palette(int e, float t){
  if(e==0) return ramp(vec3(.22,.01,.0), vec3(1.6,.23,.015), vec3(2.5,1.15,.22), t);
  if(e==1) return ramp(vec3(.0,.04,.17), vec3(.02,.36,.95), vec3(.6,1.5,1.9), t);
  if(e==2) return ramp(vec3(.03,.08,.08), vec3(.30,.60,.52), vec3(1.2,1.55,1.35), t);
  if(e==3) return ramp(vec3(.05,.02,.24), vec3(.28,.30,1.9), vec3(1.5,1.6,2.7), t);
  if(e==5) return ramp(vec3(.0,.08,.03), vec3(.04,.95,.30), vec3(.7,2.1,.95), t);
  return ramp(vec3(.12,.0,.15), vec3(1.3,.10,.62), vec3(2.3,1.35,.5), t);
}
`;

export const FULLSCREEN_VERT = /* glsl */`varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;
