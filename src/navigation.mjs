// 地图坐标依次为东、北、高度。渲染和相机使用 Y 轴向上的坐标系。
export const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
export const xyz = ([x, y, z]) => [x, z, -y];
export const blender = ({ x, y, z }) => [x, -z, y];
export const lerp = (a, b, t) => a + (b - a) * t;
export const blend = (a, b, t) => a.map((value, k) => lerp(value, b[k], t));
export const norm = (x, y) => Math.hypot(x, y);
export const heading = (from, to) => Math.atan2(to[0] - from[0], to[1] - from[1]);
export const horizontal = (head) => [Math.sin(head), Math.cos(head)];

export function orientation(eye, target) {
  const r = norm(target[0] - eye[0], target[1] - eye[1]);
  return { heading: heading(eye, target), pitch: Math.atan2(target[2] - eye[2], r) };
}

export function sight(eye, headingRad, pitch, distance = 12) {
  const [x, y] = horizontal(headingRad);
  const r = distance * Math.cos(pitch);
  return [eye[0] + r * x, eye[1] + r * y, eye[2] + distance * Math.sin(pitch)];
}

export function advance(head, forward, right, distance) {
  let [u, v] = horizontal(head);
  const step = distance / Math.max(1, norm(forward, right));
  return [(u * forward + v * right) * step, (v * forward - u * right) * step];
}

export function paddedBounds(bounds, pad) {
  return bounds.map((coord, i) => coord + (i < 2 ? -pad : pad));
}

export function pointInPolygon(x, y, polygon) {
  let within = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[i], [bx, by] = polygon[j];
    if ((ay > y) !== (by > y) && x < (bx - ax) * (y - ay) / (by - ay) + ax) within = !within;
  }
  return within;
}

function edgeDistanceSquared(x, y, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  let p = clamp(((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  const px = ax + dx * p - x, py = ay + dy * p - y;
  return px * px + py * py;
}

// 石拱桥弧面、亭台和圆台的局部地坪。单位为米。
export function gardenLift([x,y], enabled=true) {
  if (!enabled || x<2 || x>41 || y<101 || y>153) return 0;
  // 思源臺。东阶从 -47.2° 顺着模型正角方向上升，在北侧直栏前转向平台。
  const a=x-35.712,b=y-144.443,dist=norm(a,b);
  if(dist<4.1) {
    const theta=Math.atan2(b,a),lo=-47.2*Math.PI/180,hi=Math.atan2(3.348,1.94);
    const deck=3.1335+.0355*clamp((b-1.8)/.6,0,1);
    if(dist<=2.947 || (a>=-1.96 && a<=1.94 && b>2.12 && b<3.35))return deck;
    if(dist<3.88 && theta>=lo && theta<=hi) {
      const rise=clamp((theta-lo)/(hi-lo)*3.243+.009,0,3.169);
      const join=clamp((dist-2.947)/.28,0,1);
      return deck+(rise-deck)*join;
    }
  }
  const dx=x-17.31, dy=y-111.29;
  const local=0.8987940463*dx-0.4383711468*dy;
  const side=Math.abs(0.4383711468*dx+0.8987940463*dy);
  const rise=0.091+.93*(1-(local/3.469)**2);
  const bridge=clamp((1.52-side)/.4,0,1)*clamp((3.72-Math.abs(local))/.25,0,1)*Math.max(0,rise);
  const hall=.386*clamp((3.98-norm(x-13.55,y-126.6))/1.12,0,1);
  const r=norm(x-26,y-144);
  let island=.18*clamp((5.43-r)/.33,0,1)+.072*clamp((2.81-r)/.31,0,1);
  for(const deg of [86.5,1.868]){
    const ang=deg*Math.PI/180, c=Math.cos(ang),s=Math.sin(ang);
    const u=(x-26)*c+(y-144)*s,v=-(x-26)*s+(y-144)*c;
    const steps=.18-.133*clamp((u-5.09)/1.02,0,1);
    const fade=(deg>80?7.16:6.62)-u;
    const factor=clamp((1.02-Math.abs(v))/.17,0,1)*clamp(fade/.33,0,1)*clamp(u-3.7,0,1);
    island=Math.max(island,factor*steps);
  }
  return Math.max(bridge,hall,island);
}
