function parseLrc(raw) {
  if (typeof raw !== 'string' || raw.length > 512000) return [];
  const offset = Number(raw.match(/\[offset:\s*([+-]?\d+)\]/i)?.[1] || 0);
  const lines = [];
  for (const row of raw.split(/\r\n?|\n/)) {
    const stamps = [...row.matchAll(/\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g)];
    if (!stamps.length) continue;
    const last = stamps.at(-1);
    const body = row.slice(last.index + last[0].length).trim();
    const marker = /<(\d{1,3}):([0-5]\d)(?:\.(\d{1,3}))?>/g;
    const text = body.replace(marker, '').trim();
    const cues = [...body.matchAll(marker)];
    const words = cues.map(([tag, m, s, f = ''], j) => ({
      time: (+m * 60 + +s) * 1000 + +f.padEnd(3, '0') - offset,
      text: body.slice(cues[j].index + tag.length, cues[j + 1]?.index)
    })).filter(word => word.text.trim());
    for (const [, min, sec, fraction = ''] of stamps) {
      const time = (+min * 60 + +sec) * 1000 + Number(fraction.padEnd(3, '0')) - offset;
      if (!Number.isFinite(time)) continue;
      const line = { time, text };
      if (stamps.length === 1 && words.length && words.map(w => w.text).join('').trim() === text &&
          words.every((w, j) => w.time >= (words[j-1]?.time ?? time))) line.words = words;
      lines.push(line);
    }
  }
  lines.sort((a, b) => a.time - b.time);
  const unique = [];
  for (const line of lines) {
    const prev = unique.at(-1);
    if (line.time !== prev?.time) unique.push(line);
    else if (line.text && prev.text !== line.text) {
      prev.text = [prev.text, line.text].filter(Boolean).join(' / ');
      delete prev.words;
    }
  }
  return unique.some(line => line.text) ? unique : [];
}

function arrange(lines, duration) {
  const seen = new Map();
  let sung = 0;
  for (const [i, line] of lines.entries()) {
    const end = lines[i + 1]?.time ?? (duration || Infinity);
    const hold = Math.max(3600, Math.min(7800, 1700 + line.text.length * 105),
      (line.words?.at(-1)?.time ?? line.time) - line.time + 1400);
    // Sans repère vide, réserver au moins trois secondes au passage instrumental.
    line.end = end - line.time >= Math.max(8500, hold + 3000) ? line.time + hold : end;
    line.sung = sung;
    if (line.text) sung += line.end-line.time;
    if (!line.text) continue;
    const key = line.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    const first = seen.get(key);
    if (key.length >= 5 && first && line.time - first.time > 6000) first.chorus = line.chorus = true;
    else if (!first) seen.set(key, line);
  }
  return lines;
}

function soloTime(lines, ms) {
  const cue=lines[indexAt(lines,ms)];
  if (!cue) return Math.max(0,ms);
  const held=cue.text ? Math.min(ms,cue.end)-cue.time : 0;
  return Math.max(0,ms-cue.sung-held);
}

function phraseAt(lines, ms) {
  const line = lines[indexAt(lines, ms)];
  return line?.text && ms < line.end ? line : null;
}


function indexAt(lines, ms) {
  let lo = 0, hi = lines.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (lines[mid].time <= ms) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}

function trackInfo(player) {
  const item = player.data?.item;
  const meta = item?.metadata;
  if (!item?.uri || !meta) return null;
  return {
    uri: item.uri, title: meta.title || '', artist: meta.artist_name || '',
    album: meta.album_title || '', duration: Number(meta.duration) || player.getDuration(),
    cover: meta.image_url || ''
  };
}

async function fetchLyrics(track, signal) {
  const query = new URLSearchParams({
    track_name: track.title, artist_name: track.artist, album_name: track.album,
    duration: Math.round(track.duration / 1000)
  });
  const result = await fetch('https://lrclib.net/api/get?' + query, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    credentials: 'omit', referrerPolicy: 'no-referrer',
    headers: { 'X-User-Agent': 'Lumen Lyrics/1.0' }
  });
  if (result.status === 404) return null;
  if (!result.ok) throw new Error('LRCLIB ' + result.status);
  const data = await result.json();
  return data.instrumental ? null : data.syncedLyrics;
}

async function audioBeats(host, uri) {
  if (!host.getAudioData || !uri.startsWith('spotify:track:')) return [];
  let timer;
  try {
    const data = await Promise.race([
      host.getAudioData(uri),
      new Promise(resolve => { timer = setTimeout(resolve, 4000); })
    ]);
    if (!Array.isArray(data?.beats)) return [];
    return data.beats.filter(b => Number.isFinite(b?.start) && b.start >= 0)
      .map(b => ({ time: b.start * 1000 }));
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function readSaved(key, fallback) {
  try { return JSON.parse(localStorage.getItem('lumen:v1:' + key)) ?? fallback; }
  catch { return fallback; }
}

function save(key, value) {
  try { localStorage.setItem('lumen:v1:' + key, JSON.stringify(value)); return true; }
  catch { return false; }
}

function remember(track, entry) {
  const cache = readSaved('tracks', {});
  delete cache[track.uri];
  cache[track.uri] = entry;
  const keys = Object.keys(cache).reverse();
  let size = 0;
  for (const [i, key] of keys.entries()) {
    size += cache[key].raw?.length || 0;
    if (size > 1000000 || i >= 50) delete cache[key];
  }
  return save('tracks', cache);
}


const surfaceUniforms = `
precision highp float;
precision highp int;
uniform float time, impact, visual, chorus, aspect, motif, widthPx;
uniform float solo, dissolve, reveal, chapter;
uniform vec3 paper, ink, dye, foil;
uniform int part;
const float tau = 6.2831853;
mat2 turn(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
`;
const surfaceVertex = `#version 300 es
${surfaceUniforms}
in vec2 uv;
out vec3 normal, world;
out vec2 st;
out float stripId;

// Huit maillages articulés, chacun porte sa découpe de la texture.
vec3 sleeve(vec2 s) {
  float band=float(gl_InstanceID)-3.5;
  float phase=band*.7+solo*1.08;
  float fold=(1.-reveal)*1.28+.09+.085*sin(solo*.71);
  float spin=fold*(mod(float(gl_InstanceID),2.)*2.-1.);
  float v=.5-s.y;
  float ripple=sin(6.*v+phase);
  vec3 p=vec3((s.x-.5)/8.,v,0.);
  p.x*=1.+dissolve*.27*cos(7.*v+phase);
  p.y-=dissolve*.025*v*pow(abs(2.*s.x-1.),4.);
  p.xz=turn(spin+dissolve*(.62*ripple+v*1.6))*p.xz;
  p.x+=band*cos(fold)/8.;
  p.y+=dissolve*.15*sin(phase);
  p.xz+=dissolve*vec2(.04*band+.07*ripple,.10*cos(phase+v*6.));
  p.z+=dissolve*(.024*sin(15.*v+phase)+.021*cos(s.x*4.+v*8.+phase));
  p.yz=turn(-.16+.10*cos(time*.56)+dissolve*.42*sin(phase))*p.yz;
  p.xz=turn(-.25+.41*sin(solo*.46)+dissolve*.55*cos(solo*.93))*p.xz;
  p.xy=turn(.135+.1*sin(time*.45)+dissolve*.37*sin(solo*.93))*p.xy;
  return p;
}

vec3 spine(float u) {
  float a=u*tau, spin=.23*time;
  float k=motif*1.8;
  float b=a*2.+spin+k;
  // Boucle asymétrique avec un croisement profond.
  vec3 p=vec3(.62*sin(a+.42*sin(b))+.31*sin(b),
              .86*cos(a)+.32*sin(b+.7),
              .39*cos(b-1.)+.14*sin(3.*a+spin));
  if(motif<3.5) {
    float radial=.66+.22*cos(a*3.+spin);
    p=vec3(radial*sin(a),1.25*radial*cos(a),.33*sin(3.*a+spin));
  } else if(motif<7.5) {
    p=vec3(.61*sin(2.*a)+.15*cos(b),.96*cos(a),.39*sin(a)+.08*cos(4.*a+spin));
  }
  // Déplier la boucle en spirale, puis resserrer les brins autour du centre.
  float orbit=.5-.5*cos(chapter*2.0944);
  vec3 helix=vec3(.87*sin(a+.45*sin(b)),.65*cos(a)+.21*cos(b),.53*sin(b));
  p=mix(p,helix,orbit);
  p.xy=turn(-.48+.85*chapter+.28*sin(.31*time+k))*p.xy;
  return p;
}
vec3 surface(vec2 s) {
  float u=s.x, v=s.y, a=tau*u, h=v*2.-1.;
  float t=time*.43+motif;
  vec3 p;
  float wave=sin(a*3.-time*1.39+.65*sin(a*2.+t));
  float drape=.5-.5*cos(chapter*2.0944);
  if(part==5){
    float phase=a*1.25+time*.69;
    float phi=a*1.4-time*.75+.47*cos(phase);
    float width=.084+.048*cos(phase);
    p=vec3((2.*u-1.)*(1.55+1.25*pow(abs(2.*u-1.),4.)),.59+.38*sin(phase)+.12*sin(time*.45),.21*sin(phi)-.34);
    p.yz+=turn(phi)*vec2(h*width,.026*sin(h*3.1+phase));
    p.y-=.53*u*u;
    p.xy=turn(-.42+.4*sin(.29*time)+chapter)*p.xy;
  } else if(part==1){
    // Lisière et trame du ruban de satin.
    float f=a*1.44+t*.6;
    float twist=(motif<3.5?1.15:2.9)*a+.45*sin(a*3.+t)+t;
    float width=.46+.11*sin(3.*a+t)+.055*wave+.19*drape;
    float pleat=.012*cos(24.*h+1.5*sin(f)+wave)+.081*cos(4.5*h+f+wave*.6);
    p=vec3(.57*sin(f)+.16*sin(2.1*f+t),(3.7+2.*pow(abs(2.*u-1.),4.))*(u-.5),-.17+.39*cos(f));
    p.xz+=turn(twist)*vec2(h*width,pleat);
    p.y+=.14*h*sin(f);
    p.z+=.14*wave;
    p.xy=turn((motif<3.5?.7:-.47)+.27*cos(t*.46)-.84*chapter)*p.xy;
    p.x+=.12;
  } else {
    vec3 c=spine(u);
    vec3 tangent=normalize(spine(u+.001)-spine(u-.001));
    vec3 e=normalize(cross(tangent,vec3(.03,0.,1.)));
    vec3 n=cross(tangent,e);
    float g=tau*v, b=3.*a+t;
    float radius=.148+.057*cos(b)+.03*sin(5.*a-2.*t)+.014*wave+.012*impact+.056*drape;
    if(part==3){
      // Jonc en verre cannelé placé sur une orbite distincte.
      c=c.yzx*vec3(1.48,.93,.87)+vec3(-.06,.02,.02);
      e=e.yzx; n=n.yzx;
      radius=(.042+.018*sin(b))*(1.-.43*visual);
    }
    radius*=1.+.11*cos(3.*g+b)+.08*sin(4.*g-2.*b);
    p=c+radius*(e*cos(g)+n*sin(g));
  }
  p.xz=turn(.31*sin(t*.71)+.19*visual)*p.xz;
  p.yz=turn(.19*cos(t*.57))*p.yz;
  p.xy=turn(.135*sin(time*.3)+.075*cos(time*.18))*p.xy;
  p.xy*=1.+.075*chorus+.06*sin(.33*time);
  return p;
}
void main(){
  st=uv;
  stripId=float(gl_InstanceID);
  if(part==0){
    gl_Position=vec4(uv*2.-1.,.98,1.);
    return;
  }
  if(part==4) {
    vec3 p=sleeve(uv);
    vec3 dx=sleeve(uv+vec2(.001,0.))-sleeve(uv-vec2(.001,0.));
    vec3 dy=sleeve(uv+vec2(0.,.001))-sleeve(uv-vec2(0.,.001));
    normal=normalize(cross(dy,dx));
    world=p;
    float z=1.-.49*p.z;
    float size=min(1.16,aspect*1.34)*reveal*(1.+.009*impact-.09*dissolve);
    vec2 shift=vec2(.065*sin(solo*.45),.052*sin(time*.62));
    gl_Position=vec4(p.xy*size/vec2(aspect,1.)+shift*z,(-.68-.24*p.z)*z,z);
    return;
  }
  vec3 p=surface(uv);
  vec3 du=surface(uv+vec2(.0003,0.))-surface(uv-vec2(.0003,0.));
  vec3 dv=surface(uv+vec2(0.,.0004))-surface(uv-vec2(0.,.0004));
  normal=normalize(cross(du,dv));
  world=p;
  float zoom=1.-.25*p.z+.044*sin(time*.42);
  float size=min(1.38,aspect*1.26);
  vec2 q=p.xy*size;
  q.x/=min(aspect,1.9);
  q*=1.+.16*reveal+.04*dissolve-.16*visual*(1.-reveal);
  q.x+=zoom*(.11*sin(time*.33)+.09*cos(time*.17+motif));
  q.y+=zoom*.108*sin(time*.29);
  // Réserver la profondeur de la pochette sans aplatir les faces du verre.
  gl_Position=vec4(q,-.32*atan(1.6*p.z)*zoom,zoom);
}`;

const surfaceFragment = `#version 300 es
${surfaceUniforms}
in vec3 normal, world;
in vec2 st;
in float stripId;
uniform sampler2D artwork;
out vec4 frag;
float grain() {
  vec3 p=fract(gl_FragCoord.xyx*vec3(.1031,.103,.0973));
  p+=dot(p,p.yzx+33.33);
  return fract((p.x+p.y)*p.z)-.5;
}
vec3 studio(vec3 r) {
  float f=r.y+.19*sin(4.*r.x+time*.33)+.22*r.z;
  vec3 silver=mix(vec3(.86,.91,.98),foil,.19);
  vec3 col=mix(ink*.21,silver,smoothstep(-.32,.53,f));
  col=mix(col,paper,.88*exp(-abs(f+.54)*6.));
  col=mix(col,ink,.94*smoothstep(.22,.26,f)*(1.-smoothstep(.32,.54,f)));
  col+=vec3(.97,.95,.9)*(.78*exp(-abs(f-.12)*21.)+.68*exp(-abs(f+.75)*44.));
  col=mix(col,mix(dye,vec3(.91,.018,.036),.62),.93*smoothstep(.32,.79,r.x)*(1.-smoothstep(.15,.55,r.y)));
  col+=vec3(.68)*smoothstep(.955,.996,abs(dot(r,normalize(vec3(.81,.34,.7)))));
  float rim=r.x+.24*sin(r.z*3.+time*.42);
  col=mix(col,dye,.46*exp(-abs(rim+.43)*12.));
  col+=paper*.47*exp(-abs(rim+.51)*62.);
  col*=1.-.42*exp(-abs(f+.22)*20.);
  return col;
}
// Satin continu. Les crêtes étroites accrochent la lumière rasante.
vec3 satin(){
  return mix(vec3(.92,.018,.046),dye*vec3(1.,.72,.69),.38);
}
vec3 ground(){
  vec2 p=turn(-.55+.24*sin(.14*time)+chapter*.43)*((st-.5)*vec2(aspect,1.));
  float t=time*.27;
  float bias=sin(3.1*p.y+t+.65*sin(p.x*3.-t));
  float fold=p.x+.22*bias+.10*sin(p.y*6.3+1.2*p.x-.72*t);
  float phase=fold*11.+1.2*sin(5.*fold+t)+.52*sin(2.2*p.y-t);
  float crest=.5+.5*cos(phase+.62*sin(phase+.8));
  float shine=.5+.5*cos(phase*1.91+t+.55*bias);
  float key=.45+.55*pow(.5+.5*sin(p.y*4.+t),2.);
  vec3 col=ink*.27+vec3(.034,.001,.012);
  col+=satin()*key*(.06+.39*crest*crest+.19*pow(shine,6.)*crest);
  col+=vec3(.26,.053,.054)*pow(crest,14.)*key;
  return col;
}
void main(){
  vec3 col;
  if(part==0) col=ground();
  else{
    vec3 N=normalize(normal), V=normalize(vec3(0.,0.,5.3)-world);
    if(dot(V,N)<0.) N=-N;
    vec3 R=reflect(-V,N);
    float fres=pow(max(0.,1.-dot(N,V)),3.);
    vec3 L=normalize(vec3(-.52+.42*sin(time*.43),.74,.5+.18*cos(time*.34)));
    float light=dot(L,N)*.5+.5;
    float edge=min(st.y,1.-st.y);
    if(part==4){
      vec2 uv=vec2((stripId+st.x)/8.,st.y);
      vec3 printColor=texture(artwork,uv).rgb;
      float spec=pow(max(0.,dot(N,normalize(L+V))),16.);
      float crease=1.-smoothstep(.0,.018,min(st.x,1.-st.x));
      printColor=printColor*(.65+.32*light-.08*crease)+.10*paper*spec;
      float metal=smoothstep(.15,.83,dissolve+.13*sin(10.*st.y+stripId+time));
      col=mix(printColor,studio(R)*(.82+.21*light),metal);
      col+=crease*.09*paper;
    }else if(part==1){
      float ribs=.5+.5*cos(st.y*590.);
      float fibre=1.-smoothstep(.0,.016,edge);
      float silk=pow(max(0.,dot(normalize(V+L),N)),13.);
      col=mix(ink*.32,satin(),.12+.94*light*light);
      col+=paper*(.33*silk+.09*fres+.022*ribs);
      col=mix(col,foil,fibre*.72);
    }else if(part==2 || part==5){
      col=studio(R)*(.79+.23*light);
      col*=1.-.24*smoothstep(-.1,.52,-world.z);
      col=mix(col,ink,.74*fres);
    }else{
      vec3 ray=refract(-V,N,.69);
      float ridge=.5+.5*sin(st.y*75.398+world.y*4.);
      col=mix(mix(foil,paper,.52),studio(ray.yxz),.46);
      col=mix(col,studio(R),.51+.46*fres)*.79+.065*ridge;
    }
    if(part!=4){
      float streak=abs(R.y-.33*sin(R.x*3.+time*.72)-.24);
      col+=impact*vec3(.67,.58,.49)*exp(-streak*31.)*smoothstep(.42,.93,R.x);
    }
  }
  if(part!=4){
    vec2 p=gl_FragCoord.xy*vec2(1.,aspect)/widthPx-.5;
    float reading=1.-smoothstep(.26,.63,length(p*vec2(.88,1.25)));
    float shade=1.-smoothstep(.23,.66,length(p*vec2(aspect,1.)));
    col*=1.-.73*(1.-visual)*reading-reveal*(.26+.39*shade);
    col*=1.-.23*dissolve*reveal;
    col*=1.-.25*smoothstep(.42,.7,length(p));
  }
  frag=vec4(col+grain()*(part==1?.052:.026),1.);
}`;

function makeSurfaces(canvas) {
  const gl = canvas.getContext('webgl2', { alpha:false, antialias:true });
  if (!gl) return null;
  const program = gl.createProgram();
  function attach(type, code) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  attach(gl.VERTEX_SHADER, surfaceVertex);
  attach(gl.FRAGMENT_SHADER, surfaceFragment);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('Lumen Lyrics', gl.getProgramInfoLog(program));
    gl.deleteProgram(program);
    return null;
  }
  const names = 'time impact visual chorus aspect motif widthPx paper ink dye foil part solo dissolve reveal chapter'.split(' ');
  const loc = Object.fromEntries(names.map(name=>[name,gl.getUniformLocation(program,name)]));
  const buffer=gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER,buffer);
  const coords=[];
  function grid(n,m) {
    const first=coords.length/2;
    for(let i=0;i<n;i++) {
      if(i) coords.push(i/n,1,i/n,0);
      for(let j=0;j<=m;j++) coords.push(i/n,j/m,(i+1)/n,j/m);
    }
    return [first,coords.length/2-first];
  }
  const quad=grid(1,1), surface=grid(164,52), low=grid(88,28), sleeve=grid(12,48);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(coords),gl.STATIC_DRAW);
  gl.useProgram(program);
  const attr=gl.getAttribLocation(program,'uv');
  gl.enableVertexAttribArray(attr);
  gl.vertexAttribPointer(attr,2,gl.FLOAT,false,0,0);
  gl.enable(gl.DEPTH_TEST);
  const texture=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  let ready=false;
  return {
    cover(image) {
      ready=false;
      if(!image) return false;
      try {
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
        ready=true;
      } catch {  }
      return ready;
    },
    palette(colors, seed) {
      gl.uniform1f(loc.motif, seed);
      for (const [k,rgb] of Object.entries(colors)) gl.uniform3fv(loc[k],rgb.map(v=>v/255));
    },
    draw(time,impact,visual,chorus,light,solo,dissolve,reveal,chapter) {
      gl.viewport(0,0,canvas.width,canvas.height);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniform1f(loc.time,time);
      gl.uniform1f(loc.impact,impact);
      gl.uniform1f(loc.visual,visual);
      gl.uniform1f(loc.chorus,chorus);
      gl.uniform1f(loc.aspect,canvas.width/canvas.height);
      gl.uniform1f(loc.widthPx,canvas.width);
      gl.uniform1f(loc.solo,solo);
      gl.uniform1f(loc.dissolve,dissolve);
      gl.uniform1f(loc.reveal,reveal);
      gl.uniform1f(loc.chapter,chapter);
      for (let part=0;part<4;part++) {
        gl.uniform1i(loc.part,part);
        gl.drawArrays(gl.TRIANGLE_STRIP,...(part===0 ? quad : light ? low : surface));
      }
      if(!light) {
        gl.uniform1i(loc.part,5);
        gl.drawArrays(gl.TRIANGLE_STRIP,...low);
      }
      if(ready && reveal>.005) {
        gl.uniform1i(loc.part,4);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP,sleeve[0],sleeve[1],8);
      }
    },
    dispose() {
      gl.deleteBuffer(buffer);
      gl.deleteTexture(texture);
      gl.deleteProgram(program);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
  };
}

const clamp01 = n => Math.min(1, Math.max(0, n));
const mixRGB = (a,b,k) => a.map((v,i)=>Math.round(v+(b[i]-v)*k));
const triplet = hex => hex.slice(1).match(/../g).map(h=>parseInt(h,16));
const cssColor = rgb => 'rgb('+rgb.join(',')+')';

function recordPalette(swatches, seed) {
  const tones = swatches.filter(c=>/^#[0-9a-f]{6}$/i.test(c)).map(triplet);
  const defaults = [
    ['#ee4220','#251d19','#f9f0df','#b9ac92'], ['#206556','#121e19','#f4f3d9','#c5cb52'],
    ['#ba244c','#371827','#fae5d7','#f2a060'], ['#d26b13','#231715','#fcebd0','#aeab97']
  ];
  if (!tones.length) tones.push(...defaults[seed%4].map(triplet));
  const luma = c=>c[0]*.213+c[1]*.715+c[2]*.072;
  const byLight = [...tones].sort((a,b)=>luma(a)-luma(b));
  const dye = tones.reduce((best,c)=>Math.max(...c)-Math.min(...c)>Math.max(...best)-Math.min(...best)?c:best);
  const paper = mixRGB(byLight.at(-1), [255,253,247], luma(byLight.at(-1))>216 ? .26 : .84);
  const ink = mixRGB(byLight[0],[15,14,13],luma(byLight[0])<50 ? .32 : .89);
  const foil = mixRGB(byLight[Math.floor(tones.length/2)],paper,.5);
  return { paper, ink, dye, foil };
}


function sampleArtwork(image) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=32;
  const ctx=canvas.getContext('2d');
  ctx.drawImage(image,0,0,32,32);
  const bins=new Map();
  const pixels=ctx.getImageData(0,0,32,32).data;
  for(let i=0;i<pixels.length;i+=4) {
    const key=(pixels[i]>>5)*64+(pixels[i+1]>>5)*8+(pixels[i+2]>>5);
    const bin=bins.get(key)||{count:0,rgb:[0,0,0]};
    bin.count++;
    for(let j=0;j<3;j++) bin.rgb[j]+=pixels[i+j];
    bins.set(key,bin);
  }
  const tones=[];
  for(const bin of [...bins.values()].sort((a,b)=>b.count-a.count)) {
    const rgb=bin.rgb.map(v=>Math.round(v/bin.count));
    if(tones.every(c=>Math.hypot(...c.map((v,i)=>v-rgb[i]))>53)) tones.push(rgb);
    if(tones.length===4) break;
  }
  return tones.map(c=>'#'+c.map(v=>v.toString(16).padStart(2,'0')).join(''));
}


function sceneScore(seconds) {
  function ease(start,end) {
    const x=clamp01((seconds-start)/(end-start));
    return x*x*(3-2*x);
  }
  const chapter=Math.floor(seconds/24);
  return {
    chapter:chapter+ease(24*chapter+18,24*chapter+24),
    metal:ease(5,11)*(1-ease(12,17)),
    sleeve:1-ease(18,24)
  };
}

function createScene(root) {
  const canvas=root.querySelector('canvas'), jacket=root.querySelector('.lm-jacket');
  let gpu=makeSurfaces(canvas);
  const folds=Array.from({length:6},(_,i)=>{
    const pane=document.createElement('div');
    pane.style.backgroundPosition=i*20+'% center';
    jacket.append(pane);
    return pane;
  });
  let reduced=false, slow=0, last=-Infinity, seed=0, colors, previousLite;
  let artwork, textured=false;
  const scene={dirty:true, frames:0, palette, cover, texture, draw, dispose};
  const resize=new ResizeObserver(()=>{scene.dirty=true;});
  resize.observe(canvas);
  function palette(swatches) {
    colors=recordPalette(swatches,seed);
    for(const [key,rgb] of Object.entries(colors)) root.style.setProperty('--lm-'+key,cssColor(rgb));
    gpu?.palette(colors,seed%3*4+seed%11*.2);
    scene.dirty=true;
  }
  function cover(track) {
    texture(null);
    seed=0;
    for(const c of track?.uri || '') seed=(seed*31+c.charCodeAt(0))>>>0;
    palette([]);
    jacket.hidden=!track?.cover;
    for(const pane of folds) pane.style.backgroundImage=track?.cover?'url('+JSON.stringify(track.cover)+')':'';
    root.classList.toggle('lm-flat',!gpu);
  }
  function texture(image) {
    artwork=image;
    textured=!!gpu?.cover(image);
    scene.dirty=true;
  }
  function draw(ms,pulse,visual,chorus,lite,calm,force,now,paused,solo) {
    const dt=now-last;
    if(!force && !scene.dirty && dt>=0 && dt<(lite?40:reduced?30:14)) return;
    if(dt>24 && dt<100 && !lite && !paused && ++slow>24) reduced=true;
    if(dt<21) slow=Math.max(0,slow-1);
    last=now;
    const light=lite||reduced;
    if(scene.dirty || previousLite!==light) {
      const w=canvas.clientWidth,h=canvas.clientHeight;
      if(!w||!h) return;
      const ratio=Math.min(devicePixelRatio,Math.sqrt((lite?420000:reduced?660000:2300000)/(w*h)));
      canvas.width=Math.round(w*ratio);
      canvas.height=Math.round(h*ratio);
      previousLite=light;
      scene.dirty=false;
    }
    const t=ms*(calm ? .0002 : .001);
    const score=sceneScore(solo);
    const dissolve=calm?0:score.metal;
    const reveal=clamp01((visual-.38)/.62);
    const sleeve=score.sleeve*reveal*reveal*(3-2*reveal);
    gpu?.draw(t,calm?0:pulse,visual,chorus,light,calm?solo*.25:solo,dissolve,sleeve,score.chapter);
    scene.frames++;
    if(!gpu) root.style.setProperty('--lm-turn',Math.sin(t*.42)*18+'deg');
    jacket.style.visibility=sleeve<.002 || textured?'hidden':'visible';
    if(sleeve<.002 || jacket.hidden || textured) return;
    const s=Math.sin(t*.42+seed%9);
    jacket.style.opacity=clamp01(sleeve*1.6);
    jacket.style.transform='translate(-50%,-50%) translate3d('+(21*(1-visual)+s*4)+'%,'+(-3*Math.cos(.53*t))+'%,0) rotateZ('+(-9+s*6)+'deg) rotateY('+(s*23+42*(1-visual))+'deg) rotateX('+(-9+8*Math.cos(.47*t))+'deg) scale('+( sleeve + (calm?0:pulse*.013))+')';
    const angle=(1-sleeve)*81+sleeve*(8+7*(1+Math.sin(.49*t)));
    const dx=Math.cos(angle*Math.PI/180);
    const dz=Math.sin(angle*Math.PI/180);
    jacket.style.setProperty('--lm-metal',dissolve);
    folds.forEach((f,i)=>{
      const sign=i%2?1:-1;
      const arc=Math.sin(1.1*solo+i*.85)*dissolve;
      f.style.transform='translate3d('+((i-2.5)*(dx*99.6+27*dissolve))+'%,'+(arc*18)+'%,0) rotateY('+(sign*angle+arc*46)+'deg) rotateZ('+(arc*13)+'deg)';
      f.style.filter='brightness('+(1-.42*dz*(1+sign*Math.cos(t*.56)))+')';
    });
  }
  function lost(e) {
    e.preventDefault();
    gpu=null;
    textured=false;
    root.classList.add('lm-flat');
    scene.dirty=true;
  }
  function restore() {
    gpu=makeSurfaces(canvas);
    texture(artwork);
    gpu?.palette(colors,seed%3*4+seed%11*.2);
    root.classList.toggle('lm-flat',!gpu);
    scene.dirty=true;
  }
  canvas.addEventListener('webglcontextlost',lost);
  canvas.addEventListener('webglcontextrestored',restore);
  function dispose() {
    resize.disconnect();
    canvas.removeEventListener('webglcontextlost',lost);
    canvas.removeEventListener('webglcontextrestored',restore);
    gpu?.dispose();
  }
  return scene;
}


function createType(stage) {
  const block=stage.querySelector('.lm-line');
  const graphemes = new Intl.Segmenter(undefined, {granularity:'grapheme'});
  let words=[], letters=[], variant, current, lastWord, lineIndex;
  let previousTime, previousCalm;
  const size=new ResizeObserver(fit);
  size.observe(stage);
  function fit() {
    if(!current || !stage.clientWidth) return;
    const wrap=current.text.length>65 || !words.length ||
      current.text.length*4.8>stage.clientWidth || words.some(w=>w.textContent.length*9>stage.clientWidth);
    block.classList.toggle('lm-wrap',wrap);
    let px=Math.min(stage.clientHeight*(current.chorus ? .56 : .44),stage.clientWidth*(current.chorus ? .31 : .24));
    block.style.fontSize=px+'px';
    for(let i=0;i<18 && px>14;i++) {
      const width=wrap?block.scrollWidth:Math.max(...Array.from(block.children,row=>row.offsetWidth));
      const ratio=Math.min(stage.clientWidth/width,stage.clientHeight/block.scrollHeight);
      if(ratio>=.995) break;
      px=Math.max(14,Math.floor(px*Math.min(.94,ratio)));
      block.style.fontSize=px+'px';
    }
  }
  function compose(line,index) {
    current=line;
    block.replaceChildren();
    words=[]; letters=[]; previousTime=lastWord=undefined;
    lineIndex=index;
    if(!line) {block.removeAttribute('aria-label');return;}
    variant=line.chorus?3:index%3;
    stage.dataset.layout=variant;
    block.setAttribute('aria-label',line.text);
    stage.classList.toggle('lm-answer',!!line.chorus && index%2===1);
    const plain=line.text.split(/\s+/);
    const chunks=line.words?.map(w=>w.text) || plain;

    const compact=chunks.length>90 || line.text.length>400;
    if(compact) {
      block.textContent=line.text;
      fit();
      return;
    }
    let split=chunks.length;
    if(chunks.length>1){
      let min=Infinity, len=0;
      for(let j=1;j<chunks.length;j++){
        len+=chunks[j-1].trim().length+1;
        const tail=chunks[j-1].trim();
        const dangling=/^(se|de|du|un|une|le|la|les|à|the|of|a|an|in|to)$/i.test(tail);
        const cost=Math.abs(len-line.text.length*(variant===1 ? .44 : .56))
          - (/[,;!?]$/.test(tail) ? 3 : 0) + (dangling ? 5 : 0);
        if(cost<min){min=cost; split=j;}
      }
    }
    for(const [row,list] of [chunks.slice(0,split),chunks.slice(split)].entries()) {
      if(!list.length) continue;
      const group=document.createElement('div');
      group.className='lm-row';
      block.append(group);
      for(const [i,raw] of list.entries()){
        const w=document.createElement('span');
        w.className='lm-word';
        const text=raw.trim();
      
        const joined=/[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Devanagari}\u200d]/u.test(text);
        const pieces=joined ? [text] : Array.from(graphemes.segment(text), g=>g.segment);
        const signature=index*2.399963+words.length*1.713;
        for (const [j,glyph] of pieces.entries()) {
          const letter=document.createElement('span');
          letter.textContent=glyph;
          w.append(letter);
          letters.push({letter, row, phase:signature+j*.34, word:words.length});
        }
        if(i && (!line.words || /\s$/.test(list[i-1]) || /^\s/.test(raw))) group.append(' ');
        group.append(w);
        words.push(w);
      }
    }
    fit();
  }
  function draw(at,beat,calm,paused) {
    if(!current || (at===previousTime && previousCalm===calm)) return;
    previousTime=at;
    previousCalm=calm;
    const age=at-current.time;
    const length=current.end-current.time;
    const pace=Math.min(1,length/1200);
    const duration=Math.max(1,pace*(current.chorus ? 670 : 560));
    const entering=age/duration;
    const leaving=clamp01(1-(length-age)/Math.max(1,pace*390));
    
    const fade=clamp01(Math.min(entering*2.7,(1-leaving)*1.6));
    block.style.opacity=paused ? 1 : calm ? fade : .58+.42*fade;
    const sung=current.words && (paused || (entering>.27 && leaving<.68))?indexAt(current.words,at):-1;
    if(sung!==lastWord) {
      words[lastWord]?.classList.remove('lm-sung');
      words[sung]?.classList.add('lm-sung');
      lastWord=sung;
    }
    const t=age*.001;
    const power=calm ? .22 : current.chorus ? 1.26 : 1;
    const sweep=((t*.49+lineIndex*.31)%1)*1.5-.25;
    const roll=Math.sin(t*1.72+lineIndex)*power;
    block.style.transform='perspective(1200px) translate3d(0,'+(roll*1.4)+'%,0) rotateY('+(roll*3.8)+'deg) rotateZ('+(roll*.72)+'deg)';
    if(current.chorus) stage.style.setProperty('--lm-hit',calm?0:beat);
    const count=Math.max(1,letters.length-1);
   
    for(let i=0;i<letters.length;i++){
      const {letter,phase,row,word}=letters[i];
      const u=i/count;
      const seam=leaving>0?lineIndex+1:lineIndex;
      const direction=seam%2?-1:1;
      const stagger=current.chorus ? .32 : .25;
      const lag=(direction>0?u:1-u)*stagger;
      const progress=clamp01((entering-lag)/(1-stagger));
      const spring=progress===1?0:Math.cos(progress*(8.1+Math.sin(phase)))*Math.exp(-5.4*progress);
      const fall=clamp01((leaving-lag)/(1-stagger));
      const liquid=calm||paused?0:fall*fall;
      const fold=calm || paused?0:spring+fall*fall;
      const arch= Math.sin(u*4.3+seam*1.71);
      const wave= Math.sin(t*(3.1+.36*Math.sin(phase))-i*.49+Math.sin(phase)*.7);
      const bend= Math.cos(t*2.55-i*.42+phase*.18);
      const active=word===sung?1:0;
      const y=power*(wave*3.9+Math.sin(phase+t*2)*1.1-beat*2.8-active*2.8)
        +fold*((row?-.48:.48)*100+arch*22);
      const x=fold*direction*(15+14*Math.sin(phase))+liquid*57*Math.sin(phase*1.6);
      const twist=fold*(direction*68+arch*21)+power*bend*6;
      const turn=fold*arch*24+liquid*39*Math.cos(phase)+power*wave*2.5;
      const stretch=1+power*(bend*.042+beat*.033+active*.032)-.68*fold+liquid*.2*wave;
      letter.style.transform='translate3d('+x.toFixed(2)+'%,'+y.toFixed(2)+'%,0) rotateZ('+turn.toFixed(2)+'deg) rotateX('+twist.toFixed(2)+'deg) rotateY('+(power*wave*9).toFixed(2)+'deg) scaleY('+stretch.toFixed(3)+')';
      letter.style.opacity=fold>0?1-.74*fold-.24*liquid:1;
      const sheen=clamp01(1-Math.abs(sweep-u)*7);
      const shine=Math.round((sheen*sheen-.64*clamp01(1-Math.abs(sweep-u-.11)*10))*(calm?8:40));
      if(letters[i].shine!==shine) {
        letters[i].shine=shine;
        const tint=shine>0?'#ffffff':'#7190ae';
        letter.style.color=shine?'color-mix(in srgb, currentColor, '+tint+' '+Math.abs(shine)+'%)':'';
      }
    }
  }
  return {compose,draw,dispose:()=>size.disconnect()};
}

function LumenLyrics() {
  const { useRef, useEffect, createElement } = Spicetify.React;
  const root = useRef(null);
  useEffect(() => mountLumen(root.current, Spicetify), []);
  return createElement('section', { className: 'lumen', ref: root, lang: 'fr', 'aria-label': 'Lumen Lyrics' });
}

function render() {
  return Spicetify.React.createElement(LumenLyrics);
}


function backdropClock() {
  let time, last, speed=1;
  return (position, now, paused, seek) => {
    if (time===undefined || seek) {
      time=position;
      speed=paused ? .09 : 1;
    } else {
      const step=Math.min(100,Math.max(0,now-last));
      const target=paused ? .09 : 1;
      speed+=(target-speed)*(1-Math.exp(-step/320));
      time+=step*speed;
    }
    last=now;
    return time;
  };
}

function mountLumen(root, host) {
  const player = host.Player;
  root.innerHTML = `
    <canvas aria-hidden="true"></canvas>
    <div class="lm-space" aria-hidden="true"><div class="lm-jacket"></div></div>
    <div class="lm-head">
      <img alt="" hidden>
      <div class="lm-meta"><strong></strong><div></div></div>
      <button class="lm-manual" aria-label="Visuel seul" aria-pressed="false" title="Forcer le visuel puis revenir en automatique (V)">
        <svg viewBox="0 0 24 24"><path d="M2 12Q12 -3 22 12Q12 27 2 12Z"/><circle cx="12" cy="12" r="3"/></svg>
        <span>Visuel seul</span>
      </button>
      <button class="lm-settings" aria-expanded="false" aria-label="Réglages" title="Réglages (R)">
        <svg viewBox="0 0 24 24"><path d="M3 7h4m4 0h10M3 17h10m4 0h4"/><circle cx="9" cy="7" r="2"/><circle cx="15" cy="17" r="2"/></svg>
      </button>
      <button class="lm-full" aria-label="Plein écran" title="Plein écran (F)">
        <svg viewBox="0 0 24 24"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg>
      </button>
    </div>
    <div class="lm-stage">
      <div class="lm-line" aria-live="polite" dir="auto"></div>
    </div>
    <div class="lm-player" role="group" aria-label="Lecture">
      <button class="lm-prev" aria-label="Titre précédent" title="Titre précédent (←)">
        <svg viewBox="0 0 24 24"><path d="M5 5h2.5v14H5zM19 5v14L8 12Z"/></svg>
      </button>
      <button class="lm-play" aria-label="Lecture">
        <svg viewBox="0 0 24 24"><path d="M7 4v16l13-8Z"/></svg>
      </button>
      <button class="lm-next" aria-label="Titre suivant" title="Titre suivant (→)">
        <svg viewBox="0 0 24 24"><path d="M16.5 5H19v14h-2.5zM5 5v14l11-7Z"/></svg>
      </button>
    </div>
    <div class="lm-panel" hidden>
      <strong>Paroles</strong>
      <div class="lm-status" role="status"></div>
      <button class="lm-import">Importer un .lrc</button>
      <input type="file" accept=".lrc" hidden>
      <button class="lm-retry">Rechercher sur LRCLIB</button>
      <label>Décalage <output></output><input type="range" min="-5000" max="5000" step="50" value="0"></label>
      <div class="lm-hint">− retarde le texte · + l’avance</div>
      <button class="lm-reset">Remettre à zéro</button>
      <strong>Animation</strong>
      <label><input type="checkbox" class="lm-lite"> Mode léger</label>
      <label><input type="checkbox" class="lm-calm"> Flashs réduits</label>
      <div class="lm-beat"></div>
      <div class="lm-meter" hidden></div>
      <button class="lm-tap">Taper le tempo (T)</button>
    </div>`;
  const el = selector => root.querySelector(selector);
  const manual = el('.lm-manual'), status = el('.lm-status'), range = el('[type=range]');
  const file = el('[type=file]'), panel = el('.lm-panel'), settings = el('.lm-settings');
  const lite = el('.lm-lite'), calm = el('.lm-calm');
  lite.checked = readSaved('lite', false);
  calm.checked = readSaved('calm', matchMedia('(prefers-reduced-motion: reduce)').matches);
  const scene = createScene(root);
  const clock=backdropClock();
  const play=el('.lm-play');
  const meter = el('.lm-meter');
  let sampleStart=0, baseline=0, sampleMode='';
  const stage = el('.lm-stage');
  const type = createType(stage);
  let current, request, entry, lines = [], beats = [], active, frame, paused;
  let bpm = 100, taps = [], origin = 0, closed = false;
  let manualStart=0, extraSolo=0, forced=false, visual=1, chorus=0, lastTick=0, lastStill=0, prevAt;
  function setOffset(value) {
    range.value = value;
    el('output').textContent = (+range.value > 0 ? '+' : '') + range.value + ' ms';
  }
  function persist() {
    if (!remember(current, entry)) status.textContent = 'Stockage saturé · session uniquement';
  }
  function applyLyrics(raw, source) {
    const next = parseLrc(raw);
    if (!next.length) return false;
    entry = { raw, source, offset: +range.value };
    lines = arrange(next,current.duration);
    active = undefined;
    status.textContent = source;
    persist();
    update();
    return true;
  }
  async function search() {
    request?.abort();
    const controller = request = new AbortController();
    status.textContent = 'Recherche sur LRCLIB…';
    try {
      const raw = await fetchLyrics(current, controller.signal);
      if (controller.signal.aborted) return;
      if (!applyLyrics(raw, 'LRCLIB')) {
        status.textContent = lines.length ? 'Aucun résultat · paroles conservées' : 'Visuel seul · paroles indisponibles';
      }
    } catch {
      if (!controller.signal.aborted) {
        status.textContent = lines.length ? 'LRCLIB indisponible · paroles conservées' : 'Visuel seul · LRCLIB indisponible';
      }
    }
  }
  function tempoLabel() {
    el('.lm-beat').textContent = !current ? '' : beats.length ? 'Rythme analysé' : 'Rythme simulé · ' + bpm + ' BPM';
    el('.lm-tap').disabled = !!beats.length || !current;
  }
  function select(track) {
    request?.abort();
    current = track;
    manualStart=extraSolo=0;
    lines = []; beats = []; taps = []; bpm = 100; origin = 0;
    active = prevAt = undefined;
    tempoLabel();
    const online = track?.uri.startsWith('spotify:track:');
    el('.lm-retry').disabled = !online || !track.title || !track.artist || !track.duration;
    el('.lm-import').disabled = range.disabled = el('.lm-reset').disabled = !track;
    el('.lm-meta strong').textContent = track?.title || 'Lumen Lyrics';
    el('.lm-meta div').textContent = track?.artist || '';
    const image = el('img');
    image.hidden = true;
    let extracted=false;
    image.onload = () => {
      if(closed || current!==track) return;
      image.hidden = false;
      scene.texture(image);
      if (!online || extracted || closed || current!==track) return;
      try { scene.palette(sampleArtwork(image)); }
      catch { /* Certaines pochettes ne permettent pas la lecture des pixels. */ }
    };
    image.onerror = () => { image.hidden = true; el('.lm-jacket').hidden=true; };
    scene.cover(track);
    if (track?.cover) image.src = track.cover;
    else image.removeAttribute('src');
    if(track?.uri.startsWith('demo:')) scene.palette(host.swatches(track.uri));
    entry = readSaved('tracks', {})[track?.uri] || {};
    setOffset(entry.offset || 0);
    if (!track) { status.textContent = 'Lance un titre dans Spotify'; return; }
    audioBeats(host, track.uri).then(result => {
      if (!closed && current === track) { beats = result; tempoLabel(); }
    });
    if (online && host.colorExtractor) {
      Promise.resolve().then(() => host.colorExtractor(track.uri)).then(colors => {
        if (closed || current !== track || !colors) return;
        const tones=[colors.VIBRANT,colors.DARK_VIBRANT,colors.LIGHT_VIBRANT,colors.PROMINENT]
          .filter(c=>/^#[0-9a-f]{6}$/i.test(c));
        if (new Set(tones).size>=3) {
          extracted=true;
          scene.palette(tones);
        }
      }).catch(() => {});
    }
    lines = parseLrc(entry.raw);
    if (lines.length) status.textContent = entry.source + ' · cache';
    else if (track.uri.startsWith('demo:')) {
      lines = parseLrc(host.sample?.(track.uri));
      status.textContent = lines.length ? 'Démo locale' : 'Visuel seul · démo locale';
    } else if (!el('.lm-retry').disabled) search();
    else status.textContent = 'Visuel seul · import local disponible';
    arrange(lines,track.duration);
  }

  function update() {
    if (closed || document.hidden) return;
    const item = player.data?.item;
    const meta = item?.metadata;
    if (current === undefined || (meta ? item.uri : undefined) !== current?.uri ||
        (current && ((!current.title && meta?.title) || (!current.artist && meta?.artist_name) ||
          (!current.duration && meta?.duration) || (!current.album && meta?.album_title) ||
          (!current.cover && meta?.image_url)))) {
      select(trackInfo(player));
    }
    const ms = current ? player.getProgress() : 0;
    const stopped = !current || !player.isPlaying();
    if(paused!==stopped) {
      paused=stopped;
      const label=paused?'Lecture':'Pause';
      play.setAttribute('aria-label',label);
      play.title=label+' (Espace)';
      play.querySelector('path').setAttribute('d',paused?'M7 4v16l13-8Z':'M5 4h5v16H5zM14 4h5v16h-5z');
    }
    const at = ms + Number(range.value);
    const line=phraseAt(lines,at);
    const now=performance.now();
    const jumped=prevAt===undefined || Math.abs(at-prevAt)>Math.max(500,now-lastTick+250);
    const delta=jumped?1:clamp01((now-lastTick)/1100);
    const approach=(x,target)=>x+Math.sign(target-x)*Math.min(Math.abs(target-x),delta);
    const next=lines[indexAt(lines,at)+1];
    const target=forced ? 1 : line ? 0 : next?.text ? clamp01((next.time-at)/1100) : 1;
    const solo=forced ? Math.max(0,ms-manualStart) : soloTime(lines,at)+extraSolo;
    const moving=visual!==target || chorus!==Number(!!line?.chorus);
    visual=approach(visual,target);
    chorus=approach(chorus,Number(!!line?.chorus));
    const blend=visual*visual*(3-2*visual);
    lastTick=now;
    prevAt=at;
    const changed=active!==line;
    if (changed) {
      active=line;
      type.compose(line,indexAt(lines,at));
    }
    const sceneTime=clock(ms,now,paused,jumped);
    if (changed || moving || jumped || !paused || scene.dirty || now-lastStill>=32) {
      lastStill=now;
      const period = 60000 / bpm;
      const beatIndex=beats.length?indexAt(beats,ms):Math.floor((ms-origin)/period);
      const beat=beats[beatIndex];
      const elapsed = beats.length ? (beat ? ms - beat.time : Infinity) :
        ((ms - origin) % period + period) % period;
      const age=line?at-line.time:Infinity;
      const pulse=Math.exp(-elapsed/260)*(1-Math.exp(-elapsed/42));
      if (moving || changed || jumped) {
        stage.style.opacity=clamp01(1-blend*1.8);
        stage.style.transform='scale('+(1-.09*blend)+')';
        stage.setAttribute('aria-hidden',String(forced || !line));
      }
      if (line && blend<.56) type.draw(at,pulse,calm.checked,paused);
      const accent=pulse*(beatIndex%4===0 ? 1 : .24)+.34*Math.exp(-age/480);
      scene.draw(sceneTime,Math.min(1,accent),blend,chorus,lite.checked,calm.checked,changed||jumped,now,paused,solo/1000);
    }
    if (!meter.hidden) {
      const mode = forced || !line ? 'Visuel' : 'Paroles';
      if (jumped || paused || sampleMode!==mode || !sampleStart) {
        sampleStart=now;
        baseline=scene.frames;
        sampleMode=mode;
      }
      const span=now-sampleStart;
      if (!span || span>=2000) {
        const fps=paused?'pause':span?Math.round((scene.frames-baseline)*1000/span)+' i/s':'mesure…';
        const cue=line && !forced ? ' · ligne '+line.time+'–'+line.end+' ms':'';
        meter.textContent=mode+' · '+(root.classList.contains('lm-flat')?'CSS':'WebGL')+' · '+fps+' · '+Math.round(ms)+' ms'+cue;
        sampleStart=now;
        baseline=scene.frames;
      }
    }
  }
  function loop() {
    update();
    if (closed || document.hidden) return;
    frame = requestAnimationFrame(loop);
  }
  function visible() {
    cancelAnimationFrame(frame);
    if (!document.hidden) loop();
  }
  function tap() {
    const now = performance.now();
    if (now - taps.at(-1) > 2000) taps = [];
    taps.push(now);
    if (taps.length > 6) taps.shift();
    origin = player.getProgress();
    if (taps.length > 1) bpm = Math.min(220, Math.max(30, Math.round(60000 * (taps.length - 1) / (now - taps[0]))));
    tempoLabel();
  }
  function toggle() {
    panel.hidden = !panel.hidden;
    settings.setAttribute('aria-expanded', String(!panel.hidden));
  }
  function fullscreen() {
    if (document.fullscreenElement === root) document.exitFullscreen();
    else if (root.classList.contains('lm-wide')) root.classList.remove('lm-wide');
    else if (root.requestFullscreen) root.requestFullscreen().catch(() => root.classList.add('lm-wide'));
    else root.classList.add('lm-wide');
  }
  let idle;
  function showControls() {
    root.classList.remove('lm-idle');
    clearTimeout(idle);
    idle=setTimeout(()=>{
      if(!panel.hidden) toggle();
      if(root.contains(document.activeElement)) document.activeElement.blur();
      root.classList.add('lm-idle');
    },3000);
  }
  const shortcuts={ArrowLeft:'back',ArrowRight:'next',' ':'togglePlay'};
  function transport(event) {
    if (event.defaultPrevented || event.isComposing || event.shiftKey || event.ctrlKey ||
        event.metaKey || event.altKey || !Object.hasOwn(shortcuts,event.key) ||
        !root.getClientRects().length || event.target.closest('input,textarea,select,[contenteditable=true],[role=slider],[role=textbox]')) return;
    if(event.key===' ' && event.target.closest('button,a') && !event.target.closest('.lm-player')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if(event.type==='keydown' && !event.repeat) {
      player[shortcuts[event.key]]();
      showControls();
    }
  }
  el('.lm-prev').onclick=()=>player.back();
  play.onclick=()=>player.togglePlay();
  el('.lm-next').onclick=()=>player.next();
  function key(event) {
    if (event.ctrlKey || event.metaKey || event.altKey || event.repeat ||
        event.target.closest('input:not([type=range],[type=checkbox]), textarea, [contenteditable=true]')) return;
    const k = event.key.toLowerCase();
    if (k === 'escape') {
      if (!panel.hidden) toggle();
      root.classList.remove('lm-wide');
    } else if (k === 'f') fullscreen();
    else if (k === 'r') toggle();
    else if (k === 'v') manual.click();
    else if (k === 'd') {
      meter.hidden=!meter.hidden;
      if(!meter.hidden && panel.hidden) toggle();
      sampleStart=0;
      update();
    }
    else if (k === 't' && !el('.lm-tap').disabled) tap();
    else return;
    showControls();
    event.preventDefault();
  }
  settings.onclick = toggle;
  manual.onclick=()=>{
    forced=!forced;
    const ms=player.getProgress();
    const sung=ms-soloTime(lines,ms+Number(range.value));
    if(forced) manualStart=sung-extraSolo;
    else extraSolo=Math.max(0,sung-manualStart);
    manual.setAttribute('aria-pressed',String(forced));
    manual.querySelector('span').textContent=forced?'Retour auto':'Visuel seul';
    update();
  };
  el('.lm-full').onclick = () => {fullscreen(); showControls();};
  root.addEventListener('pointermove',showControls);
  root.addEventListener('pointerdown',showControls);
  root.addEventListener('focusin',showControls);
  root.addEventListener('wheel',showControls,{passive:true});
  root.addEventListener('keydown',showControls);
  window.addEventListener('keydown',transport,true);
  window.addEventListener('keyup',transport,true);
  showControls();
  document.addEventListener('fullscreenchange',showControls);
  el('.lm-tap').onclick = tap;
  el('.lm-retry').onclick = search;
  range.oninput = () => { setOffset(range.value); entry.offset = +range.value; update(); };
  range.onchange = persist;
  el('.lm-reset').onclick = () => { range.value = 0; range.oninput(); persist(); };
  lite.onchange = calm.onchange = () => {
    root.classList.toggle('lm-calm', calm.checked);
    save('calm', calm.checked);
    save('lite', lite.checked);
    scene.dirty = true;
    update();
  };
  root.classList.toggle('lm-calm', calm.checked);
  let importTrack;
  el('.lm-import').onclick = () => { importTrack = current; file.click(); };
  file.onchange = async () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected || current !== importTrack) return;
    const target = current;
    try {
      if (!/\.lrc$/i.test(selected.name) || selected.size > 512000) throw new Error();
      const raw = await selected.text();
      if (closed || target !== current) return;
      if (!applyLyrics(raw, 'Fichier local')) throw new Error();
      request?.abort();
    } catch {
      if (!closed && target === current) status.textContent = 'Fichier .lrc invalide · 500 Ko max.';
    }
  };
  document.addEventListener('keydown', key);
  document.addEventListener('visibilitychange', visible);
  player.addEventListener('songchange', visible);
  player.addEventListener('onplaypause', visible);
  loop();
  return () => {
    closed = true;
    request?.abort();
    cancelAnimationFrame(frame);
    player.removeEventListener('songchange', visible);
    player.removeEventListener('onplaypause', visible);
    document.removeEventListener('keydown', key);
    document.removeEventListener('visibilitychange', visible);
    clearTimeout(idle);
    root.removeEventListener('pointermove',showControls);
    root.removeEventListener('pointerdown',showControls);
    root.removeEventListener('focusin',showControls);
    root.removeEventListener('wheel',showControls);
    root.removeEventListener('keydown',showControls);
    window.removeEventListener('keydown',transport,true);
    window.removeEventListener('keyup',transport,true);
    document.removeEventListener('fullscreenchange',showControls);
    type.dispose();
    scene.dispose();
    root.replaceChildren();
  };
}
