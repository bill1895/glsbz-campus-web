// Track clearance in east/north map coordinates, in metres.
// Match the individual tree roots before leaf cards, instancing and collision bins.
export const laneTrees=[
 [-58,8.78],[-47.5,13],[-47.9,18.936],[-60.68,6.518],[-55.622,8.557],
 [-37.674,29.245],[-34,35.85],[-29.15,146.6],[-32.09,155.43]
];
const hits=(x,y)=>laneTrees.some(([a,b])=>(a-x)**2+(b-y)**2<.012**2);
export function clearLanes(model,config){
 const remove=[];
 model.traverse(o=>{
  if(!/^(桂|香樟)/.test(o.name))return;
  if(hits(o.position.x,-o.position.z))remove.push(o);
 });
 for(const tree of remove)tree.removeFromParent();
 const initial=config.obstacles.length;
 config.obstacles=config.obstacles.filter(p=>{
  if(p.length!==12)return true;
  const x=(p[0][0]+p[6][0])*.5,y=(p[0][1]+p[6][1])*.5;
  return !hits(x,y);
 });
 console.info('跑道清理',remove.length,'棵树',initial-config.obstacles.length,'处碰撞体');
}
