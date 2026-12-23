"""Reference-guided volumetric puppy GLBs, with baked paint and 11 animation clips.
Reference: docs/park-dogs/references/puppy-model-sheet-v2.png
Run: python3 scripts/build-dog-assets.py
Cute pass: bigger head on a smaller puppy body, simple glossy bead eyes that differ per breed (EYES), no spiky cheek/forehead locks,
and the greeting clip 'paw' is a happy whole-body hop instead of a raised front paw.
Requires numpy, scikit-image and fast-simplification. No runtime geometry generation.
"""
from pathlib import Path
import math
import numpy as np
from skimage.measure import marching_cubes

# Reuse the project's serializer; do not run the cat asset build.
source = Path(__file__).with_name('build-longhair-cat-assets.py').read_text()
exec(source.split("HEAD=sculpt('head')")[0])
import fast_simplification

NAMES=['stand','walk','run','sit','curl','sleep','bark','paw','sniff','playBow','stretch','eat','petted']
# 애정 동작 (A-3b, shared DOG_LOVE_ACTIONS): 이 기본 동작 자세를 깔고 그 위에 덮어쓴다
LOVE_BASE={'wiggle':'stand','jumpGreet':'stand','belly':'stand','chinRest':'curl','spin':'walk'}
LOVE_DUR={'wiggle':1.2,'jumpGreet':2.4,'belly':3.2,'chinRest':3.6,'spin':1.6}
smoothstep=lambda a,b,x:(lambda t:t*t*(3-2*t))(max(0.,min(1.,(x-a)/(b-a))))
PROFILES={
 'shiba':dict(color=[.79,.45,.20], height=.235, length=.205, width=.118, fur=.65, ear='point', head=1.10),
 'retriever':dict(color=[.85,.64,.38], height=.23, length=.232, width=.125, fur=1.0, ear='flop', head=1.16),
 'corgi':dict(color=[.78,.42,.16], height=.18, length=.245, width=.128, fur=.65, ear='large', head=1.12),
 'dalmatian':dict(color=[.87,.85,.81], height=.26, length=.215, width=.11, fur=.12, ear='flop', head=1.10),
}
# Bead eyes per breed: half width/height, distance from the middle, height on the face, slant (outer corner up),
# number of glints and the bead colour. Small and glossy instead of large irises with lids, so the faces read calm.
EYES={
 'shiba':dict(rx=.019,ry=.015,x=.060,y=.022,tilt=.28,glints=1,color=[.020,.012,.008]),
 'retriever':dict(rx=.022,ry=.024,x=.066,y=.010,tilt=-.06,glints=1,color=[.060,.034,.016]),
 'corgi':dict(rx=.025,ry=.027,x=.058,y=.018,tilt=0,glints=2,color=[.012,.008,.006]),
 'dalmatian':dict(rx=.019,ry=.024,x=.068,y=.016,tilt=.10,glints=1,color=[.050,.075,.130]),
}

def sample(low,high,step,field):
 axes=[np.arange(a,b+step,step) for a,b in zip(low,high)]
 p=np.stack(np.meshgrid(*axes,indexing='ij'),axis=-1)
 value=field(p)
 v,f,_,_=marching_cubes(value,0,spacing=(step,step,step));v+=np.array(low)
 v,f=fast_simplification.simplify(v,f,target_reduction=.62,agg=5)
 return v.astype('f4'),f.astype('u4')

def grain(p,amount):
 x,y,z=np.moveaxis(p,-1,0)
 # Long directional grooves and shorter broken strands, baked into the surface.
 return amount*(.7*np.sin(x*310+z*85+np.sin(y*35)*2)*np.sin(y*67+z*24)+.3*np.sin(x*650+z*150)*np.sin(y*180-z*65))

def head_shape(profile):
 fur=profile['fur']
 def field(p):
  d=ellipsoid(p,[0,.014,-.012],[.142,.126,.122])
  d=union(d,ellipsoid(p,[0,-.046,.025],[.130,.078,.110]),.025)
  for s in [-1,1]:
   d=union(d,ellipsoid(p,[s*.052,-.041,.107],[.064,.049,.065]),.018)
   d=union(d,ellipsoid(p,[s*.106,-.026,.032],[.046,.057,.062]),.016)
   # Overlapping, tapered cheek locks belong to the same sculpted mesh.
   for i in range(4):
    d=union(d,ellipsoid(p,[s*(.127+i*.003),-.020-i*.017,.012-i*.007],[.025-i*.003,.029-i*.003,.030-i*.003]),.010)
  if fur>.8:
   for i in range(5):
    d=union(d,ellipsoid(p,[(i-2)*.027,.127+.007*math.sin(i*2),-.011+i*.006],[.028,.018,.032]),.011)
  return d-grain(p,.00035*fur)
 return sample([-.178,-.148,-.15],[.178,.16,.175],.0045,field)

def body_shape(profile):
 length,width,fur=profile['length'],profile['width'],profile['fur']
 def field(p):
  d=ellipsoid(p,[0,0,-.016],[width,.129,length])
  d=union(d,ellipsoid(p,[0,.043,length*.58],[width*.90,.152,.115]),.035)
  # Anatomical neck fills the head/shoulder junction.
  d=union(d,ellipsoid(p,[0,.103,length*.64],[.089,.092,.087]),.027)
  for s in [-1,1]:
   d=union(d,ellipsoid(p,[s*width*.53,-.022,-length*.55],[.068,.088,.090]),.025)
   for row in range(3 if fur>.8 else 2):
    for i in range(3):
     x=s*(.031+i*.025); y=.04-row*.043;z=length*.83+.004*i
     d=union(d,ellipsoid(p,[x,y,z],[.029,.052+row*.004,.032]),.014)
  return d-grain(p,.0004*fur)
 return sample([-width-.045,-.153,-length-.03],[width+.045,.216,length+.075],.006,field)

def leg_shape(profile,front):
 leg=profile['height']-.055
 def field(p):
  d=ellipsoid(p,[0,-leg*.33,0],[.043 if front else .050,leg*.48,.046 if front else .052])
  d=union(d,ellipsoid(p,[0,-leg*.68,.007],[.035,leg*.33,.036]),.014)
  d=union(d,ellipsoid(p,[0,-leg+.004,.025],[.052,.034,.071]),.014)
  for x in [-.030,-.010,.011,.031]:
   d=union(d,ellipsoid(p,[x,-leg-.001,.065],[.018,.025,.027]),.005)
  return d-grain(p,.0002*profile['fur'])
 return sample([-.075,-leg-.038,-.075],[.075,.04,.105],.0045,field)

def upright_ear(large):
 # Thick rounded triangular shell, with a concave pinna on the front surface.
 h=.20 if large else .135
 def field(p):
  x,y,z=np.moveaxis(p,-1,0); t=np.clip(y/h,0,1)
  width=.067*(1-t)**.72+.003
  center=.018*t
  # Elliptic sections taper to an actual rounded tip.
  q=np.sqrt(((x-center)/width)**2+((z+.014*t)/(.027*(1-t)+.009))**2)-1
  d=np.maximum(q*.02,np.maximum(-y-.016,y-h))
  return d-grain(p,.00065)
 return sample([-.085,-.025,-.06],[.085,h+.012,.052],.0035,field)

def floppy_ear(profile):
 def field(p):
  x,y,z=np.moveaxis(p,-1,0)
  # The ear broadens into a scalloped lower lobe instead of a hanging capsule.
  d=ellipsoid(p,[.009,-.067,-.003],[.058,.119,.035])
  d=union(d,ellipsoid(p,[.023,-.131,.006],[.055,.061,.032]),.022)
  if profile['fur']>.8:
   for i in range(4): d=union(d,ellipsoid(p,[-.017+i*.025,-.157-.01*math.sin(i),.003],[.019,.04,.026]),.010)
  d+=.0015*np.sin(x*180+y*21)*np.sin(y*50)*profile['fur']
  return d-grain(p,.0008*profile['fur'])
 return sample([-.083,-.22,-.06],[.10,.06,.06],.004,field)

def nose_shape():
 v,f=surface(.028,.020,.019,18,28)
 # Rounded inverted triangular leather nose, broad on top and narrow on bottom.
 v[:,0]*=.67+.33*np.clip((v[:,1]+.020)/.040,0,1)
 return v,f

def lock(points,radii,sides=9,flat_axis=None):
 points=np.array(points,dtype=float);v=[];f=[]
 for i,p in enumerate(points):
  tangent=points[min(i+1,len(points)-1)]-points[max(i-1,0)];tangent/=np.linalg.norm(tangent)
  normal=np.cross(tangent,[0,0,1]);normal/=np.linalg.norm(normal);bitangent=np.cross(tangent,normal)
  for j in range(sides):
   angle=math.tau*j/sides;delta=radii[i]*(math.cos(angle)*normal+math.sin(angle)*bitangent)
   if flat_axis is not None:delta[flat_axis]*=.18
   v.append(p+delta)
 for i in range(len(points)-1):
  for j in range(sides):
   a=i*sides+j;b=i*sides+(j+1)%sides;c=a+sides;d=b+sides
   f.extend([[a,b,c],[b,d,c]])
 # Caps, so an animated or underside view never exposes an open strand.
 v.extend([points[0],points[-1]]);start=len(v)-2;end=len(v)-1
 for j in range(sides):
  f.extend([[start,(j+1)%sides,j],[end,(len(points)-1)*sides+j,(len(points)-1)*sides+(j+1)%sides]])
 return np.array(v,dtype='f4'),np.array(f,dtype='u4')

def tangents(v,f,n,uv):
 # Bake a consistent tangent frame for the normal map instead of deriving it per browser.
 tri=v[f];tex=uv[f];e1=tri[:,1]-tri[:,0];e2=tri[:,2]-tri[:,0]
 du1=tex[:,1]-tex[:,0];du2=tex[:,2]-tex[:,0]
 det=du1[:,0]*du2[:,1]-du1[:,1]*du2[:,0]
 inverse=np.zeros_like(det);valid=np.abs(det)>1e-10;inverse[valid]=1/det[valid]
 sdir=(e1*du2[:,1,None]-e2*du1[:,1,None])*inverse[:,None]
 tdir=(e2*du1[:,0,None]-e1*du2[:,0,None])*inverse[:,None]
 ta=np.zeros_like(v);bi=np.zeros_like(v)
 for c in range(3):np.add.at(ta,f[:,c],sdir);np.add.at(bi,f[:,c],tdir)
 ta-=n*np.sum(n*ta,axis=1,keepdims=True)
 lengths=np.linalg.norm(ta,axis=1);missing=lengths<1e-8
 axes=np.eye(3,dtype='f4')[np.argmin(abs(n),axis=1)]
 ta[missing]=np.cross(axes[missing],n[missing])
 ta/=np.maximum(np.linalg.norm(ta,axis=1,keepdims=True),1e-15)
 handed=np.where(np.sum(np.cross(n,ta)*bi,axis=1)<0,-1.,1.)
 return np.column_stack([ta,handed]).astype('f4')

class PuppyAsset(Asset):
 def __init__(self,breed):
  super().__init__(False);self.breed=breed;self.profile=PROFILES[breed];self.base=np.array(self.profile['color']);self.white=np.array([.91,.86,.75]);self.spots={};self.parts={};self.textured=set()
  self.doc['asset']['generator']='One Park v2 reference-guided volumetric puppy sculpt'
  self.doc['nodes'][0]['name']='Puppy_'+breed
 def mesh(self,name,geometry,material,parent=0,pos=None,scale=None,paint=None,skin=None):
  # Merge static parts that share a parent and material. Animation nodes stay separate.
  v,f=geometry;v=v.copy();f=f.copy()
  # Cylindrical fur flow. Duplicate only seam vertices to avoid UV stretches.
  uv=np.column_stack([np.arctan2(v[:,0],v[:,2])/(2*math.pi)+.5,-v[:,1]*5+.5]).astype('f4')
  if material in self.textured:
   extra=[];uv_extra=[];lookup={}
   for tri in f:
    if np.ptp(uv[tri,0])>.5:
     for j,index in enumerate(tri):
      if uv[index,0]<.5:
       if int(index) not in lookup:
        lookup[int(index)]=len(v)+len(extra);extra.append(v[index]);q=uv[index].copy();q[0]+=1;uv_extra.append(q)
       tri[j]=lookup[int(index)]
   if extra:v=np.concatenate([v,extra]);uv=np.concatenate([uv,uv_extra])
  uv[:,0]*=3
  color=self.paint(v,paint) if paint else np.full((len(v),4),255,dtype='u1')
  scale=np.array(scale if scale is not None else [1,1,1]);v*=scale
  if np.prod(scale)<0:f=f[:,::-1]
  if pos is not None:v+=np.array(pos)
  self.parts.setdefault((parent,material),[]).append((name,v,f,color,paint is not None,uv))
 def flush_meshes(self):
  for (parent,material),parts in self.parts.items():
   vertices=[];faces=[];colors=[];texcoords=[];offset=0
   for _,v,f,color,_,uv in parts:
    vertices.append(v);faces.append(f+offset);colors.append(color);texcoords.append(uv);offset+=len(v)
   v=np.concatenate(vertices).astype('f4');f=np.concatenate(faces).astype('u4')
   normal=normals(v,f)
   attr={'POSITION':self.acc(v,'VEC3',34962),'NORMAL':self.acc(normal,'VEC3',34962)}
   if any(part[4] for part in parts):
    attr['COLOR_0']=self.acc(np.concatenate(colors),'VEC4',34962);self.doc['accessors'][attr['COLOR_0']]['normalized']=True
   if material in self.textured:
    uv=np.concatenate(texcoords);attr['TEXCOORD_0']=self.acc(uv,'VEC2',34962);attr['TANGENT']=self.acc(tangents(v,f,normal,uv),'VEC4',34962)
   primitive={'attributes':attr,'indices':self.acc(f.reshape(-1).astype('u2' if f.max()<65536 else 'u4'),'SCALAR',34963),'material':material}
   self.doc['meshes'].append({'name':parts[0][0],'primitives':[primitive]})
   node=self.node(parts[0][0],parent);self.doc['nodes'][node]['mesh']=len(self.doc['meshes'])-1
 def paint(self,v,kind):
  x,y,z=v.T;colors=np.tile(self.base,(len(v),1));mask=np.zeros(len(v))
  if self.breed in ['shiba','corgi']:
   if kind=='head':
    boundary=-.037+.045*np.clip(abs(x)/.13,0,1)
    mask=(1-smooth(boundary-.012,boundary+.009,y))*smooth(-.015,.075,z)
    mask=np.maximum(mask,np.exp(-((abs(x)-.065)/.019)**4-((y-.063)/.008)**4)*smooth(.05,.09,z))
    if self.breed=='corgi': mask=np.maximum(mask,(1-smooth(.012,.024,abs(x)))*smooth(.035,.085,z))
   elif kind=='body': mask=np.maximum(smooth(.105,.19,z)*(1-smooth(.045,.11,abs(x)+np.maximum(0,-y)*.35)),smooth(-.06,-.12,y)*.65)
   elif kind=='leg': mask=1-smooth(-self.profile['height']+.075,-self.profile['height']+.115,y)
   elif kind=='tail': mask=smooth(.08,.18,y)
   colors=colors*(1-mask[:,None])+self.white*mask[:,None]
  elif self.breed=='retriever':
   shade=smooth(.02,.14,z)*smooth(.015,-.045,y)*.40 if kind=='head' else smooth(.10,.23,z)*.16 if kind=='body' else np.zeros(len(v))
   colors=colors*(1-shade[:,None])+np.array([.96,.79,.53])*shade[:,None]
  if self.breed=='dalmatian' and kind not in ['ear','nose']:
   if kind not in self.spots:
    seed=sum(ord(c) for c in kind)+173;rng=np.random.default_rng(seed)
    count=24 if kind=='body' else 12 if kind=='head' else 5
    indices=rng.choice(len(v),count,replace=False)
    self.spots[kind]=[(v[i].copy(),rng.uniform(.017,.030)) for i in indices]
   if kind=='head':
    self.spots[kind].extend([(np.array(c),r) for c,r in [([-.039,.111,.037],.022),([.065,.085,.059],.013),([-.092,-.029,.104],.014),([.029,.092,.078],.012),([-.014,.122,.012],.017)]])
   spots=np.zeros(len(v))
   for center,r in self.spots[kind]:
    distance=np.linalg.norm(v-center,axis=1)
    boundary=r*(1+.045*np.sin(x*245+y*190+z*145))
    spots=np.maximum(spots,1-smooth(boundary*.70,boundary,distance))
   colors=colors*(1-spots[:,None])+np.array([.027,.021,.021])*spots[:,None]
  # Fine color strands follow the carved fur, with low-amplitude warm variation.
  strand=np.sin(x*430+z*125+np.sin(y*50)*2)*np.sin(y*180+z*34)*.010*self.profile['fur']
  shade=(y-v[:,1].min())/(np.ptp(y)+1e-5)*.045-.022
  colors=np.clip(colors+strand[:,None]+shade[:,None],0,1)
  # glTF vertex colors are linear; reference palette is authored in sRGB.
  colors=np.where(colors<=.04045,colors/12.92,((colors+.055)/1.055)**2.4)
  return np.round(np.column_stack([colors,np.ones(len(v))])*255).astype('u1')

def build(breed):
 a=PuppyAsset(breed);p=a.profile;h=p['height'];length=p['length'];w=p['width'];floppy=p['ear']=='flop'
 a.doc['extras']={'license':'Original One Park asset','breed':breed,'version':2,'reference':'docs/park-dogs/references/puppy-model-sheet-v2.png','animations':NAMES+list(LOVE_BASE)}
 fur=a.material('Sculpted painted fur',[1,1,1],roughness=.92)
 if breed!='dalmatian':
  a.doc['images']=[{'uri':'../textures/puppy-fur-v2.webp'},{'uri':'../textures/puppy-fur-normal-v2.webp'}]  # WebP q95 (같은 이름 .png 원본에서 만듦, 3.5MB→0.5MB)
  a.doc['samplers']=[{'magFilter':9729,'minFilter':9987,'wrapS':10497,'wrapT':10497}]
  a.doc['textures']=[{'sampler':0,'source':0},{'sampler':0,'source':1}]
  a.doc['materials'][fur]['pbrMetallicRoughness']['baseColorTexture']={'index':0}
  a.doc['materials'][fur]['normalTexture']={'index':1,'scale':.38}
  a.textured.add(fur)
 leather=a.material('Soft black nose leather',[.025,.018,.016],roughness=.30)
 eye_look=EYES[breed]
 bead=a.material('Glossy bead eye',eye_look['color'],roughness=.12)
 rim=a.material('Soft dimple',[.085,.035,.018],roughness=.75)
 pupil=a.material('Deep chocolate pupil',[.010,.006,.004],roughness=.14)
 line=a.material('Smile crease',[.11,.045,.022],roughness=.9)
 cream=a.material('Cream strand',[.91,.84,.70],roughness=.96)
 tongue_mat=a.material('Pink tongue',[.70,.22,.26],roughness=.5)
 ear_dark=a.material('Dalmatian velvet ears',[.018,.014,.013],roughness=.95)
 rig=a.node('DogRig');body=a.node('Torso',rig,[0,h,0]);a.mesh('Unified torso chest and haunches',body_shape(p),fur,body,paint='body')
 head_y=h+.17;head_z=length*.72
 # The whole head node is scaled (eyes, nose and ears with it) for a big-headed puppy look.
 head=a.node('Head',rig,[0,head_y,head_z],scale=[p['head']]*3);a.mesh('Sculpted puppy face cheeks and muzzle',head_shape(p),fur,head,paint='head')
 # Bead eyes sit on the rounded head surface: one glossy bead and one or two glints, shaped per breed.
 eyes=[]
 for side in [-1,1]:
  e=eye_look;ex=side*e['x'];ez=.118-abs(e['x']-.062)*.6
  eye=a.node('Eye'+str(side),head,[ex,e['y'],ez],rotation=quat(y=side*.22,z=side*e['tilt']));eyes.append(eye)
  a.mesh('Glossy bead',surface(e['rx'],e['ry'],.010,18,26),bead,eye)
  a.mesh('Big glint',surface(e['rx']*.30,e['ry']*.30,.003,10,14),a.sparkle,eye,[-e['rx']*.32,e['ry']*.36,.009])
  if e['glints']>1:a.mesh('Small glint',surface(e['rx']*.14,e['ry']*.14,.002,8,10),a.sparkle,eye,[e['rx']*.34,-e['ry']*.30,.010])
 nose=a.node('Nose',head,[0,-.022,.178]);a.mesh('Triangular leather nose',nose_shape(),leather,nose)
 for side in [-1,1]:
  a.mesh('Nostril',surface(.006,.004,.003,10,12),pupil,nose,[side*.014,.003,.016])
 a.mesh('Nose sheen',surface(.009,.003,.002,8,12),a.whisker,nose,[-.005,.010,.016])
 # Smile contours, philtrum, chin and a separate animated mouth interior.
 a.mesh('Philtrum',tube([[0,-.037,.182],[0,-.049,.176],[0,-.060,.167]],.0018,7),line,head)
 for side in [-1,1]:
  points=[[side*t*.063,-.062-.009*math.sin(t*math.pi)+.031*t,.167-.035*t*t] for t in np.linspace(0,1,18)]
  a.mesh('Curved smile',tube(points,.0021,7),line,head)
  for i in range(3):a.mesh('Whisker dimple',surface(.0018,.0018,.001,6,8),rim,head,[side*(.026+i*.011),-.038-(i%2)*.009,.150-i*.002])
 jaw=a.node('Jaw',head,[0,-.073,.152],scale=[1,.12,1]);a.mesh('Mouth interior',surface(.030,.022,.016,18,24),a.mouth,jaw)
 tongue=a.node('Tongue',head,[0,-.084,.167],scale=[.001]*3);a.mesh('Rounded tongue',surface(.018,.023,.007,16,22),tongue_mat,tongue)
 a.mesh('Tongue center groove',tube([[0,-.002,.007],[0,-.012,.008],[0,-.020,.006]],.0009,6),a.pink,tongue)
 ears=[];ear_geo=floppy_ear(p) if floppy else upright_ear(p['ear']=='large')
 for side in [-1,1]:
  e=a.node('Ear'+str(side),head,[side*(.122 if floppy else .093),.065 if floppy else .087,-.023],rotation=quat(z=side*.13 if floppy else -side*.27));ears.append((e,side))
  a.mesh('Sculpted drooping ear' if floppy else 'Thick upright ear',ear_geo,ear_dark if breed=='dalmatian' else fur,e,scale=[side,1,1] if floppy else [1,1,1],paint=None if breed=='dalmatian' else 'ear')
  if not floppy:
   a.mesh('Recessed pink pinna',ear_geo,a.inner,e,[0,.015,.018],scale=[.65,.73,.34])
   # Fine pale tufts frame the interior without covering the pink center.
   for i in range(3):
    x=-.040+i*.023
    a.mesh('Pinna fur tuft',lock([[x,.012,.032],[x+.005,.035,.028],[x+.008,.057,.022]],[.009,.006,.0007]),cream,e)
 legs=[]
 for side,front in [(-1,1),(1,1),(-1,-1),(1,-1)]:
  pivot=[side*w*.66,h-.022,front*length*.65]
  leg=a.node('Leg'+str(side)+str(front),rig,pivot);legs.append((leg,side,front));a.mesh('Sculpted connected leg toes',leg_shape(p,front>0),fur,leg,paint='leg')
  # Recessed toe seams and four underside pads are also visible in the raised-paw pose.
  leg_len=h-.055
  for x in [-.020,0,.021]:
   a.mesh('Toe separation',tube([[x,-leg_len+.010,.086],[x,-leg_len+.016,.077],[x,-leg_len+.022,.066]],.00085,6),a.whisker,leg)
  for x in [-.027,-.009,.010,.028]:a.mesh('Toe pad',surface(.009,.003,.013,8,12),a.pink,leg,[x,-leg_len-.027,.055])
  a.mesh('Paw pad',surface(.023,.003,.022,10,14),a.pink,leg,[0,-leg_len-.028,.020])
 # A short sculpted ruff bridges the skull and torso, built as tapered curved locks.
 if breed!='dalmatian':
  for row in range(3 if breed=='retriever' else 2):
   for i in range(7):
    x=(i-3)*.026;z=length*.82+.018*(1-(x/.11)**2);y=.075-row*.038;tip=.045+.025*(1-abs(x)/.1)
    col=fur if breed=='retriever' else cream
    a.mesh('Layered chest lock',lock([[x,y,z],[x*.92,y-.033,z+.014],[x*.88,y-tip,z+.005]],[.019,.017,.0007]),col,body,paint='body' if breed=='retriever' else None)
 if breed=='retriever':
  for side in [-1,1]:
   for row in range(2):
    for i in range(6):
     z=-length*.7+i*.062+row*.019;y=.025-row*.054
     def coat_x(yy,zz):return side*(w*math.sqrt(max(.03,1-(yy/.15)**2-(zz/(length*1.12))**2))+.003)
     x=coat_x(y,z)
     a.mesh('Soft side feather',lock([[x,y,z],[coat_x(y-.025,z-.012),y-.025,z-.012],[coat_x(y-.065,z-.026),y-.065-.008*math.sin(i*2),z-.026]],[.018,.014,.0015],flat_axis=0),fur,body,paint='body')
 tail=a.node('Tail',body,[0,.055,-length*.82])
 if breed=='shiba':
  points=[];radii=[]
  for i,t in enumerate(np.linspace(0,1,32)):
   angle=-.65+t*math.pi*1.85
   points.append([.012*math.sin(t*math.pi),.065+.063*math.sin(angle),-.035-.063*math.cos(angle)])
   radii.append(.040*(1-t)**.45+.003)
  a.mesh('Thick curled spitz tail',lock(points,radii,16),fur,tail,paint='tail')
 elif breed=='corgi':
  # A short round fluff instead of a pointed stub.
  a.mesh('Fluffy round corgi tail',surface(.040,.036,.042,16,22),fur,tail,[0,.045,-.030],paint='tail')
 else:
  tail_len=.23 if breed=='retriever' else .15
  points=[[.012*math.sin(t*math.pi),.025*t+.065*t*t,-tail_len*t] for t in np.linspace(0,1,18)]
  radii=[(.029 if breed=='retriever' else .018)*(1-t)**.6+.001 for t in np.linspace(0,1,18)]
  a.mesh('Tapered natural tail',lock(points,radii,12),fur,tail,paint='tail')
  if breed=='retriever':
   for i in range(8):
    z=-.025-i*.024
    a.mesh('Tail feather',lock([[0,.01,z],[0,-.033,z-.008],[0,-.035-.027*math.sin(i/8*math.pi),z-.048]],[.027,.022,.0015],flat_axis=0),fur,tail,paint='tail')
 # Full, explicit transforms for every clip keep crossfades stable.
 for action in NAMES+list(LOVE_BASE):
  duration=LOVE_DUR.get(action) or (.56 if action=='run' else 1.0 if action=='eat' else 1.6 if action=='petted' else 1.05 if action=='walk' else 1.2 if action=='paw' else 3.2)
  def pose(t,action=action,duration=duration):
   love=action;action=LOVE_BASE.get(action,action)
   phase=t/duration*math.tau;wave=math.sin(phase);sit=action in ['sit','bark','petted'];low=action in ['curl','sleep'];moving=action in ['walk','run'];bow=action in ['playBow','stretch']
   # 'paw' = greeting someone it likes: three little whole-body hops per loop. air = 0 on the ground .. 1 at the top
   hop=action=='paw';u=(t/duration*3)%1;air=math.sin(math.pi*u) if hop else 0;land=max(0,1-u/.18)+max(0,(u-.82)/.18) if hop else 0
   # 'run' = a puppy bound: both front paws reach together while both back paws push off, then they gather under the belly.
   # reach = 1 stretched out in the air .. -1 gathered; the left and right paws of a pair land a moment apart.
   run=action=='run';reach=wave if run else 0;rise=max(0,math.sin(phase+.5)) if run else 0
   # 'eat' = a treat on the ground just in front: chest dips, nose down to the ground, three little nibbles a second.
   eat=action=='eat';chew=max(0,math.sin(phase*3)) if eat else 0
   # 'petted' = sitting and loving it: head tipped up into the hands, rubbing side to side, eyes squeezed happy, tail going fast.
   pet=action=='petted'
   data={(rig,'translation'):[0,.045*rise if run else .085*air if hop else 0,0],(rig,'rotation'):quat(y=.35 if low else 0)}
   data[(body,'translation')]=[0,.13 if low else h-.035 if sit else h-.012*land if hop else h,-.025 if sit else 0]
   data[(body,'rotation')]=quat(x=-.43 if sit else .24 if bow else -.16*math.sin(math.tau*u) if hop else -.15*math.sin(phase+.6) if run else .16 if eat else 0,y=.42 if low else .05*math.sin(phase*4) if pet else 0)
   data[(body,'scale')]=[1+.04*land if hop else 1,1-.07*land if hop else 1-.035*reach if run else 1+math.sin(phase)*.012,1+.06*reach if run else 1]
   data[(head,'translation')]=[.095 if low else 0,.17 if low else h+.18 if sit else h+.105 if bow else head_y-.01*land if hop else head_y+.012*math.sin(phase-.4) if run else head_y-.19+.008*chew if eat else head_y,.12 if low else head_z+.018 if sit else head_z+.025 if bow else head_z+.11 if eat else head_z]
   data[(head,'rotation')]=quat(x=.32 if low else .30 if action=='sniff' else -.07 if action=='bark' else -.12-.08*air if hop else .10*math.sin(phase+.6)-.05 if run else .85-.10*chew if eat else -.24+.05*math.sin(phase*2) if pet else 0,y=-.7 if low else .035*wave,z=.08*math.sin(phase*1.5) if hop else .13*math.sin(phase*2) if pet else 0)
   for leg,side,front in legs:
    data[(leg,'translation')]=[side*w*.66,.065 if low else .078 if sit and front<0 else h-.022,front*length*.65+(-.035 if sit and front<0 else 0)]
    # In the air the front paws reach forward and the back paws kick back, then plant again on landing
    stride=phase+side*.18
    data[(leg,'rotation')]=quat(x=-1.10 if sit and front<0 else -1.1 if low else -front*.78*math.sin(stride) if run else .60*math.sin(phase+(math.pi if front*side<0 else 0)) if moving else -.25 if bow and front>0 else -front*.55*air if hop else 0,z=side*.12 if sit and front<0 else 0)
    # A paw swinging forward through the air tucks up (shorter), so the bound does not look stiff-legged.
    data[(leg,'scale')]=[1,.29 if low else .58 if sit and front<0 else .73 if bow and front>0 else 1-.10*air if hop else 1-.16*max(0,front*math.cos(stride)) if run else 1,1]
   data[(tail,'translation')]=[0,-.035 if low else .055,-length*.65 if low else -length*.82]
   data[(tail,'rotation')]=quat(x=-.55 if low else -.25 if hop else -.12*reach if run else 0,y=1.2 if low else .55*math.sin(phase*9) if hop else .45*math.sin(phase*2) if run else .50*math.sin(phase*4) if eat else .60*math.sin(phase*8) if pet else (.4 if action=='playBow' else .18)*math.sin(phase*(2 if action=='playBow' else 1)),z=.10)
   for eye in eyes:data[(eye,'scale')]=[1,.30 if pet else .065 if action=='sleep' or (not hop and math.cos(phase)>.996) else 1,1]
   for e,side in ears:data[(e,'rotation')]=quat(x=(.30 if floppy else .08)*math.sin(phase-.9) if run else .025*wave if moving and floppy else (.35*air if floppy else .10*air) if hop else (.12 if floppy else -.10) if pet else 0,z=side*(.13+.25*air if hop else .13) if floppy else -side*.27)
   open_mouth=action in ['paw','bark','playBow','run','petted']
   data[(jaw,'scale')]=[1,.8+max(0,wave)*.4 if action=='bark' else .10+.50*chew if eat else .6 if open_mouth else .10,1]
   data[(tongue,'scale')]=[1,1,1] if open_mouth else [.001]*3
   if love!=action:love_pose(love,t/duration,data)
   return data
  def love_pose(love,k,data):
   # 애정 동작 (A-3b, shared DOG_LOVE_ACTIONS): 기본 동작 자세(LOVE_BASE) 위에 덮어쓴다
   phase=k*math.tau;happy=lambda:(data.__setitem__((jaw,'scale'),[1,.6,1]),data.__setitem__((tongue,'scale'),[1,1,1]))
   if love=='wiggle':
    # 꼬리를 세게 흔들며 엉덩이까지 좌우로 흔든다
    data[(body,'rotation')]=quat(y=.22*math.sin(phase*4),z=.04*math.sin(phase*4))
    data[(tail,'rotation')]=quat(x=-.3,y=.95*math.sin(phase*10),z=.10)
    data[(head,'rotation')]=quat(x=-.08,z=.10*math.sin(phase*4));happy()
   elif love=='jumpGreet':
    # 뒷발로 서서 앞발을 들고 콩콩: 뒷발 자리를 축으로 몸 전체(rig)를 세우고, 뒷다리는 바닥에 수직, 앞다리는 앞으로 늘어뜨린다
    lift=smoothstep(0,.2,k)*(1-smoothstep(.85,1,k));bounce=abs(math.sin(phase*3))*lift
    # 몸을 세우면 뒷다리 뿌리도 낮아지니, 뒷다리 뿌리 높이(서 있을 때 h-.022)가 그대로가 되게 올린다 (그래야 수직으로 세운 뒷발이 바닥에 닿는다)
    a=-.95*lift;zr=-length*.65;hip=h-.022
    data[(rig,'rotation')]=quat(x=a);data[(rig,'translation')]=[0,hip-(hip*math.cos(a)-zr*math.sin(a))+.035*bounce,zr-(hip*math.sin(a)+zr*math.cos(a))]
    for leg,side,front in legs:
     data[(leg,'rotation')]=quat(x=-a if front<0 else -a*.35-.55*lift,z=side*.06*lift);data[(leg,'scale')]=[1,1 if front<0 else 1-.15*lift,1]
    data[(head,'rotation')]=quat(x=-a*.55-.05);data[(tail,'rotation')]=quat(x=-.2,y=.8*math.sin(phase*9),z=.10);happy()
   elif love=='belly':
    # 옆으로 누워 배를 보인다: 몸 전체를 앞뒤 축으로 굴려 몸 가운데가 몸 반폭(w) 높이에 오게 하고, 다리는 반쯤 접어 들고 꼼지락, 얼굴은 위를 본다.
    # (등까지 뒤집으면 머리가 몸보다 높이 붙어 있어 바닥 밑으로 들어간다)
    r=1.7+.12*math.sin(phase*2)
    data[(rig,'rotation')]=quat(z=r);data[(rig,'translation')]=[h*math.sin(r),-h*math.cos(r)+w*1.2,0]
    for leg,side,front in legs:
     data[(leg,'rotation')]=quat(x=(-.5 if front>0 else .35)+.25*math.sin(phase*2+side+front));data[(leg,'scale')]=[1,.62,1]
    # 누운 몸에서 rig 의 +x 가 위쪽이다. 머리가 몸통보다 굵고(늘어진 귀는 더 아래로 처져) 바닥을 뚫으니, 머리를 그쪽으로 옮겨 띄운다
    data[(head,'translation')]=[.09+(.08 if floppy else 0),head_y-.03,head_z]
    data[(head,'rotation')]=quat(z=-.8,x=-.1);data[(tail,'rotation')]=quat(x=0,y=.6*math.sin(phase*6),z=.10);happy()
    for eye in eyes:data[(eye,'scale')]=[1,.5,1]
   elif love=='chinRest':
    # 엎드려 앞다리를 앞으로 뻗고 그 위에 턱을 괸다
    data[(rig,'rotation')]=quat();data[(body,'rotation')]=quat()
    data[(head,'translation')]=[0,.15,head_z+.035];data[(head,'rotation')]=quat(x=.38+.02*math.sin(phase))
    for leg,side,front in legs:
     if front>0:data[(leg,'rotation')]=quat(x=-1.48);data[(leg,'scale')]=[1,.78,1]
    # 꼬리는 엎드리기(curl)처럼 몸 옆으로 감는다 (아래로 내리면 장식털이 바닥을 뚫는다)
    data[(tail,'rotation')]=quat(x=-.55,y=1.0+.15*math.sin(phase*2),z=.10)
    for eye in eyes:data[(eye,'scale')]=[1,.55 if math.cos(phase)<.97 else .1,1]
   elif love=='spin':
    # 제자리에서 꼬리를 쫓듯 한 바퀴 (걷기 다리 그대로, 몸 전체를 세로축으로 돌린다)
    data[(rig,'rotation')]=quat(y=-phase);data[(tail,'rotation')]=quat(x=-.25,y=.7*math.sin(phase*6),z=.10);happy()
  a.animation(action,duration,pose)
 a.flush_meshes()
 del a.doc['skins']
 used=sorted({p['material'] for m in a.doc['meshes'] for p in m['primitives']})
 for m in a.doc['meshes']:
  for prim in m['primitives']:prim['material']=used.index(prim['material'])
 a.doc['materials']=[a.doc['materials'][i] for i in used]
 a.save(OUT/('dog-'+breed+'.glb'))

if __name__=='__main__':
 for breed in PROFILES:build(breed)
