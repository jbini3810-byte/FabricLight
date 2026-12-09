// 1단계 Fable 검토용 독립 점검. 실행: node qa/stage1_fable_check.js  (FabricLight_구현 폴더에서)
// 기록형 가짜 GL·가짜 DOM으로 index.html의 스크립트를 순서대로 실행해
// 초기화 → 첫 프레임 → 디버그 훅 경로의 GL 호출과 uniform 값을 확인한다.
// 행렬은 MV.js를 쓰지 않는 별도 식으로 다시 계산해 대조한다.
// 실제 GPU·브라우저 렌더링 검증이 아니다. 프로젝트 코드는 바꾸지 않는다.
"use strict";
const fs = require("fs"), vm = require("vm"), path = require("path"), crypto = require("crypto");
const root = path.join(__dirname, "..");
const read = (file) => fs.readFileSync(path.join(root, file), "utf8");
const out = [];
function check(name, ok, detail) { out.push((ok ? "PASS " : "FAIL ") + name + (detail ? "  " + detail : "")); }
function info(text) { out.push("INFO " + text); }
const close = (a, b, e) => Math.abs(a - b) <= (e || 1e-5);

// ---------- 0. lib 해시 (lib/출처.md 기록과 대조) ----------
const expectedHash = {
    "lib/MV.js": "7193e6d92390fb8cd21d5ef1526378d5cc168c2ece2a77f80a39a1edcecc87ba",
    "lib/initShaders.js": "2ec81720134b0b26caf15701f0cddb2af0024a991918a5aeb7bb5ba714727c67",
    "lib/webgl-utils.js": "4fce9b1431579d787c84410757363a69f3a98a7b2c498344d7aa004990a6169f"
};
Object.keys(expectedHash).forEach(function (file) {
    const hash = crypto.createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex");
    check("lib 해시가 출처.md 기록과 일치 " + file, hash === expectedHash[file]);
});

// ---------- 1. index.html: 스크립트 순서, 셰이더 선언 ↔ renderer.js 이름 ----------
const html = read("index.html");
const scripts = Array.from(html.matchAll(/<script src="([^"]+)"/g)).map((m) => m[1]);
check("스크립트 순서 lib 3개 → state → mesh → texture → renderer → ui → main",
    scripts.join(",") === "lib/webgl-utils.js,lib/initShaders.js,lib/MV.js,js/state.js,js/mesh.js,js/texture.js,js/renderer.js,js/ui.js,js/main.js");
function shaderText(id) {
    return html.match(new RegExp('<script id="' + id + '"[^>]*>([\\s\\S]*?)</script>'))[1];
}
function declared(source, kind) {
    return Array.from(source.matchAll(new RegExp(kind + "\\s+\\w+\\s+(\\w+)\\s*;", "g"))).map((m) => m[1]);
}
const vertexSource = shaderText("vertex-shader"), fragmentSource = shaderText("fragment-shader");
const shaderUniforms = declared(vertexSource, "uniform").concat(declared(fragmentSource, "uniform")).sort();
const listedUniforms = Array.from(read("js/renderer.js").match(/var uniformNames = \[([\s\S]*?)\];/)[1].matchAll(/"(\w+)"/g)).map((m) => m[1]).sort();
check("셰이더 uniform 선언 = renderer.js uniformNames", JSON.stringify(shaderUniforms) === JSON.stringify(listedUniforms), shaderUniforms.length + "개");
check("셰이더 attribute = aPosition, aNormal, aTexCoord", declared(vertexSource, "attribute").join(",") === "aPosition,aNormal,aTexCoord");
check("varying 이름이 정점·단편 셰이더에서 같음", declared(vertexSource, "varying").sort().join(",") === declared(fragmentSource, "varying").sort().join(","));
check("정점·단편이 함께 쓰는 uniform 없음 (정밀도 불일치 링크 오류 가능성 없음)",
    declared(vertexSource, "uniform").every((name) => declared(fragmentSource, "uniform").indexOf(name) < 0));

// ---------- 2. 기록형 가짜 GL + 가짜 DOM으로 실제 초기화·렌더 경로 실행 ----------
let calls = [], objectCount = 0;
const gl = new Proxy({}, {
    get: function (target, prop) {
        if (typeof prop !== "string") { return undefined; }
        if (prop === prop.toUpperCase()) { return "GL_" + prop; }   // 상수
        return function () {
            const args = Array.prototype.slice.call(arguments);
            calls.push([prop, args]);
            if (prop === "getAttribLocation") { return { aPosition: 0, aNormal: 1, aTexCoord: 2 }[args[1]]; }
            if (prop === "getUniformLocation") { return { uniform: args[1] }; }
            if (prop === "createBuffer") { return { buffer: ++objectCount }; }
            if (prop === "createTexture") { return { texture: ++objectCount }; }
            if (prop === "createShader" || prop === "createProgram") { return { object: ++objectCount }; }
            if (prop === "getShaderParameter" || prop === "getProgramParameter") { return true; }
            if (prop === "readPixels") { args[6].set([10, 20, 30, 255]); }
            return undefined;
        };
    }
});
const fakeCanvas = { width: 1280, height: 720, parentNode: null, getContext: (name) => (name === "webgl" ? gl : null) };
const labels = {};
const frameQueue = [];
const context = {
    console: console, Math: Math, JSON: JSON, Float32Array: Float32Array, Uint16Array: Uint16Array, Uint8Array: Uint8Array,
    alert: function (message) { throw new Error("alert: " + message); },
    WebGLRenderingContext: function () {},
    requestAnimationFrame: function (callback) { frameQueue.push(callback); },
    document: {
        getElementById: function (id) {
            if (id === "gl-canvas") { return fakeCanvas; }
            if (id === "vertex-shader") { return { text: vertexSource }; }
            if (id === "fragment-shader") { return { text: fragmentSource }; }
            if (id.indexOf("view-label-") === 0) { return { classList: { toggle: function (name, on) { labels[id] = on; } } }; }
            return null;
        }
    }
};
context.window = context;
vm.createContext(context);
scripts.forEach((file) => vm.runInContext(read(file), context, { filename: file }));

check("window.onload 등록", typeof context.onload === "function");
context.onload();
const state = context.state;
check("초기화 뒤 debugTerm = 4, FL 훅 = state·render·setState·readTerm, FL.state가 state와 같은 객체",
    state.debugTerm === 4 && ["state", "render", "setState", "readTerm"].every((key) => key in context.FL) && context.FL.state === state);
check("이름표 A 활성, B 비활성", labels["view-label-a"] === true && labels["view-label-b"] === false);
check("onload에서 requestAnimFrame 1회 예약", frameQueue.length === 1);

const names = () => calls.map((call) => call[0]);
const bufferCalls = calls.filter((call) => call[0] === "bufferData");
const bufferSizes = bufferCalls.map((call) => call[1][0].replace("GL_", "") + ":" + call[1][1].byteLength).join(" ");
const oneMesh = "ARRAY_BUFFER:67600 ARRAY_BUFFER:50700 ARRAY_BUFFER:33800 ELEMENT_ARRAY_BUFFER:49152";
check("버퍼 8개 바이트 크기 (평면·곡면 × 위치 4225×4f / 법선 ×3f / UV ×2f / 인덱스 24576×u16)", bufferSizes === oneMesh + " " + oneMesh, bufferSizes);
check("인덱스는 Uint16Array, 정점 자료는 Float32Array",
    bufferCalls.every((call) => call[1][0] === "GL_ELEMENT_ARRAY_BUFFER" ? call[1][1] instanceof Uint16Array : call[1][1] instanceof Float32Array));
check("DEPTH_TEST 켬, 무늬 텍스처 4장과 밉맵 4회",
    calls.some((call) => call[0] === "enable" && call[1][0] === "GL_DEPTH_TEST") &&
    names().filter((n) => n === "texImage2D").length === 4 && names().filter((n) => n === "generateMipmap").length === 4);

// 첫 프레임: onload 안에서 renderLoop()가 바로 한 번 그린다.
const clearIndex = names().indexOf("clear");
const frame = calls.slice(names().lastIndexOf("viewport", clearIndex));
const viewports = frame.filter((call) => call[0] === "viewport").map((call) => call[1].join(","));
check("viewport 순서: 전체 → A (0,0,640,720) → B (640,0,640,720)", viewports.join(" | ") === "0,0,1280,720 | 0,0,640,720 | 640,0,640,720", viewports.join(" | "));
check("clear는 프레임당 1회 (화면별로 다시 지우지 않음)", frame.filter((call) => call[0] === "clear").length === 1);
const draws = frame.filter((call) => call[0] === "drawElements");
check("drawElements 2회 (TRIANGLES, 24576, UNSIGNED_SHORT, 0)",
    draws.length === 2 && draws.every((call) => call[1].join(",") === "GL_TRIANGLES,24576,GL_UNSIGNED_SHORT,0"));

function viewSlices(frameCalls) {
    const starts = [];
    frameCalls.forEach(function (call, index) { if (call[0] === "viewport") { starts.push(index); } });
    return [frameCalls.slice(starts[1], starts[2]), frameCalls.slice(starts[2])];
}
function uniformArgs(slice, name) {
    const call = slice.find((c) => c[0].indexOf("uniform") === 0 && c[1][0] && c[1][0].uniform === name);
    return call ? call[1].slice(1) : null;
}
function plain(values) { return JSON.stringify(values.map((v) => (v && v.length !== undefined ? Array.from(v) : v))); }
const sliceA = viewSlices(frame)[0], sliceB = viewSlices(frame)[1];

// ---------- 독립 계산 (MV.js를 쓰지 않음) ----------
function normalized(v) { const len = Math.hypot(v[0], v[1], v[2]); return v.map((x) => x / len); }
function crossProduct(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function dotProduct(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function cameraBasis(camera) {
    const az = camera.azimuth * Math.PI / 180, el = camera.elevation * Math.PI / 180, d = camera.distance;
    const eye = [d * Math.cos(el) * Math.sin(az), d * Math.sin(el), d * Math.cos(el) * Math.cos(az)];
    const forward = normalized(eye.map((x) => -x));
    const side = normalized(crossProduct(forward, [0, 1, 0]));
    const up = crossProduct(side, forward);
    return { eye: eye, forward: forward, side: side, up: up };
}
function worldToEye(basis, p) {
    const r = [p[0] - basis.eye[0], p[1] - basis.eye[1], p[2] - basis.eye[2]];
    return [dotProduct(basis.side, r), dotProduct(basis.up, r), -dotProduct(basis.forward, r)];
}
const modelToWorld = (m) => [m[0], m[2], -m[1]];
function applyColumnMajor(a, p) { return [0, 1, 2, 3].map((r) => a[r] * p[0] + a[4 + r] * p[1] + a[8 + r] * p[2] + a[12 + r] * p[3]); }

const basis = cameraBasis(state.camera);
const modelViewUpload = uniformArgs(sliceA, "uModelViewMatrix"), projectionUpload = uniformArgs(sliceA, "uProjectionMatrix");
check("uniformMatrix4fv의 transpose 인자 false, Float32Array(16)",
    modelViewUpload[0] === false && modelViewUpload[1] instanceof Float32Array && modelViewUpload[1].length === 16 && projectionUpload[0] === false);
const samplePoints = [[1, 1, 0], [-1, -1, 0], [0.3, -0.7, 0.15], [0, 0, 0]];
check("GPU로 보낸 모델뷰(열 우선)로 변환한 점 = 독립 계산 [월드 (x, z, −y) → lookAt]",
    samplePoints.every(function (p) {
        const got = applyColumnMajor(modelViewUpload[1], [p[0], p[1], p[2], 1]);
        return worldToEye(basis, modelToWorld(p)).every((w, i) => close(w, got[i]));
    }));
const centerEye = applyColumnMajor(modelViewUpload[1], [0, 0, 0, 1]);
check("원단 중심 → 시점 좌표 (0, 0, −거리)", close(centerEye[0], 0) && close(centerEye[1], 0) && close(centerEye[2], -state.camera.distance),
    centerEye.slice(0, 3).map((v) => +v.toFixed(5)).join(", "));
const normalEye = applyColumnMajor(modelViewUpload[1], [0, 0, 1, 0]);
check("모델 법선 +z → 시점에서 월드 +Y와 같은 방향 (모델뷰 회전부)", worldToEye(basis, [basis.eye[0], basis.eye[1] + 1, basis.eye[2]]).every((w, i) => close(w, normalEye[i])),
    normalEye.slice(0, 3).map((v) => +v.toFixed(4)).join(", "));
const cot = 1 / Math.tan(25 * Math.PI / 180), P = projectionUpload[1];
check("투영 행렬 원소 (세로 시야각 50°, 종횡비 640/720, near 0.1, far 50)",
    close(P[0], cot / (640 / 720)) && close(P[5], cot) && close(P[10], -50.1 / 49.9) && close(P[14], -2 * 0.1 * 50 / 49.9) && close(P[11], -1) && close(P[15], 0),
    [P[0], P[5], P[10], P[14], P[11]].map((v) => +v.toFixed(4)).join(", "));
const normalUpload = uniformArgs(sliceA, "uNormalMatrix");
check("uNormalMatrix: ★3 자리 그대로 단위 행렬 9원소 전달 (채우지 않음)", normalUpload[1].length === 9 && Array.from(normalUpload[1]).join(",") === "1,0,0,0,1,0,0,0,1");
const lightA = uniformArgs(sliceA, "uLightPositionEye"), lightB = uniformArgs(sliceB, "uLightPositionEye");
check("광원 A·B 시점 좌표 = 독립 계산 (뷰 행렬만 적용, 모델 행렬 없음)",
    worldToEye(basis, state.views.A.light.position).every((w, i) => close(w, lightA[i])) &&
    worldToEye(basis, state.views.B.light.position).every((w, i) => close(w, lightB[i])),
    "A " + lightA.map((v) => +v.toFixed(3)).join(", ") + " / B " + lightB.map((v) => +v.toFixed(3)).join(", "));
const sharedNames = ["uModelViewMatrix", "uProjectionMatrix", "uNormalMatrix", "uTexRepeat", "uTexRotation", "uTexAspectScale",
    "uDebugTerm", "uTexture", "uKa", "uKd", "uKs", "uShininess", "uLightIntensity", "uShowAmbient", "uShowDiffuse", "uShowSpecular"];
check("기본 상태에서 A·B가 uniform 16종 동일, 광원 위치만 다름",
    sharedNames.every((name) => plain(uniformArgs(sliceA, name)) === plain(uniformArgs(sliceB, name))) && plain(lightA) !== plain(lightB));
check("uDebugTerm = 4, uTexRepeat = 2, uTexRotation = 0, uTexture = 0",
    uniformArgs(sliceA, "uDebugTerm")[0] === 4 && uniformArgs(sliceA, "uTexRepeat")[0] === 2 && uniformArgs(sliceA, "uTexRotation")[0] === 0 && uniformArgs(sliceA, "uTexture")[0] === 0);
function attributeSummary(slice) {
    const parts = [];
    let bound = null;
    slice.forEach(function (call) {
        if (call[0] === "bindBuffer" && call[1][0] === "GL_ARRAY_BUFFER") { bound = call[1][1]; }
        if (call[0] === "vertexAttribPointer") { parts.push(call[1].slice(0, 6).join(",") + "@" + bound.buffer); }
    });
    const element = slice.filter((call) => call[0] === "bindBuffer" && call[1][0] === "GL_ELEMENT_ARRAY_BUFFER").pop();
    return parts.join(" ") + " index@" + element[1][1].buffer;
}
check("attribute 포인터 4·3·2 성분 FLOAT, 평면 버퍼 1~4번, A·B 동일",
    attributeSummary(sliceA) === "0,4,GL_FLOAT,false,0,0@1 1,3,GL_FLOAT,false,0,0@2 2,2,GL_FLOAT,false,0,0@3 index@4" && attributeSummary(sliceA) === attributeSummary(sliceB),
    attributeSummary(sliceA));

// ---------- 유휴 프레임과 디버그 훅 ----------
calls = []; frameQueue.shift()();
check("바뀐 것이 없는 프레임: 그리지 않고 rAF만 다시 예약", calls.length === 0 && frameQueue.length === 1);
calls = []; context.FL.setState({ shape: "curved" });
const curvedSlice = viewSlices(calls.slice(names().indexOf("viewport")))[0];
check("FL.setState({ shape: 'curved' }) → 곡면 버퍼 5~8번으로 즉시 그림",
    state.shape === "curved" && attributeSummary(curvedSlice) === "0,4,GL_FLOAT,false,0,0@5 1,3,GL_FLOAT,false,0,0@6 2,2,GL_FLOAT,false,0,0@7 index@8", attributeSummary(curvedSlice));
calls = []; frameQueue.shift()();
check("setState 다음 프레임에서 한 번 더 그림 (needsRender)", calls.filter((call) => call[0] === "drawElements").length === 2);
calls = [];
const pixel = context.FL.readTerm("B", 320, 360);
const readCall = calls.find((call) => call[0] === "readPixels");
check("FL.readTerm('B', 320, 360): 그린 직후 같은 작업에서 readPixels(960, 360, 1, 1)",
    names().lastIndexOf("drawElements") >= 0 && calls.indexOf(readCall) > names().lastIndexOf("drawElements") &&
    readCall[1].slice(0, 4).join(",") === "960,360,1,1" && close(pixel[0], 10 / 255));
context.FL.setState({ shape: "plane", camera: { elevation: 200, distance: 0.1, azimuth: 725 } });
check("범위 밖 카메라 입력: 고도 89°, 거리 1.5로 제한 (lookAt 퇴화 방지)", state.camera.elevation === 89 && state.camera.distance === 1.5);
context.FL.setState({ camera: context.createDefaultCamera() });

// ---------- 3. 카메라 허용 범위 스윕 (MV.js 경로) ----------
const plane = context.createFabricMesh("plane"), curved = context.createFabricMesh("curved");
let badMatrix = 0, centerOff = 0, nearClipOnScreen = 0, beyondFar = 0, combinations = 0;
[5, 20, 40, 60, 89].forEach(function (elevation) {
    [1.5, 4, 10].forEach(function (distance) {
        for (let azimuth = 0; azimuth < 360; azimuth += 15) {
            combinations++;
            const view = context.createViewMatrix({ azimuth: azimuth, elevation: elevation, distance: distance });
            const mvp = context.mult(context.perspective(context.CAMERA_FIELD_OF_VIEW, 640 / 720, context.CAMERA_NEAR, context.CAMERA_FAR),
                context.mult(view, context.FABRIC_MODEL_MATRIX));
            if (!mvp.every((row) => row.every((v) => isFinite(v)))) { badMatrix++; }
            const center = context.mult(mvp, [0, 0, 0, 1]);
            if (!close(center[0] / center[3], 0, 1e-9) || !close(center[1] / center[3], 0, 1e-9)) { centerOff++; }
            plane.positions.forEach(function (position) {
                const p = context.mult(mvp, position);
                if (p[3] > 0 && p[3] < context.CAMERA_NEAR && Math.abs(p[0]) <= p[3] && Math.abs(p[1]) <= p[3]) { nearClipOnScreen++; }
                if (p[3] > context.CAMERA_FAR) { beyondFar++; }
            });
        }
    });
});
check("카메라 " + combinations + "조합 (고도 5~89°, 거리 1.5~10, 방위 15° 간격): NaN 0, 중심 = NDC (0,0), 화면 안 근평면 잘림 0, far 초과 0",
    badMatrix === 0 && centerOff === 0 && nearClipOnScreen === 0 && beyondFar === 0, [badMatrix, centerOff, nearClipOnScreen, beyondFar].join(" / "));

function largestNdc(mesh, fieldOfView) {
    const mvp = context.mult(context.perspective(fieldOfView, 640 / 720, 0.1, 50), context.mult(context.createViewMatrix(state.camera), context.FABRIC_MODEL_MATRIX));
    let largest = 0;
    mesh.positions.forEach(function (position) { const p = context.mult(mvp, position); largest = Math.max(largest, Math.abs(p[0] / p[3]), Math.abs(p[1] / p[3])); });
    return largest;
}
check("기본 카메라, 시야각 50°: 평면·곡면 정점 4225개 전부 NDC 안", largestNdc(plane, 50) < 1 && largestNdc(curved, 50) < 1,
    "최대 |NDC| 평면 " + largestNdc(plane, 50).toFixed(3) + ", 곡면 " + largestNdc(curved, 50).toFixed(3));
info("시야각 45°였다면 최대 |NDC| 평면 " + largestNdc(plane, 45).toFixed(3) + ", 곡면 " + largestNdc(curved, 45).toFixed(3));

// ---------- 4. Codex가 읽은 중앙 픽셀 (320, 360)의 텍스처 위치 ----------
function textureCoordinateAt(pixelX, pixelY) {
    const tangent = Math.tan(25 * Math.PI / 180);
    const dx = (pixelX / 320 - 1) * (640 / 720) * tangent, dy = (pixelY / 360 - 1) * tangent;
    const direction = [0, 1, 2].map((i) => basis.side[i] * dx + basis.up[i] * dy + basis.forward[i]);
    const k = -basis.eye[1] / direction[1];
    const worldX = basis.eye[0] + k * direction[0], worldZ = basis.eye[2] + k * direction[2];
    const u = (worldX + 1) / 2, v = (-worldZ + 1) / 2;                 // 모델 y = −월드 Z
    return [(u - 0.5) * 2 + 0.5, (v - 0.5) * 2 + 0.5];                 // 반복 2, 회전 0
}
const checkColors = [[244, 242, 236], [150, 172, 208], [58, 88, 150]];   // texture.js makeCheckPattern과 같은 값
function checkTexel(st) {
    const fraction = (x) => x - Math.floor(x);
    const x = Math.floor(fraction(st[0]) * 256), y = Math.floor(fraction(st[1]) * 256);
    return checkColors[(Math.floor(x / 32) % 2 === 0 ? 1 : 0) + (Math.floor(y / 32) % 2 === 0 ? 1 : 0)];
}
function pixelAverage(pixelX, pixelY) {
    const sum = [0, 0, 0], n = 64;
    for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
            const color = checkTexel(textureCoordinateAt(pixelX + (i + 0.5) / n, pixelY + (j + 0.5) / n));
            sum[0] += color[0]; sum[1] += color[1]; sum[2] += color[2];
        }
    }
    return sum.map((v) => Math.round(v / (n * n)));
}
const centerSt = textureCoordinateAt(320.5, 360.5), nextX = textureCoordinateAt(321.5, 360.5), nextY = textureCoordinateAt(320.5, 361.5);
info("중앙 픽셀 (320,360)의 텍셀 위치 = " + centerSt.map((v) => (v * 256).toFixed(2)).join(", ") + "  (체크 띠 경계 = 128)");
info("화면 1픽셀당 텍셀 이동: 가로 " + [0, 1].map((i) => ((nextX[i] - centerSt[i]) * 256).toFixed(2)).join(", ") +
    " / 세로 " + [0, 1].map((i) => ((nextY[i] - centerSt[i]) * 256).toFixed(2)).join(", "));
info("중앙 픽셀 예상색 (픽셀 넓이 단순 평균, 0~255) = " + pixelAverage(320, 360).join(", ") + "   Codex 실측 = 93, 120, 172   띠 안쪽 색 = 58, 88, 150");
info("띠 경계에서 먼 대안 픽셀 (300,330): 텍셀 " + textureCoordinateAt(300.5, 330.5).map((v) => (v * 256).toFixed(1)).join(", ") + ", 예상색 " + pixelAverage(300, 330).join(", "));

console.log(out.join("\n"));
const failed = out.filter((line) => line.indexOf("FAIL") === 0).length;
console.log(failed ? "결과: FAIL " + failed + "개" : "결과: PASS " + out.filter((line) => line.indexOf("PASS") === 0).length + "개, FAIL 0개");
process.exitCode = failed ? 1 : 0;
