/* Plot helper for actual captured PCM and modem per-symbol energy traces. */
(function (root) {
  'use strict';
  function drawGrid(context, rect, dpr, labels, color='#e8ede4') {
    const {width:w,height:h}=rect;
    const left=32,right=w-8,top=8,bottom=h-20;
    context.setTransform(dpr,0,0,dpr,0,0);
    context.clearRect(0,0,w,h);
    context.font=(root.innerWidth<=620?'10px':'9px')+' Consolas, monospace';
    context.strokeStyle=color;context.lineWidth=1;
    for(let i=0;i<=4;i++){
      const y=top+(bottom-top)*i/4;
      context.beginPath();context.moveTo(left,y);context.lineTo(right,y);context.stroke();
    }
    for(let i=0;i<=4;i++){
      const x=left+(right-left)*i/4;
      context.beginPath();context.moveTo(x,top);context.lineTo(x,bottom);context.stroke();
      if(labels){context.fillStyle='#65735f';context.textAlign=i===0?'left':i===4?'right':'center';context.textBaseline='bottom';context.fillText(labels(i),x,h-3);}
    }
    return {left,right,top,bottom};
  }
  function prepare(canvas){
    const rect=canvas.getBoundingClientRect();
    const dpr=Math.min(root.devicePixelRatio||1,2);
    const width=Math.max(1,Math.round(rect.width*dpr)),height=Math.max(1,Math.round(rect.height*dpr));
    if(canvas.width!==width)canvas.width=width;
    if(canvas.height!==height)canvas.height=height;
    return {context:canvas.getContext('2d'),rect:{width:rect.width,height:rect.height},dpr};
  }
  function waveform(canvas,samples,sampleRate){
    const {context:ctx,rect,dpr}=prepare(canvas),g=drawGrid(ctx,rect,dpr,i=>(samples.length/sampleRate*i/4).toFixed(2)+'s');
    const mid=(g.top+g.bottom)/2,scale=(g.bottom-g.top)/2;
    ctx.strokeStyle='#628d68';ctx.lineWidth=1;
    const columns=Math.max(1,Math.floor(g.right-g.left));ctx.beginPath();
    for(let col=0;col<columns;col++){
      const start=Math.floor(col*samples.length/columns),end=Math.max(start+1,Math.floor((col+1)*samples.length/columns));
      let min=1,max=-1;for(let i=start;i<end&&i<samples.length;i++){min=Math.min(min,samples[i]);max=Math.max(max,samples[i]);}
      ctx.moveTo(g.left+col+.5,mid-max*scale);ctx.lineTo(g.left+col+.5,mid-min*scale);
    }
    ctx.stroke();
  }
  function energy(canvas,trace){
    const {context:ctx,rect,dpr}=prepare(canvas);
    const maxTime=trace.length?trace[trace.length-1].timeSeconds:1;
    const labels=i=>(maxTime*i/4*1000).toFixed(0)+'ms';
    const g=drawGrid(ctx,rect,dpr,labels);
    let max=1e-12;for(const item of trace)max=Math.max(max,item.e1200,item.e2200);
    const floor=Math.max(max*1e-5,1e-12);
    const y=value=>g.bottom-(Math.log10(Math.max(floor,value)/floor)/Math.log10(max/floor||1))*(g.bottom-g.top);
    for(const [key,color] of [['e1200','#507e5c'],['e2200','#bb8f47']]){
      ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=1.15;
      trace.forEach((item,index)=>{const x=g.left+(g.right-g.left)*item.timeSeconds/(maxTime||1);const py=y(item[key]);if(index===0)ctx.moveTo(x,py);else ctx.lineTo(x,py);});ctx.stroke();
    }
  }
  root.WLCapturePlot=Object.freeze({waveform,energy});
})(globalThis);
