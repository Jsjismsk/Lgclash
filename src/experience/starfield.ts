import { randomStream,type Paint,type Original } from "./sceneTypes"
export function starfield(name:Original):Paint {
 const random=randomStream(8093)
 const tau=Math.PI*2
 const stars=Array.from({length:480},(_,i)=>({
   x:random(),y:random(),radius:Math.sqrt(random()),offset:random(),speed:.38+random()*.82,
   weight:.55+random()*1.6,channel:i,angle:random()*tau,
 }))
 const px=new Float32Array(480),py=new Float32Array(480)
 return ({ctx,width:w,height:h,colors,dark,time:t,touchX:x,touchY:y,pulse:p,detail,thumbnail})=>{
   const area=Math.max(w,h),unit=Math.min(w,h)
   const cx=w*(.5+(x-.5)*.55*p),cy=h*(.48+(y-.48)*.55*p)
   const count=Math.floor((thumbnail?52:name==="StarWeave"?105:260)*detail)
   const center=ctx.createRadialGradient(cx,cy,0,cx,cy,.72*area)
   center.addColorStop(0,colors[0]+(dark?"47":"2c"))
   center.addColorStop(.55,colors[colors.length-1]+(dark?"2a":"16"))
   center.addColorStop(1,colors[Math.floor(colors.length/2)]+"06")
   ctx.fillStyle=center;ctx.fillRect(0,0,w,h)
   ctx.lineCap="round"
   if(name==="WarpBloom"){
     for(let i=0;i<(thumbnail?7:15);i++){
       const v=(i/(thumbnail?7:15)+t*.088)%1
       const r=(.045+v*v*.69)*area
       const offset=t*.18+i*2.4
       ctx.globalAlpha=(1-v)*.31
       ctx.strokeStyle=colors[i%colors.length]
       ctx.lineWidth=thumbnail?.42:1.05
       ctx.beginPath()
       ctx.ellipse(cx+(w*.5-cx)*v,cy+(h*.5-cy)*v,r*(1+p*.24),r*.88,t*.25+v,offset,offset+tau*.62)
       ctx.stroke()
     }
     const z=ctx.createRadialGradient(cx,cy,unit*.02,cx,cy,unit*.38)
     z.addColorStop(0,colors[0]+"00")
     z.addColorStop(.25,colors[0]+"62")
     z.addColorStop(.57,colors[Math.floor(colors.length*.66)]+"32")
     z.addColorStop(1,colors[colors.length-1]+"00")
     ctx.fillStyle=z;ctx.globalAlpha=1;ctx.fillRect(0,0,w,h)
   }
   const a=.2*Math.cos(t*.15)
   for(let i=0;i<count;i++){
    const s=stars[i]
    const color=colors[s.channel%colors.length]
    ctx.fillStyle=ctx.strokeStyle=color
    const size=s.weight*(thumbnail?.45:1)
    if(name==="WarpBloom"){
      const u=(s.offset+t*.135*s.speed)%1
      const r=area*(.032+u*u*.72)*(1+p*.18)
      const angle=s.angle+.1*Math.sin(t*.135)+u*.14
      const dx=Math.cos(angle),dy=Math.sin(angle)
      const length=area*(.004+u*u*(.052+.16*p))*s.speed
      ctx.globalAlpha=(.29+.55*u)*(.85+.15*Math.sin(t+s.angle))
      ctx.lineWidth=Math.max(.55,size*(.45+u))
      ctx.beginPath();ctx.moveTo(cx+r*dx,cy+r*dy)
      ctx.lineTo(cx+(r+length)*dx,cy+(r+length)*dy);ctx.stroke()
    }else if(name==="OrbitDrift"){
      const r=(.12+s.radius*.57)*area
      const angle=s.angle+t*.14*(1.2-s.radius*.8)+p*.15
      const u=r*Math.cos(angle),v=r*Math.sin(angle)*.38
      const tilt=a-.6+s.radius*.58
      const dx=cx+u*Math.cos(tilt)-v*Math.sin(tilt),dy=cy+u*Math.sin(tilt)+v*Math.cos(tilt)
      ctx.globalAlpha=.22+.5*s.radius
      if(i%9===0){
        ctx.beginPath();ctx.ellipse(cx,cy,r,r*.38,tilt,angle-.23-s.offset*.7,angle)
        ctx.lineWidth=thumbnail?.4:.65;ctx.globalAlpha=.25;ctx.stroke()
      }
      ctx.beginPath();ctx.arc(dx,dy,size*(.72+.45*Math.sin(angle)),0,tau);ctx.fill()
    }else{
      px[i]=w*s.x+unit*.06*Math.sin(s.angle+t*s.speed*.23)
      py[i]=h*s.y+unit*.07*Math.cos(t*.16+s.angle*2)
      const span=unit*(thumbnail?.25:.21)
      const dx=px[i]-x*w,dy=py[i]-y*h
      const pull=Math.max(0,1-Math.hypot(dx,dy)/span)*p*.75
      px[i]-=dx*pull;py[i]-=dy*pull
      ctx.globalAlpha=.7
      ctx.beginPath();ctx.arc(px[i],py[i],size*(1+pull*.6),0,tau);ctx.fill()
      let linked=0
      for(let j=i-1;j>=0&&linked<3;j--){
        const dist=(px[j]-px[i])**2+(py[j]-py[i])**2
        if(dist>=span*span)continue
        linked++
        ctx.globalAlpha=(1-dist/(span*span))*.44
        ctx.lineWidth=thumbnail?.45:.85;ctx.beginPath();ctx.moveTo(px[i],py[i]);ctx.lineTo(px[j],py[j]);ctx.stroke()
      }
    }
   }
   if(p>0.015){
    ctx.strokeStyle=colors[0];ctx.lineWidth=1.2
    for(let k=0;k<3;k++){
      ctx.globalAlpha=p*(.57-k*.14)
      ctx.beginPath();ctx.arc(x*w,y*h,unit*(1-p)*(.66-k*.12)+4,0,tau);ctx.stroke()
    }
   }
   ctx.globalAlpha=1
 }
}
