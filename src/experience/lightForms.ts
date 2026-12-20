import type { Original,Paint } from "./sceneTypes"

export function lightForms(name:Original):Paint|undefined {
  if(!["PrismTide","SolarLens","VeilArc"].includes(name))return
  const tau=Math.PI*2
  return ({ctx:c,width:w,height:h,colors:palette,dark,time:t,detail,thumbnail,touchX,touchY,pulse,direction,contrast})=>{
    const a=Math.max(w,h),s=Math.min(w,h),n=Math.floor((thumbnail?12:32)*detail)
    const colors=palette.length>1?palette:[palette[0],dark?"#55ebd5":"#47a6cc",dark?"#fe947a":"#c97534"]
    const stop=(i:number)=>colors[i%colors.length]
    const cx=w*(.52+.19*Math.sin(t*.25)+(touchX-.52)*pulse*.63)
    const cy=h*(.41+.15*Math.cos(t*.34)+(touchY-.41)*pulse*.68)
    const atmosphere=c.createRadialGradient(cx,cy,0,cx,cy,a*.85)
    atmosphere.addColorStop(0,stop(1)+"53")
    atmosphere.addColorStop(.55,stop(colors.length-1)+"30")
    atmosphere.addColorStop(1,stop(0)+"08")
    c.fillStyle=atmosphere;c.globalAlpha=contrast;c.fillRect(0,0,w,h)
    c.save()
    c.translate(cx,cy)
    c.rotate(direction)
    c.globalCompositeOperation=dark?"screen":"multiply"
    if(name==="SolarLens"){
      const r=s*(.24+.06*Math.sin(t*.66)+pulse*.11)
      const core=c.createRadialGradient(0,0,r*.66,0,0,r*1.64)
      core.addColorStop(0,stop(2)+"00")
      core.addColorStop(.28,stop(1)+"24")
      core.addColorStop(.37,stop(3)+"bd")
      core.addColorStop(.4,stop(0)+"1a")
      core.addColorStop(1,stop(0)+"00")
      c.fillStyle=core;c.fillRect(-a,-a,a*2,a*2)
      for(let i=0;i<n*2;i++){
        const u=i/(n*2),angle=t*.32+u*tau
        c.beginPath()
        const radius=r*(1+.12*Math.sin(u*13+t*.58))
        const reach=.24+.16*Math.cos(i*1.8+t)
        c.ellipse(0,0,radius,radius*(1.23+.23*Math.sin(t*.8)),angle,0,reach*tau)
        c.strokeStyle=stop(i)
        c.lineWidth=i%5?Math.max(.5,s*.002):s*.012
        c.globalAlpha=contrast*(i%5?.41:.105)
        c.stroke()
      }
      for(let i=1;i<=4;i++){
        c.globalAlpha=contrast*.22/i
        c.beginPath();c.arc(0,0,r*(1+i*.24+pulse*.27),0,tau);c.stroke()
      }
    }else if(name==="PrismTide"){
      for(let i=n-1;i>=0;i--){
        const u=i/(n-1),wave=t*.45+u*2.7
        const y=a*(u-.5)*.64
        c.beginPath()
        c.moveTo(-1.4*a,y-a*.42)
        c.bezierCurveTo(-a*.52,a*(Math.sin(wave)*.91+u*.14),a*(.12+.24*Math.cos(wave*1.1)),a*(Math.cos(wave)*.56+pulse*.27),a*1.3,y+a*.26)
        const band=c.createLinearGradient(-a*.63,y,a*.52,y+a*.27)
        band.addColorStop(0,stop(2)+"00")
        band.addColorStop(.24,stop(Math.floor(u*colors.length)))
        band.addColorStop(.58,stop(Math.floor((1-u)*colors.length)))
        band.addColorStop(.9,stop(1))
        band.addColorStop(1,stop(0)+"00")
        c.strokeStyle=band
        c.globalAlpha=(i%4?.115:.29)*contrast
        c.lineWidth=i%4?s*.075:Math.max(.9,s*.0026)
        c.stroke()
      }
    }else{
      c.rotate(-.29)
      for(let i=0;i<n;i++){
        const u=i/(n-1)
        const x=a*(u-.5)*1.32
        const y=Math.sin(t*.62+u*6.4)*s*.17
        const fall=s*(.14+.21*Math.sin(u*8+t*.34))
        const glow=c.createLinearGradient(x,-a*.72,x,y+fall)
        glow.addColorStop(0,stop(0)+"00")
        glow.addColorStop(.62,stop(Math.floor(u*colors.length))+"8a")
        glow.addColorStop(.96,stop(colors.length-1))
        glow.addColorStop(1,stop(1)+"00")
        c.fillStyle=glow
        c.beginPath();c.moveTo(x-a*.23,-a*.96)
        c.quadraticCurveTo(x+a*.2,-a*.5,x,y+fall)
        c.lineTo(x+a*(.04+pulse*.014),y+fall)
        c.quadraticCurveTo(x+a*.25,-a*.46,x+a*.09,-a*.96)
        c.closePath();c.globalAlpha=.18*contrast;c.fill()
      }
    }
    c.restore()
    c.globalAlpha=1
  }
}
