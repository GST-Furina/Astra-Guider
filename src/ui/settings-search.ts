// Stable targets, including controls whose dialogs do not yet exist at startup.
// Opening a search result never changes the value or runs a destructive command.
type Entry = [string,string,string,string?];
const system:Entry[]=[
  ["[data-worm-view]","虫洞穿越","Wormhole","星图流光 快速掠过 引力环 黑洞 worm"],
  ["[data-fold-view]","舰载跃迁","Ship jump","折跃 快速跃迁 冰蓝压缩 fold warp"],
  ["preview-worm","试播虫洞穿越","Preview wormhole"],["preview-fold","试播跃迁","Preview jump"],
  ["corner-cog","左下角呼出齿轮","Corner shortcut","设置图标 隐藏齿轮"],
  ["dock-position","Dock 位置","Dock position","底栏 水泡 居中 左下 右下"],
  ["reset-island","复位灵动岛","Reset island","灵动岛位置"],
  ["unit","距离单位","Distance units","公里 光年 km ly"],
  ["ship-size","星舰大小","Ship size","飞船尺寸"],["idle-map","首页空闲显示","Idle map","静谧 待机 工具栏 首页设置"],
  ["[data-palette]","外观与主题","Appearance & theme","深色 浅色 深蓝 跟随系统 配色 light dark blue palette"],
  ["reset-look","恢复默认浅色","Restore default light","重置外观"],
  ["remove-wall","移除壁纸","Remove wallpaper"],
  ["wallpaper","壁纸","Wallpaper","背景 墙纸 background"],["import-wall","导入图片或视频","Import wallpaper","视频壁纸"],
  ["wall-fit","壁纸显示方式","Wallpaper fit","填充 拉伸 适应"],
  ["transparency","面板透明度","Panel transparency"],["visibility","壁纸可见度","Wallpaper visibility"],
  ["blur","壁纸模糊","Wallpaper blur","背景模糊"],["edge","边框强度","Border intensity"],
  ["look-motion","页面动效","Page motion","动效 简洁 灵动 减少动画 关闭动画"],
  ["motion-custom","自定义动效","Custom motion"],["tempo","转场速度","Transition speed"],
  ["elastic","弹性强度","Elasticity"],["shine","光影强度","Highlights"],["drift","星环巡航速度","Orbit speed"],
  ["spatial","空间动效","Spatial effects"],["motion-preview","预览动效","Preview motion"],
  ["glass-level","液态玻璃","Liquid glass","玻璃强度 明显 轻柔 关闭玻璃"],
  ["glass-bar","应用栏玻璃","App bar glass"],["glass-dock","Dock 栏玻璃","Dock glass","doc 底栏 程序坞"],
  ["glass-island","灵动岛玻璃","Island glass"],["glass-flight","航行栏玻璃","Flight bar glass","航行底栏"],
  ["glass-edge","边缘控件玻璃","Edge controls"],["glass-panels","大型面板玻璃","Panel glass"],
  ["glass-buttons","按钮玻璃","Button glass"],["glass-search","搜索与浮窗玻璃","Search & popovers"],
  ["glass-refraction","边缘折射","Rim refraction"],["glass-reflection","局部光亮","Pointer lighting","鼠标局部光亮 跟随鼠标 动态反射 局部高光 光斑 悬停发光 reflection spotlight"],
  ["glass-lightColor","光亮颜色","Light color","局部光亮颜色 鼠标发光颜色 光斑颜色 光晕颜色"],
  ["glass-lightRadius","光亮半径","Light radius","局部光亮范围 光斑半径 光斑大小 鼠标发光范围"],
  ["glass-lightStrength","光亮强度","Light intensity","局部光亮强度 鼠标亮度 光斑亮度"],
  ["glass-lightSoftness","边缘柔和度","Light softness","局部光亮柔和度 光斑羽化 光亮柔和度"],
  ["glass-light-reset","恢复默认光亮","Reset pointer lighting","恢复局部光亮默认 重置光斑 重置局部光亮"],
  ["glass-environment","航行环境光","Ambient tint"],["glass-spring","弹性反馈","Elastic feedback"],
  ["glass-opacity","底色浓度","Glass opacity","玻璃透明度"],["glass-glow","边缘高光","Rim light"],
  ["glass-radius","靠近范围","Proximity","鼠标悬停范围 感应范围"],["glass-bounce","按压弹性","Bounce","回弹"],
  ["glass-presets","玻璃预设","Glass presets","保存预设 切换预设 个人预设"],
  ["glass-name","新预设名称","Preset name"],["glass-reset","恢复默认玻璃","Restore glass defaults"],
  ["pointer-near","附近可点击项发光","Nearby highlights","悬停 靠近反馈 鼠标发光"],
  ["pointer-normal","常规指针","Default pointer","鼠标 光标 Windows cursor"],
  ["pointer-action","可点击项指针","Clickable pointer","鼠标 链接"],
  ["pointer-drag","拖动与抓取指针","Drag pointer","拖拽 鼠标 十字夹 抓手"],
  ["pointer-file","导入指针","Import pointer","鼠标 光标 cur ico gif png svg"],
  ["pointer-size","指针尺寸","Pointer size","鼠标大小"],
];
const navigation:Entry[]=[
  ["guidance-style","默认跟随","Follow mode","镜头与导航 导航设置 相机 固定方向 倾斜 正向 camera"],
  ["guidance-pace","航行节奏","Flight pace","快速 标准 沉浸"],
  ["guidance-effects","特殊动画","Transfers","跳过动画 智能播放 完整播放 穿越动画 动画设置"],
  ["guidance-notice","自由浏览时","While exploring","提前询问 仅提醒 自动观看"],
  ["guidance-auto","智能缩放","Smart zoom","自动缩放"],["guidance-locked","锁定倾角","Lock tilt"],
  ["guidance-tilt","巡航倾角","Tilt"],["guidance-anchor","舰位高度","Vessel position"],
  ["pilot-marker","2.5D 导航舰标","2.5D marker","银翼 空心箭头 星舰图标 外观"],
  ["pilot-markerSize","导航舰标尺寸","Marker scale"],["pilot-plume","尾焰与辉光","Trail","推进器 冰蓝 尾焰颜色"],
  ["flight-quality","粒子画质","Particle quality","特效 性能 质量 轻量 自适应"],
  ["flight-shake","轻微出跃震动","Exit shake","镜头抖动 震动 震屏"],
  ["guidance-reset","恢复默认导航","Restore navigation defaults"],
];
function locate(target:string,nav:boolean){
  const id=nav?"guidance-settings":"astra-preferences";
  if(!document.querySelector("#"+id+"[open]")){
    if(nav)document.getElementById("route-settings")?.click();
    else document.dispatchEvent(new Event("astra:settings"));
  }
  const dialog=document.getElementById(id);
  const field=dialog?.querySelector<HTMLElement>(target.startsWith("[")?target:"#"+target);
  if(!field||!dialog)return;
  for(let el=field.parentElement;el&&el!==dialog;el=el.parentElement){
    if(el instanceof HTMLDetailsElement)el.open=true;
    if(el.id==="motion-options"&&el.hidden)document.getElementById("motion-custom")?.click();
  }
  const row=field.closest("label")??field;
  row.scrollIntoView({block:"center",behavior:"instant"});
  if(field.matches(":disabled")){
    row.tabIndex=-1;row.focus({preventScroll:true});
  }else field.focus({preventScroll:true});
  dialog.querySelector(".found-setting")?.classList.remove("found-setting");
  row.classList.add("found-setting");
  field.addEventListener("blur",()=>row.classList.remove("found-setting"),{once:true});
}
const entries=[system,navigation].flatMap((list,nav)=>list.map(([target,zh,en,aliases])=>({
  id:"pref-"+target,zh,en,icon:"Settings",aliases:(aliases??"")+" "+(nav?"导航设置 navigation":"系统设置 settings")+
    (target.startsWith("glass-")?" 液态玻璃 glass":"")+
    (target.startsWith("glass-light")?" 局部光亮 光斑 鼠标光亮 pointer lighting":""),
  group:nav?"navigation":"system",run:()=>locate(target,!!nav)
})));
export const preference=(id:string)=>entries.find(e=>e.id===id);
const normalize=(s:string)=>s.normalize("NFKC").toLowerCase().replace(/[\s·/_.-]+/gu,"");
export function findCommands<T extends {zh:string;en:string;aliases:string}>(query:string,actions:T[]){
  const key=normalize(query);
  if(!key)return [];
  const terms=query.trim().split(/\s+/).map(normalize);
  const score=(item:T|typeof entries[number])=>{
    const names=[normalize(item.zh),normalize(item.en)];
    const all=names.concat(normalize(item.aliases));
    if(names.includes(key))return 5;
    if(names.some(n=>n.startsWith(key)))return 4;
    if(names.some(n=>n.includes(key)))return 3;
    if(item.aliases.split(" ").some(a=>normalize(a)===key))return 2;
    return terms.every(k=>all.some(n=>n.includes(k)))?1:0;
  };
  return [...actions,...entries].map(item=>({item,score:score(item)}))
    .filter(r=>r.score).sort((a,b)=>b.score-a.score).map(r=>r.item);
}
