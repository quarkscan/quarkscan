// Deep space behind every page, from the first screen down. One picture of a nebula, drawn on a single quad:
// the gas flows slowly, stars on two depths twinkle, and both shift a little with the scroll and the pointer.
const box = document.createElement('div'), cv = document.createElement('canvas'); box.className = 'space'; box.setAttribute('aria-hidden', 'true'); box.append(cv); document.body.prepend(box); document.documentElement.classList.add('sp');
// the atom's canvas sits on top of it; where the page has solid sections the atom fades out and comes back after them
const stage = document.querySelector('.stage'), solid = document.querySelector('.solid'), cl = (v) => Math.max(0, Math.min(1, v));
function veil() { if (!stage || !solid) return; const r = solid.getBoundingClientRect(), vh = innerHeight; stage.style.opacity = Math.max(cl((r.top - vh * .3) / (vh * .55)), cl((vh * .7 - r.bottom) / (vh * .5))); }
veil(); addEventListener('scroll', veil, { passive: true }); addEventListener('resize', veil);
const gl = cv.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'low-power' });
const VS = `#version 300 es
in vec2 a;void main(){gl_Position=vec4(a,0.,1.);}`;
const FS = `#version 300 es
precision highp float;uniform sampler2D tex;uniform vec2 res,m;uniform float t,sc;out vec4 o;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float s=0.,k=.5;for(int i=0;i<4;i++){s+=k*n(p);p=p*2.03+17.;k*=.5;}return s;}
float stars(vec2 p,float g,float tw,float cut){p*=g;vec2 id=floor(p),f=fract(p)-.5;float r=h(id);if(r<cut)return 0.;
vec2 c=(vec2(h(id+3.1),h(id+7.7))-.5)*.7;float d=length(f-c),b=(r-cut)/(1.-cut);
return (smoothstep(.07,0.,d)+.25*smoothstep(.22,0.,d)*b*b)*(.25+.75*b)*(.6+.4*sin(t*tw*(1.+r*3.)+r*40.));}
void main(){vec2 uv=gl_FragCoord.xy/res;float asp=res.x/res.y,ia=16./9.;vec2 p=uv-.5;if(asp>ia)p.y*=ia/asp;else p.x*=asp/ia;
p=p*.84+vec2(.018*sin(t*.021),.012*cos(t*.017))+m*.01+vec2(0.,(sc-.5)*.1);
vec2 q=p*3.2;vec2 w=p+(vec2(fbm(q+vec2(t*.021,-t*.016)),fbm(q*1.6-vec2(t*.018,t*.022)+7.))-.5)*.03;
vec3 soft=textureLod(tex,p+.5,5.).rgb;float k=smoothstep(.035,.16,dot(soft,vec3(.4)));
vec3 a=texture(tex,p+.5).rgb,b=texture(tex,w+.5).rgb;vec3 col=mix(a,b,k);
col*=1.+k*(.55*(fbm(p*2.4+vec2(t*.04,t*.03))-.5)+.1*sin(t*.2));col+=soft*k*.22;
vec2 sp=(uv-.5)*vec2(asp,1.);float s=stars(sp+m*.02+vec2(0.,sc*.22),46.,.9,.8)+.7*stars(sp+m*.006+vec2(3.,sc*.09),110.,1.6,.84);
col+=vec3(.82,.9,1.)*s*(1.-k*.6);
float tt=t*.085,id=floor(tt),ph=fract(tt);vec2 dir=normalize(vec2(-1.,-.42)),hp=vec2((h(vec2(id,1.))-.15)*asp,.18+.3*h(vec2(id,2.)))+dir*ph*1.7,qq=sp-hp;
float al=dot(qq,-dir),pe=abs(qq.x*dir.y-qq.y*dir.x);col+=vec3(.86,.93,1.)*smoothstep(.0022,0.,pe)*smoothstep(.2,0.,al)*step(0.,al)*smoothstep(0.,.015,ph)*smoothstep(.2,.09,ph)*.85;
float v=smoothstep(1.15,.25,length((uv-.5)*vec2(1.,1.25)));o=vec4(col*mix(.55,1.,v),1.);}`;
function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
if (gl) try {
  const pr = gl.createProgram(); gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = Object.fromEntries(['res', 'm', 't', 'sc'].map((k) => [k, gl.getUniformLocation(pr, k)]));
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches; let ready = false, seen = false, last = 0, mx = 0, my = 0, tx = 0, ty = 0;
  const img = new Image(); img.onload = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.MIRRORED_REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.MIRRORED_REPEAT); ready = true; size(); if (still) draw(0); };
  img.src = '/assets/fx-space.webp';
  function size() { const q = Math.min(devicePixelRatio || 1, 1.5), w = Math.round(cv.clientWidth * q), h = Math.round(cv.clientHeight * q); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); } }
  function draw(ms) { const sc = cl(scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight));
    mx += (tx - mx) * .05; my += (ty - my) * .05; gl.uniform2f(U.res, cv.width, cv.height); gl.uniform2f(U.m, mx, my); gl.uniform1f(U.t, ms / 1000); gl.uniform1f(U.sc, sc); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  seen = true; addEventListener('resize', size);
  addEventListener('pointermove', (e) => { tx = e.clientX / innerWidth - .5; ty = .5 - e.clientY / innerHeight; }, { passive: true });
  if (still) addEventListener('scroll', () => ready && draw(0), { passive: true });
  else requestAnimationFrame(function loop(ms) { requestAnimationFrame(loop); if (!ready || !seen || document.hidden || ms - last < 30) return; last = ms; draw(ms); });
  box.classList.add('live');
} catch (e) { console.warn('space', e.message); }
