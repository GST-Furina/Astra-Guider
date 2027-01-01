import test from "node:test";
import assert from "node:assert/strict";
import { glassDefaults, glassOptions, lensPixels, lightDefaults, lightPosition, modules } from "../src/core/prism.ts";
import { worldToScreen } from "../src/core/camera.ts";
import { atAnchor, approachScale, arrowRange, cueForTurn, interpolateView, releaseDistance,
  response, restoreDuration, shortTurn } from "../src/core/flight-camera.ts";

const view={w:1200,h:750},ship={x:3,y:-5};
const near=(a:number,b:number)=>assert.ok(Math.abs(a-b)<1e-7,`${a} != ${b}`);

test("玻璃预设按模块保留关闭值，损坏的设置不能篡改其他模块或默认值",()=>{
  assert.deepEqual(glassOptions(null),glassDefaults);
  for(const key of modules){
    assert.deepEqual(glassOptions({[key]:false,level:NaN,reflection:"false",unknown:true}),
      {...glassDefaults,[key]:false});
  }
  assert.deepEqual(glassOptions({level:3,opacity:4,radius:92,bounce:-3,glow:67.9,spring:false}),
    {...glassDefaults,level:2,opacity:35,radius:80,bounce:0,glow:68,spring:false});
});

test("局部光亮独立于靠近范围，旧预设和非法色值回落到安全默认值",()=>{
  assert.deepEqual(glassOptions({reflection:false,radius:60}),{...glassDefaults,reflection:false,radius:60});
  for(const lightColor of ["red","#fff","#ffffff00","#114466; color: red","",3,null]){
    assert.equal(glassOptions({lightColor}).lightColor,lightDefaults.lightColor);
  }
  const p=glassOptions({lightColor:"#BBAA00",lightRadius:999,lightStrength:-2,lightSoftness:Infinity,radius:30,dock:false});
  assert.equal(p.lightColor,"#bbaa00");
  assert.equal(p.lightRadius,160);assert.equal(p.lightStrength,0);assert.equal(p.lightSoftness,lightDefaults.lightSoftness);
  assert.deepEqual(Object.assign(p,lightDefaults),{...glassDefaults,radius:30,dock:false});
});

test("局部光亮按鼠标两轴定位，缩放后保持对齐，相邻按钮不吸附到边角",()=>{
  const rect={left:100,top:20,width:200,height:500};
  assert.deepEqual(lightPosition(220,400,rect,200,500),[120,380]);
  assert.deepEqual(lightPosition(120,100,rect,100,250),[10,40]);
  assert.deepEqual(lightPosition(91,15,rect,200,500),[-9,-5]);
});

test("圆角折射只弯折边缘，中心保持中性，左右与上下方向对称",()=>{
  const w=90,h=44,p=lensPixels(w,h,22);
  const pixel=(x:number,y:number)=>Array.from(p.slice((w*y+x)*4,(w*y+x+1)*4));
  assert.equal(p.length,w*h*4);
  assert.deepEqual(pixel(44,21),[128,128,0,255]);
  assert.ok(pixel(0,21)[0]>128&&pixel(44,0)[1]>128);
  assert.equal(pixel(0,21)[0]+pixel(w-1,21)[0],256);
  assert.equal(pixel(44,0)[1]+pixel(44,h-1)[1],256);
});

test("跟随恢复时跨过正负 π 走短弧，缩放和倾角变化不甩开舰标",()=>{
  const pose={cx:0,cy:0,angle:Math.PI-.09,scale:210,tilt:.15};
  const a=atAnchor(pose,view,ship,{x:150,y:320});
  const b=atAnchor({...pose,scale:840,angle:.09-Math.PI,tilt:.96},view,ship,{x:650,y:420});
  near(shortTurn(b.angle!-a.angle!),.18);
  const middle=interpolateView(a,b,view,ship,.5),p=worldToScreen(middle,view,ship);
  near(middle.scale,420);near(middle.angle!,Math.PI);near(p.x,400);near(p.y,370);
  assert.deepEqual(interpolateView(a,b,view,ship,1),b);
  assert.deepEqual(interpolateView(a,b,view,ship,0),a);
});

test("跟随阻尼与帧率无关，拖动阈值及找回时间均有上下限",()=>{
  near(1-response(1/30,7),(1-response(1/60,7))**2);
  near(response(-1,7),0);near(response(5,7),response(.1,7));
  assert.equal(releaseDistance({w:180,h:350}),44);
  assert.equal(releaseDistance({w:4096,h:2160}),112);
  assert.equal(restoreDuration({cx:ship.x,cy:ship.y,scale:20},view,ship),300);
  assert.equal(restoreDuration({cx:0,cy:0,scale:2000},view,ship),790);
});

test("系内接近放大逐渐开启，短航段封顶，远距离仍能辨认目的地",()=>{
  assert.equal(approachScale(.45,100,800),1);
  assert.ok(approachScale(.72,100,800)>1&&approachScale(.72,100,800)<7.2);
  near(approachScale(1,0,800),7.2);
  near(approachScale(1,1e6,400),2.1);
});

test("按屏幕坐标判断直行、左右转和折返",()=>{
  const a={x:0,y:0},b={x:40,y:0};
  assert.equal(cueForTurn(a,b,{x:80,y:1}),"ahead");
  assert.equal(cueForTurn(a,b,{x:40,y:-1}),"left");
  assert.equal(cueForTurn(a,b,{x:40,y:1}),"right");
  assert.equal(cueForTurn(a,b,a),"reverse");
});

test("长航线仅绘制视口中的箭头，支持反向、垂直和屏外航段",()=>{
  const v={w:100,h:80};
  assert.deepEqual(arrowRange({x:200,y:50},{x:-200,y:50},v,0),{lo:.25,hi:.5});
  assert.deepEqual(arrowRange({x:80,y:-40},{x:80,y:120},v,0),{lo:.25,hi:.75});
  assert.equal(arrowRange({x:-50,y:-40},{x:-50,y:120},v),null);
  assert.equal(arrowRange({x:110,y:100},{x:200,y:120},v,0),null);
})
