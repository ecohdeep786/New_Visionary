const roundSides = 12;
const sphereBands = 8;
const corners = [
  [-0.5, -0.5, -0.5], [0.5, -0.5, -0.5], [0.5, 0.5, -0.5], [-0.5, 0.5, -0.5],
  [-0.5, -0.5, 0.5], [0.5, -0.5, 0.5], [0.5, 0.5, 0.5], [-0.5, 0.5, 0.5],
];
const boxFaces = [[0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [0, 1, 5, 4], [3, 7, 6, 2]]
  .map(face => face.map(index => corners[index]));

function ring(height, radius) {
  return Array.from({ length: roundSides }, (_, index) => {
    const angle = index * Math.PI * 2 / roundSides;
    return [radius * Math.cos(angle), height, radius * Math.sin(angle)];
  });
}

function sideFaces(lower, upper) {
  return lower.map((point, index) => {
    const next = (index + 1) % roundSides;
    return [point, upper[index], upper[next], lower[next]];
  });
}

const bottom = ring(-0.5, 0.5);
const top = ring(0.5, 0.5);
const sphere = Array.from({ length: sphereBands + 1 }, (_, index) => {
  const latitude = -Math.PI / 2 + index * Math.PI / sphereBands;
  return ring(Math.sin(latitude) / 2, Math.cos(latitude) / 2);
});
const shapes = {
  box: boxFaces,
  cylinder: [bottom, [...top].reverse(), ...sideFaces(bottom, top)],
  cone: [bottom, ...bottom.map((point, index) => [point, [0, 0.5, 0], bottom[(index + 1) % roundSides]])],
  sphere: sphere.slice(0, -1).flatMap((band, index) => sideFaces(band, sphere[index + 1])),
};
const palette = {
  blue: [52, 123, 227], green: [47, 166, 133], orange: [222, 132, 51],
  violet: [142, 99, 216], rose: [209, 92, 136], gray: [110, 132, 158],
};

export function tutorMesh(nodes) {
  const minimum = [0, 1, 2].map(axis => Math.min(...nodes.map(node => node.center[axis] - node.size[axis] / 2)));
  const maximum = [0, 1, 2].map(axis => Math.max(...nodes.map(node => node.center[axis] + node.size[axis] / 2)));
  const origin = minimum.map((value, axis) => (value + maximum[axis]) / 2);
  const extent = Math.hypot(...maximum.map((value, axis) => value - minimum[axis]));
  const faces = nodes.flatMap(node => shapes[node.shape].map(face => ({
    nodeId: node.id, color: palette[node.color],
    vertices: face.map(point => point.map((value, axis) => (value * node.size[axis] + node.center[axis] - origin[axis]) / extent)),
  })));
  return faces;
}

export function drawTutorScene(context, mesh, camera, width, height, highlighted) {
  const yaw = camera.yaw * Math.PI / 180;
  const pitch = camera.pitch * Math.PI / 180;
  const [sinYaw, cosYaw, sinPitch, cosPitch] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  const center = Math.min(width, height) * camera.zoom / 85;
  function rotate([x, y, z]) {
    const depth = -x * sinYaw + z * cosYaw;
    return [x * cosYaw + z * sinYaw, y * cosPitch - depth * sinPitch, y * sinPitch + depth * cosPitch];
  }
  const faces = mesh.map(face => {
    const points = face.vertices.map(rotate);
    const depth = points.reduce((sum, point) => sum + point[2], 0) / points.length;
    return { ...face, points, depth };
  }).sort((left, right) => left.depth - right.depth);
  context.clearRect(0, 0, width, height);
  for (const { points, color, nodeId } of faces) {
    const [first, second, third] = points;
    const ax = second[0] - first[0], ay = second[1] - first[1], az = second[2] - first[2];
    const bx = third[0] - first[0], by = third[1] - first[1], bz = third[2] - first[2];
    const normal = [ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx];
    const length = Math.hypot(...normal);
    if (length < 0.0000001) continue;
    const shade = 0.52 + 0.48 * Math.abs((normal[0] * -0.35 + normal[1] * 0.55 + normal[2] * 0.76) / length);
    const active = nodeId === highlighted;
    const fill = color.map(value => Math.min(255, Math.round(value * shade + (active ? 36 : 12))));
    context.beginPath();
    points.forEach(([x, y, z], index) => {
      const scale = center / (1 - z * 0.32);
      const px = width / 2 + x * scale, py = height / 2 - y * scale;
      if (index === 0) context.moveTo(px, py);
      else context.lineTo(px, py);
    });
    context.closePath();
    context.fillStyle = `rgb(${fill.join(' ')})`;
    context.fill();
    context.lineWidth = active ? 1.4 : 0.6;
    context.strokeStyle = active ? 'rgba(255,255,255,0.84)' : 'rgba(15,31,56,0.27)';
    context.stroke();
  }
}
