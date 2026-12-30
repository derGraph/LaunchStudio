import {sampleIndex} from '../data.js';

function dot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

function rotate([w, x, y, z], v) {
  const q = [x, y, z];
  const a = cross(q, v);
  const b = cross(q, a);
  return [v[0] + 2 * (w * a[0] + b[0]), v[1] + 2 * (w * a[1] + b[1]), v[2] + 2 * (w * a[2] + b[2])];
}

function viewFrame(q, axis) {
  const forward = [0, 0, 0];
  forward["XYZ".indexOf(axis[1])] = axis[0] === "+" ? 1 : -1;
  const top = axis.endsWith("Y") ? [0, 0, 1] : [0, 1, 0];
  // Hamilton body-to-ENU rotation. Project world vectors onto these camera axes.
  const nose = rotate(q, forward);
  const up = rotate(q, top);
  const right = rotate(q, cross(forward, top));
  return { nose, up, right };
}

const radius = 182;
const elevation = 21 * Math.PI / 180;
const azimuth = 35 * Math.PI / 180;
const east = Math.cos(azimuth);
const north = Math.sin(azimuth);
const screenRight = [east, -north, 0];
const screenUp = [north * Math.sin(elevation), east * Math.sin(elevation), Math.cos(elevation)];
const camera = [north * Math.cos(elevation), east * Math.cos(elevation), -Math.sin(elevation)];

function project(v) {
  return [dot(v, screenRight), -dot(v, screenUp), dot(v, camera)];
}

function drawReference(ctx) {
  const glass = ctx.createRadialGradient(-60, -90, 8, 0, 0, radius);
  glass.addColorStop(0, "#60748066");
  glass.addColorStop(0.8, "#1c2a3599");
  glass.addColorStop(1, "#0b1119cc");
  ctx.fillStyle = glass;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#96a9b980";
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(0, 0, radius, radius * Math.sin(elevation), 0, 0, 2 * Math.PI);
  ctx.stroke();
  for (const axis of [[1, 0, 0], [0, 1, 0]]) {
    const [x, y] = project(axis);
    ctx.beginPath();
    ctx.moveTo(-x * radius, -y * radius);
    ctx.lineTo(x * radius, y * radius);
    ctx.stroke();
  }
  const [x, y] = project([0, 1, 0]);
  ctx.font = "600 23px system-ui";
  ctx.textAlign = "center";
  ctx.fillStyle = "#e3eaf0";
  ctx.fillText("N", x * radius, y * radius - 12);
}

function drawRocket(ctx, frame) {
  const nose = project(frame.nose);
  const up = project(frame.up);
  const right = project(frame.right);
  const faces = [];
  function point(height, width, angle) {
    const a = width * Math.cos(angle);
    const b = width * Math.sin(angle);
    return [
      height * nose[0] + a * up[0] + b * right[0],
      height * nose[1] + a * up[1] + b * right[1],
      height * nose[2] + a * up[2] + b * right[2],
    ];
  }
  function face(points, color, outline) {
    const depth = points.reduce((sum, p) => sum + p[2], 0) / points.length;
    faces.push({ points, depth, color, outline });
  }

  // The reference airframe is about 27 diameters long. The nose is an ogive
  // with a shallow curve at the shoulder and a sharp tip.
  const profile = [
    [-151, 6, true], [-126, 6, true], [-125, 6, false], [-43, 6, false],
    [-42, 6, false], [39, 6, false], [40, 6, false], [113, 6, false],
    [123, 5.8, true], [133, 5.1, true], [143, 4, true], [153, 2.4, true], [162, 0, true],
  ];
  const sides = 32;
  for (let i = 0; i < sides; i++) {
    const a = i * Math.PI * 2 / sides;
    const b = (i + 1) * Math.PI * 2 / sides;
    const normal = point(0, 1, (a + b) / 2);
    const light = Math.max(0, -0.65 * normal[0] - 0.35 * normal[1] + 0.67 * normal[2]);
    for (let j = 1; j < profile.length; j++) {
      const [bottom, r1] = profile[j - 1];
      const [top, r2, yellow] = profile[j];
      const shade = Math.round(18 + 34 * light ** 3);
      const bright = Math.round(150 + 95 * light);
      const color = yellow ? `rgb(${bright},${bright - 5},${Math.round(bright * 0.13)})`
        : top - bottom === 1 ? "#0a0b0c" : `rgb(${shade},${shade},${shade + 1})`;
      face([point(bottom, r1, a), point(bottom, r1, b), point(top, r2, b), point(top, r2, a)], color);
    }
    face([point(-151, 0, a), point(-151, 6, a), point(-151, 6, b)], "#161718");
  }
  for (let i = 0; i < 4; i++) {
    const angle = i * Math.PI / 2;
    const fin = [point(-126, 6, angle), point(-145, 18, angle), point(-158, 18, angle), point(-151, 6, angle)];
    const light = Math.abs(dot(point(0, 1, angle + Math.PI / 2), [0, -0.6, 0.8]));
    face(fin, light > 0.5 ? "#e5df28" : "#b3af22", "#161713");
    face([point(-130, 6, angle), point(-149, 18, angle)], "#282916");
    face([point(-139, 6, angle), point(-151, 18, angle)], "#282916");
  }
  faces.sort((a, b) => a.depth - b.depth);
  for (const { points, color, outline } of faces) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.strokeStyle = outline ?? color;
    ctx.lineWidth = outline ? 1.1 : 0.6;
    ctx.fill();
    ctx.stroke();
  }
}


const components = ['w', 'x', 'y', 'z'];
const axes = ['+Z', '-Z', '+X', '-X', '+Y', '-Y'];

function orientation({props, sample, series, time, interpolation}) {
  const sources = components.map(key => props[key]);
  const fields = sources.map(source => series?.fields[source]);
  let q = sources.map(source => sample(source));
  if (!q.every(Number.isFinite)) return null;

  // Equivalent quaternions can have opposite signs. Interpolate the aligned
  // CSV rows along the shorter arc so a sign change never flips the rocket.
  if (interpolation === 'linear' && fields.every(points => points?.length)) {
    const index = sampleIndex(fields[0], time);
    const start = fields[0][index]?.t;
    const end = fields[0][index + 1]?.t;
    if (end > start && fields.every(points => points[index]?.t === start && points[index + 1]?.t === end)) {
      const a = fields.map(points => points[index].v);
      const b = fields.map(points => points[index + 1].v);
      const sign = a.reduce((sum, value, i) => sum + value * b[i], 0) < 0 ? -1 : 1;
      const t = (time - start) / (end - start);
      q = a.map((value, i) => value * (1 - t) + sign * b[i] * t);
    }
  }
  const norm = Math.hypot(...q);
  return norm > 0 && Number.isFinite(norm) ? q.map(value => value / norm) : null;
}

export default {
  type: 'attitude',
  label: 'Flight attitude',
  description: '3D rocket orientation from a body-to-ENU quaternion',
  defaults: {w: 'att_w', x: 'att_x', y: 'att_y', z: 'att_z', axis: '+Z'},
  controls: [
    ...components.map(key => ({key, label: 'Quaternion ' + key.toUpperCase(), type: 'field'})),
    {key: 'axis', label: 'Nose axis', type: 'select', options: axes.map(value => ({value, label: value}))},
  ],
  render(ctx, input) {
    const {width, height, props} = input;
    const scale = Math.min(width, height) / 380;
    ctx.save();
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    drawReference(ctx);
    const q = orientation(input);
    if (q) drawRocket(ctx, viewFrame(q, props.axis));
    ctx.restore();
  },
};
