/* Accueil animé : la peinture de titre prend vie (nuages, fleuve, fumées, éclairs, lampes, courant dans les câbles).
   Tout se passe dans un petit programme graphique ; sans WebGL, ou animations coupées, l'image fixe reste en dessous. */
import title from '../assets/title.jpg'; import calm from '../assets/title-calm.jpg'; import side from '../assets/title-side.jpg'; import mask from '../assets/title-mask.webp'; import logo from '../assets/logo.webp';
const W = 756, H = 1050, NL = 22;
/** Lampadaires et fenêtres : x, y dans l'image, taille du halo, force. */
const LAMPS = [[141, 499, 30, .5], [35, 547, 24, .5], [83, 557, 24, .5], [715, 733, 30, .55], [675, 827, 30, .55], [460, 851, 30, .55], [679, 917, 32, .55], [173, 991, 30, .55], [319, 998, 32, .55], [232, 783, 20, .3], [258, 796, 20, .3], [287, 814, 20, .3], [77, 236, 34, .4], [679, 236, 34, .4]];
/** Câbles : départ, arrivée, flèche. */
const WIRES = [[472, 592, 548, 526, 9], [595, 538, 674, 476, 12], [724, 468, 756, 456, 2], [498, 594, 596, 566, 6], [595, 566, 676, 500, 14]];
/** Où chaque éclair touche ou perce : sert à éclairer les alentours. */
const HITS = [[140, 105], [640, 60], [88, 440], [650, 560]];
const VS = 'attribute vec2 a;varying vec2 r0;void main(){r0=vec2(a.x*.5+.5,.5-a.y*.5);gl_Position=vec4(a,0.,1.);}';
const FS = `precision highp float;varying vec2 r0;uniform sampler2D T,C,M,L,D;uniform vec2 view;uniform float t,g;uniform vec4 b;uniform vec4 l[${NL}];
float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.x*7.);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){return n(p)*.55+n(p*2.1+7.3)*.3+n(p*4.3+1.7)*.15;}
// fumée : colonne qui s'élargit et penche vers la droite, comme sur la peinture
float plume(vec2 p,vec2 o,float s,float k){vec2 q=(p-o)/s;float u=-q.y;if(u<-.04||u>2.1||q.x<-1.||q.x>3.)return 0.;
 float a=.10+u*.30,c=u*u*.27+u*.12+(fbm(vec2(u*1.6-t*.42,k))-.5)*u*.55,d=abs(q.x-c)/a;
 float e=fbm(vec2(q.x*3.4-c*1.5,u*2.7-t*.62)+k*9.);return smoothstep(1.35,.15,d+(.5-e)*1.35)*smoothstep(-.04,.05,u)*pow(max(0.,1.-u/2.1),1.3);}
void main(){vec2 S=vec2(${W}.,${H}.),p=r0*view;
 // écran large : la peinture à gauche, puis son reflet sans enseigne, qui s'assombrit sous le menu
 float X=p.x,out0=step(S.x,X);p.x=S.x-abs(mod(X,2.*S.x)-S.x);vec2 v=p/S;vec4 m=texture2D(M,v);
 // nuages : deux phases décalées, le défilement ne saute jamais
 vec2 f=vec2(20.,-3.)*m.g*(.6+.8*n(p*.006));float a=fract(t*.045),c=fract(a+.5);
 vec2 w=vec2(n(p*.012+vec2(t*.10,0.))-.5,n(p*.012+vec2(9.,t*.09))-.5)*9.*m.g;
 // fleuve : ondulations plus larges au premier plan
 float z=mix(.55,1.35,smoothstep(400.,800.,p.y));vec2 q=vec2(p.x*.8+p.y*.45,p.y*1.6-p.x*.5)/z;
 w+=m.r*z*vec2(sin(q.y*.16+t*1.5)+sin(q.y*.07-t*.9+q.x*.03),.6*sin(q.x*.09+t*1.2))*1.25;
 vec3 o=mix(texture2D(C,(p+w-f*(a-.5))/S).rgb,texture2D(C,(p+w-f*(c-.5))/S).rgb,abs(a*2.-1.));
 if(X>S.x-90.)o=mix(o,texture2D(D,(p+w)/S).rgb,smoothstep(S.x-60.,S.x,X));
 float cl=fbm(p*.007+vec2(-t*.05,t*.012));o*=1.+m.g*(cl-.48)*.75;
 vec2 y=vec2(p.x+p.y*.12,p.y*2.6+p.x*.35)/z;float r=n(vec2(y.x*.045-t*.3,y.y*.11+t*.22)),r2=n(vec2(y.x*.06+t*.24,y.y*.15-t*.3)),r3=n(y*.012+t*.05);o+=m.r*vec3(.9,.74,.48)*smoothstep(.42,.8,r*r2)*(.35+.9*r3)*.24;o*=1.+m.r*(r-.5)*.13;
 // éclairs : chacun s'allume seul, et illumine les nuages et l'eau autour
 float e=p.y<255.?(p.x<378.?b.x:b.y):(p.x<378.?b.z:b.w);vec3 F=texture2D(T,v).rgb;o=mix(o,max(o,F*1.12),m.b*min(1.,e*1.3));
 vec4 R=vec4(length((p-vec2(140.,105.))*vec2(1.,1.2)),length((p-vec2(640.,95.))*vec2(1.,1.2)),length((p-vec2(75.,340.))),length((p-vec2(672.,430.))));
 vec4 G=exp(-R*R/vec4(16000.,42000.,14000.,30000.));float I=dot(G,b);o*=1.+I*(.45+m.g*.75+m.r*.35)*(1.-.75*m.b);o+=vec3(1.,.78,.45)*I*.05;o*=1.+g*.1;
 // fumées
 float k=plume(p,vec2(245.,587.),66.,1.);k=max(k,plume(p,vec2(320.,549.),74.,2.));k=max(k,plume(p,vec2(406.,592.),50.,3.)*.85);k=max(k,plume(p,vec2(743.,594.),40.,4.)*.85);k=max(k,plume(p,vec2(187.,461.),24.,5.)*.7);
 o=mix(o,vec3(.80,.755,.69)*(.8+.3*fbm(p*.05-vec2(t*.4,-t)))*(1.+I*.35),k*.92);
 // enseigne : reflet qui passe, arcs qui crépitent
 vec4 q4=texture2D(L,v)*(1.-out0);o=mix(o,q4.rgb,q4.a);float fr=smoothstep(66.,90.,p.x)*smoothstep(690.,666.,p.x)*smoothstep(100.,150.,p.y)*smoothstep(400.,370.,p.y)*(1.-m.g)*(1.-out0);
 float Y=max(o.r,o.g),sw=mod(t*150.,1500.)-250.,ba=exp(-pow((p.x+p.y*.45-sw)/34.,2.));o+=fr*ba*smoothstep(.42,.8,o.r-o.b*.35)*vec3(.5,.4,.22);
 float arc=smoothstep(.86,1.,Y)*smoothstep(26.,10.,abs(p.y-(228.+abs(p.x-378.)*.03)))*fr;o+=arc*vec3(.6,.45,.2)*(n(vec2(t*9.,p.x*.03))-.35);
 // lampes et courant dans les câbles
 for(int i=0;i<${NL};i++){vec4 s=l[i];float d=length(p-s.xy)/s.z;if(d<3.)o+=vec3(1.,.66,.28)*exp(-d*d*2.2)*s.w;}
 o*=1.-.72*smoothstep(S.x*.94,S.x*1.45,X);
 gl_FragColor=vec4(o,1.);}`;

const load = (src: string) => new Promise<HTMLImageElement>((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
/** Anime le fond de l'accueil dans son cadre. S'arrête seul quand l'accueil disparaît. */
export async function living(box: HTMLElement, on: () => boolean) {
  if (!on()) return; const cv = document.createElement('canvas'); cv.className = 'tlive'; let gl: WebGLRenderingContext | null = null;
  try {
    const im = await Promise.all([title, calm, mask, logo, side].map(load)); if (!box.isConnected) return;
    let vx = W, vy = H, fine = 1;
    /** Portrait : toute la peinture, le cadre la recadre. Écran large : on ne montre que ce que le cadre voit, à la bonne échelle. */
    const fit = () => {
      const big = !!box.closest('.wide'), bw = box.clientWidth || W, bh = box.clientHeight || H, d = Math.min(2, devicePixelRatio || 1); let w = Math.min(1134, Math.max(W, Math.round(bw * d))), h = Math.round(w * H / W); vx = W; vy = H;
      if (big) { const z = parseFloat(getComputedStyle(box).backgroundSize) / W || bh / H; vx = bw / z; vy = bh / z; const q = Math.min(d, Math.sqrt(2.1e6 / (bw * bh))); w = bw * q; h = bh * q; }
      w = Math.round(w * fine); h = Math.round(h * fine); if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    }; fit();
    gl = cv.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' }); if (!gl) return; const G = gl, P = G.createProgram()!;
    for (const [t, s] of [[G.VERTEX_SHADER, VS], [G.FRAGMENT_SHADER, FS]] as [number, string][]) { const x = G.createShader(t)!; G.shaderSource(x, s); G.compileShader(x); if (!G.getShaderParameter(x, G.COMPILE_STATUS)) throw new Error(G.getShaderInfoLog(x) ?? ''); G.attachShader(P, x); }
    G.linkProgram(P); if (!G.getProgramParameter(P, G.LINK_STATUS)) throw new Error('link'); G.useProgram(P); G.bindBuffer(G.ARRAY_BUFFER, G.createBuffer()); G.bufferData(G.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), G.STATIC_DRAW); const a = G.getAttribLocation(P, 'a'); G.enableVertexAttribArray(a); G.vertexAttribPointer(a, 2, G.FLOAT, false, 0, 0);
    im.forEach((x, k) => { G.activeTexture(G.TEXTURE0 + k); G.bindTexture(G.TEXTURE_2D, G.createTexture()); G.texImage2D(G.TEXTURE_2D, 0, G.RGBA, G.RGBA, G.UNSIGNED_BYTE, x); for (const [q, v] of [[G.TEXTURE_WRAP_S, G.CLAMP_TO_EDGE], [G.TEXTURE_WRAP_T, G.CLAMP_TO_EDGE], [G.TEXTURE_MIN_FILTER, G.LINEAR], [G.TEXTURE_MAG_FILTER, G.LINEAR]]) G.texParameteri(G.TEXTURE_2D, q, v); G.uniform1i(G.getUniformLocation(P, 'TCMLD'[k]), k); });
    const U = (n: string) => G.getUniformLocation(P, n), ut = U('t'), ub = U('b'), ug = U('g'), ul = U('l'), uv = U('view'), li = new Float32Array(NL * 4);
    // éclairs : un seul à la fois, deux pulsations douces au plus, toujours plus d'une seconde entre deux
    const bolt = [0, 0, 0, 0]; let who = 1, age = -.8, last = -1, T = 0, prev = 0, slow = 0, count = 0;
    const draw = (now: number) => {
      if (!cv.isConnected) { G.getExtension('WEBGL_lose_context')?.loseContext(); return; } requestAnimationFrame(draw); if (document.hidden || now - prev < 30) return;
      const ms = now - prev, dt = Math.min(.1, ms / 1000); prev = now; if (!on()) { cv.style.opacity = '0'; cv.classList.remove('on'); return; } cv.style.opacity = '1'; cv.classList.add('on'); T += dt; age += dt;
      // appareil lent : on réduit la finesse plutôt que la fluidité
      if (++count > 20 && count < 400) { slow = slow * .9 + ms * .1; if (slow > 55 && fine > .4) { fine *= .75; slow = 34; count = 0; } }
      fit();
      if (age > 2.1) { last = who; do who = Math.random() * 4 | 0; while (who === last); age = -(.4 + Math.random() * 1.9); }
      const e = age < 0 ? 0 : Math.max(Math.min(1, age / .05) * Math.exp(-age * 2.8), age > .42 ? .75 * Math.min(1, (age - .42) / .06) * Math.exp(-(age - .42) * 2.4) : 0); for (let k = 0; k < 4; k++) bolt[k] = k === who ? e : 0;
      let k = 0; const put = (x: number, y: number, r: number, v: number) => { if (k < NL) { li.set([x, y, r, v], k * 4); k++; } };
      LAMPS.forEach(([x, y, r, v], i) => put(x, y, r * (1 + .05 * Math.sin(T * 7 + i)), v * (.62 + .22 * Math.sin(T * 2.1 + i * 2.4) + .16 * Math.sin(T * 11.3 + i * 5)) * (i === 5 && Math.sin(T * .9) > .93 ? .25 : 1)));
      WIRES.forEach(([x0, y0, x1, y1, s], i) => { const u = (T * (.42 + i * .05) + i * .37) % 1; put(x0 + (x1 - x0) * u, y0 + (y1 - y0) * u + s * 4 * u * (1 - u), 5, 1.15 * Math.min(1, u * 8, (1 - u) * 8)); });
      const hit = HITS[who]; if (who > 1) put(hit[0], hit[1], 34, e * 1.1); while (k < NL) put(0, -999, 1, 0);
      G.viewport(0, 0, cv.width, cv.height); G.uniform2f(uv, vx, vy); G.uniform1f(ut, T + 20); G.uniform1f(ug, e); G.uniform4f(ub, bolt[0], bolt[1], bolt[2], bolt[3]); G.uniform4fv(ul, li); G.drawArrays(G.TRIANGLES, 0, 3);
    };
    cv.addEventListener('webglcontextlost', () => cv.remove()); box.append(cv); requestAnimationFrame(draw);
  } catch (e) { console.warn('accueil fixe', e); cv.remove(); }
}
