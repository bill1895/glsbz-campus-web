import { finishMaterial } from './finishes.mjs';
import { DoubleSide, InstancedMesh, Matrix4, Mesh, Vector3 } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 在内存中重排静态网格。相同零件复用实例，相邻小件分区批绘。
function groupInto(groups, key, item) {
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(item);
}

function eligible(object) {
  const g = object.geometry, m = object.material;
  return object.isMesh && !object.isInstancedMesh && !object.isSkinnedMesh &&
    !object.children.length && !Array.isArray(m) && !m.transparent && !m.transmission &&
    !Object.keys(g.morphAttributes).length && !g.groups.length && g.drawRange.start === 0 &&
    g.drawRange.count === Infinity && !!g.attributes.position;
}

function signature(geometry) {
  return [geometry.index ? 'ix' : 'flat', ...Object.keys(geometry.attributes).sort().map(key => {
    const a = geometry.attributes[key];
    return key + '/' + a.itemSize + '/' + a.array.constructor.name + '/' + a.normalized;
  })].join('|');
}

function canBake(geometry) {
  for (const key of ['position', 'normal', 'tangent']) {
    const a = geometry.attributes[key];
    if (a && (!(a.array instanceof Float32Array) || a.normalized)) return false;
  }
  return !Object.values(geometry.attributes).some(attr => attr.isInterleavedBufferAttribute);
}

export function batchCampus(root, threshold = 700) {
  root.updateMatrixWorld(true);
  const inv = new Matrix4().copy(root.matrixWorld).invert();
  const byMesh = new Map(), byMaterial = new Map();
  const center = new Vector3();
  const stats = { before: 0, instanced: 0, combined: 0, after: 0 };
  root.traverseVisible(o => {
    if (!o.isMesh) return;
    stats.before++;
    if (!eligible(o)) return;
    let geo = o.geometry;
    let mat = new Matrix4().multiplyMatrices(inv, o.matrixWorld);
    if (mat.determinant() <= 0) return;
    if (!geo.boundingSphere) geo.computeBoundingSphere();
    center.copy(geo.boundingSphere.center).applyMatrix4(mat);
    const tile = Math.floor(center.x / 125) + ':' + Math.floor(center.z / 125);
    groupInto(byMesh, [o.material.id, geo.id, tile].join('/'), { o, geo, mat, tile });
  });
  for (const rows of byMesh.values()) {
    const head = rows[0];
    if (rows.length < 4) {
      if (stats.before > threshold && head.geo.attributes.position.count < 45000 && canBake(head.geo)) {
        const key = [head.o.material.id, signature(head.geo), head.tile].join('/');
        for (const item of rows) groupInto(byMaterial, key, item);
      }
      continue;
    }
    const instanced = new InstancedMesh(head.geo, head.o.material, rows.length);
    instanced.name = '实例组 · ' + head.o.name;
    rows.forEach(({ mat }, index) => instanced.setMatrixAt(index, mat));
    instanced.computeBoundingSphere();
    root.add(instanced);
    for (const { o } of rows) o.removeFromParent();
    stats.instanced += rows.length - 1;
  }
  function merge(items) {
    if (items.length < 3) return;
    const geometries = items.map(({ geo, mat }) => geo.clone().applyMatrix4(mat));
    const geometry = mergeGeometries(geometries, false);
    if (!geometry) return;
    const first = items[0].o;
    const combined = new Mesh(geometry, first.material);
    combined.name = '静态组 · ' + first.name;
    geometry.computeBoundingSphere();
    root.add(combined);
    for (const { o } of items) o.removeFromParent();
    stats.combined += items.length - 1;
  }
  for (const rows of byMaterial.values()) {
    let batch = [], size = 0;
    for (const row of rows) {
      const count = row.geo.attributes.position.count;
      if (size + count > 126000) { merge(batch); size = 0; batch = []; }
      batch.push(row);
      size += count;
    }
    merge(batch);
  }
  root.updateMatrixWorld(true);
  root.traverseVisible(o => { if (o.isMesh) stats.after++; });
  return stats;
}

export function lightCampus(root) {
  root.updateMatrixWorld(true);
  root.traverse(node => {
    if (node.isLight) node.visible = false;
    if (node.isMesh) {
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const m of mats) {
        finishMaterial(m);
        if (m.alphaTest > 0) m.shadowSide = DoubleSide;
        if (m.map) m.map.anisotropy = 4;
      }
      if (!node.geometry.boundingSphere) node.geometry.computeBoundingSphere();
      const sphere = node.geometry.boundingSphere;
      const size = sphere.radius * node.matrixWorld.getMaxScaleOnAxis();
      node.castShadow = size < 650 && !mats.every(m => m.transparent && m.opacity < .68 || m.transmission > .1);
      node.receiveShadow = true;
    }
    node.matrixAutoUpdate = false;
    node.matrixWorldAutoUpdate = false;
  });
}

export function sceneCounts(root) {
  let draws = 0, triangles = 0;
  root.traverseVisible(o => {
    if (!o.isMesh) return;
    const count = o.geometry.index?.count || o.geometry.attributes.position.count;
    triangles += count / 3 * (o.isInstancedMesh ? o.count : 1);
    draws++;
  });
  return { draws, triangles };
}
