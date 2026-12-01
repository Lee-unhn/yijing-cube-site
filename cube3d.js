// 立方體與銅錢的 3D 版（three.js r187，MIT，檔案在 web/vendor/three/）。2026-11-29 Lee：「可以用three.js做一些更有趣的」
// 主程式（index.html）是一般 script；這個模組載入後掛到 window.Cube3D 並發出 cube3d-ready。
// 載不到（舊瀏覽器、沒有 WebGL）時主程式照舊用 2D 畫布，功能不受影響。
// 座標一律用 Yi.position（六維投影到三維），3D 只負責畫：點、邊、走過的路、走向之卦、鏡頭跟著紅點。
import * as THREE from "./vendor/three/three.module.js";

const COLOR = { ink: 0x1d1a16, red: 0xb8322a, jade: 0x3f7f6b, gold: 0xa8782a, paper: 0xf3ede0 };
const KAI = getComputedStyle(document.documentElement).getPropertyValue("--kai").trim() || "serif";
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const UPRIGHT = Math.PI / 2;   // 銅錢轉這個角度時「六爻通寶」是正的（六上、爻下、通右、寶左），2026-11-29 實測

function ringTexture(css, width = 10) {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d");
  g.strokeStyle = css; g.lineWidth = width; g.beginPath(); g.arc(64, 64, 64 - width, 0, Math.PI * 2); g.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// 一條粗線＝一根細圓柱：給「走過的路」（紅）和「走向之卦」（綠）用（WebGL 的線不能調粗細）
class Rods {
  constructor(parent, color, n) {
    this.mat = new THREE.MeshStandardMaterial({ color, roughness: .6, transparent: true });
    this.geo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, false);
    this.list = Array.from({ length: n }, () => { const m = new THREE.Mesh(this.geo, this.mat); m.visible = false; parent.add(m); return m; });
  }
  set(segs, radius, opacity) {
    this.mat.opacity = opacity;
    this.list.forEach((m, i) => {
      const s = segs[i];
      if (!s) { m.visible = false; return; }
      const a = new THREE.Vector3(...s[0]), b = new THREE.Vector3(...s[1]), d = b.clone().sub(a), len = d.length();
      if (len < 1e-5) { m.visible = false; return; }
      m.visible = true;
      m.position.copy(a).addScaledVector(d, .5);
      m.quaternion.setFromUnitVectors(Y_AXIS, d.normalize());
      m.scale.set(radius, len, radius);
    });
  }
}

class Cube {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.r.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(COLOR.paper, 4, 14);   // 遠的點與邊淡進宣紙裡，看得出前後
    this.cam = new THREE.PerspectiveCamera(35, 1, .05, 100);
    this.cam.position.set(0, 0, 8);
    this.group = new THREE.Group(); this.group.rotation.order = "XYZ"; this.scene.add(this.group);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.7));
    const sun = new THREE.DirectionalLight(0xfff4e0, 1.5); sun.position.set(2, 3, 5); this.scene.add(sun);
    this.pts = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshStandardMaterial({ roughness: .55 }), 64);
    this.pts.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pts.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(64 * 3), 3);
    this.group.add(this.pts);
    const lines = (n, opacity) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 6), 3).setUsage(THREE.DynamicDrawUsage));
      const l = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: COLOR.ink, transparent: true, opacity }));
      this.group.add(l); return l;
    };
    this.edges = lines(192, .26);
    this.growing = lines(32, .75);
    this.trail = new Rods(this.group, COLOR.red, 6);
    this.walk = new Rods(this.group, COLOR.jade, 6);
    this.halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: ringTexture("#b8322a"), transparent: true, depthWrite: false, opacity: .55 }));
    this.group.add(this.halo);
    const fpTex = ringTexture("#a8782a", 8);
    this.fp = Array.from({ length: 64 }, () => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: fpTex, transparent: true, depthWrite: false, opacity: .6 }));
      s.visible = false; this.group.add(s); return s;
    });
    this.shift = new THREE.Vector3(); this.dist = null; this.t0 = performance.now();
    this.m4 = new THREE.Matrix4(); this.col = new THREE.Color(); this.v = new THREE.Vector3();
  }
  resize(w, h, dpr) {
    this.w = w; this.h = h;
    this.r.setPixelRatio(dpr); this.r.setSize(w, h, false);
    this.cam.aspect = w / Math.max(1, h); this.cam.updateProjectionMatrix();
  }
  // st：count、pos（每點三維座標）、edges [[a,b,正在長]]、kind（每點 ink/red/jade/gold）、size、trail、walk、yaw、pitch、
  //     focus（鏡頭往哪一點靠，-1＝不靠）、extent、zoom、footprints、here
  // 回傳每個點在畫面上的位置 {x,y,z,k}，主程式拿來畫字與滑鼠提示
  frame(st) {
    const { pos, count } = st, ext = st.extent;
    // 畫布被隱藏時大小是 0（首頁不顯示立方體）：不畫。2026-12-01 抓到：大小 0 時鏡頭距離算成無限大，之後永遠是無效數字、小地圖一片空白
    if (!(this.w > 1 && this.h > 1)) return [];
    this.group.rotation.set(st.pitch, st.yaw, 0);
    // 鏡頭距離跟著立方體大小走；解卦後拉近一點
    const want = 4.3 * ext * (st.zoom || 1) / Math.min(1, this.cam.aspect);
    this.dist = this.dist === null || !Number.isFinite(this.dist) ? want : this.dist + (want - this.dist) * .08;
    this.cam.position.set(0, 0, this.dist); this.cam.lookAt(0, 0, 0);
    // 霧跟著鏡頭距離走：近的那半邊清楚、遠的那半邊淡進宣紙（寫死距離時，窄欄裡鏡頭一拉遠整個立方體都會被霧蓋掉）
    this.scene.fog.near = this.dist - ext * .2; this.scene.fog.far = this.dist + ext * 2.6;
    // 紅點往畫面中間靠一半，讓人看得出「我在這裡」
    const target = new THREE.Vector3();
    if (st.focus >= 0 && pos[st.focus]) target.set(...pos[st.focus]).applyEuler(this.group.rotation).multiplyScalar(-.45);
    this.shift.lerp(target, .06);
    this.group.position.copy(this.shift);
    this.group.updateMatrixWorld();

    const base = ext * .016, pulse = 1 + .12 * Math.sin((performance.now() - this.t0) / 260);
    for (let i = 0; i < 64; i++) {
      const on = i < count, s = on ? base * (st.size[i] || 1) * (st.kind[i] === "red" ? pulse : 1) : 0;
      this.m4.makeScale(s, s, s).setPosition(...(on ? pos[i] : [0, 0, 0]));
      this.pts.setMatrixAt(i, this.m4);
      this.pts.setColorAt(i, this.col.setHex(COLOR[on ? st.kind[i] : "ink"]));
    }
    this.pts.count = count;
    this.pts.instanceMatrix.needsUpdate = true; this.pts.instanceColor.needsUpdate = true;
    const fill = (obj, list) => {
      const a = obj.geometry.attributes.position; let k = 0;
      for (const [p, q] of list) { a.array.set(pos[p], k); a.array.set(pos[q], k + 3); k += 6; }
      obj.geometry.setDrawRange(0, list.length * 2); a.needsUpdate = true;
    };
    fill(this.edges, st.edges.filter((e) => !e[2]));
    fill(this.growing, st.edges.filter((e) => e[2]));
    const segs = (idx) => idx.slice(1).map((v, i) => [pos[idx[i]], pos[v]]);
    this.trail.set(segs(st.trail), ext * .006, st.trailFaint ? .35 : .9);
    let w = [];
    if (st.walk) {
      const { path, t } = st.walk, n = path.length - 1, u = Math.min(1, t) * n;
      for (let s = 0; s < n && u > s; s++) {
        const a = pos[path[s]], b = pos[path[s + 1]], f = Math.min(1, u - s);
        w.push([a, a.map((x, j) => x + (b[j] - x) * f)]);
      }
    }
    this.walk.set(w, ext * .008, .95);
    this.halo.visible = st.here >= 0 && !!pos[st.here];
    if (this.halo.visible) { this.halo.position.set(...pos[st.here]); this.halo.scale.setScalar(base * 7 * pulse); }
    this.fp.forEach((s, i) => {
      const v = st.footprints[i];
      s.visible = v !== undefined && !!pos[v];
      if (s.visible) { s.position.set(...pos[v]); s.scale.setScalar(base * 5.5); }
    });
    this.r.render(this.scene, this.cam);

    const out = [];
    for (let i = 0; i < count; i++) {
      this.v.set(...pos[i]).applyMatrix4(this.group.matrixWorld);
      const d = this.v.distanceTo(this.cam.position);
      this.v.project(this.cam);
      out[i] = { x: (this.v.x + 1) / 2 * this.w, y: (1 - this.v.y) / 2 * this.h, z: d, k: Math.max(.4, Math.min(1.4, this.dist / d)) };
    }
    return out;
  }
}

// 三枚銅錢：真的拋起來、翻幾圈、落下；朝上的那面＝這一擲的結果（背 3、字 2）
function coinFace(back) {
  const c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(100, 90, 20, 128, 128, 128);
  grad.addColorStop(0, "#ecd38f"); grad.addColorStop(.6, "#b8903f"); grad.addColorStop(1, "#7a5a26");
  g.fillStyle = grad; g.beginPath(); g.arc(128, 128, 128, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#7a5c2b"; g.lineWidth = 10; g.beginPath(); g.arc(128, 128, 116, 0, Math.PI * 2); g.stroke();
  g.lineWidth = 6; g.strokeRect(100, 100, 56, 56);
  g.clearRect(104, 104, 48, 48);   // 方孔
  if (!back) {
    g.fillStyle = "#3d2c10"; g.font = `bold 46px ${KAI}`; g.textAlign = "center"; g.textBaseline = "middle";
    [["六", 128, 58], ["爻", 128, 198], ["通", 198, 128], ["寶", 58, 128]].forEach(([t, x, y]) => g.fillText(t, x, y));
  } else {
    g.strokeStyle = "rgba(61,44,16,.5)"; g.lineWidth = 4; g.beginPath(); g.arc(128, 128, 80, 0, Math.PI * 2); g.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
class Coins {
  constructor(canvas) {
    this.r = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true });
    this.r.setClearColor(0x000000, 0);
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(32, 1, .1, 50);
    this.cam.position.set(0, 5.4, 5.2); this.cam.lookAt(0, .7, 0);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 2.2); sun.position.set(2, 6, 3); this.scene.add(sun);
    const geo = new THREE.CylinderGeometry(.62, .62, .09, 48);
    const side = new THREE.MeshStandardMaterial({ color: 0x8a6a2c, roughness: .4, metalness: .5 });
    const face = (back) => new THREE.MeshStandardMaterial({ map: coinFace(back), roughness: .45, metalness: .35, transparent: true, alphaTest: .5 });
    this.coins = [-1.55, 0, 1.55].map((x) => {
      const m = new THREE.Mesh(geo, [side, face(false), face(true)]);   // 上面＝字、下面＝背
      m.position.set(x, 0, 0); this.scene.add(m); return m;
    });
  }
  size(w, h, dpr) { this.r.setPixelRatio(dpr); this.r.setSize(w, h, false); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  // faces：三枚的結果（3＝背、2＝字）；dur：落地時間（毫秒）
  toss(faces, dur) {
    const start = performance.now(), plan = faces.map((f, i) => ({
      turns: 3 + i + Math.floor(Math.random() * 2), end: f === 3 ? Math.PI : 0, dur: dur + i * Math.min(120, dur / 6),
      wob: (Math.random() - .5) * .6, spin: (Math.random() - .5) * .6,
    }));
    return new Promise((done) => {
      const step = () => {
        const now = performance.now() - start;
        let all = true;
        this.coins.forEach((c, i) => {
          const p = plan[i], t = Math.min(1, now / p.dur);
          if (t < 1) all = false;
          const ease = 1 - Math.pow(1 - t, 3);
          const fly = Math.min(1, t / .82), bounce = t > .82 ? Math.sin((t - .82) / .18 * Math.PI) * .12 : 0;
          c.position.y = 1.7 * Math.sin(Math.PI * fly) * (1 - fly * .15) + bounce;
          c.rotation.set(ease * (p.turns * Math.PI * 2) + p.end * ease, UPRIGHT + p.spin * ease, p.wob * (1 - ease));
          if (t >= 1) c.rotation.set(p.end, UPRIGHT + p.spin, 0);
        });
        this.r.render(this.scene, this.cam);
        if (all) done(); else requestAnimationFrame(step);
      };
      step();
    });
  }
}

window.Cube3D = { Cube, Coins };
window.dispatchEvent(new Event("cube3d-ready"));
