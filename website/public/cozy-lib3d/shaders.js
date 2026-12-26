// What the graphics card runs, in its own language (GLSL): how a surface looks, and the light on it.
import { CASE, PITCH, TALL } from './plan.js'
import { PANE } from './room.js'
import { MADE } from './shapes.js'
import { PART } from './book.js'
import { BONES } from './hand.js'

const n = (v) => v.toFixed(5)
const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
`
const NOISE = `
float chance(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(chance(i), chance(i + vec2(1, 0)), f.x), mix(chance(i + vec2(0, 1)), chance(i + 1.0), f.x), f.y);
}
float clouds(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.3 + noise(p * 4.3 + 3.0) * 0.15; }
`

/** How many looks at a shadow, for a soft edge. */
export const shadowLooks = (mobile) => `#define LOOKS ${mobile ? 4 : 7}\n`

/** The light, the same on everything. */
const LIGHT = `
uniform vec3 u_eye;
uniform float u_time;
uniform vec4 u_box;      // the room: from, to, how high, how deep
uniform vec3 u_sky;
uniform vec3 u_ground;
uniform vec3 u_sunFrom;
uniform vec3 u_sun;
uniform vec2 u_south;    // the windows across: the first, and from one to the next
uniform vec3 u_lampAt;
uniform vec3 u_lamp;
uniform vec3 u_fireAt;
uniform vec3 u_fire;
uniform vec3 u_shelf;    // the small lights over the bookcases
uniform vec4 u_panesAt[3]; // the nearest windows: x, z, and which way they look
uniform vec3 u_pane;
uniform float u_sunny;   // 1: the shadows are the sun's, 0: the lamp's
uniform mat4 u_keyView;
uniform highp sampler2DShadow u_keyShadow;
uniform mat4 u_fireView;
uniform highp sampler2DShadow u_fireShadow;
uniform float u_dim;
uniform vec2 u_window;

/** How much light from all around gets to a place in a bookcase: little, deep between the books. */
float nook(vec3 p, float middle) {
  if (middle < -900.0) return 1.0;
  float x = p.x - middle;
  float y = mod(p.y - ${n(CASE.base)}, ${n(PITCH)}) - ${n(CASE.board)};
  float inside = smoothstep(${n(CASE.depth + 0.03)}, ${n(CASE.depth - 0.03)}, p.z) * step(p.y, ${n(TALL - CASE.crown)});
  float deep = 1.0 - 0.72 * smoothstep(${n(CASE.depth)}, 0.0, p.z);
  float under = 1.0 - 0.5 * exp(-max(${n(CASE.row)} - y, 0.0) / 0.07);
  float over = 1.0 - 0.4 * exp(-max(y, 0.0) / 0.018);
  float side = 1.0 - 0.45 * exp(-max(${n(CASE.inner / 2)} - abs(x), 0.0) / 0.04);
  return mix(1.0, deep * under * over * side, inside);
}
/** Less gets into the corners of the room. */
float corners(vec3 p, vec3 normal) {
  vec3 own = abs(normal) * 9.0;
  vec3 off = max(vec3(min(p.x - u_box.x, u_box.y - p.x), min(p.y, u_box.z - p.y), min(p.z, u_box.w - p.z)), 0.0) + own;
  vec3 dark = exp(-off / vec3(0.22, 0.16, 0.22));
  return (1.0 - 0.34 * dark.x) * (1.0 - 0.34 * dark.y) * (1.0 - 0.34 * dark.z);
}

/** Whether light gets there past what is in its way, from 0 to 1, soft at the edges. */
float reaches(highp sampler2DShadow map, mat4 view, vec3 p, vec3 normal, float soft) {
  vec4 q = view * vec4(p + normal * 0.007, 1.0);
  if (q.w <= 0.0) return 1.0;
  vec3 at = q.xyz / q.w * 0.5 + 0.5;
  if (any(lessThan(at, vec3(0.0))) || any(greaterThan(at, vec3(1.0)))) return 1.0;
  float texel = soft / float(textureSize(map, 0).x);
  float turn = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) * 6.2832;
  mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  float lit = 0.0;
  for (int i = 0; i < LOOKS; i++) {
    float r = sqrt((float(i) + 0.5) / float(LOOKS));
    float a = float(i) * 2.39996;
    lit += texture(map, vec3(at.xy + spin * vec2(cos(a), sin(a)) * r * texel, at.z));
  }
  return lit / float(LOOKS);
}
/** The sun comes in through the windows across. */
float throughWindows(vec3 p) {
  vec2 at = p.xy + u_sunFrom.xy * ((u_box.w - p.z) / u_sunFrom.z);
  vec2 q = vec2(mod(at.x - u_south.x + u_south.y * 0.5, u_south.y) - u_south.y * 0.5, at.y - ${n(PANE.y)});
  vec2 edge = smoothstep(vec2(${n(PANE.w / 2)}, ${n(PANE.h / 2)}) + 0.03, vec2(${n(PANE.w / 2)}, ${n(PANE.h / 2)}) - 0.03, abs(q));
  float bars = smoothstep(0.012, 0.04, abs(q.x)) * smoothstep(0.006, 0.032, abs(abs(q.y) - ${n(PANE.h / 6)}));
  return edge.x * edge.y * bars;
}

vec3 fromPoint(vec3 at, vec3 colour, vec3 p, vec3 normal, float near, float wrap) {
  vec3 to = at - p;
  float far2 = dot(to, to);
  return colour * max((dot(normal, to * inversesqrt(far2)) + wrap) / (1.0 + wrap), 0.0) / (near + far2);
}
float shineOf(vec3 to, vec3 look, vec3 normal, float rough) {
  return pow(max(dot(normal, normalize(normalize(to) + look)), 0.0), mix(160.0, 5.0, rough)) * (1.0 - rough);
}

/** \`free\`: it is in the reader's hands, lit more evenly. \`middle\`: of the bookcase it is in. */
vec3 lit(vec3 color, vec3 normal, vec3 p, float rough, float free, float middle) {
  vec3 look = normalize(u_eye - p);
  float open = mix(nook(p, middle) * corners(p, normal), 1.0, free);
  vec3 light = mix(u_ground, u_sky, normal.y * 0.5 + 0.5) * open;
  // Where hardly any light would come from a lamp there is no need to look for its shadow.
  vec3 toLamp = u_lampAt - p;
  vec3 fromLamp = fromPoint(u_lampAt, u_lamp, p, normal, 0.22, 0.12);
  vec3 fromFire = fromPoint(u_fireAt, u_fire, p, normal, 0.2, 0.1);
  bool looks = u_sunny > 0.5 ? dot(normal, u_sunFrom) > 0.0 : fromLamp.r > 0.004;
  float key = looks ? reaches(u_keyShadow, u_keyView, p, normal, mix(5.0, 3.0, u_sunny)) : 1.0;

  float sun = u_sunny * max(dot(normal, u_sunFrom), 0.0);
  if (sun > 0.0) light += u_sun * sun * key * throughWindows(p);

  // The lamp shines down and up, and less through its shade.
  float slope = abs(toLamp.y) / length(toLamp);
  float lamp = mix(0.42, 1.0, smoothstep(0.35, 0.8, slope)) * mix(key, 1.0, u_sunny) * mix(open, 1.0, 0.55);
  light += fromLamp * lamp;

  float fire = fromFire.r > 0.004 ? reaches(u_fireShadow, u_fireView, p, normal, 9.0) : 1.0;
  light += fromFire * fire;

  for (int i = 0; i < 3; i++) {
    vec3 at = vec3(u_panesAt[i].x, ${n(PANE.y)}, u_panesAt[i].y);
    vec3 to = at - p;
    float far2 = dot(to, to);
    to *= inversesqrt(far2);
    light += u_pane * max(dot(-to, vec3(u_panesAt[i].z, 0.0, u_panesAt[i].w)), 0.0) * (0.25 + 0.75 * max(dot(normal, to), 0.0)) / (0.7 + far2) * open;
  }
  if (middle > -900.0) light += fromPoint(vec3(middle, ${n(TALL + 0.13)}, 0.5), u_shelf, p, normal, 0.12, 0.5) * mix(open, 1.0, 0.4);
  light += u_shelf * 0.045 * open;

  vec3 shine = u_lamp * shineOf(toLamp, look, normal, rough) * lamp / (1.0 + dot(toLamp, toLamp));
  shine += u_fire * shineOf(u_fireAt - p, look, normal, rough) * fire / (1.0 + dot(u_fireAt - p, u_fireAt - p));
  // What is held is lit so that it can be read, whatever the light in the room.
  vec3 even = vec3(0.5) + 0.42 * max(dot(normal, normalize(look + vec3(-0.35, 0.5, 0.0))), 0.0);
  light = mix(light, even + min(light, vec3(1.0)) * 0.35, free * 0.85);
  return color * light + shine * 0.35;
}

/** As the eye would: the brightest parts keep their colour, and the corners of the picture are a little darker. */
vec4 seen(vec3 color, float dim) {
  color = mix(color, color * vec3(0.2, 0.19, 0.2), dim);
  vec2 q = gl_FragCoord.xy / u_window - 0.5;
  color *= 1.0 - dot(q, q) * 0.5;
  color = mix(color, 1.0 - exp(-(color - 0.6) / 0.4) * 0.4, step(0.6, color));
  // A little unevenness, so that dark walls have no stripes.
  float dust = fract(52.9829 * fract(dot(gl_FragCoord.xy, vec2(0.06711, 0.00584)))) - 0.5;
  return vec4(pow(max(color, 0.0), vec3(1.0 / 2.2)) + dust / 160.0, 1.0);
}
`

// ---- Books

const BOOK_CORNER = `
layout(location = 0) in vec3 a_side;
layout(location = 1) in vec3 a_off;
layout(location = 2) in vec3 a_normal;
layout(location = 3) in vec4 a_part;
layout(location = 4) in vec4 i_place; // x, y, z, how far it is open
layout(location = 5) in vec4 i_turn;
layout(location = 6) in vec4 i_size;  // thickness, height, width, how much it is lit up
layout(location = 7) in vec4 i_color; // its colour, how much it is put in the dark
layout(location = 8) in vec4 i_look;  // the pictures on the spine and the front, the ribbon, whether it is in the hand
layout(location = 9) in float i_middle; // of its bookcase

vec3 rotated(vec4 q, vec3 v) {
  vec3 t = 2.0 * cross(q.xyz, v);
  return v + q.w * t + cross(q.xyz, t);
}
/** Where a corner is, and which way the surface looks there. */
void book(out vec3 p, out vec3 normal) {
  p = a_side * i_size.xyz * 0.5 + a_off;
  normal = a_normal;
  bool spine = a_part.z == ${n(PART.spine)};
  if (spine || (a_part.z == ${n(PART.board)} && a_side.z == 1.0 && a_off == vec3(0.0) && abs(a_normal.y) == 1.0)) {
    p.z += i_size.x * 0.2 * (1.0 - a_side.x * a_side.x);
    if (spine) normal = normalize(vec3(a_side.x * 0.8, 0.0, 1.0));
  }
  // The cover turns on the edge of the spine.
  if (a_part.w > 0.5 && i_place.w > 0.0) {
    vec2 hinge = i_size.xz * 0.5;
    float c = cos(i_place.w), s = sin(i_place.w);
    p.xz -= hinge;
    p.xz = vec2(c * p.x - s * p.z, s * p.x + c * p.z) + hinge;
    normal.xz = vec2(c * normal.x - s * normal.z, s * normal.x + c * normal.z);
  }
  // Without a ribbon there is nothing of it.
  if (a_part.z == ${n(PART.ribbon)}) p *= step(0.5, i_look.z);
  p = rotated(i_turn, p) + i_place.xyz;
  normal = rotated(i_turn, normal);
}
`

export const BOOKS = {
  corner: `${HEAD}${BOOK_CORNER}
uniform mat4 u_view;
out vec3 v_place;
out vec3 v_normal;
out vec2 v_uv;
flat out float v_part;
flat out vec4 v_color;
flat out vec4 v_look;
flat out vec4 v_more;
void main() {
  book(v_place, v_normal);
  v_uv = a_part.xy;
  v_part = a_part.z;
  v_color = i_color;
  v_look = i_look;
  v_more = vec4(i_size.zy, i_size.w, i_middle);
  gl_Position = u_view * vec4(v_place, 1.0);
}`,
  dot: `${HEAD}${NOISE}${LIGHT}
uniform sampler2DArray u_spines;
uniform sampler2DArray u_covers;
uniform sampler2D u_cover;
uniform sampler2D u_page;
uniform vec3 u_accent;
in vec3 v_place;
in vec3 v_normal;
in vec2 v_uv;
flat in float v_part;
flat in vec4 v_color;
flat in vec4 v_look;
flat in vec4 v_more;
out vec4 color;
void main() {
  vec3 base = v_color.rgb;
  vec3 normal = normalize(v_normal);
  float rough = 0.62;
  int part = int(v_part + 0.5);
  if (part == ${PART.spine}) {
    if (v_look.x >= 0.0) base = texture(u_spines, vec3(v_uv, v_look.x)).rgb;
    // Darker where it meets its neighbours, and a fold on both sides.
    base *= 0.55 + 0.45 * smoothstep(0.0, 0.2, min(v_uv.y, 1.0 - v_uv.y));
  } else if (part == ${PART.front}) {
    if (v_look.y >= 0.0) base = texture(u_covers, vec3(v_uv, v_look.y)).rgb;
    else if (v_look.y < -1.5) base = texture(u_cover, v_uv).rgb;
    // The cover folds beside the spine.
    float fold = (v_uv.x * v_more.x - 0.0085) / 0.0022;
    base *= 1.0 - 0.3 * exp(-fold * fold);
    base *= 1.0 + 0.12 * exp(-pow((v_uv.x * v_more.x - 0.0125) / 0.002, 2.0));
    rough = 0.4;
  } else if (part == ${PART.board}) {
    base *= 0.94 + 0.08 * chance(floor(v_uv * v_more.xy * 1400.0));
  } else if (part == ${PART.pages}) {
    float line = chance(vec2(floor((v_place.x + v_place.z * 0.7) * 2600.0), 1.0));
    base = mix(vec3(0.72, 0.65, 0.51), vec3(0.88, 0.82, 0.69), line);
    rough = 0.95;
  } else if (part == ${PART.ribbon}) {
    base = u_accent;
  } else if (part == ${PART.page}) {
    base = v_look.y < -1.5 ? texture(u_page, v_uv).rgb : vec3(0.84, 0.79, 0.68);
    rough = 0.95;
  } else {
    base = vec3(0.8, 0.74, 0.62);
    rough = 0.95;
  }
  float burn = max(-v_more.z, 0.0);
  float glow = max(v_more.z, 0.0);
  vec3 result = lit(base, normal, v_place, rough, v_look.w, v_more.w) + base * glow;
  if (burn > 0.001) {
    float edge = min(min(v_uv.x, 1.0 - v_uv.x), min(v_uv.y, 1.0 - v_uv.y));
    float pattern = clouds(v_uv * 5.2 + v_place.xy * 6.5) * 0.55 + edge * 0.85 + v_uv.y * 0.12;
    float front = burn * 1.15;
    if (pattern < front - 0.08) discard;
    float scorch = smoothstep(front + 0.36, front + 0.02, pattern);
    float ash = smoothstep(front + 0.12, front - 0.01, pattern);
    float ember = smoothstep(0.11, 0.0, abs(pattern - front)) * (0.8 + 0.35 * sin(u_time * 14.0 + pattern * 35.0));
    // Clamp intense nearby hearth light so charred paper stays dramatically black with blazing orange ember edges.
    result = min(result, vec3(0.85));
    result = mix(result, result * vec3(0.26, 0.1, 0.03), scorch * 0.88);
    result = mix(result, vec3(0.02, 0.014, 0.012), ash);
    result += mix(vec3(1.8, 0.25, 0.02), vec3(3.2, 1.4, 0.22), smoothstep(0.065, 0.0, abs(pattern - front))) * ember;
  }
  color = seen(result, max(v_color.a, u_dim * (1.0 - v_look.w)));
}`,
}
export const BOOK_SHADOWS = {
  corner: `${HEAD}${BOOK_CORNER}
uniform mat4 u_view;
void main() {
  vec3 p, normal;
  book(p, normal);
  gl_Position = u_view * vec4(p, 1.0);
}`,
  dot: `${HEAD}void main() {}`,
}

// ---- The room and what is in it

export const ROOM = {
  corner: `${HEAD}
layout(location = 0) in vec3 a_place;
layout(location = 1) in vec3 a_normal;
layout(location = 2) in vec2 a_uv;
layout(location = 3) in vec4 a_color;
layout(location = 4) in float a_middle;
uniform mat4 u_view;
uniform mat4 u_model;
out vec3 v_place;
out vec3 v_normal;
out vec2 v_uv;
flat out vec4 v_color;
flat out float v_middle;
void main() {
  v_place = (u_model * vec4(a_place, 1.0)).xyz;
  v_normal = mat3(u_model) * a_normal;
  v_uv = a_uv;
  v_color = a_color;
  v_middle = a_middle;
  gl_Position = u_view * vec4(v_place, 1.0);
}`,
  dot: `${HEAD}${NOISE}${LIGHT}
uniform sampler2D u_wood;
uniform sampler2DArray u_plates;
uniform sampler2DArray u_pictures;
uniform vec3 u_woodDark;
uniform vec3 u_woodLight;
uniform vec3 u_wall;
uniform float u_free;
uniform vec4 u_on;       // the lamp, the lights over the shelves, the small ones on the wire, the fire
uniform vec4 u_blobs[10]; // what stands on the floor: x, z, how wide, how deep
in vec3 v_place;
in vec3 v_normal;
in vec2 v_uv;
flat in vec4 v_color;
flat in float v_middle;
out vec4 color;

vec3 wood(vec2 uv) { return mix(u_woodDark, u_woodLight, texture(u_wood, uv).r); }
float line(float at, float wide) { return smoothstep(wide, 0.0, abs(at)); }
/** The shade under the furniture. */
float under(vec2 p) {
  float open = 1.0;
  for (int i = 0; i < 10; i++) {
    vec2 q = (p - u_blobs[i].xy) / max(u_blobs[i].zw, 0.001);
    open *= 1.0 - 0.62 * exp(-pow(dot(q, q), 1.5) * 0.55) * step(0.01, u_blobs[i].z);
  }
  // And before the bookcases.
  return open * (1.0 - 0.45 * exp(-max(p.y - ${n(CASE.depth)}, 0.0) / 0.12));
}

void main() {
  vec3 base = v_color.rgb;
  vec3 normal = normalize(v_normal);
  int made = int(v_color.a + 0.5);
  float rough = 0.6;
  vec3 glow = vec3(0.0);
  switch (made) {
  case ${MADE.wood}:
    base = wood(v_uv) * v_color.r;
    rough = 0.66;
    break;
  case ${MADE.plate}: {
    vec4 plate = texture(u_plates, vec3(v_uv, v_color.r));
    if (plate.a < 0.5) discard;
    base = plate.rgb;
    rough = 0.3;
    glow = base * 0.1;
    break;
  }
  case ${MADE.wall}: {
    if (v_uv.y < 0.9) {
      // Panels of painted wood.
      vec2 q = vec2(abs(mod(v_uv.x, 0.52) - 0.26), abs(v_uv.y - 0.505));
      vec2 edge = q - vec2(0.2, 0.32);
      float off = max(edge.x, edge.y);
      base = u_wall * 0.62 * (0.97 + 0.05 * noise(v_uv * vec2(6.0, 60.0)));
      base *= 1.0 - 0.4 * line(off, 0.006) + 0.22 * line(off + 0.012, 0.006);
      rough = 0.5;
    } else {
      // Paper with small twigs, a little darker than the wall.
      vec2 cell = v_uv / vec2(0.15, 0.17);
      cell.x += 0.5 * mod(floor(cell.y), 2.0);
      vec2 q = fract(cell) - 0.5;
      float twig = line(q.x - 0.05 * sin(q.y * 9.0), 0.035) * step(abs(q.y), 0.33);
      for (int i = -1; i <= 1; i++) {
        vec2 leaf = vec2(abs(q.x) - 0.1, q.y - float(i) * 0.19 - 0.05);
        leaf = mat2(0.8, 0.6, -0.6, 0.8) * leaf;
        twig = max(twig, smoothstep(1.0, 0.7, length(leaf / vec2(0.1, 0.045))));
      }
      base = u_wall * (1.0 - 0.17 * twig) * (0.96 + 0.06 * noise(v_uv * 40.0));
      rough = 0.95;
    }
    break;
  }
  case ${MADE.floor}: {
    float board = floor(v_uv.y / 0.14);
    float along = v_uv.x / 1.5 + board * 0.43;
    base = wood(vec2(v_uv.y * 2.2, v_uv.x * 0.45 + board * 0.37)) * (0.66 + 0.2 * chance(vec2(board, floor(along))));
    base *= 0.55 + 0.45 * smoothstep(0.0, 0.004, abs(mod(v_uv.y, 0.14) - 0.002));
    base *= 0.6 + 0.4 * smoothstep(0.0, 0.0025, abs(fract(along) - 0.002));
    base *= under(v_place.xz);
    rough = 0.36;
    break;
  }
  case ${MADE.rug}: {
    vec2 q = abs(v_uv), size = vec2(1.35, 0.975);
    float edge = min(size.x - q.x, size.y - q.y);
    vec3 red = vec3(0.21, 0.028, 0.026), blue = vec3(0.022, 0.045, 0.085), cream = vec3(0.5, 0.38, 0.23);
    base = edge < 0.05 ? cream : edge < 0.2 ? blue : edge < 0.225 ? cream : red;
    vec2 cell = fract(v_uv / 0.15 + 0.5) - 0.5;
    if (edge > 0.225) {
      float star = abs(cell.x) + abs(cell.y);
      if (star < 0.16) base = cream; else if (star < 0.27) base = blue;
      float medal = length(v_uv / vec2(0.62, 0.42));
      if (medal < 1.0) base = medal > 0.93 ? cream : mix(blue, red, step(0.5, fract(medal * 3.0 + 0.12 * cos(atan(v_uv.y, v_uv.x) * 12.0))));
      if (medal < 0.28) base = cream;
    } else if (edge > 0.06 && edge < 0.19) {
      vec2 bud = fract(v_uv / 0.13) - 0.5;
      if (length(bud) < 0.22) base = red;
      if (length(bud) < 0.1) base = cream;
    }
    base *= 0.75 + 0.35 * chance(floor(v_uv * 260.0)) + 0.1 * noise(v_uv * 12.0);
    base *= under(v_place.xz) * smoothstep(0.0, 0.012, edge + 0.004);
    rough = 1.0;
    break;
  }
  case ${MADE.leaf}:
    if (!gl_FrontFacing) normal = -normal;
    base *= 0.75 + 0.6 * v_uv.y;
    base *= 1.0 + 0.3 * line(v_uv.x - 0.5, 0.08);
    rough = 0.5;
    break;
  case ${MADE.paper}:
    if (!gl_FrontFacing) normal = -normal;
    base = vec3(0.84, 0.79, 0.68);
    if (u_free > 0.5) {
      // Lines of print, too small to read.
      vec2 q = vec2(abs(v_uv.x - 0.5), v_uv.y);
      float row = floor(v_uv.y * 44.0);
      float word = step(0.24, noise(vec2(v_uv.x * 74.0, row * 7.3))) * step(v_uv.x, 0.86 - 0.35 * step(0.86, chance(vec2(row, 2.0))));
      base *= 1.0 - 0.36 * word * step(q.x, 0.37) * step(0.1, q.y) * step(q.y, 0.89) * smoothstep(0.5, 0.3, abs(fract(v_uv.y * 44.0) - 0.5) + 0.12);
    }
    rough = 0.95;
    break;
  case ${MADE.brick}: case ${MADE.soot}: {
    vec2 q = v_uv / vec2(0.215, 0.07);
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 off = min(fract(q), 1.0 - fract(q)) * vec2(0.215, 0.07);
    float joint = smoothstep(0.007, 0.0035, min(off.x, off.y));
    float kind = chance(floor(q));
    base = mix(vec3(0.27, 0.085, 0.05), vec3(0.4, 0.17, 0.1), kind) * (0.75 + 0.4 * clouds(v_uv * 60.0));
    base = mix(base, vec3(0.42, 0.36, 0.3), joint);
    normal = normalize(normal + vec3(0.0, 0.35 * smoothstep(0.012, 0.0, off.y) * sign(fract(q.y) - 0.5), 0.0));
    if (made == ${MADE.soot}) base *= mix(vec3(0.1), vec3(0.5), smoothstep(0.0, 0.8, abs(v_uv.x) * 1.6 + 0.1 * noise(v_uv * 9.0)));
    rough = 0.92;
    break;
  }
  case ${MADE.stone}:
    base = vec3(0.33, 0.3, 0.27) * (0.75 + 0.45 * clouds(v_place.xz * 9.0 + v_place.y * 14.0)) * (0.92 + 0.12 * chance(floor(v_place.xy * 500.0)));
    if (normal.y > 0.5) base *= 0.55 + 0.45 * smoothstep(0.3, 0.75, v_place.z);
    rough = 0.8;
    break;
  case ${MADE.cloth}: {
    float weave = sin(v_uv.x * 2100.0) * sin(v_uv.y * 2100.0);
    base *= 0.92 + 0.08 * weave + 0.16 * (noise(v_uv * 90.0) - 0.5);
    // Its edges catch the light.
    base *= 1.0 + 0.7 * pow(1.0 - abs(dot(normal, normalize(u_eye - v_place))), 3.0);
    if (!gl_FrontFacing) normal = -normal;
    rough = 1.0;
    break;
  }
  case ${MADE.knit}: {
    if (!gl_FrontFacing) normal = -normal;
    vec2 q = v_uv / vec2(0.012, 0.009);
    vec2 f = fract(q) - 0.5;
    float loop = abs(f.y - 0.6 * abs(f.x) + 0.15);
    base *= 0.62 + 0.55 * smoothstep(0.42, 0.05, loop);
    base = mix(base, vec3(0.4, 0.07, 0.05), step(0.5, fract(v_uv.y / 0.155)) * step(fract(v_uv.y / 0.155 + 0.25), 0.5));
    rough = 1.0;
    break;
  }
  case ${MADE.fur}: {
    base *= 0.8 + 0.4 * chance(floor(vec2(v_uv.x * 900.0, v_uv.y * 260.0)));
    base *= 1.0 + 0.9 * pow(1.0 - abs(dot(normal, normalize(u_eye - v_place))), 2.5);
    rough = 1.0;
    break;
  }
  case ${MADE.wicker}: {
    vec2 q = v_uv / vec2(0.028, 0.014);
    float over = mod(floor(q.x) + floor(q.y), 2.0);
    vec2 f = fract(q) - 0.5;
    base *= 0.45 + 0.75 * (over > 0.5 ? cos(f.y * 3.0) * (0.7 + 0.3 * cos(f.x * 3.0)) : cos(f.x * 3.0) * 0.75) ;
    rough = 0.8;
    break;
  }
  case ${MADE.metal}: rough = 0.22; base *= 0.9 + 0.2 * noise(v_place.xy * 30.0); break;
  case ${MADE.glazed}: rough = 0.18; break;
  case ${MADE.plaster}: base = vec3(0.62, 0.57, 0.49) * (0.95 + 0.08 * clouds(v_uv * 5.0)); rough = 1.0; break;
  case ${MADE.shade}: {
    // Linen, with the bulb behind it.
    base *= 0.93 + 0.07 * sin(v_uv.y * 1500.0) * sin(v_uv.x * 1500.0);
    float bulb = exp(-pow((v_place.y - u_lampAt.y + 0.02) / 0.11, 2.0));
    glow = vec3(1.0, 0.6, 0.27) * (0.3 + 0.75 * bulb) * u_on.x;
    if (!gl_FrontFacing) normal = -normal;
    break;
  }
  case ${MADE.bulb}: {
    int which = int(v_color.r + 0.5);
    if (which == 1) glow = vec3(1.0, 0.85, 0.6) * 3.0 * u_on.x;
    else if (which == 2) glow = vec3(1.0, 0.78, 0.5) * 1.6 * u_on.y;
    else if (which == 3) glow = vec3(1.0, 0.66, 0.3) * u_on.z * (1.1 + 0.25 * sin(u_time * 1.3 + v_color.g * 40.0));
    else glow = v_color.rgb * vec3(0.5, 0.3, 0.13) * smoothstep(0.06, 0.16, v_uv.y);
    if (which > 0) base = vec3(0.7, 0.62, 0.5);
    break;
  }
  case ${MADE.ember}: {
    float bark = clouds(v_uv * vec2(90.0, 26.0));
    float hot = clouds(v_place.xy * 21.0 + vec2(0.0, u_time * 0.12)) + 0.18 * sin(u_time * 2.1 + v_place.x * 30.0);
    base = vec3(0.1, 0.06, 0.04) * (0.35 + bark);
    glow = mix(vec3(0.9, 0.09, 0.01), vec3(1.7, 0.75, 0.16), hot) * smoothstep(0.42, 0.75, hot) * v_color.r * u_on.w * (0.35 + bark);
    rough = 1.0;
    break;
  }
  case ${MADE.picture}: base = texture(u_pictures, vec3(v_uv, v_color.r)).rgb; rough = 0.5; break;
  default: break;
  }
  color = seen(lit(base, normal, v_place, rough, u_free, v_middle) + glow, u_dim * (1.0 - u_free));
}`,
}
export const ROOM_SHADOWS = {
  corner: `${HEAD}
layout(location = 0) in vec3 a_place;
uniform mat4 u_view;
void main() { gl_Position = u_view * vec4(a_place, 1.0); }`,
  dot: `${HEAD}void main() {}`,
}

// ---- Hands

export const HAND = {
  corner: `${HEAD}
layout(location = 0) in vec3 a_place;
layout(location = 1) in vec3 a_normal;
layout(location = 2) in vec4 a_bones; // two bones, the weight of the first, what it is
layout(location = 3) in vec2 a_uv;
uniform mat4 u_view;
uniform mat4 u_model;
uniform mat4 u_bones[${BONES}];
uniform float u_flip;
out vec3 v_place;
out vec3 v_normal;
out vec3 v_own;
out vec2 v_uv;
flat out float v_kind;
void main() {
  mat4 bone = u_bones[int(a_bones.x)] * a_bones.z + u_bones[int(a_bones.y)] * (1.0 - a_bones.z);
  vec3 p = (bone * vec4(a_place, 1.0)).xyz * vec3(u_flip, 1.0, 1.0);
  v_place = (u_model * vec4(p, 1.0)).xyz;
  v_normal = mat3(u_model) * (mat3(bone) * a_normal * vec3(u_flip, 1.0, 1.0));
  v_own = a_place;
  v_uv = a_uv;
  v_kind = a_bones.w;
  gl_Position = u_view * vec4(v_place, 1.0);
}`,
  dot: `${HEAD}${NOISE}${LIGHT}
uniform vec3 u_skin;
uniform vec3 u_wool;
in vec3 v_place;
in vec3 v_normal;
in vec3 v_own;
in vec2 v_uv;
flat in float v_kind;
out vec4 color;
void main() {
  vec3 normal = normalize(v_normal);
  vec3 look = normalize(u_eye - v_place);
  vec3 base;
  float rough = 0.58;
  if (v_kind > 1.5) {
    vec2 q = v_uv / vec2(0.0068, 0.0052);
    vec2 f = fract(q) - 0.5;
    base = u_wool * (0.55 + 0.6 * smoothstep(0.45, 0.05, abs(f.y - 0.6 * abs(f.x) + 0.15)));
    // The cuff is ribbed.
    if (v_uv.y < 0.075) base = u_wool * (0.6 + 0.45 * abs(sin(v_uv.x * 3.1416 / 0.0068)));
    rough = 1.0;
  } else {
    base = u_skin * (0.95 + 0.1 * noise(v_own.xy * 260.0));
    // Redder at the tips and over the joints, where there is more blood than bone.
    base *= mix(vec3(1.0), vec3(1.1, 0.86, 0.82), smoothstep(0.12, 0.19, v_own.y) * 0.8 + 0.25 * noise(v_own.xy * 55.0));
    if (v_kind > 0.5) {
      base = mix(base, u_skin * vec3(1.18, 1.02, 1.0) + 0.05, 0.75);
      rough = 0.25;
    }
  }
  vec3 light = lit(base, normal, v_place, rough, 0.62, -1000.0);
  // Light goes a little way into skin.
  float edge = pow(1.0 - max(dot(normal, look), 0.0), 2.6);
  if (v_kind < 1.5) light += base * vec3(0.55, 0.16, 0.1) * edge * 0.6;
  color = seen(light, 0.0);
}`,
}

// ---- Windows, and the weather behind them

export const GLASS = {
  corner: `${HEAD}
layout(location = 0) in vec3 a_place;
layout(location = 1) in vec3 a_normal;
layout(location = 2) in vec2 a_uv;
layout(location = 3) in vec3 a_right;
layout(location = 4) in float a_seed;
uniform mat4 u_view;
out vec3 v_place;
out vec3 v_normal;
out vec3 v_right;
out vec2 v_uv;
flat out float v_seed;
void main() {
  v_place = a_place;
  v_normal = a_normal;
  v_right = a_right;
  v_uv = a_uv;
  v_seed = a_seed;
  gl_Position = u_view * vec4(a_place, 1.0);
}`,
  dot: `${HEAD}${NOISE}${LIGHT}
uniform vec3 u_high;
uniform vec3 u_low;
uniform vec3 u_land;
uniform vec4 u_weather; // rain, snow, night, a flash
in vec3 v_place;
in vec3 v_normal;
in vec3 v_right;
in vec2 v_uv;
flat in float v_seed;
out vec4 color;

/** What is out there, that way. \`soft\`: how blurred. */
vec3 outside(vec2 d, float soft) {
  float cloudy = max(u_weather.x, u_weather.y);
  vec3 sky = mix(u_low, u_high, smoothstep(-0.1, 0.9, d.y));
  float cloud = clouds(d * vec2(1.6, 3.2) + vec2(u_time * 0.012, 0.0));
  sky *= mix(1.0, 0.65 + 0.7 * cloud, 0.35 + 0.5 * cloudy);
  sky += u_weather.w * vec3(0.75, 0.8, 1.0) * (0.35 + cloud);
  if (u_weather.z > 0.5) {
    float moon = length(d - vec2(0.38, 0.6));
    sky += (smoothstep(0.075 + soft, 0.07 - soft * 0.4, moon) * vec3(0.95, 0.93, 0.82) + 0.12 * exp(-moon * 5.0)) * (1.0 - 0.96 * cloudy);
    vec2 star = d * 46.0;
    float there = chance(floor(star));
    sky += step(0.972, there) * smoothstep(0.22, 0.0, length(fract(star) - 0.5)) * (1.0 - cloudy) * step(soft, 0.02) * (0.5 + 0.5 * sin(u_time * 2.0 + there * 900.0));
  }
  vec3 view = sky;
  // Hills, then trees before them.
  float hills = 0.05 + 0.13 * noise(vec2(d.x * 1.7 + 3.0, 1.0)) + 0.03 * noise(vec2(d.x * 6.0, 5.0));
  view = mix(view, mix(u_land, sky, 0.55), smoothstep(hills + soft, hills - soft, d.y));
  float at = d.x * 9.0;
  float tip = abs(fract(at) - 0.5) * 2.0;
  float trees = -0.13 + 0.24 * chance(vec2(floor(at), 3.0)) * (1.0 - tip) + 0.09 * noise(vec2(d.x * 22.0, 9.0));
  view = mix(view, u_land, smoothstep(trees + soft, trees - soft, d.y));
  // Somebody is at home over there.
  for (int i = 0; i < 5; i++) {
    float f = float(i);
    vec2 house = vec2(-1.3 + f * 0.62 + 0.25 * chance(vec2(f, 2.0)), -0.07 - 0.12 * chance(vec2(f, 6.0)));
    float r = 0.012 + soft * 0.75;
    float disc = smoothstep(r, r * 0.55, length(d - house));
    view += vec3(1.0, 0.56, 0.2) * disc * mix(0.12, 1.0, u_weather.z) * 0.013 / r;
  }
  if (u_weather.y > 0.0)
    for (int i = 0; i < 4; i++) {
      float f = float(i);
      vec2 q = d * (7.0 + f * 5.0) + vec2(sin(u_time * 0.5 + f) * 0.4, u_time * (0.9 - f * 0.12)) + f * 13.7;
      vec2 c = floor(q);
      vec2 flake = fract(q) - 0.5 - (vec2(chance(c), chance(c + 9.0)) - 0.5) * 0.7;
      view += smoothstep(0.1, 0.02, length(flake)) * step(0.35, chance(c + 4.0)) * u_weather.y * mix(0.5, 0.17, u_weather.z);
    }
  return view;
}
/** Water on the glass: how it bends the light, and in z where it has wiped the mist away. */
vec3 water(vec2 uv, float t) {
  vec3 result = vec3(0.0);
  // Small drops that stay a while.
  vec2 q = uv * 38.0;
  vec2 c = floor(q);
  vec3 h = vec3(chance(c), chance(c + 31.0), chance(c + 57.0));
  vec2 p = fract(q) - 0.5 - (h.xy - 0.5) * 0.55;
  float age = fract(t * 0.045 + h.z * 9.0);
  float r = (0.1 + 0.24 * h.z) * smoothstep(0.0, 0.05, age);
  float drop = smoothstep(r, r * 0.45, length(p)) * smoothstep(1.0, 0.7, age);
  result += vec3(p * drop * 2.2, drop);
  // Large ones that run down, and leave a trail.
  for (int i = 0; i < 2; i++) {
    float f = float(i);
    vec2 g = uv * vec2(8.0 + f * 5.0, 1.5 + f * 0.7) + f * 3.3;
    float col = floor(g.x), s = chance(vec2(col, f));
    float go = t * (0.1 + 0.22 * s);
    g.y += go + 0.16 * sin(go * 9.0 + s * 30.0) + s * 17.0;
    vec2 id = vec2(col, floor(g.y));
    if (chance(id + 3.0) < 0.35) continue;
    vec2 cell = vec2(1.0 / (8.0 + f * 5.0), 1.0 / (1.5 + f * 0.7));
    vec2 m = fract(g) - vec2(0.5 + (chance(id) - 0.5) * 0.5 + 0.07 * sin(uv.y * 26.0 + s * 9.0), 0.16);
    vec2 metres = m * cell;
    float big = 0.0075 - f * 0.002;
    float body = smoothstep(big, big * 0.45, length(metres * vec2(1.0, metres.y > 0.0 ? 0.6 : 1.0)));
    float trail = smoothstep(big * 0.75, big * 0.3, abs(metres.x)) * smoothstep(-0.005, 0.01, metres.y) * smoothstep(0.8, 0.0, m.y);
    float bead = trail * smoothstep(0.55, 0.9, noise(vec2(col * 7.0, uv.y * 130.0)));
    result += vec3(metres / big * (body + 0.35 * bead) * 0.9, max(body, trail));
  }
  return result;
}
void main() {
  vec3 way = v_place - u_eye;
  way /= max(dot(way, -v_normal), 0.05);
  vec2 d = vec2(dot(way, v_right), way.y) + vec2(v_seed * 0.05, 0.0);
  vec3 wet = water(v_uv + v_seed, u_time) * u_weather.x;
  float mist = u_weather.x * 0.055 + u_weather.y * 0.02;
  // Mist gathers at the edges, and in the cold so does ice.
  vec2 rim = vec2(${n(PANE.w / 2)}, ${n(PANE.h / 2)}) - abs(v_uv);
  float edge = exp(-min(rim.x, rim.y) / 0.09);
  float soft = mix(0.006 + mist * (0.6 + 0.8 * edge), 0.008, clamp(wet.z, 0.0, 1.0));
  vec3 result = outside(d - wet.xy * 0.55, soft);
  result = mix(result, vec3(0.5, 0.55, 0.62) * (u_low + 0.05), (1.0 - clamp(wet.z, 0.0, 1.0)) * mist * (2.2 + 5.0 * edge));
  result *= 1.0 + 0.5 * wet.y;
  float ice = u_weather.y * smoothstep(0.5, 0.75, edge * 0.75 + 0.45 * clouds(v_uv * 22.0));
  result = mix(result, (u_low + 0.12) * vec3(1.1, 1.2, 1.3), ice * 0.7);
  // The lamp and the fire, seen in the glass.
  vec3 back = reflect(normalize(v_place - u_eye), normalize(v_normal + vec3(wet.xy, 0.0) * 0.12));
  float lamp = max(dot(back, normalize(u_lampAt - v_place)), 0.0), fire = max(dot(back, normalize(u_fireAt - v_place)), 0.0);
  result += u_lamp * (pow(lamp, 900.0) * 0.05 + pow(lamp, 60.0) * 0.004) + u_fire * (pow(fire, 500.0) * 0.05 + pow(fire, 40.0) * 0.004);
  color = seen(result, u_dim);
}`,
}

// ---- What only shines: flames, sparks, dust in the light, steam

export const SHINE = { fire: 0, dot: 1, halo: 2, steam: 3, candle: 4 }
export const GLOWS = {
  corner: `${HEAD}
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec3 i_place;
layout(location = 2) in vec4 i_kind;  // how wide and high, what it is, a number of its own
layout(location = 3) in vec3 i_color;
uniform mat4 u_view;
uniform vec3 u_eye;
out vec2 v_uv;
flat out vec2 v_kind;
flat out vec3 v_color;
void main() {
  vec3 to = u_eye - i_place;
  vec3 right = normalize(vec3(to.z, 0.0, -to.x));
  bool stands = i_kind.z < 0.5 || i_kind.z > 2.5;
  vec3 up = stands ? vec3(0.0, 1.0, 0.0) : normalize(cross(to, right));
  vec3 p = i_place + right * a_corner.x * i_kind.x + up * a_corner.y * i_kind.y;
  if (i_kind.z > 1.5 && i_kind.z < 2.5) p += normalize(to) * 0.12;
  v_uv = a_corner;
  v_kind = i_kind.zw;
  v_color = i_color;
  gl_Position = u_view * vec4(p, 1.0);
}`,
  dot: `${HEAD}${NOISE}
uniform float u_time;
uniform float u_dim;
in vec2 v_uv;
flat in vec2 v_kind;
flat in vec3 v_color;
out vec4 color;
void main() {
  int kind = int(v_kind.x + 0.5);
  float r = length(v_uv);
  vec3 light = vec3(0.0);
  if (kind == ${SHINE.fire}) {
    float y = v_uv.y * 0.5 + 0.5, t = u_time * 1.45 + v_kind.y * 17.0;
    float sway = clouds(vec2(v_uv.x * 1.5 + v_kind.y * 9.0, y * 1.7 - t));
    float x = v_uv.x + (sway - 0.5) * 1.15 * y + 0.16 * sin(t * 1.7 + y * 4.0) * y;
    float tongues = noise(vec2(x * 4.2 + v_kind.y * 5.0, y * 2.2 - t * 1.35));
    float body = 1.0 - abs(x) / (0.92 * pow(1.0 - y * 0.92, 0.75)) - y * 0.75;
    float hot = clamp((body + (tongues - 0.42) * 1.35) * 1.3, 0.0, 1.0) * smoothstep(0.0, 0.07, y);
    light = vec3(1.0, 0.24, 0.035) * smoothstep(0.02, 0.4, hot) * 0.75 + vec3(0.65, 0.45, 0.08) * smoothstep(0.3, 0.75, hot) + vec3(0.2, 0.25, 0.3) * smoothstep(0.75, 1.0, hot);
  } else if (kind == ${SHINE.dot}) light = vec3(smoothstep(1.0, 0.0, r));
  else if (kind == ${SHINE.halo}) light = vec3(pow(max(1.0 - r, 0.0), 2.6));
  else if (kind == ${SHINE.steam}) {
    float y = v_uv.y * 0.5 + 0.5;
    float x = v_uv.x + 0.55 * sin(y * 5.0 - u_time * 1.1 + v_kind.y * 6.0) * y;
    light = vec3(smoothstep(0.42, 0.0, abs(x)) * clouds(vec2(x * 3.0, y * 3.0 - u_time * 0.5)) * smoothstep(0.0, 0.15, y) * (1.0 - y));
  } else {
    float y = v_uv.y * 0.5 + 0.5;
    float x = v_uv.x + 0.22 * sin(u_time * 5.0 + v_kind.y * 9.0) * y * y;
    float body = 1.0 - abs(x) / (0.62 * sqrt(max(y, 0.0)) * (1.0 - y) * 2.6 + 0.001);
    light = mix(vec3(1.0, 0.42, 0.08), vec3(1.0, 0.86, 0.5), smoothstep(0.1, 0.8, body)) * smoothstep(0.0, 0.35, body);
  }
  color = vec4(light * v_color * (1.0 - u_dim * 0.7), 1.0);
}`,
}
