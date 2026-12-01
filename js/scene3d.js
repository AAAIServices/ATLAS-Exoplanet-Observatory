/*
 * ATLAS · Renderizador 3D (Three.js / WebGL)
 * Todo es procedural: no se descarga ninguna textura.
 *  - Planeta: relieve con mapa de normales calculado en el shader, biomas, océano especular,
 *    sombras de nubes, crepúsculo y bruma atmosférica.
 *  - Atmósfera: dispersión aproximada a lo largo del rayo (Rayleigh + dispersión frontal).
 *  - Cielo: Vía Láctea horneada una sola vez en una textura HDR + estrellas por magnitud y temperatura.
 */
import * as THREE from 'three';
import { PLANETS, mapPosition } from './data.js';

/* Ruido simplex 3D — Ian McEwan / Ashima Arts (licencia MIT). */
const NOISE = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}
float fbm(vec3 p){
  float v=0.0; float a=0.5;
  for(int i=0;i<OCTAVES;i++){ v+=a*snoise(p); p=p*2.03+vec3(1.7,9.2,3.1); a*=0.5; }
  return v;
}
float fbm3(vec3 p){
  float v=0.0; float a=0.5;
  for(int i=0;i<3;i++){ v+=a*snoise(p); p=p*2.07+vec3(5.1,1.3,7.7); a*=0.5; }
  return v;
}
`;

/* Campo de nubes compartido por la capa de nubes y por las sombras que proyectan. */
const CLOUD_FN = /* glsl */ `
float cloudField(vec3 o, float seed, float t){
  vec3 p = o*3.0 + vec3(seed, 0.0, t*0.006);
  vec3 w = vec3(snoise(p*0.55), snoise(p*0.55+7.3), snoise(p*0.55+13.1));
  float n = fbm(p + w*0.55);
  float lat = abs(o.y);
  // más nubosidad en latitudes medias y en el ecuador, menos en los subtrópicos
  float belt = 0.08*cos(lat*9.0) + 0.05;
  float d = smoothstep(0.02, 0.42, n + belt);
  float detail = fbm3(p*4.0 + w);
  return clamp(d * (0.62 + 0.55*detail), 0.0, 1.0);
}
`;

const PLANET_VERT = /* glsl */ `
varying vec3 vObj; varying vec3 vNormalW; varying vec3 vPosW;
void main(){
  vObj = normalize(position);
  vNormalW = normalize(mat3(modelMatrix) * normal);
  vec4 w = modelMatrix * vec4(position,1.0);
  vPosW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const PLANET_FRAG = /* glsl */ `
uniform float uSeed, uScale, uSea, uType, uContour, uDim, uAtmo, uTime, uCloudCover, uCloudRot, uBump;
uniform vec3 uDeep, uShallow, uSand, uLow, uMid, uHigh, uIce, uAtmoColor, uTwilight, uAmbient, uSun;
uniform vec3 uLightDir, uLightObj;
varying vec3 vObj; varying vec3 vNormalW; varying vec3 vPosW;
${NOISE}
${CLOUD_FN}
vec3 hash3(vec3 p){
  p = vec3(dot(p,vec3(127.1,311.7,74.7)), dot(p,vec3(269.5,183.3,246.1)), dot(p,vec3(113.5,271.9,124.6)));
  return fract(sin(p)*43758.5453);
}
// Cráteres: celdas de Worley con cuenco y borde elevado.
float craters(vec3 p){
  vec3 i = floor(p); vec3 f = fract(p); float res = 0.0;
  for(int x=-1;x<=1;x++) for(int y=-1;y<=1;y++) for(int z=-1;z<=1;z++){
    vec3 g = vec3(float(x),float(y),float(z));
    vec3 r = hash3(i+g);
    float rad = 0.18 + 0.32*r.z;
    float t = length(g + r - f) / rad;
    float bowl = (t < 1.0) ? (t*t - 1.0) : 0.0;
    float rim = exp(-pow((t-1.0)*3.5, 2.0)) * 0.45;
    res += (bowl*0.7 + rim) * step(0.45, r.y);
  }
  return res;
}
vec3 rotY(vec3 v, float a){ float c=cos(a), s=sin(a); return vec3(c*v.x + s*v.z, v.y, -s*v.x + c*v.z); }

// Perturbación de la normal a partir de derivadas en pantalla (bump mapping sin textura).
vec3 bumpNormal(vec3 pos, vec3 n, float h){
  vec3 dpx = dFdx(pos), dpy = dFdy(pos);
  vec3 r1 = cross(dpy, n), r2 = cross(n, dpx);
  float det = dot(dpx, r1);
  vec2 dh = vec2(dFdx(h), dFdy(h)) * uBump;
  vec3 g = sign(det) * (dh.x*r1 + dh.y*r2);
  return normalize(abs(det)*n - g);
}

void main(){
  vec3 N0 = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  vec3 L = normalize(uLightDir);
  vec3 o = vObj;
  vec3 p = o*uScale + uSeed;
  float lat = abs(o.y);

  vec3 col = vec3(0.0); float h = 0.0; float relief = 0.0; float water = 0.0; float rough = 1.0;

  if(uType < 0.5){
    /* ---- Mundo oceánico templado ---- */
    float cont = fbm(p);
    float ridge = 1.0 - abs(snoise(p*2.7));
    ridge *= ridge;
    float detail = fbm3(p*6.0);
    h = cont*0.62 + 0.5;
    float land = smoothstep(uSea, uSea+0.12, h);
    h += ridge*0.10*land + detail*0.03;
    float e = clamp((h-uSea)/(1.05-uSea), 0.0, 1.0);
    if(h < uSea){
      float depth = uSea - h;
      col = mix(uShallow, uDeep, smoothstep(0.0, 0.14, depth));
      col *= 0.92 + 0.08*detail;
      water = 1.0;
    } else {
      float moist = fbm3(p*1.3 + 11.0)*0.5 + 0.5;
      float dry = clamp(1.0 - moist + 0.35*exp(-pow((lat-0.42)*6.0, 2.0)) - 0.15, 0.0, 1.0);
      col = mix(uLow, uMid, smoothstep(0.35, 0.75, dry));
      col = mix(col, uSand, (1.0 - smoothstep(0.0, 0.025, e)) * 0.8);
      col = mix(col, uHigh, smoothstep(0.32, 0.7, e));
      col = mix(col, uIce, smoothstep(0.72, 0.88, e + lat*0.45));
      col *= 0.8 + 0.4*(detail*0.5+0.5);
      relief = e;
    }
    float cap = smoothstep(0.74, 0.86, lat + snoise(p*3.0)*0.05);
    col = mix(col, uIce, cap);
    water *= 1.0 - cap;
    rough = mix(1.0, 0.25, water);
  } else if(uType < 1.5){
    /* ---- Supertierra árida ---- */
    float cont = fbm(p*vec3(1.0,1.3,1.0));
    float cr = craters(p*2.2) + craters(p*5.1+3.0)*0.45;
    float canyon = pow(1.0-abs(snoise(p*0.8+4.0)), 22.0) * smoothstep(0.35, 0.0, abs(o.y));   // un gran sistema ecuatorial
    float detail = fbm3(p*7.0);
    h = cont*0.55 + 0.55 + cr*0.07 - canyon*0.16 + detail*0.025;
    float dark = smoothstep(0.05, 0.45, fbm3(p*0.9 + 5.0));     // regiones basálticas oscuras
    col = mix(uLow, uMid, smoothstep(0.35, 0.7, h));
    col = mix(col, uHigh, smoothstep(0.65, 0.95, h) * 0.8);
    col = mix(col, uDeep, dark*0.55);
    col = mix(col, uShallow, canyon*0.5);
    col *= 0.82 + 0.36*(detail*0.5+0.5);
    float cap = smoothstep(0.84, 0.93, lat + snoise(p*2.5)*0.04);
    col = mix(col, uIce, cap);
    relief = h;
  } else {
    /* ---- Gigante de hielo ---- */
    float turb = fbm(p*vec3(1.4, 9.0, 1.4) + vec3(uTime*0.004, 0.0, 0.0));
    float l = o.y + turb*0.035 + 0.012*snoise(p*vec3(3.0, 22.0, 3.0));
    float b1 = snoise(vec3(0.0, l*6.5, uSeed))*0.5+0.5;
    float b2 = snoise(vec3(4.0, l*17.0, uSeed))*0.5+0.5;
    float b = b1*0.7 + b2*0.3;
    vec2 sp = vec2(atan(o.z,o.x) - 1.2, (o.y + 0.32)*2.6);
    float sd = length(sp*vec2(1.0,1.7));
    float storm = smoothstep(0.30, 0.0, sd);
    float swirl = snoise(vec3(sp*8.0 + vec2(sd*6.0), uSeed));
    col = mix(uDeep, uShallow, smoothstep(0.1, 0.45, b));
    col = mix(col, uLow, smoothstep(0.4, 0.7, b));
    col = mix(col, uMid, smoothstep(0.6, 0.85, b) * 0.6);
    col = mix(col, uHigh, smoothstep(0.78, 1.0, b));
    col = mix(col, uHigh*1.05 + swirl*0.04, storm);
    col = mix(col, uDeep*0.8, smoothstep(0.32, 0.27, sd) * smoothstep(0.2, 0.27, sd) * 0.6);
    col *= mix(0.85, 1.0, smoothstep(0.95, 0.6, lat));
    h = b;
  }

  // Relieve
  vec3 Nb = bumpNormal(vPosW, N0, relief);   // fuera de ramas: las derivadas requieren flujo uniforme
  vec3 N = (uType < 1.5 && water < 0.5) ? Nb : N0;
  float ndl0 = dot(N0, L);
  float ndl = dot(N, L);
  float NdV = max(dot(N0, V), 0.0);

  // Luz directa con terminador suave
  float terminator = smoothstep(-0.06, 0.12, ndl0);
  float diff = max(ndl, 0.0) * terminator + 0.04*max(ndl0 + 0.1, 0.0);
  // Calidez cerca del terminador (la luz atraviesa más atmósfera)
  vec3 sunTint = mix(uSun, uSun*vec3(1.0, 0.72, 0.5), smoothstep(0.16, 0.0, ndl0) * uAtmo * 0.55);

  #ifdef CLOUD_SHADOWS
  if(uCloudCover > 0.01){
    vec3 oc = rotY(o, -uCloudRot);
    vec3 lc = rotY(normalize(uLightObj), -uCloudRot);
    float sh = cloudField(normalize(oc + lc*0.02), uSeed*1.7, uTime);
    diff *= 1.0 - sh*uCloudCover*0.75;
  }
  #endif

  vec3 lit = col * sunTint * diff * 1.6;

  // Océano: brillo especular del sol + reflejo del cielo en ángulo rasante
  if(water > 0.0){
    vec3 H = normalize(L + V);
    float nh = max(dot(N0, H), 0.0);
    float fres = 0.02 + 0.98*pow(1.0 - NdV, 5.0);
    float spec = pow(nh, 400.0)*3.0 + pow(nh, 70.0)*0.1;
    lit += water * uSun * spec * terminator * (0.4 + fres);
    lit += water * uAtmoColor * fres * 0.35 * terminator;
  }

  // Curvas de nivel y retícula (capa «superficie»)
  if(uContour > 0.001){
    float k = h*14.0;
    float line = 1.0 - min(abs(fract(k-0.5)-0.5)/max(fwidth(k),1e-4), 1.0);
    float lon = atan(o.z, o.x); float la = asin(clamp(o.y,-1.0,1.0));
    float g1 = abs(fract(lon/0.2618-0.5)-0.5)/max(fwidth(lon/0.2618),1e-4);
    float g2 = abs(fract(la/0.2618-0.5)-0.5)/max(fwidth(la/0.2618),1e-4);
    float grid = 1.0 - min(min(g1,g2),1.0);
    float vis = 0.35 + 0.65*smoothstep(-0.3, 0.4, ndl0);
    lit = mix(lit, lit*0.5, uContour*0.6);
    lit += uAmbient * (line*0.8 + grid*0.18) * uContour * vis;
  }

  // Bruma atmosférica: más espesor óptico hacia el limbo, solo donde hay luz
  float sunlit = smoothstep(-0.15, 0.35, ndl0);
  float haze = pow(1.0 - NdV, 2.4) * uAtmo;
  lit = mix(lit, uAtmoColor * sunlit * 1.3, clamp(haze*0.75, 0.0, 0.85));
  // Banda de crepúsculo
  float tw = smoothstep(-0.12, -0.01, ndl0) * (1.0 - smoothstep(-0.01, 0.08, ndl0));
  lit += uTwilight * tw * 0.025 * uAtmo;

  gl_FragColor = vec4(lit * uDim, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const ATMO_VERT = /* glsl */ `
varying vec3 vPosW;
void main(){
  vec4 w = modelMatrix * vec4(position,1.0);
  vPosW = w.xyz;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;
// Integración aproximada a lo largo del rayo: densidad exponencial con la altura,
// longitud de camino a través de la capa y dispersión frontal cuando la estrella queda detrás.
const ATMO_FRAG = /* glsl */ `
uniform vec3 uColor, uTwilight, uSun, uLightDir, uCenter;
uniform float uStrength, uDim, uRadius, uOuter;
varying vec3 vPosW;
void main(){
  vec3 rd = normalize(vPosW - cameraPosition);
  vec3 oc = cameraPosition - uCenter;
  float tca = -dot(oc, rd);
  vec3 closest = oc + rd*tca;
  float d = length(closest) / uRadius;
  float R = uOuter;
  float alt = clamp((d - 1.0)/(R - 1.0), 0.0, 1.0);
  float dens = exp(-alt*4.2) * (1.0 - smoothstep(0.85, 1.0, alt));
  float path = sqrt(max(R*R - d*d, 0.0)) / sqrt(R*R - 1.0);
  vec3 L = normalize(uLightDir);
  float sunDot = dot(normalize(closest), L);
  float lit = smoothstep(-0.14, 0.35, sunDot);
  float mu = dot(rd, L);
  float forward = pow(max(mu, 0.0), 10.0) * 1.6;           // contraluz
  float rayleigh = 0.75 * (1.0 + mu*mu);
  vec3 c = mix(uTwilight, uColor, smoothstep(-0.12, 0.45, sunDot));
  vec3 outc = c * uSun * dens * path * (lit*rayleigh + forward*smoothstep(-0.5, 0.1, sunDot)) * uStrength * uDim;
  gl_FragColor = vec4(outc, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const CLOUD_FRAG = /* glsl */ `
uniform float uDensity, uTime, uSeed, uDim; uniform vec3 uLightDir, uSun, uTwilight;
varying vec3 vObj; varying vec3 vNormalW; varying vec3 vPosW;
${NOISE}
${CLOUD_FN}
void main(){
  float d = cloudField(vObj, uSeed, uTime);
  float a = d * uDensity;
  vec3 N = normalize(vNormalW);
  vec3 V = normalize(cameraPosition - vPosW);
  float ndl = dot(N, normalize(uLightDir));
  float diff = smoothstep(-0.08, 0.5, ndl);
  vec3 tint = mix(mix(vec3(1.0), uTwilight, 0.5), vec3(1.0), smoothstep(0.0, 0.14, ndl));
  float limb = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  vec3 c = vec3(0.97, 0.98, 1.0) * tint * uSun * (diff*1.5 + 0.004) * (0.85 + 0.15*d);
  gl_FragColor = vec4(c * uDim, clamp(a * (1.0 + limb*0.6), 0.0, 1.0) * smoothstep(-0.35, 0.0, ndl));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const RING_VERT = /* glsl */ `
varying vec2 vP; varying vec3 vPosW; varying vec3 vNormalW;
void main(){ vP = position.xy; vNormalW = normalize(mat3(modelMatrix)*vec3(0.0,0.0,1.0)); vec4 w = modelMatrix*vec4(position,1.0); vPosW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`;
const RING_FRAG = /* glsl */ `
uniform vec3 uColor, uLightDir, uPlanetPos, uSun; uniform float uOpacity, uDim, uRadius, uSeed;
varying vec2 vP; varying vec3 vPosW; varying vec3 vNormalW;
${NOISE}
void main(){
  float r = length(vP);
  float t = (r-1.45)/(2.55-1.45);
  float n1 = snoise(vec3(t*9.0, uSeed, 0.0))*0.5+0.5;
  float n2 = snoise(vec3(t*48.0, uSeed+3.0, 0.0))*0.5+0.5;
  float n3 = snoise(vec3(t*160.0, uSeed+7.0, 0.0))*0.5+0.5;
  float dens = n1*0.5 + n2*0.32 + n3*0.18;
  dens *= 1.0 - 0.95*smoothstep(0.028, 0.0, abs(t-0.62));   // división principal
  dens *= 1.0 - 0.8*smoothstep(0.007, 0.0, abs(t-0.88));    // división fina
  dens *= smoothstep(0.0, 0.05, t) * smoothstep(1.0, 0.9, t);
  dens = pow(dens, 1.4);
  vec3 L = normalize(uLightDir);
  vec3 V = normalize(cameraPosition - vPosW);
  vec3 Nr = normalize(vNormalW);
  float sideL = dot(Nr, L), sideV = dot(Nr, V);
  float litFace = (sideL*sideV > 0.0) ? 1.0 : 0.35;          // cara iluminada vs. luz transmitida
  float bright = (0.25 + 0.75*abs(sideL)) * litFace;
  // Sombra del planeta sobre el anillo
  vec3 dvec = vPosW - uPlanetPos;
  float along = dot(dvec, -L);
  float perp = length(dvec + L*along) / uRadius;
  float shadow = (along > 0.0) ? smoothstep(0.97, 1.04, perp) : 1.0;
  vec3 c = uColor * (0.85 + 0.3*n2) * uSun * bright * (0.04 + 0.96*shadow) * 1.3;
  gl_FragColor = vec4(c * uDim, dens * 0.85 * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const STAR_VERT = /* glsl */ `
attribute float aSize; attribute vec3 aColor;
uniform float uPx; varying vec3 vColor;
void main(){
  vColor = aColor;
  vec4 mv = modelViewMatrix*vec4(position,1.0);
  gl_PointSize = aSize * uPx;
  gl_Position = projectionMatrix*mv;
}`;
const STAR_FRAG = /* glsl */ `
uniform float uDim; varying vec3 vColor;
void main(){
  vec2 c = gl_PointCoord-0.5; float d = length(c)*2.0;
  float core = exp(-d*d*9.0);
  float halo = exp(-d*3.5)*0.18;
  gl_FragColor = vec4(vColor * (core + halo) * uDim, 1.0);
  #include <colorspace_fragment>
}`;

/* Horneado de la Vía Láctea (se ejecuta una vez). Usa el mismo mapeo UV que SphereGeometry. */
const SKY_BAKE_VERT = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const SKY_BAKE_FRAG = /* glsl */ `
varying vec2 vUv;
${NOISE}
void main(){
  float phi = vUv.x * 6.28318530718;
  float theta = (1.0 - vUv.y) * 3.14159265359;
  vec3 dir = vec3(-cos(phi)*sin(theta), cos(theta), sin(phi)*sin(theta));
  vec3 n = normalize(vec3(0.35, 1.0, 0.2));                 // normal del plano galáctico
  float b = dot(dir, n);
  vec3 inPlane = normalize(dir - n*b + 1e-5);
  vec3 gc = normalize(vec3(-0.85, 0.0, -0.5)); gc = normalize(gc - n*dot(gc, n));
  float cf = dot(inPlane, gc);                                // 1 hacia el centro galáctico
  float width = 0.012 + 0.03*smoothstep(-0.2, 1.0, cf);
  float core = exp(-b*b/width);
  float cl = fbm(dir*3.2)*0.5+0.5;
  float fine = fbm(dir*14.0)*0.5+0.5;
  float milky = core * (0.35 + 0.65*cl) * (0.55 + 0.45*fine) * (0.35 + 1.1*smoothstep(-0.4, 1.0, cf));
  float dust = smoothstep(0.0, 0.5, fbm(dir*6.0 + 3.0)) * exp(-b*b/(width*0.35));
  float lane = exp(-pow(b + 0.012*snoise(dir*4.0), 2.0)/0.0009) * smoothstep(-0.3, 0.8, cf);
  milky *= (1.0 - dust*0.75) * (1.0 - lane*0.7);
  vec3 cool = vec3(0.55, 0.64, 0.9), warm = vec3(1.0, 0.82, 0.62);
  vec3 c = mix(cool, warm, smoothstep(0.1, 1.0, cf)) * milky * 0.22;
  // Nebulosas de emisión muy tenues
  float neb = pow(max(fbm(dir*2.3 + 10.0), 0.0), 2.5) * exp(-b*b/0.08);
  c += vec3(0.55, 0.18, 0.28) * neb * 0.12;
  float neb2 = pow(max(fbm(dir*1.7 + 30.0), 0.0), 3.0);
  c += vec3(0.1, 0.25, 0.35) * neb2 * 0.05;
  c += vec3(0.0035, 0.0045, 0.008);                           // fondo de cielo
  gl_FragColor = vec4(c, 1.0);
}`;

const col = (hex) => new THREE.Color(hex);

export function createScene3D(canvas, { quality = 'high', onContextLost } = {}) {
  const high = quality === 'high';
  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: high, alpha: true, powerPreference: 'high-performance', stencil: false,
  });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); onContextLost && onContextLost(); }, { once: true });

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(35, 1, 0.1, 2000);
  const defines = high ? { OCTAVES: 6, CLOUD_SHADOWS: 1 } : { OCTAVES: 4 };

  // Dirección de la luz (desde la estrella). Se recalcula con la órbita.
  const lightDir = new THREE.Vector3(-1, 0.35, 0.35).normalize();
  const lightObj = new THREE.Vector3();
  const sunColor = col('#fff4e6');

  /* ---------- Cielo: Vía Láctea horneada + estrellas ---------- */
  const skyGroup = new THREE.Group();
  scene.add(skyGroup);

  const skyRT = new THREE.WebGLRenderTarget(high ? 2048 : 1024, high ? 1024 : 512, {
    type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: false,
    minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
  });
  (function bakeSky() {
    const bakeScene = new THREE.Scene();
    const quad = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({ vertexShader: SKY_BAKE_VERT, fragmentShader: SKY_BAKE_FRAG, defines: { OCTAVES: 5 }, depthTest: false })
    );
    bakeScene.add(quad);
    const cam = new THREE.Camera();
    const prevTM = renderer.toneMapping;
    renderer.toneMapping = THREE.NoToneMapping;
    renderer.setRenderTarget(skyRT);
    renderer.render(bakeScene, cam);
    renderer.setRenderTarget(null);
    renderer.toneMapping = prevTM;
    quad.geometry.dispose(); quad.material.dispose();
  })();
  const skyMat = new THREE.MeshBasicMaterial({ map: skyRT.texture, side: THREE.BackSide, depthWrite: false, dithering: true, transparent: true, opacity: 1 });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(900, 64, 32), skyMat);
  sky.renderOrder = -2;
  skyGroup.add(sky);

  // Estrellas: distribución por magnitud (la mayoría muy tenues) y color por temperatura.
  const starCount = high ? 9000 : 3500;
  const sPos = new Float32Array(starCount * 3), sSize = new Float32Array(starCount), sCol = new Float32Array(starCount * 3);
  const temps = [ // [color, peso] de M a B
    ['#ffbd85', 0.22], ['#ffd2a6', 0.22], ['#fff0de', 0.22], ['#f6f4ff', 0.16], ['#d4defe', 0.12], ['#b4c6ff', 0.06],
  ].map(([h, w]) => [new THREE.Color(h), w]);
  const pickTemp = () => { let r = Math.random(); for (const [c, w] of temps) { if ((r -= w) <= 0) return c; } return temps[2][0]; };
  const gN = new THREE.Vector3(0.35, 1.0, 0.2).normalize();
  const tmp = new THREE.Vector3(), ax1 = new THREE.Vector3(1, 0, 0).cross(gN).normalize(), ax2 = gN.clone().cross(ax1);
  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  for (let i = 0; i < starCount; i++) {
    if (Math.random() < 0.45) { // concentradas hacia el plano galáctico
      const a = Math.random() * Math.PI * 2;
      tmp.copy(ax1).multiplyScalar(Math.cos(a)).addScaledVector(ax2, Math.sin(a)).addScaledVector(gN, gauss() * 0.16).normalize();
    } else {
      const u = Math.random() * 2 - 1, th = Math.random() * Math.PI * 2, s = Math.sqrt(1 - u * u);
      tmp.set(s * Math.cos(th), u, s * Math.sin(th));
    }
    tmp.multiplyScalar(800);
    sPos.set([tmp.x, tmp.y, tmp.z], i * 3);
    const m = Math.pow(Math.random(), 5.5);               // magnitud
    sSize[i] = 1.6 + m * 5.5;
    const c = pickTemp(), k = 0.08 + m * 2.2;
    sCol.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
  starGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
  starGeo.setAttribute('aColor', new THREE.BufferAttribute(sCol, 3));
  const starUniforms = { uPx: { value: 1 }, uDim: { value: 1 } };
  const stars = new THREE.Points(starGeo, new THREE.ShaderMaterial({
    uniforms: starUniforms, vertexShader: STAR_VERT, fragmentShader: STAR_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
  }));
  stars.renderOrder = -1;
  skyGroup.add(stars);

  /* ---------- Planeta ---------- */
  const seg = high ? 160 : 80;
  const planetGroup = new THREE.Group(); // posición/escala
  const spinGroup = new THREE.Group();   // rotación propia
  planetGroup.add(spinGroup);
  scene.add(planetGroup);
  planetGroup.rotation.z = 0.18;

  const planetUniforms = {
    uSeed: { value: 0 }, uScale: { value: 1.5 }, uSea: { value: 0.5 }, uType: { value: 0 },
    uContour: { value: 0 }, uDim: { value: 1 }, uAtmo: { value: 1 }, uTime: { value: 0 },
    uCloudCover: { value: 0 }, uCloudRot: { value: 0 }, uBump: { value: 0.03 },
    uDeep: { value: col('#000') }, uShallow: { value: col('#000') }, uSand: { value: col('#000') }, uLow: { value: col('#000') },
    uMid: { value: col('#000') }, uHigh: { value: col('#000') }, uIce: { value: col('#fff') },
    uAtmoColor: { value: col('#5aa7ff') }, uTwilight: { value: col('#ff8a4c') },
    uAmbient: { value: col('#5fd8f0') }, uSun: { value: sunColor }, uLightDir: { value: lightDir }, uLightObj: { value: lightObj },
  };
  const planetMat = new THREE.ShaderMaterial({
    uniforms: planetUniforms, vertexShader: PLANET_VERT, fragmentShader: PLANET_FRAG, defines,
    extensions: { derivatives: true },
  });
  const sphereGeo = new THREE.SphereGeometry(1, seg, Math.round(seg * 0.66));
  const planet = new THREE.Mesh(sphereGeo, planetMat);
  spinGroup.add(planet);

  const cloudUniforms = {
    uDensity: { value: 0.5 }, uTime: { value: 0 }, uSeed: { value: 0 }, uDim: { value: 1 },
    uLightDir: { value: lightDir }, uSun: { value: sunColor }, uTwilight: { value: col('#ff8a4c') },
  };
  const clouds = new THREE.Mesh(
    sphereGeo,
    new THREE.ShaderMaterial({
      uniforms: cloudUniforms, vertexShader: PLANET_VERT, fragmentShader: CLOUD_FRAG,
      defines: { OCTAVES: high ? 5 : 4 }, transparent: true, depthWrite: false,
    })
  );
  clouds.scale.setScalar(1.008);
  spinGroup.add(clouds);

  const atmoUniforms = {
    uColor: { value: col('#5aa7ff') }, uTwilight: { value: col('#ff8a4c') }, uSun: { value: sunColor },
    uLightDir: { value: lightDir }, uCenter: { value: new THREE.Vector3() },
    uStrength: { value: 1 }, uDim: { value: 1 }, uRadius: { value: 1 }, uOuter: { value: 1.06 },
  };
  const atmo = new THREE.Mesh(
    new THREE.SphereGeometry(1, 96, 64),
    new THREE.ShaderMaterial({
      uniforms: atmoUniforms, vertexShader: ATMO_VERT, fragmentShader: ATMO_FRAG,
      side: THREE.BackSide, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    })
  );
  planetGroup.add(atmo);

  const ringUniforms = {
    uColor: { value: col('#c8c3f5') }, uLightDir: { value: lightDir }, uOpacity: { value: 0 }, uDim: { value: 1 },
    uPlanetPos: { value: new THREE.Vector3() }, uSun: { value: sunColor }, uRadius: { value: 1 }, uSeed: { value: 0 },
  };
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(1.45, 2.55, 256, 1),
    new THREE.ShaderMaterial({
      uniforms: ringUniforms, vertexShader: RING_VERT, fragmentShader: RING_FRAG, defines: { OCTAVES: 1 },
      side: THREE.DoubleSide, transparent: true, depthWrite: false,
    })
  );
  ring.rotation.x = -Math.PI / 2 + 0.32;
  planetGroup.add(ring);

  /* ---------- Órbita + estrella ---------- */
  const orbitGroup = new THREE.Group();
  scene.add(orbitGroup);
  const orbitMat = new THREE.LineDashedMaterial({ color: 0x5fd8f0, dashSize: 0.14, gapSize: 0.1, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  let orbitLine = null;
  const starTex = (() => {
    const S = 256, c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d'), m = S / 2;
    const gr = g.createRadialGradient(m, m, 0, m, m, m);
    gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.04, 'rgba(255,255,255,1)');
    gr.addColorStop(0.1, 'rgba(255,240,220,.55)'); gr.addColorStop(0.3, 'rgba(255,215,170,.12)');
    gr.addColorStop(1, 'rgba(255,200,150,0)');
    g.fillStyle = gr; g.fillRect(0, 0, S, S);
    // Picos de difracción tenues
    g.globalCompositeOperation = 'lighter';
    for (const a of [0, Math.PI / 2, Math.PI / 4, -Math.PI / 4]) {
      const len = a % (Math.PI / 2) === 0 ? m : m * 0.55;
      g.save(); g.translate(m, m); g.rotate(a);
      const lg = g.createLinearGradient(-len, 0, len, 0);
      lg.addColorStop(0, 'rgba(255,240,220,0)'); lg.addColorStop(0.5, 'rgba(255,245,235,.55)'); lg.addColorStop(1, 'rgba(255,240,220,0)');
      g.fillStyle = lg; g.fillRect(-len, -0.8, len * 2, 1.6);
      g.restore();
    }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const sun = new THREE.Sprite(new THREE.SpriteMaterial({ map: starTex, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, toneMapped: false }));
  sun.scale.setScalar(3.2);
  orbitGroup.add(sun);
  const markerGeo = new THREE.BufferGeometry();
  const markerMat = new THREE.PointsMaterial({ color: 0xe9eef5, size: 0.11, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
  const markers = new THREE.Points(markerGeo, markerMat);
  orbitGroup.add(markers);

  function buildOrbit(e) {
    const a = 4.4;
    const ee = Math.min(0.6, e * 1.6 + 0.02); // ligera exageración para que la forma se perciba
    const b = a * Math.sqrt(1 - ee * ee);
    const c = a * ee;
    const theta0 = Math.PI * 0.86; // el planeta, del lado opuesto al foco
    const P = new THREE.Vector3(a * Math.cos(theta0), 0, b * Math.sin(theta0));
    const pts = [];
    for (let i = 0; i <= 256; i++) {
      const t = (i / 256) * Math.PI * 2;
      pts.push(new THREE.Vector3(a * Math.cos(t) - P.x, 0, b * Math.sin(t) - P.z));
    }
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    if (orbitLine) { orbitLine.geometry.dispose(); orbitGroup.remove(orbitLine); }
    orbitLine = new THREE.Line(geo, orbitMat);
    orbitLine.computeLineDistances();
    orbitGroup.add(orbitLine);
    const F = new THREE.Vector3(c - P.x, 0, -P.z);
    sun.position.copy(F);
    markerGeo.setAttribute('position', new THREE.Float32BufferAttribute([a - P.x, 0, -P.z, -a - P.x, 0, -P.z], 3));
    // Orientamos el plano orbital para que la estrella quede a la izquierda, algo por delante.
    const want = new THREE.Vector3(-1, 0, 0.18).normalize();
    const have = F.clone().normalize();
    orbitGroup.rotation.set(0, 0, 0);
    const yaw = Math.atan2(have.x, have.z) - Math.atan2(want.x, want.z);
    orbitGroup.rotation.y = -yaw;
    orbitGroup.rotation.x = 0.2;
    orbitGroup.rotation.z = -0.12;
    orbitGroup.updateMatrixWorld(true);
    const sunW = sun.getWorldPosition(new THREE.Vector3());
    lightDir.copy(sunW).normalize();
  }

  /* ---------- Hiperespacio: estelas en espacio de cámara ---------- */
  const STREAKS = high ? 1600 : 700;
  const streakData = new Float32Array(STREAKS * 2 * 4);
  for (let i = 0; i < STREAKS; i++) {
    const a = Math.random() * Math.PI * 2, r = 0.25 + Math.pow(Math.random(), 0.65) * 7.5, z0 = Math.random() * 90, hue = Math.random();
    streakData.set([a, r, z0, 0, a, r, z0, 1], i * 8);
    void hue;
  }
  const streakGeo = new THREE.BufferGeometry();
  streakGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(STREAKS * 2 * 3), 3));
  streakGeo.setAttribute('aStreak', new THREE.BufferAttribute(streakData, 4));
  const streakUniforms = { uTravel: { value: 0 }, uWarp: { value: 0 }, uTint: { value: col('#9fc4ff') } };
  const streaks = new THREE.LineSegments(streakGeo, new THREE.ShaderMaterial({
    uniforms: streakUniforms, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false,
    vertexShader: /* glsl */ `
      attribute vec4 aStreak; uniform float uTravel, uWarp; varying float vA; varying float vEnd;
      void main(){
        float z = -1.5 - mod(aStreak.z - uTravel, 90.0);
        float len = 0.02 + uWarp*uWarp*16.0;
        float zz = z - aStreak.w * len;
        vec3 v = vec3(cos(aStreak.x)*aStreak.y, sin(aStreak.x)*aStreak.y, zz);
        vA = smoothstep(90.0, 45.0, -z) * smoothstep(1.5, 5.0, -z);
        vEnd = aStreak.w;
        gl_Position = projectionMatrix * vec4(v, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uWarp; uniform vec3 uTint; varying float vA; varying float vEnd;
      void main(){
        vec3 c = mix(vec3(1.0, 0.98, 0.95), uTint, vEnd);
        gl_FragColor = vec4(c * vA * uWarp * (1.0 - vEnd*0.85) * 1.4, 1.0);
      }`,
  }));
  streaks.frustumCulled = false;
  streaks.renderOrder = 10;
  scene.add(streaks);

  /* ---------- Mapa estelar ---------- */
  const MAP_K = 1 / 50;                // 50 años luz = 1 unidad
  const mapPivot = new THREE.Group();  // rota alrededor del foco
  const mapContent = new THREE.Group();
  mapPivot.add(mapContent);
  scene.add(mapPivot);
  const mapMats = [];
  const mm = (m, base) => { m.userData.base = base; mapMats.push(m); return m; };

  for (const r of [50, 100, 200, 300]) {
    const pts = [];
    for (let i = 0; i <= 160; i++) { const a = (i / 160) * Math.PI * 2; pts.push(new THREE.Vector3(Math.cos(a) * r * MAP_K, 0, Math.sin(a) * r * MAP_K)); }
    const ringLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts),
      mm(new THREE.LineBasicMaterial({ color: 0x9fbcff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), r === 300 ? 0.28 : 0.16));
    mapContent.add(ringLine);
  }
  {
    const pts = [];
    for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; pts.push(new THREE.Vector3(0, 0, 0), new THREE.Vector3(Math.cos(a) * 6.2, 0, Math.sin(a) * 6.2)); }
    mapContent.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts),
      mm(new THREE.LineBasicMaterial({ color: 0x9fbcff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), 0.06)));
  }
  { // vecindario estelar (puntos tenues)
    const n = high ? 1400 : 600, arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const r = 7 * Math.sqrt(Math.random()), a = Math.random() * Math.PI * 2;
      arr.set([Math.cos(a) * r, (Math.random() + Math.random() - 1) * 0.6, Math.sin(a) * r], i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    mapContent.add(new THREE.Points(g, mm(new THREE.PointsMaterial({ color: 0xaec2e6, size: 0.035, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), 0.55)));
  }
  const glowMat = (color, base) => mm(new THREE.SpriteMaterial({ map: starTex, color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0, toneMapped: false }), base);
  const solSprite = new THREE.Sprite(glowMat(0xfff1d8, 1));
  solSprite.scale.setScalar(0.9);
  mapContent.add(solSprite);
  const systems = PLANETS.map((p) => {
    const [x, y, z] = mapPosition(p).map((v) => v * MAP_K);
    const pos = new THREE.Vector3(x, y, z);
    const sprite = new THREE.Sprite(glowMat(new THREE.Color(p.shader.sunColor), 1));
    sprite.position.copy(pos); sprite.scale.setScalar(0.6);
    mapContent.add(sprite);
    const pin = new THREE.Line(new THREE.BufferGeometry().setFromPoints([pos, new THREE.Vector3(x, 0, z)]),
      mm(new THREE.LineBasicMaterial({ color: 0xbfd3ff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), 0.35));
    mapContent.add(pin);
    const foot = [];
    for (let i = 0; i <= 32; i++) { const a = (i / 32) * Math.PI * 2; foot.push(new THREE.Vector3(x + Math.cos(a) * 0.09, 0, z + Math.sin(a) * 0.09)); }
    mapContent.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(foot),
      mm(new THREE.LineBasicMaterial({ color: 0xbfd3ff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), 0.4)));
    return { id: p.id, pos, sprite };
  });
  const sysById = (id) => systems.find((s) => s.id === id);
  // Ruta Tierra → sistema actual (discontinua) y tramo de viaje (continuo)
  const routeMat = mm(new THREE.LineDashedMaterial({ color: 0x5fd8f0, dashSize: 0.12, gapSize: 0.08, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), 0.7);
  const routeLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]), routeMat);
  mapContent.add(routeLine);
  const legMat = mm(new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false, toneMapped: false }), 0);
  const legLine = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]), legMat);
  mapContent.add(legLine);
  const pulse = new THREE.Sprite(glowMat(0xffffff, 0));
  pulse.scale.setScalar(0.5);
  mapContent.add(pulse);

  function setRoute(line, a, b) {
    line.geometry.setFromPoints([a, b]);
    line.geometry.attributes.position.needsUpdate = true;
    line.computeLineDistances?.();
  }
  const mapFocus = new THREE.Vector3();
  let mapRot = 0.6;

  /* ---------- Estado ---------- */
  let current = null;
  let travel = null; // { from, to, t, dur, mode }
  let pending = null;
  let spin = 0.6;
  let baseScale = 1;
  let skyRot = 0.4;
  const skyRotFor = (p) => 0.4 + PLANETS.indexOf(p) * 2.1; // cada sistema ve el cielo desde otro ángulo
  const invM = new THREE.Matrix4();
  const tmpV = new THREE.Vector3();
  const smooth = (x) => x * x * (3 - 2 * x);

  function applyPlanet(p) {
    const s = p.shader;
    planetUniforms.uSeed.value = s.seed;
    planetUniforms.uScale.value = s.noiseScale;
    planetUniforms.uSea.value = s.sea;
    planetUniforms.uType.value = s.type;
    planetUniforms.uBump.value = s.bump ?? 0.03;
    for (const k of ['deep', 'shallow', 'sand', 'low', 'mid', 'high', 'ice']) {
      const u = planetUniforms['u' + k[0].toUpperCase() + k.slice(1)];
      u.value.set(s[k] || s.low);
    }
    planetUniforms.uAtmoColor.value.set(s.atmo);
    planetUniforms.uTwilight.value.set(s.twilight || '#ff8a4c');
    planetUniforms.uAmbient.value.set(p.ambient);
    sunColor.set(s.sunColor || '#fff4e6');
    sun.material.color.set(s.sunColor || '#fff4e6');
    atmoUniforms.uColor.value.set(s.atmo);
    atmoUniforms.uTwilight.value.set(s.twilight || '#ff8a4c');
    cloudUniforms.uTwilight.value.set(s.twilight || '#ff8a4c');
    cloudUniforms.uSeed.value = s.seed * 1.7;
    ring.visible = s.ring;
    ringUniforms.uColor.value.set(s.ringColor || s.high);
    ringUniforms.uSeed.value = s.seed;
    baseScale = s.ring ? 0.66 : 1; // los anillos necesitan sitio en el encuadre
    orbitMat.color.set(p.ambient);
    routeMat.color.set(p.ambient);
    streakUniforms.uTint.value.set(p.ambient);
    buildOrbit(p.eccentricity);
    setRoute(routeLine, new THREE.Vector3(), sysById(p.id).pos);
    current = p;
  }

  function startTravel(p, { mode, distance = 100, reducedMotion }) {
    const dur = reducedMotion ? 0.35 : 1.7 + 1.5 * Math.min(distance / 360, 1);
    travel = { from: current, to: p, t: 0, dur, mode: reducedMotion ? 'fade' : mode, distance };
    if (travel.mode === 'map') setRoute(legLine, sysById(current.id).pos, sysById(p.id).pos);
  }

  return {
    kind: '3d',
    setPlanet(p, { immediate = false } = {}) {
      if (!current || immediate) {
        applyPlanet(p); skyRot = skyRotFor(p);
        mapFocus.copy(sysById(p.id).pos).multiplyScalar(0.5);
        return;
      }
      if (current.id === p.id) return;
      startTravel(p, { mode: 'hyper', reducedMotion: false });
    },
    /** Viaje animado. mode: 'auto' elige mapa si el mapa está a la vista, o hiperespacio. */
    travel(p, { distance, reducedMotion, mapVisible }) {
      if (!current) { this.setPlanet(p, { immediate: true }); return; }
      if (travel) { pending = { p, distance }; return; }
      if (current.id === p.id) return;
      startTravel(p, { mode: mapVisible ? 'map' : 'hyper', distance, reducedMotion });
    },
    getTravel() {
      if (!travel) return null;
      const w = Math.min(travel.t, 1);
      return { w, mode: travel.mode, from: travel.from, to: travel.to, distance: travel.distance };
    },
    /** Posiciones en pantalla (px CSS) de la Tierra y de cada sistema en el mapa. */
    projectMap(W, H) {
      const out = [];
      const add = (id, obj) => {
        obj.getWorldPosition(tmpV);
        const v = tmpV.project(camera);
        out.push({ id, x: (v.x * 0.5 + 0.5) * W, y: (-v.y * 0.5 + 0.5) * H, visible: v.z < 1 && v.z > -1 });
      };
      add('sol', solSprite);
      for (const s of systems) add(s.id, s.sprite);
      return out;
    },
    addSpin(rad) { spin += rad; },
    addMapSpin(rad) { mapRot += rad; },
    resize(w, h, dpr) {
      renderer.setPixelRatio(dpr);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      starUniforms.uPx.value = dpr * 0.75;
    },
    /** state: valores ya suavizados por main.js */
    render(state, dt, time, { reducedMotion }) {
      let warpE = 0, fadeDim = 1, fadeScale = 1, mapS = -1;
      if (travel) {
        travel.t += dt / travel.dur;
        const w = Math.min(travel.t, 1);
        if (w >= 0.5 && current !== travel.to) applyPlanet(travel.to);
        const env = smooth(Math.min(w / 0.28, 1)) * (1 - smooth(Math.max((w - 0.72) / 0.28, 0)));
        if (travel.mode === 'hyper') {
          warpE = env;
          fadeDim = 1 - smooth(Math.min(Math.max((w - 0.08) / 0.25, 0), 1)) * (1 - smooth(Math.max((w - 0.7) / 0.25, 0)));
          if (w > 0.5) spin += dt * 1.6 * env;
        } else {
          const k = w < 0.5 ? w / 0.5 : (1 - w) / 0.5;
          fadeDim = 1 - k * 0.95;
          fadeScale = travel.mode === 'fade' ? 1 : 1 - 0.1 * k;
          if (travel.mode === 'map') mapS = smooth(w);
        }
        skyRot = skyRotFor(travel.from) + (skyRotFor(travel.to) - skyRotFor(travel.from)) * smooth(w);
        if (travel.t >= 1) {
          mapS = -1;
          travel = null;
          if (pending && pending.p !== current) { const q = pending; pending = null; startTravel(q.p, { mode: state.map > 0.5 ? 'map' : 'hyper', distance: q.distance, reducedMotion }); }
          else pending = null;
        }
      }

      if (!reducedMotion) spin += dt * 0.04;
      spinGroup.rotation.y = spin;
      const cloudRot = reducedMotion ? 0 : time * 0.005;
      clouds.rotation.y = cloudRot;

      const t = reducedMotion ? 0 : time;
      planetUniforms.uTime.value = t;
      cloudUniforms.uTime.value = t;
      planetUniforms.uCloudRot.value = cloudRot;

      const map = state.map || 0;
      const dim = state.dim * fadeDim;
      const scale = fadeScale * baseScale * (1 - 0.45 * warpE) * Math.max(1 - map * 1.05, 0.0001);
      const cloudDensity = (current ? current.shader.clouds : 0.5) * state.clouds;
      planetUniforms.uDim.value = dim;
      planetUniforms.uContour.value = state.contour;
      planetUniforms.uAtmo.value = 0.35 + state.atmo * 0.65;
      planetUniforms.uCloudCover.value = cloudDensity;
      const thick = current ? current.shader.atmoThickness : 1;
      const outer = 1 + thick * (0.022 + 0.035 * state.atmo);
      atmo.scale.setScalar(outer);
      atmoUniforms.uOuter.value = outer;
      atmoUniforms.uRadius.value = scale;
      atmoUniforms.uStrength.value = 0.9 + state.atmo * 1.6;
      atmoUniforms.uDim.value = dim;
      cloudUniforms.uDensity.value = cloudDensity;
      cloudUniforms.uDim.value = dim;
      clouds.visible = cloudDensity > 0.01;
      ringUniforms.uOpacity.value = state.ring;
      ringUniforms.uDim.value = dim;
      ringUniforms.uRadius.value = scale;
      starUniforms.uDim.value = (0.55 + 0.45 * state.dim) * (1 - 0.75 * warpE);
      skyMat.opacity = (0.6 + 0.4 * state.dim) * (1 - 0.6 * warpE);

      planetGroup.scale.setScalar(scale);
      planetGroup.visible = map < 0.97;
      orbitMat.opacity = state.orbit * 0.75 * (1 - map);
      sun.material.opacity = state.orbit * (1 - map);
      markerMat.opacity = state.orbit * 0.9 * (1 - map);
      orbitGroup.visible = state.orbit > 0.01 && map < 0.97;

      // Hiperespacio
      streakUniforms.uWarp.value = warpE;
      streakUniforms.uTravel.value += dt * (1.5 + 110 * warpE * warpE);
      streaks.visible = warpE > 0.001;

      // Mapa
      mapPivot.visible = map > 0.01;
      if (mapPivot.visible) {
        const tgt = tmpV.copy(sysById((travel && travel.mode === 'map' ? travel.from : current).id).pos).multiplyScalar(0.5);
        if (mapS >= 0) tgt.lerp(sysById(travel.to.id).pos.clone().multiplyScalar(0.5), mapS);
        else tgt.copy(sysById(current.id).pos).multiplyScalar(0.5);
        mapFocus.lerp(tgt, reducedMotion || mapS >= 0 ? 1 : 1 - Math.exp(-dt * 4));
        mapContent.position.copy(mapFocus).negate();
        if (!reducedMotion) mapRot += dt * 0.03;
        mapPivot.rotation.y = mapRot;
        for (const m of mapMats) m.opacity = m.userData.base * map;
        const pulseT = mapS >= 0 ? mapS : -1;
        legMat.opacity = pulseT >= 0 ? 0.85 * map * Math.sin(Math.PI * Math.min(pulseT * 1.15, 1)) : 0;
        pulse.material.opacity = pulseT >= 0 ? map * Math.sin(Math.PI * pulseT) : 0;
        if (pulseT >= 0) pulse.position.lerpVectors(sysById(travel.from.id).pos, sysById(travel.to.id).pos, pulseT);
        for (const s of systems) {
          const isCur = current && s.id === current.id;
          s.sprite.scale.setScalar(isCur ? 1.25 + (reducedMotion ? 0 : 0.1 * Math.sin(time * 2.4)) : 0.8);
        }
      }

      // Cámara orbitando el planeta (o el mapa) + paralaje del puntero.
      const yaw = state.px * 0.12, pitch = state.tilt + state.py * 0.06;
      camera.position.set(
        Math.sin(yaw) * Math.cos(pitch) * state.zoom,
        Math.sin(pitch) * state.zoom,
        Math.cos(yaw) * Math.cos(pitch) * state.zoom
      );
      camera.lookAt(0, 0, 0);
      camera.fov = 35 + 30 * Math.pow(warpE, 1.4);
      camera.updateProjectionMatrix();
      // Desplazamiento en pantalla (NDC) sin mover la cámara: mantiene la perspectiva centrada en el planeta.
      const e = camera.projectionMatrix.elements;
      e[8] -= state.x; e[9] -= state.y;
      camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();

      // El cielo acompaña a la cámara: está «en el infinito».
      skyGroup.position.copy(camera.position);
      skyGroup.rotation.y = skyRot + time * (reducedMotion ? 0 : 0.0015) + state.px * 0.02;
      skyGroup.rotation.x = state.py * 0.015;

      // Luz en el espacio del objeto (para proyectar sombras de nubes).
      scene.updateMatrixWorld();
      invM.copy(planet.matrixWorld).invert();
      lightObj.copy(lightDir).transformDirection(invM);
      ringUniforms.uPlanetPos.value.setFromMatrixPosition(planetGroup.matrixWorld);
      atmoUniforms.uCenter.value.copy(ringUniforms.uPlanetPos.value);

      renderer.render(scene, camera);
    },
    destroy() {
      renderer.dispose();
      skyRT.dispose();
      scene.traverse((o) => { o.geometry && o.geometry.dispose(); o.material && o.material.dispose(); });
      starTex.dispose();
    },
  };
}
