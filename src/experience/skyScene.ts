import {randomStream,type Original,type Paint} from "./sceneTypes.ts"

const tau=Math.PI*2
const wrap=(value:number)=>value-Math.floor(value)

export function skyScene(name:Original):Paint|undefined {
 if(!["FluxField","PrismRose","MeteorRain"].includes(name))return
 const random=randomStream(6712)
 const stars=Array.from({length:224},(_,i)=>({
   seed:random(),offset:random(),layer:i%3,weight:.48+random()*.9,angle:random()*tau,
 }))
 return ({ctx:c,width:w,height:h,dark,colors,time,detail,thumbnail,direction,contrast,turn,depth,pulse,touchX,touchY})=>{
   const short=Math.min(w,h),long=Math.hypot(w,h)
   const scale=depth==="close"?1.22:depth==="far"?.78:1
   const t=time*(turn==="left"?-1:1)
   const cx=w*(.5+(touchX-.5)*pulse*.7),cy=h*(.46+(touchY-.46)*pulse*.7)
   const tone=(i:number)=>colors[i%colors.length]
   c.save()
   const sky=c.createRadialGradient(cx,cy,0,cx,cy,long*.66)
   sky.addColorStop(0,tone(1)+(dark?"3c":"1f"))
   sky.addColorStop(.36,tone(0)+(dark?"28":"25"))
   sky.addColorStop(.71,tone(4)+"18")
   sky.addColorStop(1,tone(5)+"0c")
   c.fillStyle=sky
   c.fillRect(0,0,w,h)
   c.globalCompositeOperation=dark?"screen":"multiply"
   c.lineJoin="round"
   c.lineCap="round"
   const alpha=(v:number)=>{c.globalAlpha=Math.min(1,v*contrast*(dark?1:.83))}
   const glow=(x:number,y:number,radius:number,color:string,strength:number)=>{
     const gradient=c.createRadialGradient(x,y,0,x,y,radius)
     gradient.addColorStop(0,color+"dc")
     gradient.addColorStop(.16,color+"64")
     gradient.addColorStop(1,color+"00")
     alpha(strength)
     c.fillStyle=gradient
     c.fillRect(x-radius,y-radius,radius*2,radius*2)
   }
   if(name==="MeteorRain"){
     const a=direction-.47
     const count=Math.min(stars.length,Math.ceil(detail*(thumbnail?37:142)))
     glow(w*.72,h*.18,short*.7,tone(3),.54)
     glow(w*.08,h*.78,short*.93,tone(6),.43)
     const sign=turn==="left"?-1:1
     const u=sign*Math.sin(a),v=sign*Math.cos(a)
     const distance=long*.3*pulse
     for(let i=0;i<count;i++){
       const star=stars[i],speed=(1+star.layer)*star.weight*.056*scale
       const x=wrap(star.seed+time*speed*u*long/w)*w
       const y=wrap(star.offset+time*speed*v*long/h)*h
       const dx=x-touchX*w,dy=y-touchY*h
       const q=distance/Math.max(short*.14,Math.hypot(dx,dy))
       const a1=x+dx*q,b1=y+dy*q
       const length=short*speed*(.29+star.layer*.15+pulse*.34)
       const width=Math.max(.55,short*.00115*star.weight*(star.layer+1)*scale)
       const shine=.54+.46*Math.sin(star.angle+t*1.26)
       c.strokeStyle=tone(i)
       c.lineWidth=width
       alpha(.19+.28*shine)
       c.beginPath();c.moveTo(a1,b1);c.lineTo(a1-u*length,b1-v*length);c.stroke()
       c.lineWidth=width*.6
       alpha(.11+.18*shine)
       c.beginPath();c.moveTo(a1-u*length,b1-v*length);c.lineTo(a1-u*length*2.12,b1-v*length*2.12);c.stroke()
       c.fillStyle=tone(i)
       alpha(.48+.39*shine)
       c.beginPath();c.arc(a1,b1,width*1.06,0,tau);c.fill()
       if(star.layer===2&&i%7===0)glow(a1,b1,width*9,tone(i),.75)
     }
   }else if(name==="FluxField"){
     c.translate(cx,cy);c.rotate(direction+Math.sin(t*.42)*.31-.24)
     const offset=short*scale*(.32+.04*Math.sin(t*.74)+pulse*.052)
     const skew=short*.16*Math.sin(t*.42)
     const rows=Math.max(7,Math.ceil((thumbnail?10:26)*detail))
     const ink=c.createLinearGradient(-offset,0,offset,0)
     colors.forEach((color,i)=>ink.addColorStop(i/(colors.length-1),color))
     c.strokeStyle=ink
     for(const side of [-1,1]){
      for(let j=0;j<rows;j++){
        const u=(j+.28)/rows
        const reach=long*side*(u*u*.96+.022)
        const bend=long*(u*u*.56+Math.sin(t*.31+u*tau)*.04)
        const s=Math.sin(u*tau+t*.64)
        const x1=-offset-bend,x2=offset+bend
        const y1=reach*(.82+.26*s),y2=reach*(.82-.26*s)
        c.lineWidth=Math.max(.52,short*(j%7?.0016:.004))
        alpha((1-u*.47)*(.46+.18*s))
        c.beginPath();c.moveTo(-offset,skew);c.bezierCurveTo(x1,y1,x2,y2,offset,-skew);c.stroke()
        const a=wrap(.1*t+stars[j].offset+side*.24),b=1-a
        const x=-b*b*b*offset+3*b*b*a*x1+3*b*a*a*x2+a*a*a*offset
        const y=(b*b*b-a*a*a)*skew+3*b*b*a*y1+3*b*a*a*y2
        c.fillStyle=tone(j)
        alpha(.8)
        c.beginPath();c.arc(x,y,Math.max(.75,short*.0038)*stars[j].weight,0,tau);c.fill()
      }
     }
     glow(-offset,skew,short*.34,tone(0),.94)
     glow(offset,-skew,short*.34,tone(colors.length-1),.98)
   }else{
     c.translate(cx,cy)
     c.rotate(direction+t*.035)
     const layers=Math.max(3,Math.round((thumbnail?4:7)*detail))
     const petals=thumbnail?9:12
     const arc=tau/petals
     const base=short*.68*scale
     for(let layer=layers;layer>0;layer--){
       const u=layer/layers
       const k=layer%2?1:-1
       const phase=t*.22*k+layer*.34
       const sweep=.77+.12*Math.cos(t*.64+u*4)+pulse*.15
       const root=base*Math.pow(u,1.32)
       const height=root*(sweep+.24)
       const wide=root*.24*(.88+.24*Math.sin(phase))
       c.save()
       c.rotate(phase)
       const glass=c.createLinearGradient(0,-height,0,-root*.31)
       glass.addColorStop(0,tone(layer)+"a0")
       glass.addColorStop(.26,tone(layer+2)+"40")
       glass.addColorStop(.74,tone(layer+1)+"16")
       glass.addColorStop(1,tone(layer+3)+"80")
       for(let i=0;i<petals;i++){
         c.rotate(arc)
         c.beginPath()
         c.moveTo(0,-root*.2)
         c.lineTo(-wide,-root*.68)
         c.lineTo(0,-height)
         c.lineTo(wide,-root*.7)
         c.closePath()
         c.fillStyle=glass
         alpha((.75-.25*u)*(i%2?.68:1))
         c.fill()
         c.lineWidth=Math.max(.4,short*.0017)
         c.strokeStyle=tone(layer+i)
         alpha(.37)
         c.stroke()
         c.beginPath()
         c.moveTo(0,-height)
         c.lineTo(0,-root*.22)
         alpha(.23);c.stroke()
         if(!thumbnail&&layer%2===0){
           alpha(.74)
           c.beginPath();c.arc(0,-height,Math.max(.75,short*.0025),0,tau)
           c.fillStyle=tone(i);c.fill()
         }
       }
       c.restore()
     }
     glow(0,0,short*.26,tone(3),.95)
   }
   c.restore()
 }
}
