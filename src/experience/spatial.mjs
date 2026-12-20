// Three builds the mesh and the perspective projection. Rendering just the
// selected edges to the existing 2D surface avoids a GL context per thumbnail.
import {PerspectiveCamera,Matrix4,Vector3,Quaternion,Euler,IcosahedronGeometry,WireframeGeometry,TorusKnotGeometry} from "three"

export function spatialPainter(name,thumbnail,detail){
  const points=[],edges=[]
  const n=thumbnail?36:Math.round(68*detail)
  if(name==="CrystalShell"){
    const g=new IcosahedronGeometry(1.52,thumbnail?1:detail<1?2:3)
    const mesh=new WireframeGeometry(g)
    const coords=mesh.getAttribute("position")
    for(let i=0;i<coords.count;i+=2){
      points.push(new Vector3().fromBufferAttribute(coords,i),new Vector3().fromBufferAttribute(coords,i+1))
      edges.push([i,i+1,i%8])
    }
    mesh.dispose();g.dispose()
  } else if(name==="ArcKnot"){
    const sides=thumbnail?6:10
    const g=new TorusKnotGeometry(1.04,.36,n,sides,2,3)
    const coords=g.getAttribute("position")
    for(let i=0;i<=n;i++)for(let j=0;j<sides;j++){
      const v=i*sides+j
      points.push(new Vector3().fromBufferAttribute(coords,i*(sides+1)+j))
      if(i<n)edges.push([v,v+sides,j])
      if(i%3===0)edges.push([v,i*sides+(j+1)%sides,j])
    }
    g.dispose()
  }else{
    const cols=thumbnail?24:Math.ceil(38*detail)
    const rows=thumbnail?13:Math.ceil(24*detail)
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const k=j*cols+i
      points.push(new Vector3(-8+16*i/(cols-1),0,-4+7*j/(rows-1)))
      if(i>0)edges.push([k-1,k,j])
      if(j>0&&i%3===0)edges.push([k-cols,k,j])
    }
  }
  const projected=points.map(()=>new Vector3())
  const view=new PerspectiveCamera(54,1,.1,40)
  const transform=new Matrix4(),mvp=new Matrix4(),origin=new Vector3(),scale=new Vector3(),rotation=new Quaternion(),euler=new Euler()
  return ({ctx:c,width:w,height:h,colors:palette,time:t,dark,touchX,touchY,pulse,depth,turn})=>{
    const ridge=name==="GlassRidge"
    const min=Math.min(w,h)
    const colors=palette.length>1?palette:[palette[0],dark?"#86f0df":"#187db3"]
    const tilt=turn==="left"?-1:1
    view.aspect=w/h
    view.position.z=ridge?5.7:5
    view.updateProjectionMatrix();view.updateMatrixWorld()
    const size=(depth==="close"?1.52:depth==="far"?.87:1.17)*(ridge?1:Math.min(1,w/h))
    scale.set(size,size,ridge?1:size)
    const dx=(touchX-.5)*pulse,dy=(.5-touchY)*pulse
    if(ridge){
      origin.set(0,-.75+.18*Math.sin(.4*t),0)
      rotation.setFromEuler(euler.set(.19+dy*.19,dx*.18,.08*Math.sin(.25*t)))
    }else{
      origin.set(.85*dx+.23*Math.cos(.42*t),.75*dy+.22*Math.sin(.39*t),0)
      rotation.setFromEuler(euler.set(.38+.38*Math.sin(.45*t)+dy,.31*t*tilt+dx,.18*t*tilt))
    }
    transform.compose(origin,rotation,scale)
    mvp.multiplyMatrices(view.projectionMatrix,view.matrixWorldInverse).multiply(transform)
    const bg=c.createRadialGradient(w*.46,h*.5,min*.13,w*.46,h*.5,Math.max(w,h)*.85)
    bg.addColorStop(0,colors[0]+"10");bg.addColorStop(.53,colors[colors.length-1]+"47");bg.addColorStop(1,colors[Math.round(colors.length/2)-1]+"18")
    c.fillStyle=bg;c.fillRect(0,0,w,h)
    for(let i=0;i<points.length;i++){
      const p=points[i]
      if(ridge)p.y=.43*Math.sin(p.x*1.06+tilt*t*.7+p.z*.74)+.27*Math.cos(p.z*1.45-.67*t)+.12*Math.sin(p.x*2.1-p.z+t)
      const v=projected[i].copy(p).applyMatrix4(mvp)
      v.x=(v.x+1)*w/2;v.y=(1-v.y)*h/2
    }
    c.save();c.lineCap="round";c.globalCompositeOperation=dark?"screen":"multiply"
    // Batch edges into depth bands. The number of stroke calls is bounded.
    for(let layer=0;layer<7;layer++){
      c.beginPath()
      let count=0
      for(let i=0;i<edges.length;i++){
        const [a,b]=edges[i],p=projected[a],q=projected[b]
        const depthBand=Math.min(6,Math.max(0,Math.floor((.982-(p.z+q.z)/2)*135)))
        if(depthBand!==layer)continue
        if(p.x<0&&q.x<0||p.x>w&&q.x>w||p.y<0&&q.y<0||p.y>h&&q.y>h)continue
        c.moveTo(p.x,p.y);c.lineTo(q.x,q.y);count++
      }
      if(!count)continue
      const hue=colors[Math.round(layer*(colors.length-1)/6)]
      c.strokeStyle=hue;c.lineWidth=thumbnail?.68:1+layer*.15
      c.globalAlpha=(dark?.18:.10)+.072*layer;c.stroke()
      if(layer>=3&&!thumbnail){
        c.lineWidth=3+layer*.74;c.globalAlpha=.06*layer/4;c.stroke()
      }
    }
    if(!ridge)for(let i=0;i<projected.length;i+=7){
      const v=projected[i]
      if(v.z>.964)continue
      c.fillStyle=colors[i%colors.length]
      c.globalAlpha=.53
      c.beginPath();c.arc(v.x,v.y,thumbnail?.85:1.9,0,Math.PI*2);c.fill()
    }
    c.restore()
  }
}
