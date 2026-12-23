// Worn surfaces for the arenas: concrete, tile, peeling paint, rusted steel, old timber.
// The graphics card draws each one once, when an arena first needs it, so nothing is downloaded and nothing is slow to build.
// Every surface repeats without a seam. Its colour map keeps roughness in the alpha channel.
import * as T from 'three';

export type SurfaceId = 'slab' | 'tiles' | 'paintwall' | 'tilewall' | 'concrete' | 'steel' | 'steelRed' | 'steelBare' | 'planks' | 'sandbag' | 'door' | 'window';
/** draw: function in the shader. size: pixels. units: world size of one repeat. relief: how deep it looks, in world units. */
const DEF: Record<SurfaceId, { draw: string; size: number; units: number; relief: number; paint?: number }> = {
  slab: { draw: 'slab', size: 1024, units: 256, relief: 2.4 }, tiles: { draw: 'tiles', size: 1024, units: 256, relief: 1.5 },
  paintwall: { draw: 'paintwall', size: 1024, units: 256, relief: 2 }, tilewall: { draw: 'tilewall', size: 1024, units: 256, relief: 1.6 },
  concrete: { draw: 'concrete', size: 512, units: 128, relief: 2 }, steel: { draw: 'steel', size: 512, units: 128, relief: 5, paint: 0x40585a },
  steelRed: { draw: 'steel', size: 512, units: 128, relief: 5, paint: 0x75362a }, steelBare: { draw: 'steel', size: 512, units: 128, relief: 5, paint: 0x7d8b95 },
  planks: { draw: 'planks', size: 512, units: 50, relief: 1.6 }, sandbag: { draw: 'sandbag', size: 512, units: 56, relief: 4 },
  door: { draw: 'door', size: 512, units: 70, relief: 2 }, window: { draw: 'window', size: 256, units: 60, relief: 2 },
};

const NOISE = /* glsl */ `
precision highp float; precision highp int;
varying vec2 vUv;
uint hs(uint x){ x^=x>>16; x*=0x7feb352dU; x^=x>>15; x*=0x846ca68bU; x^=x>>16; return x; }
float h1(ivec2 p,int s){ return float(hs(uint(p.x)+hs(uint(p.y)+hs(uint(s)+7U)))>>8)/16777215.; }
int md(int a,int b){ return ((a%b)+b)%b; }
float vn(vec2 p,ivec2 per,int s){ vec2 f=fract(p); ivec2 i=ivec2(floor(p)); f=f*f*(3.-2.*f); int x0=md(i.x,per.x),x1=md(i.x+1,per.x),y0=md(i.y,per.y),y1=md(i.y+1,per.y);
  return mix(mix(h1(ivec2(x0,y0),s),h1(ivec2(x1,y0),s),f.x),mix(h1(ivec2(x0,y1),s),h1(ivec2(x1,y1),s),f.x),f.y); }
float fb(vec2 u,ivec2 per,int oct,int s){ float a=.5,t=0.,w=0.; for(int i=0;i<oct;i++){ t+=a*vn(u*vec2(per),per,s+i); w+=a; a*=.5; per*=2; } return t/w; }
float line(float d,float w){ return 1.-smoothstep(w*.5,w,abs(d)); }
float crackAt(vec2 u,int per,int s){ vec2 q=u+(vec2(fb(u,ivec2(per*2),3,s+20),fb(u,ivec2(per*2),3,s+30))-.5)*.12; return fb(q,ivec2(per),5,s)-.5; }
/** Hairline cracks of even width w, only in some areas. */
float crack(vec2 u,int per,float w,int s){ float m=smoothstep(.52,.6,fb(u,ivec2(per),3,s+40)); if(m<=0.) return 0.; float c=crackAt(u,per,s),e=.0015; vec2 g=vec2(crackAt(u+vec2(e,0.),per,s)-c,crackAt(u+vec2(0.,e),per,s)-c)/e; return line(c/max(length(g),1.),w*(.5+m))*m; }
vec3 rgb(float r,float g,float b){ return pow(vec3(r,g,b)/255.,vec3(2.2)); }
struct S { vec3 c; float r; float h; };
/** Grid of rounded tiles. x: 1 inside a tile, 0 in the joint. y: a random number for that tile. */
vec2 grid(vec2 u,ivec2 n,float gap,int s,float shift){ vec2 p=u*vec2(n); float row=floor(p.y); p.x+=mod(row,2.)*shift; ivec2 i=ivec2(md(int(floor(p.x)),n.x),md(int(row),n.y)); vec2 f=abs(fract(p)-.5); float d=max(f.x+gap*.0,f.y); return vec2(1.-smoothstep(.5-gap,.5-gap*.4,d),h1(i,s)); }
`;
const SURF = /* glsl */ `
uniform vec3 tint;
vec3 rust(vec2 u,float n){ return mix(rgb(58.,38.,30.),rgb(118.,76.,50.),fb(u,ivec2(24),4,900)*.8+n*.3); }

S slab(vec2 u){ S o; float a=fb(u,ivec2(4),6,1),b=fb(u,ivec2(18),5,9),g=vn(u*512.,ivec2(512),3),g2=vn(u*200.,ivec2(200),4);
  o.c=mix(rgb(66.,67.,66.),rgb(118.,118.,114.),clamp(a*.9+b*.5-.2,0.,1.)); o.c*=.86+.2*g+.1*g2; o.r=.82+.12*b; o.h=.6+.12*(b-.5)+.05*(g-.5);
  float pit=smoothstep(.86,.95,vn(u*130.,ivec2(130),5))*smoothstep(.45,.6,a); o.h-=pit*.2; o.c*=1.-.35*pit;
  vec2 w=u+(vec2(fb(u,ivec2(30),2,60),fb(u,ivec2(30),2,61))-.5)*.004, q=abs(fract(w*2.+.5)-.5)*.5; float j=1.-smoothstep(.0022,.0055,min(q.x,q.y)+(b-.5)*.004); o.h-=j*.45; o.c*=1.-.72*j;
  o.c*=.93+.14*h1(ivec2(md(int(floor(u.x*2.)),2),md(int(floor(u.y*2.)),2)),71);
  float k=crack(u,4,.0024,11); o.h-=k*.4; o.c*=1.-.7*k;
  float oil=smoothstep(.56,.72,fb(u,ivec2(5),5,33)); o.c*=1.-.45*oil; o.r-=.25*oil;
  float rs=smoothstep(.62,.8,fb(u,ivec2(6),5,44)); o.c=mix(o.c,o.c*vec3(1.35,.95,.68),rs*.7);
  float worn=smoothstep(.55,.75,fb(u,ivec2(3,9),5,52)); o.c=mix(o.c,o.c*1.22,worn*.6); return o; }

S tiles(vec2 u){ S o; float a=fb(u,ivec2(5),6,101),b=fb(u,ivec2(26),4,107),g=vn(u*420.,ivec2(420),103); vec2 t=grid(u,ivec2(14),.045,110,0.); ivec2 id=ivec2(floor(u*14.)); float dk=float((id.x+id.y)&1);
  vec3 T1=mix(rgb(112.,111.,102.),rgb(88.,89.,84.),dk); T1*=.88+.24*t.y; T1*=.9+.2*b; float gone=step(t.y,.045)+step(.64,fb(vec2(id)/14.+.02,ivec2(5),2,120)); gone=clamp(gone,0.,1.);
  float chip=smoothstep(.7,.74,fb(u,ivec2(40),3,130)); float on=t.x*(1.-gone)*(1.-chip*.9); vec3 M=mix(rgb(62.,59.,54.),rgb(92.,87.,80.),b)*(.8+.35*g);
  o.c=mix(M,T1,on); o.r=mix(.95,.42+.3*a,on); o.h=mix(.3+.2*b,.75+.08*(t.y-.5),on); float k=crack(u,5,.002,140); o.c*=1.-.65*k; o.h-=.25*k;
  float gr=smoothstep(.4,.72,a); o.c*=1.-.5*gr; o.r=mix(o.r,.88,gr*.7); o.c*=.9+.16*g; return o; }

float drips(vec2 u,int s){ float n=fb(vec2(u.x,u.y),ivec2(46,2),4,s); return smoothstep(.5,.78,n); }
S brick(vec2 u){ S o; vec2 t=grid(u,ivec2(12,26),.07,210,.5); float g=vn(u*380.,ivec2(380),211),b=fb(u,ivec2(30),4,212); o.c=mix(rgb(86.,80.,72.)*(.7+.5*b),mix(rgb(88.,56.,46.),rgb(118.,80.,66.),t.y)*(.7+.5*b),t.x); o.c*=.85+.3*g; o.r=.93; o.h=mix(.1,.32+.12*t.y,t.x)+.08*(b-.5); return o; }
S paintwall(vec2 u){ S o; float y=u.y*256., a=fb(u,ivec2(4),6,201),b=fb(u,ivec2(20),5,205),g=vn(u*420.,ivec2(420),207),f=fb(u,ivec2(70),3,208);
  float edge=y-90.+(b-.5)*3.; vec3 low=rgb(64.,84.,76.),hi=rgb(140.,138.,126.); vec3 P=mix(low,hi,smoothstep(-.5,.5,edge)); P=mix(P,rgb(44.,52.,47.),line(edge-1.,3.2)*.85); P*=.84+.32*a; float gl=mix(.5,.86,smoothstep(-1.,1.,edge));
  float p=a*.62+b*.3+f*.12+.09*smoothstep(46.,0.,y)-.04*smoothstep(0.,1.,edge); float off=smoothstep(.572,.58,p), deep=smoothstep(.645,.66,p+(f-.5)*.05);
  vec3 pl=mix(rgb(112.,106.,94.),rgb(142.,134.,118.),b)*(.85+.3*g); S br=brick(u);
  o.c=mix(P,pl,off); o.r=mix(gl,.93,off); o.h=mix(.86+.05*(a-.5),.7+.1*(f-.5),off); o.c=mix(o.c,br.c,deep); o.h=mix(o.h,br.h,deep); o.r=mix(o.r,.95,deep);
  float lip=line(p-.57,.01)*(1.-deep); o.c*=1.+.1*lip; o.h+=.03*lip; float blis=smoothstep(.54,.572,p)*(1.-off); o.h+=.05*blis*f;
  float k=crack(u,4,.0018,230)*(1.-deep); o.c*=1.-.7*k; o.h-=.2*k; float d=drips(u,240)*smoothstep(20.,215.,y); o.c*=1.-.5*d; o.c=mix(o.c,o.c*vec3(1.25,.92,.66),drips(u.yx*0.+u,260)*.5);
  float damp=smoothstep(70.,0.,y+(a-.5)*70.); o.c*=1.-.42*damp; o.c*=.93+.12*g; return o; }

S tilewall(vec2 u){ S o; float y=u.y*256., a=fb(u,ivec2(4),6,301),b=fb(u,ivec2(22),5,305),g=vn(u*420.,ivec2(420),307),f=fb(u,ivec2(70),3,308); vec2 t=grid(u,ivec2(20,20),.05,310,0.); ivec2 id=ivec2(floor(u*20.)); float top=128., below=1.-step(top,y);
  float patchy=fb(vec2(id)/20.+.02,ivec2(5),3,320); float gone=clamp(step(t.y,.03)+step(.63,patchy),0.,1.); vec3 M=mix(rgb(78.,74.,66.),rgb(112.,106.,96.),b)*(.8+.35*g);
  vec3 W=mix(rgb(138.,144.,132.),rgb(168.,170.,154.),t.y); W=mix(W,rgb(58.,84.,82.),step(float(9),float(id.y))*step(float(id.y),9.)); float cr=crack(u,6,.0016,330); float on=t.x*(1.-gone);
  S lo; lo.c=mix(M,W*(.88+.18*a),on); lo.r=mix(.95,.3+.3*b,on); lo.h=mix(.35+.15*b,.78+.06*(t.y-.5),on); lo.c*=1.-.5*cr*on;
  float p=a*.62+b*.3+f*.12; float off=smoothstep(.535,.545,p); vec3 P=rgb(88.,106.,112.)*(.82+.36*a); S hi; hi.c=mix(P,M*1.05,off); hi.r=mix(.7,.94,off); hi.h=mix(.8,.62+.1*f,off); float lip=line(p-.533,.012); hi.c*=1.+.1*lip;
  o.c=mix(hi.c,lo.c,below); o.r=mix(hi.r,lo.r,below); o.h=mix(hi.h,lo.h,below); float d=drips(u,340)*smoothstep(0.,200.,y); o.c*=1.-.5*d; o.c=mix(o.c,o.c*vec3(1.3,.9,.6),smoothstep(.55,.8,fb(u,ivec2(30,2),4,350))*.65);
  float damp=smoothstep(60.,0.,y+(a-.5)*70.); o.c*=1.-.45*damp; o.r=mix(o.r,.9,damp*.4); o.c*=.93+.12*g; return o; }

S concrete(vec2 u){ S o; float a=fb(u,ivec2(3),6,401),b=fb(u,ivec2(14),5,405),g=vn(u*300.,ivec2(300),407); float bd=u.y*7., id=floor(bd), f=fract(bd); float hb=h1(ivec2(int(id),0),410), wd=fb(u,ivec2(3,90),3,412);
  o.c=mix(rgb(96.,98.,97.),rgb(146.,146.,141.),clamp(a*.75+b*.45-.1,0.,1.)); o.c*=.9+.2*hb; o.c*=.9+.16*wd+.1*g; o.r=.88+.08*b; o.h=.6+.12*(hb-.5)+.1*(wd-.5)+.05*(b-.5);
  float j=line(min(f,1.-f),.035); o.h-=.2*j; o.c*=1.-.3*j; float pit=smoothstep(.86,.95,vn(u*96.,ivec2(96),415))*smoothstep(.42,.62,a); o.h-=.25*pit; o.c*=1.-.35*pit;
  float ch=smoothstep(.655,.67,a*.6+b*.4+(1.-abs(fract(u.y*7.+.5)-.5)*2.)*.02); o.h-=.22*ch; o.c=mix(o.c,rgb(112.,106.,96.)*(.75+.5*g),ch*.7);
  vec2 q=vec2(abs(fract(u.x*2.)-.5),abs(u.y-.5)); vec2 hp=vec2(q.x*.5,abs(fract(u.y*2.)-.5)*.5); float r=length(hp); float hole=1.-smoothstep(.014,.018,r); o.h-=.5*hole; o.c*=1.-.8*hole;
  float below=smoothstep(.0,.03,.25-0.+0.*u.y)*step(fract(u.y*2.),.5); float st=line(hp.x,.02+.01*b)*below*smoothstep(0.,.5,fract(u.y*2.))*fb(u,ivec2(40,4),3,420); o.c=mix(o.c,rgb(118.,72.,44.),st*.9);
  float k=crack(u,2,.0022,430); o.h-=.3*k; o.c*=1.-.6*k; float d=smoothstep(.52,.78,fb(u,ivec2(26,2),4,440)); o.c*=1.-.42*d; return o; }

S steel(vec2 u){ S o; float a=fb(u,ivec2(4),6,501),b=fb(u,ivec2(20),5,505),g=vn(u*300.,ivec2(300),507),f=fb(u,ivec2(60),3,508); float x=fract(u.x*8.); float rib=smoothstep(.08,.24,x)*(1.-smoothstep(.6,.76,x));
  float st=fb(u,ivec2(34,2),4,520); float p=a*.5+b*.34+f*.16+.12*(smoothstep(.12,0.,u.y)+smoothstep(.9,1.,u.y)); float ch=smoothstep(.57,.59,p), run=smoothstep(.55,.75,st)*smoothstep(.4,.6,a);
  vec3 P=tint*(.8+.4*a)*(.92+.14*g); P=mix(P,P*1.25,smoothstep(.5,.6,b)*.3); vec3 R=rust(u,b); o.c=mix(P,R,ch); o.c=mix(o.c,R*.85,run*.6); float lip=line(p-.568,.01); o.c*=1.+.12*lip; o.r=mix(.5+.12*b,.92,max(ch,run*.8)); o.h=.22+.55*rib-.05*ch+.03*(f-.5);
  o.c*=.62+.38*mix(smoothstep(0.,.12,x)*(1.-smoothstep(.84,1.,x)),1.,rib); float seam=line(abs(u.y-.5),.006); o.c*=1.-.6*seam; o.h-=.15*seam; vec2 q=vec2(fract(u.x*8.)-.42,(abs(u.y-.5)-.03)*8.); float bolt=1.-smoothstep(.055,.08,length(q)*1.5); o.h+=.1*bolt; o.c*=1.-.25*bolt; return o; }

S planks(vec2 u){ S o; float bd=u.y*6., id=floor(bd), f=fract(bd); float hb=h1(ivec2(int(id),1),610); vec2 w=vec2(u.x+hb,u.y); float gr=fb(w+vec2(0.,(fb(w,ivec2(3,9),3,615)-.5)*.05),ivec2(3,80),4,612),b=fb(u,ivec2(7),5,618),g=vn(u*300.,ivec2(300),619);
  bool fx=u.x<.115||u.x>.885, fy=u.y<.115||u.y>.885; bool fr=fx||fy; if(fx) gr=fb(u.yx,ivec2(3,80),4,630);
  vec3 A=mix(rgb(92.,62.,36.),rgb(158.,116.,72.),clamp(gr*1.15-.05,0.,1.)); o.c=A*(.82+.32*hb)*(.8+.35*b); if(fr) o.c=A*.92*(.8+.35*b); o.c=mix(o.c,vec3(dot(o.c,vec3(.33)))*1.05,.22*smoothstep(.4,.7,b)); o.r=.86; o.h=(fr?.8:.45+.1*hb)+.12*(gr-.5);
  float j=fr?0.:line(min(f,1.-f),.06); o.h-=.35*j; o.c*=1.-.8*j; vec2 e=min(abs(u-.115),abs(u-.885)); bool mid=u.y>.115&&u.y<.885; float s=0.; if(mid) s=1.-smoothstep(.0,.03,fx?1.:min(abs(u.x-.115),abs(u.x-.885))); if(u.x>.115&&u.x<.885&&!fy) s=max(s,1.-smoothstep(0.,.03,e.y)); o.c*=1.-.6*s;
  if(fy){ float m=min(abs(u.x-.115),abs(u.x-.885)); o.c*=1.-.6*line(m,.005); } vec2 q=vec2(min(abs(u.x-.055),abs(u.x-.945)),abs(fract(u.y*4.+.5)-.5)/4.); if(u.y<.03||u.y>.97) q.y=1.; float nail=1.-smoothstep(.008,.012,length(q)); o.c=mix(o.c,rgb(48.,40.,36.),nail); o.h-=.2*nail;
  float stn=smoothstep(.55,.75,fb(u,ivec2(4),5,640)); o.c*=1.-.45*stn; o.c*=.9+.18*g; vec2 ed=min(u,1.-u); o.c*=.7+.3*smoothstep(0.,.02,min(ed.x,ed.y)); return o; }

S sandbag(vec2 u){ S o; float ry=u.y*5., row=floor(ry), f=fract(ry); vec2 p=vec2(u.x*2.+mod(row,2.)*.5,f); int ix=md(int(floor(p.x)),2); float hb=h1(ivec2(ix,int(row)),710); float x=fract(p.x); float b=fb(u,ivec2(10),5,705);
  float ex=1.-pow(abs(x*2.-1.),6.), ey=1.-pow(abs(f*2.-1.),2.6); float bag=clamp(ex*ey,0.,1.); float wv=sin(u.x*6.2832*90.)*sin(u.y*6.2832*90.); o.h=.15+.75*sqrt(bag)+.03*wv+.06*(b-.5); vec3 A=mix(rgb(104.,92.,68.),rgb(142.,128.,96.),hb); o.c=A*(.75+.45*b)*(.94+.08*wv); o.c*=.22+.78*smoothstep(0.,.45,bag); float seam=line(x-.09,.015)*step(.2,f)*step(f,.8); o.c*=1.-.4*seam; float dirt=smoothstep(.5,.7,fb(u,ivec2(4),5,720)); o.c*=1.-.35*dirt; o.r=.96; return o; }

S door(vec2 u){ S o; float a=fb(u,ivec2(3),6,801),b=fb(u,ivec2(16),5,805),g=vn(u*300.,ivec2(300),807); vec2 e=min(u,1.-u)*vec2(52.,104.); float d=min(e.x,u.y<.5?99.:e.y); float frame=1.-step(4.,d); vec3 P=rgb(72.,84.,80.)*(.75+.5*a); o.h=.4; o.c=P; o.r=.6;
  if(frame>.5){ o.c=rgb(70.,68.,64.)*(.7+.6*b); o.h=.8; } float jj=line(d-4.6,.9); o.c*=1.-.85*jj; o.h-=.3*jj; vec2 p=u*vec2(52.,104.);
  vec2 hq=abs(p-vec2(26.,66.))-vec2(9.,5.); float hd=max(hq.x,hq.y); if(hd<0.){ o.c*=.72; o.h=.62; } o.c*=1.-.8*line(hd,1.); if(hd<-1.6&&hd>-2.4) o.c*=.6; float eye=length(p-vec2(26.,82.)); if(eye<2.4){ o.c=rgb(96.,92.,84.)*(.8+.4*b); o.h=.7; } if(eye<1.1) o.c=rgb(12.,12.,12.);
  vec2 lq=abs(p-vec2(43.,52.))-vec2(3.5,7.); float ld=max(lq.x,lq.y); if(ld<0.){ o.c=rgb(84.,78.,70.)*(.7+.6*b); o.h=.78; } o.c*=1.-.7*line(ld,.9); if(length(p-vec2(43.,49.))<1.2) o.c=rgb(10.,10.,10.);
  for(int i=0;i<3;i++){ float hy=18.+float(i)*34.; vec2 q=abs(p-vec2(6.5,hy))-vec2(2.,4.5); if(max(q.x,q.y)<0.){ o.c=rgb(78.,72.,66.); o.h=.8; } } float st=abs(p.y-34.); if(st<1.5||abs(p.y-92.)<1.5){ o.h+=.12; }
  vec2 rv=vec2(fract(p.x/6.5)-.5,0.)*6.5; float r2=length(vec2(rv.x,min(st,abs(p.y-92.)))); if(r2<.8){ o.h+=.2; o.c*=1.25; }
  float pz=a*.5+b*.5+.14*smoothstep(26.,0.,p.y); float ch=smoothstep(.56,.58,pz); o.c=mix(o.c,rust(u,b),ch); o.r=mix(o.r,.93,ch); float run=smoothstep(.55,.75,fb(u,ivec2(26,2),4,820)); o.c=mix(o.c,rust(u,b)*.7,run*.5); o.c*=.9+.16*g; return o; }

S window(vec2 u){ S o; float a=fb(u,ivec2(3),5,851),b=fb(u,ivec2(16),4,853); vec2 e=min(u,1.-u); float d=min(e.x,e.y); vec2 p=fract(u*vec2(4.,3.)); vec2 id=floor(u*vec2(4.,3.)); float hp=h1(ivec2(id),855); vec3 G=mix(rgb(120.,142.,146.),rgb(190.,206.,204.),a)*(.55+.5*hp)*(.6+.6*b); if(hp<.14) G*=.08; float mull=max(line(min(p.x,1.-p.x),.05),line(min(p.y,1.-p.y),.05)); o.c=mix(G,rgb(26.,26.,25.),mull); o.h=.2+.3*mull; o.r=.6; float bx=fract(u.x*7.); float bar=1.-smoothstep(.09,.12,abs(bx-.5)); o.c=mix(o.c,rgb(20.,17.,15.),bar); o.h+=.5*bar; float cr=line(u.y-.5,.022); o.c=mix(o.c,rgb(20.,17.,15.),cr); if(d<.045){ o.c=rgb(54.,52.,48.)*(.7+.5*b); o.h=.9; } return o; }

`;
const VERT = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
// Three passes: height, then slopes from the height, then colour with dirt in the hollows.
const HEIGHT = `${NOISE}${SURF} void main(){ float h=clamp(surf(vUv).h,0.,.9999)*255.; gl_FragColor=vec4(floor(h)/255.,fract(h),0.,1.); }`;
const UNPACK = 'uniform sampler2D hm; float H(vec2 u,float l){ vec4 t=textureLod(hm,u,l); return t.r+t.g/255.; }';
const SLOPE = `${NOISE}${UNPACK} uniform float px,k; void main(){ vec2 e=vec2(px,0.); vec2 g=vec2(H(vUv+e,0.)-H(vUv-e,0.),H(vUv+e.yx,0.)-H(vUv-e.yx,0.))*.5*k; gl_FragColor=vec4(normalize(vec3(-g,1.))*.5+.5,1.); }`;
const COLOUR = `${NOISE}${SURF}${UNPACK} uniform float px,k,flatK; void main(){ S s=surf(vUv); float h=H(vUv,0.),cav=clamp((h-H(vUv,3.))*2.2+(h-H(vUv,5.))*1.4,-.55,.3); vec3 c=s.c*(1.+cav); float sl=(H(vUv-vec2(px),0.)-H(vUv+vec2(px),0.))*.5*k; c*=1.-clamp(sl,-.6,.6)*flatK; gl_FragColor=vec4(clamp(c,0.,1.),clamp(s.r,.05,1.)); }`;

export interface Surface { map: T.Texture; normal: T.Texture | null }
interface Kept extends Surface { redraw: () => void }
let gl: T.WebGLRenderer | null = null; const kept = new Map<string, Kept>();

/** Call once, before the first arena is drawn. */
export function startSurfaces(r: T.WebGLRenderer) { gl = r; r.domElement.addEventListener('webglcontextrestored', () => { for (const k of kept.values()) k.redraw(); }); }

/** `relief` adds a second map, so light catches cracks and edges. Without it the shading is painted into the colours, which is cheaper to draw. */
export function surface(id: SurfaceId, relief: boolean): Surface {
  const key = id + (relief ? '+' : ''), old = kept.get(key); if (old) return old; if (!gl) throw new Error('startSurfaces has not run');
  const r = gl, d = DEF[id], n = d.size, k = d.relief / (d.units / n), wrap = id === 'door' || id === 'window' ? T.ClampToEdgeWrapping : T.RepeatWrapping;
  const target = (color: boolean) => { const t = new T.WebGLRenderTarget(n, n, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, wrapS: wrap, wrapT: wrap, anisotropy: relief ? 8 : 4 }); t.texture.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace; return t; };
  const map = target(true), normal = relief ? target(false) : null;
  const redraw = () => {
    const height = target(false), cam = new T.Camera(), sc = new T.Scene(), geo = new T.PlaneGeometry(2, 2), was = r.getRenderTarget();
    const uniforms = { tint: { value: new T.Color(d.paint ?? 0xffffff) }, hm: { value: height.texture }, px: { value: 1 / n }, k: { value: k }, flatK: { value: relief ? 0.12 : 0.5 } };
    const pass = (frag: string, to: T.WebGLRenderTarget) => { const m = new T.ShaderMaterial({ uniforms, vertexShader: VERT, fragmentShader: frag.replaceAll('surf(vUv)', `${d.draw}(vUv)`), depthTest: false, depthWrite: false }), q = new T.Mesh(geo, m); q.frustumCulled = false; sc.add(q); r.setRenderTarget(to); r.render(sc, cam); sc.remove(q); m.dispose(); };
    const sh = r.shadowMap.autoUpdate; r.shadowMap.autoUpdate = false; pass(HEIGHT, height); if (normal) pass(SLOPE, normal); pass(COLOUR, map); r.shadowMap.autoUpdate = sh; r.setRenderTarget(was); height.dispose(); geo.dispose();
  };
  redraw(); const s: Kept = { map: map.texture, normal: normal?.texture ?? null, redraw }; kept.set(key, s); return s;
}
