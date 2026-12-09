// 1단계 Node 점검: WebGL 없이 행렬·좌표계 계약만 계산으로 확인한다.
// 실행: node qa/stage1_node_check.js   (FabricLight_구현 폴더에서)
// 브라우저 렌더링 검증을 대신하지 않는다.
"use strict";
var fs = require("fs");
var vm = require("vm");
var path = require("path");
var root = path.join(__dirname, "..");

var context = { console: console, Math: Math, JSON: JSON, Float32Array: Float32Array, Uint16Array: Uint16Array };
vm.createContext(context);
["lib/MV.js", "js/state.js", "js/mesh.js", "js/renderer.js"].forEach(function (file) {
    vm.runInContext(fs.readFileSync(path.join(root, file), "utf8"), context, { filename: file });
});

var results = [];
function check(name, ok, detail) { results.push((ok ? "PASS " : "FAIL ") + name + (detail ? "  " + detail : "")); }

vm.runInContext([
    "var model = rotateX(-90);",
    "var normalWorld = mult(model, vec4(0,0,1,0));",
    "var cornerWorld = mult(model, vec4(1,1,0,1));",
    "var view = createViewMatrix(state.camera);",
    "var proj = perspective(CAMERA_FIELD_OF_VIEW, 640/720, CAMERA_NEAR, CAMERA_FAR);",
    "var mvp = mult(proj, mult(view, model));",
    "var mesh = createFabricMesh('plane');",
    "var ndcCorners = [[-1,-1],[1,-1],[1,1],[-1,1]].map(function(c){ var p = mult(mvp, vec4(c[0],c[1],0,1)); return [p[0]/p[3], p[1]/p[3], p[2]/p[3]]; });",
    "var eye = cameraEyePosition(state.camera);"
].join("\n"), context);

var c = context;
function near(a, b) { return Math.abs(a - b) < 1e-9; }
check("모델 +z 법선 → 월드 +Y", near(c.normalWorld[0], 0) && near(c.normalWorld[1], 1) && near(c.normalWorld[2], 0), JSON.stringify(c.normalWorld));
check("모델 (1,1,0) → 월드 (1,0,-1)", near(c.cornerWorld[0], 1) && near(c.cornerWorld[1], 0) && near(c.cornerWorld[2], -1), JSON.stringify(c.cornerWorld));
check("메시 정점 수 65×65, 인덱스 64×64×6", c.mesh.positions.length === 4225 && c.mesh.indices.length === 24576);
check("인덱스 최대값 < 65536 (UNSIGNED_SHORT)", Math.max.apply(null, c.mesh.indices) < 65536);
var allInside = c.ndcCorners.every(function (p) { return Math.abs(p[0]) <= 1 && Math.abs(p[1]) <= 1 && p[2] > -1 && p[2] < 1; });
check("기본 카메라에서 평면 네 모서리가 viewport·깊이 범위 안", allInside, JSON.stringify(c.ndcCorners.map(function (p) { return p.map(function (v) { return +v.toFixed(3); }); })));
check("카메라가 원단 위(+Y)에 있음", c.eye[1] > 0, JSON.stringify(c.eye.map(function (v) { return +v.toFixed(3); })));
// 화면에서 반시계(CCW) 방향인지: 첫 삼각형을 투영해 부호 면적을 본다.
var tri = c.mesh.indices.slice(0, 3).map(function (i) { var p = c.mult(c.mvp, c.mesh.positions[i]); return [p[0] / p[3], p[1] / p[3]]; });
var area = (tri[1][0] - tri[0][0]) * (tri[2][1] - tri[0][1]) - (tri[2][0] - tri[0][0]) * (tri[1][1] - tri[0][1]);
check("위에서 볼 때 삼각형이 반시계(앞면)", area > 0, "signedArea=" + area.toExponential(2));

console.log(results.join("\n"));
process.exitCode = results.some(function (r) { return r.indexOf("FAIL") === 0; }) ? 1 : 0;
