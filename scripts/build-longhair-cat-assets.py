"""Author standalone, animated longhair cat GLBs from a volumetric sculpt.

Requires numpy, scipy, scikit-image. No runtime geometry builder is used by the game.
Run: python3 scripts/build-longhair-cat-assets.py
"""
import json, math, os, struct
from pathlib import Path
import numpy as np
from skimage.measure import marching_cubes

# LONGHAIR_OUT: 미리 보기용으로 다른 폴더에 굽기
OUT = Path(os.environ.get('LONGHAIR_OUT') or Path(__file__).resolve().parents[1] / 'assets/models')
TAU = math.tau

def smooth(a, b, x):
    t = np.clip((x-a)/(b-a), 0, 1)
    return t*t*(3-2*t)

def union(a, b, k=.015):
    h = np.clip(.5+.5*(b-a)/k, 0, 1)
    return b*(1-h)+a*h-k*h*(1-h)

def ellipsoid(p, center, radii):
    q = (p-np.array(center))/np.array(radii)
    return (np.linalg.norm(q, axis=-1)-1)*min(radii)

def sculpt(kind):
    if kind == 'head':
        low, high, step = [-.19,-.155,-.14],[.19,.15,.165],.005
    elif kind == 'body':
        low, high, step = [-.17,-.16,-.24],[.17,.18,.245],.007
    else:
        low, high, step = [-.065,-.195,-.06],[.065,.03,.095],.005
    axes = [np.arange(a,b+step,step) for a,b in zip(low,high)]
    p = np.stack(np.meshgrid(*axes,indexing='ij'),axis=-1)
    if kind == 'head':
        field = ellipsoid(p,[0,.008,0],[.141,.119,.12])
        field = union(field,ellipsoid(p,[0,-.053,.061],[.10,.066,.085]),.025)
        for side in [-1,1]:
            field = union(field,ellipsoid(p,[side*.031,-.038,.101],[.039,.028,.036]),.014)
            # Cheek fur is sculpted into one surface, tapering down along the jaw.
            for i in range(3):
                field = union(field,ellipsoid(p,[side*(.118+i*.004),-.027-i*.015,-.022+i*.005],[.025-i*.006,.032-i*.007,.029-i*.004]),.014)
    elif kind == 'body':
        field = ellipsoid(p,[0,0,-.03],[.129,.123,.198])
        field = union(field,ellipsoid(p,[0,.035,.103],[.111,.139,.111]),.035)
        field = union(field,ellipsoid(p,[0,.096,.119],[.089,.065,.077]),.025)
    else:
        field = ellipsoid(p,[0,-.06,0],[.036,.088,.036])
        field = union(field,ellipsoid(p,[0,-.15,.018],[.047,.031,.058]),.015)
        for x in [-.025,0,.025]:
            field = union(field,ellipsoid(p,[x,-.157,.045],[.017,.022,.026]),.008)
    # Shallow directional fur grain follows the sculpt; it is baked into the file.
    grain = np.sin(p[...,1]*165 + np.sin(p[...,0]*47)*1.8 + p[...,2]*60)
    grain *= np.sin(p[...,0]*143-p[...,2]*37)
    field -= (.00025 if kind == 'head' else .00045)*grain
    vertices, faces, _, _ = marching_cubes(field,0,spacing=(step,step,step))
    vertices += np.array(low)
    return vertices.astype('f4'), faces.astype('u4')

def surface(rx, ry, rz, rows=18, sides=28):
    v=[]; f=[]
    for i in range(rows+1):
        a=math.pi*i/rows
        for j in range(sides+1):
            b=TAU*j/sides
            v.append([rx*math.sin(a)*math.cos(b),ry*math.cos(a),rz*math.sin(a)*math.sin(b)])
    for i in range(rows):
        for j in range(sides):
            a=i*(sides+1)+j;b=a+sides+1
            f.extend([[a,a+1,b],[a+1,b+1,b]])
    return np.array(v,dtype='f4'),np.array(f,dtype='u4')

def ear(inner=False):
    # Rounded triangular pinna, with a recessed interior and a swept fur tip.
    v=[];f=[];n=16
    for face in [-1,1]:
        for row in range(n+1):
            t=row/n; width=.055*(1-t)**.8
            for col in range(n+1):
                u=col/n*2-1
                v.append([u*width+.012*t*t,.14*t,face*(.012*(1-t)+.002)+.014*(1-u*u)*math.sin(math.pi*t)])
    stride=n+1;offset=stride*stride
    for side in range(2):
        for row in range(n):
            for col in range(n):
                a=side*offset+row*stride+col;b=a+stride
                tri=[[a,b,a+1],[a+1,b,b+1]]
                f.extend(tri if side==0 else [x[::-1] for x in tri])
    for row in range(n):
        for col in [0,n]:
            a=row*stride+col;b=a+stride
            f.extend([[a,a+offset,b],[b,a+offset,b+offset]])
    return np.array(v,dtype='f4'),np.array(f,dtype='u4')

def tube(points, radius, sides=6):
    points=np.array(points);v=[];f=[]
    for i,p in enumerate(points):
        tangent=points[min(i+1,len(points)-1)]-points[max(i-1,0)]
        tangent/=np.linalg.norm(tangent)
        normal=np.cross(tangent,[0,1,0]);normal/=np.linalg.norm(normal)
        bitangent=np.cross(tangent,normal)
        for j in range(sides):
            a=TAU*j/sides;v.append(p+radius*(math.cos(a)*normal+math.sin(a)*bitangent))
    for i in range(len(points)-1):
        for j in range(sides):
            a=i*sides+j;b=i*sides+(j+1)%sides;c=a+sides;d=b+sides
            f.extend([[a,c,b],[b,c,d]])
    return np.array(v,dtype='f4'),np.array(f,dtype='u4')

def normals(v,f):
    n=np.zeros_like(v);face=np.cross(v[f[:,1]]-v[f[:,0]],v[f[:,2]]-v[f[:,0]])
    for c in range(3):np.add.at(n,f[:,c],face)
    length=np.linalg.norm(n,axis=1,keepdims=True);invalid=length[:,0]<1e-9
    n[invalid]=v[invalid]-v.mean(axis=0)
    n/=np.maximum(np.linalg.norm(n,axis=1,keepdims=True),1e-15)
    return n

def quat(x=0,y=0,z=0):
    cx,sx=math.cos(x/2),math.sin(x/2);cy,sy=math.cos(y/2),math.sin(y/2);cz,sz=math.cos(z/2),math.sin(z/2)
    return [sx*cy*cz+cx*sy*sz,cx*sy*cz-sx*cy*sz,cx*cy*sz+sx*sy*cz,cx*cy*cz-sx*sy*sz]

class Asset:
    def __init__(self, silver):
        self.silver=silver;self.bin=bytearray();self.doc={'asset':{'version':'2.0','generator':'One Park offline volumetric cat sculpt'},'scene':0,'scenes':[{'nodes':[0]}],'nodes':[{'name':'LonghairCat','children':[]}],'meshes':[],'materials':[],'accessors':[],'bufferViews':[],'skins':[],'animations':[]}
        self.base=np.array([.66,.72,.81] if silver else [.91,.75,.53]);self.white=np.array([.98,.97,.92])
        self.coat=self.material('Painted fur',[1,1,1],roughness=.96)
        self.white_mat=self.material('Ivory',[.98,.97,.92],roughness=.9)
        self.pink=self.material('Rose nose',[.85,.35,.44],roughness=.45)
        self.inner=self.material('Velvet ear',[.94,.59,.60],roughness=1)
        self.black=self.material('Glossy pupil',[.018,.023,.035],roughness=.15)
        self.iris=self.material('Iris',[.22,.56,.62] if silver else [.66,.43,.16],roughness=.28)
        self.sparkle=self.material('Eye glint',[1,1,1],emissive=[.6,.6,.6],roughness=.1)
        self.mouth=self.material('Mouth',[.17,.045,.07],roughness=.8)
        self.whisker=self.material('Whisker',[.64,.62,.59],roughness=.9)

    def material(self,name,color,roughness=.8,emissive=None):
        m={'name':name,'pbrMetallicRoughness':{'baseColorFactor':[*color,1],'metallicFactor':0,'roughnessFactor':roughness}}
        if emissive:m['emissiveFactor']=emissive
        self.doc['materials'].append(m);return len(self.doc['materials'])-1

    def acc(self,array,kind,target=None):
        array=np.ascontiguousarray(array);self.bin.extend(b'\0'*((-len(self.bin))%4))
        view={'buffer':0,'byteOffset':len(self.bin),'byteLength':array.nbytes}
        if target:view['target']=target
        self.bin.extend(array.tobytes());self.doc['bufferViews'].append(view)
        component={'float32':5126,'uint32':5125,'uint16':5123,'uint8':5121}[str(array.dtype)]
        a={'bufferView':len(self.doc['bufferViews'])-1,'componentType':component,'count':len(array),'type':kind}
        if kind in ['VEC3','SCALAR']:
            values=array.reshape(len(array),-1);a['min']=values.min(axis=0).tolist();a['max']=values.max(axis=0).tolist()
        self.doc['accessors'].append(a);return len(self.doc['accessors'])-1

    def node(self,name,parent=0,pos=None,rotation=None,scale=None):
        n={'name':name};
        if pos is not None:n['translation']=pos
        if rotation is not None:n['rotation']=rotation
        if scale is not None:n['scale']=scale
        self.doc['nodes'].append(n);i=len(self.doc['nodes'])-1
        self.doc['nodes'][parent].setdefault('children',[]).append(i);return i

    def paint(self,v,kind):
        colors=np.tile(self.base,(len(v),1));x,y,z=v.T
        if kind=='head':
            bib=smooth(.015,-.065,y)*smooth(.025,.10,z)
            colors=colors*(1-bib[:,None])+self.white*bib[:,None]
            if self.silver:
                stripe=np.exp(-((np.sin(x*100)/.3)**2))*smooth(.03,.065,y)*smooth(.015,.085,z)*.24
                colors*=1-stripe[:,None]
        elif kind=='body':
            bib=smooth(.07,.16,z)*smooth(-.12,-.025,y)
            colors=colors*(1-bib[:,None])+self.white*bib[:,None]
        elif kind=='leg':
            bib=1-smooth(-.14,-.10,y);colors=colors*(1-bib[:,None])+self.white*bib[:,None]
        grain=np.sin(x*430+y*150+np.sin(z*125)*2)*np.sin(y*350-z*210)*.023
        colors=np.clip(colors+grain[:,None],0,1)
        return np.round(np.column_stack([colors,np.ones(len(v))])*255).astype('u1')

    def mesh(self,name,geometry,material,parent=0,pos=None,scale=None,paint=None,skin=None):
        v,f=geometry;attributes={'POSITION':self.acc(v,'VEC3',34962),'NORMAL':self.acc(normals(v,f),'VEC3',34962)}
        if paint:
            attributes['COLOR_0']=self.acc(self.paint(v,paint),'VEC4',34962)
            self.doc['accessors'][attributes['COLOR_0']]['normalized']=True
        if skin:
            indices,weights,skin_index=skin
            attributes['JOINTS_0']=self.acc(indices,'VEC4',34962);attributes['WEIGHTS_0']=self.acc(weights,'VEC4',34962)
        primitive={'attributes':attributes,'indices':self.acc(f.reshape(-1).astype('u2' if f.max()<65536 else 'u4'),'SCALAR',34963),'material':material}
        self.doc['meshes'].append({'name':name,'primitives':[primitive]})
        node=self.node(name,parent,pos=pos,scale=scale);self.doc['nodes'][node]['mesh']=len(self.doc['meshes'])-1
        if skin:self.doc['nodes'][node]['skin']=skin_index
        return node

    def animation(self,name,duration,pose):
        times=np.linspace(0,duration,round(duration*24)+1).astype('f4');input_acc=self.acc(times,'SCALAR')
        frames=[pose(float(t)) for t in times];animation={'name':name,'samplers':[],'channels':[]}
        for node,path in frames[0]:
            values=np.array([frame[(node,path)] for frame in frames],dtype='f4')
            output=self.acc(values,'VEC4' if path=='rotation' else 'VEC3')
            animation['samplers'].append({'input':input_acc,'output':output,'interpolation':'LINEAR'})
            animation['channels'].append({'sampler':len(animation['samplers'])-1,'target':{'node':node,'path':path}})
        self.doc['animations'].append(animation)

    def save(self,path):
        self.doc['buffers']=[{'byteLength':len(self.bin)}]
        raw=json.dumps(self.doc,separators=(',',':')).encode();raw+=b' '*((-len(raw))%4);self.bin.extend(b'\0'*((-len(self.bin))%4))
        payload=struct.pack('<II',len(raw),0x4e4f534a)+raw+struct.pack('<II',len(self.bin),0x004e4942)+self.bin
        path.write_bytes(struct.pack('<III',0x46546c67,2,12+len(payload))+payload)
        print(path.name,path.stat().st_size,'bytes',len(self.doc['animations']),'clips')

HEAD=sculpt('head');BODY=sculpt('body');LEG=sculpt('leg')

# 뒹굴 때 몸 가운데 높이 (옆으로 누운 몸 반폭)
ROLL_Y=.165

def build(silver):
    a=Asset(silver);body=a.node('CatBody',pos=[0,.22,0]);a.mesh('Sculpted torso',BODY,a.coat,body,paint='body')
    head=a.node('CatHead',pos=[0,.37,.145]);a.mesh('Sculpted face',HEAD,a.coat,head,paint='head')
    for s,label in [(-1,'L'),(1,'R')]:
        eye=a.node('Eye'+label,head,[s*.057,.013,.111])
        a.mesh('Iris'+label,surface(.030,.035,.017),a.iris,eye)
        a.mesh('Pupil'+label,surface(.021,.029,.012),a.black,eye,[0,0,.014])
        a.mesh('Glint'+label,surface(.007,.008,.004,10,14),a.sparkle,eye,[-.007,.012,.025])
        a.mesh('Small glint'+label,surface(.003,.003,.002,8,10),a.sparkle,eye,[.008,-.010,.025])
    a.mesh('Rose nose',surface(.017,.011,.012,12,20),a.pink,head,[0,-.023,.143])
    jaw=a.node('CatMouth',head,[0,-.064,.126],scale=[1,.025,1]);a.mesh('Open mouth',surface(.026,.022,.012),a.mouth,jaw)
    fangs=a.node('CatFangs',head,[0,-.061,.137],scale=[.001,.001,.001])
    for s in [-1,1]:a.mesh('Tooth',surface(.004,.009,.004,10,12),a.white_mat,fangs,[s*.013,0,0])
    ears=[]
    for s,label in [(-1,'L'),(1,'R')]:
        e=a.node('Ear'+label,head,[s*.085,.083,-.015],rotation=quat(z=-s*.18));ears.append((e,s))
        a.mesh('Ear shell'+label,ear(),a.coat,e,paint='ear')
        a.mesh('Inner ear'+label,ear(),a.inner,e,[0,.018,.026],scale=[.62,.64,.33])
        for i in range(3):
            points=[]
            for t in np.linspace(0,1,10):points.append([s*(.035+.088*t),-.045+(i-1)*.019*t,.139+.009*math.sin(t*math.pi)])
            a.mesh('Whisker'+label+str(i),tube(points,.001),a.whisker,head)
    legs=[]
    for s,front,label in [(-1,1,'FL'),(1,1,'FR'),(-1,-1,'BL'),(1,-1,'BR')]:
        leg=a.node('Leg'+label,pos=[s*.075,.177,front*.118]);legs.append((leg,front,s));a.mesh('Furry paw'+label,LEG,a.coat,leg,paint='leg')
    base=a.node('TailBase',body,[0,.035,-.18]);bones=[];parent=base
    for i in range(4):parent=a.node('Tail'+str(i),parent,[0,.08 if i else 0,0]);bones.append(parent)
    v=[];f=[];sides=24;rows=48
    for i in range(rows+1):
        t=i/rows;r=.018*(1-t)+.043*math.sin(math.pi*t)**.9
        for j in range(sides+1):
            angle=TAU*j/sides;grain=1+.035*math.sin(angle*7+t*40)
            v.append([r*math.cos(angle)*grain,.255+t*.35,-.18+r*.85*math.sin(angle)*grain])
    for i in range(rows):
        for j in range(sides):
            x=i*(sides+1)+j;y=x+sides+1;f.extend([[x,y,x+1],[x+1,y,y+1]])
    v=np.array(v,dtype='f4');f=np.array(f,dtype='u4')
    joint=np.clip((v[:,1]-.255)/.08,0,3);indices=np.zeros((len(v),4),dtype='u2');weights=np.zeros((len(v),4),dtype='f4')
    indices[:,0]=np.floor(joint);indices[:,1]=np.minimum(3,indices[:,0]+1);weights[:,1]=joint-np.floor(joint);weights[:,0]=1-weights[:,1]
    indices[weights==0]=0
    inverse=[]
    for i in range(4):
        matrix=np.eye(4,dtype='f4');matrix[1,3]=-(.255+i*.08);matrix[2,3]=.18;inverse.append(matrix.T.reshape(-1))
    a.doc['skins'].append({'name':'Continuous plume rig','joints':bones,'skeleton':bones[0],'inverseBindMatrices':a.acc(np.array(inverse,dtype='f4'),'MAT4')})
    tail_mesh=a.mesh('Skinned plume',(v,f),a.coat,paint='tail',skin=(indices,weights,0))
    a.doc['nodes'][0]['children'].remove(tail_mesh);a.doc['scenes'][0]['nodes'].append(tail_mesh)

    names=['stand','walk','run','sit','loaf','sleep','groom','stretch','meow','hop','hiss','hissWalk','hissBackstep','backstep','eat','petted']
    # 애정 동작 (A-3b, shared CAT_LOVE_ACTIONS): 기본 동작 자세(LOVE_BASE)를 깐 뒤 위에 덮어쓴다. 다른 고양이는 scripts/lib/cat-love-clips.mjs
    LOVE_BASE={'tailUpWalk':'walk','trotMeow':'walk','rub':'stand','rearMeow':'sit','purrSit':'sit','slowBlink':'sit','knead':'sit','headBump':'sit','roll':'loaf'}
    LOVE_DUR={'tailUpWalk':1.2,'trotMeow':.8,'rub':2.4,'rearMeow':2.2,'purrSit':3,'slowBlink':3,'knead':2,'headBump':1.6,'roll':3.2}
    for action in names+list(LOVE_BASE):
        duration=LOVE_DUR.get(action) or (1.0 if action=='eat' else 4.0 if action=='petted' else 1.2 if action in ['walk','hissWalk','hissBackstep','backstep'] else .65 if action=='run' else .45 if action=='hop' else 3.2)
        def pose(t,action=action,duration=duration):
            love=action;action=LOVE_BASE.get(action,action)
            hiss=action in ['hiss','hissWalk','hissBackstep'];back=action in ['hissBackstep','backstep']
            moving=action in ['walk','run','hissWalk','hissBackstep','backstep'];cautious=action in ['hissWalk','hissBackstep','backstep']
            sit=action in ['sit','groom','meow','petted'];low=action in ['sleep','loaf'];phase=t/duration*TAU
            sway=math.sin(phase);data={}
            # eat: crouched over a treat on the ground, nose down, small nibbles (three a second)
            eat=action=='eat';chew=max(0,math.sin(phase*3)) if eat else 0
            # petted: sits still and slowly pushes the head up into the hand, leaning one way then the other, eyes closed
            pet=action=='petted';lean=math.sin(phase) if pet else 0
            data[(0,'translation')]=[0,.10*max(0,math.sin(math.pi*t/duration)) if action=='hop' else 0,0]
            by=.13 if low else .19 if eat else .22;hy=.20 if low else .28 if action=='stretch' else .415 if sit else .20+.006*chew if eat else .37
            bp=-.3 if sit else .22 if action=='stretch' else -.10 if hiss else .20 if eat else 0
            data[(body,'translation')]=[0,by+(abs(sway)*.01 if moving else math.sin(phase)*.003),-.035 if sit else 0]
            data[(body,'rotation')]=quat(x=bp,z=.05*lean)
            data[(head,'translation')]=[0,hy,.13 if sit else .20 if eat else .145]
            data[(head,'rotation')]=quat(x=.35 if action=='sleep' else .75-.08*chew if eat else -.22-.08*(.5+.5*math.sin(phase*2)) if pet else -.16 if hiss else .16*sway if action=='groom' else 0,z=.16*lean if pet else .025*math.sin(phase))
            for leg,front,s in legs:
                swing=(.22 if cautious else .68 if action=='run' else .4)*math.sin(phase+(0 if s*front>0 else math.pi))*(-1 if back else 1) if moving else 0
                angle=-1.15 if sit and front<0 else -1.1 if action=='groom' and front>0 and s<0 else swing
                data[(leg,'translation')]=[s*.075,.07 if low or (sit and front<0) else .177,front*.118]
                data[(leg,'rotation')]=quat(x=angle)
                data[(leg,'scale')]=[1,.36 if low else 1,1]
            for i,bone in enumerate(bones):data[(bone,'rotation')]=quat(x=-(.35 if hiss else 1.45 if sit or low else .85) if i==0 else -.22,y=0,z=(.035 if hiss else .09)*math.sin(phase+i*.5))
            for ear_node,s in ears:data[(ear_node,'rotation')]=quat(x=-.35 if hiss else -.12 if pet else 0,z=-s*(.95 if hiss else .30 if pet else .18))
            blink=.08 if action=='sleep' or pet or math.cos(phase)>.985 else 1
            for label in ['L','R']:
                node=next(i for i,n in enumerate(a.doc['nodes']) if n['name']=='Eye'+label);data[(node,'scale')]=[1,blink,1]
            data[(jaw,'scale')]=[1,.85 if hiss else .7 if action=='meow' else .025+.35*chew if eat else .025,1]
            data[(fangs,'scale')]=[1,1,1] if hiss else [.001,.001,.001]
            if love!=action:love_pose(love,t/duration,data,by,hy)
            return data
        def eyes(data,k):
            for label in ['L','R']:
                node=next(i for i,n in enumerate(a.doc['nodes']) if n['name']=='Eye'+label);data[(node,'scale')]=[1,k,1]
        def tail_up(data,k,amount=1):
            # 꼬리를 곧게 세우고 끝을 앞으로 살짝 만다 (반가울 때)
            for i,bone in enumerate(bones):data[(bone,'rotation')]=quat(x=-.12*amount if i==0 else .14*amount*i,z=.05*math.sin(k*TAU+i*.5))
        def love_pose(love,k,data,by,hy):
            phase=k*TAU;pulse=lambda c,w:math.exp(-((k-c)/w)**2)
            if love in ['tailUpWalk','trotMeow']:
                tail_up(data,k);data[(head,'rotation')]=quat(x=-.15 if love=='trotMeow' else -.08)
                if love=='trotMeow':data[(jaw,'scale')]=[1,.025+.68*min(1,pulse(.2,.08)+pulse(.7,.08)),1]
            elif love=='rub':
                # 몸 비비기: 몸을 옆으로 기울여 밀고 볼을 옆으로 문지른다
                w=.5-.5*math.cos(phase);data[(body,'rotation')]=quat(z=.15*w);data[(head,'rotation')]=quat(y=.4*w,z=.35*w);tail_up(data,k,.9)
            elif love=='rearMeow':
                # 상체 들어 냐옹: 상체를 세우고 앞발을 가슴 앞으로 들어 올리고 고개를 들어 운다
                lift=smooth(0,.25,k)*(1-smooth(.8,1,k))
                # 몸통은 가운데를 축으로 도니, 세운 만큼 내려가는 엉덩이가 바닥에 닿도록 몸을 올린다
                data[(body,'rotation')]=quat(x=-.3-.4*lift);data[(body,'translation')]=[0,by+.1*lift,-.035]
                data[(head,'translation')]=[0,hy+.14*lift,.13-.02*lift];data[(head,'rotation')]=quat(x=-.25*lift)
                for leg,front,s in legs:
                    if front>0:data[(leg,'translation')]=[s*.07,.177+.16*lift,.118+.01*lift];data[(leg,'rotation')]=quat(x=-1.2*lift)
                data[(jaw,'scale')]=[1,.025+.68*min(1,pulse(.42,.07)+pulse(.6,.08)),1]
            elif love=='purrSit':
                # 골골송: 눈을 거의 감고 숨쉬듯 잘게 들썩이며 고개를 천천히 기울인다
                eyes(data,.25);data[(body,'translation')]=[0,by+.003*math.sin(phase*9),-.035];data[(head,'rotation')]=quat(x=.06,z=.12*math.sin(phase))
                for ear_node,s in ears:data[(ear_node,'rotation')]=quat(x=-.12,z=-s*.30)
            elif love=='slowBlink':
                d=smooth(.18,.35,k)*(1-smooth(.55,.72,k));eyes(data,1-.92*d);data[(head,'rotation')]=quat(x=.1*d)
            elif love=='knead':
                # 꾹꾹이: 앞발을 번갈아 들었다 눌러 바닥을 주무른다. 눈은 반쯤 감는다
                eyes(data,.5)
                for leg,front,s in legs:
                    if front>0:up=max(0,math.sin(phase*2+(0 if s<0 else math.pi)));data[(leg,'translation')]=[s*.075,.177+.035*up,.118+.012*up];data[(leg,'rotation')]=quat(x=-.5*up)
            elif love=='headBump':
                b=pulse(.28,.1)+pulse(.68,.1);data[(head,'rotation')]=quat(x=-.3*b,z=.2*b);data[(head,'translation')]=[0,hy+.01*b,.13+.02*b]
            elif love=='roll':
                # 배 보이며 뒹굴기: 식빵 자세를 몸 가운데(앞뒤 축) 둘레로 옆으로 굴리고 좌우로 흔든다. 머리·다리는 따로 떨어진 부품이라 같은 축으로 옮긴다
                r=1.2+.15*math.sin(phase*2);c,sn=math.cos(r),math.sin(r);cy=ROLL_Y
                around=lambda x,y,z:[x*c-(y-cy)*sn,cy+x*sn+(y-cy)*c,z]
                data[(body,'translation')]=around(0,cy,0);data[(body,'rotation')]=quat(z=r)
                data[(head,'translation')]=around(0,hy,.145);data[(head,'rotation')]=quat(z=r*.55,y=-.15)
                for leg,front,s in legs:data[(leg,'translation')]=around(s*.075,.07,front*.118);data[(leg,'rotation')]=quat(z=r,x=-.4 if front>0 else .3)
                for i,bone in enumerate(bones):data[(bone,'rotation')]=quat(x=-1.45 if i==0 else -.22,z=.12*math.sin(phase*2+i*.5))
        a.animation(action,duration,pose)
    a.doc['extras']={'license':'Original One Park asset','sculpt':'Unified isosurface with baked directional fur and vertex paint','animations':names+list(LOVE_BASE)}
    a.save(OUT/('longhair-cat-silver.glb' if silver else 'longhair-cat-cream.glb'))

OUT.mkdir(parents=True,exist_ok=True)
build(True);build(False)
