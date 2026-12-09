"use strict";
// FabricLight 검사 페이지 공통 도구 (qa/stage2_test.html, qa/stage3_test.html).
// 실제 index.html을 iframe(id="app")에 열고, 조작 이벤트를 보내고, GPU 렌더 결과를 readPixels로 읽는다.
// 결과 표는 id="results"인 table의 tbody에 쌓는다.

var results = [];

function record(status, name, detail) {
    results.push({ status: status, name: name, detail: detail || "" });
    var row = document.createElement("tr");
    row.innerHTML = "<td class='" + status + "'>" + status + "</td><td></td><td></td>";
    row.children[1].textContent = name;
    row.children[2].textContent = detail || "";
    document.querySelector("#results tbody").appendChild(row);
}
function check(name, ok, detail) { record(ok ? "PASS" : "FAIL", name, detail); }
function info(name, detail) { record("INFO", name, detail); }

var frame = document.getElementById("app");
var W, D;                        // iframe의 window, document
var alerts = [];
var pageErrors = [];

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function loadApp() {
    return new Promise(function (resolve) {
        frame.onload = function () {
            W = frame.contentWindow;
            D = W.document;
            W.alert = function (message) { alerts.push(String(message)); };
            W.addEventListener("error", function (event) { pageErrors.push(String(event.message)); });
            var originalError = W.console.error;
            W.console.error = function () {
                pageErrors.push(Array.prototype.join.call(arguments, " "));
                originalError.apply(W.console, arguments);
            };
            setTimeout(resolve, 100);   // 첫 프레임이 그려질 시간
        };
        frame.src = "../index.html?t=" + Date.now();
    });
}

// ---------- 조작 도우미 ----------
function el(id) { return D.getElementById(id); }
function slide(id, value) { el(id).value = value; el(id).dispatchEvent(new W.Event("input", { bubbles: true })); }
function choose(id) { el(id).checked = true; el(id).dispatchEvent(new W.Event("change", { bubbles: true })); }
function tick(id, on) { el(id).checked = on; el(id).dispatchEvent(new W.Event("change", { bubbles: true })); }
function select(id, value) { el(id).value = value; el(id).dispatchEvent(new W.Event("change", { bubbles: true })); }
function click(id) { el(id).click(); }
function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
function near(a, b, e) { return Math.abs(a - b) <= (e === undefined ? 1e-9 : e); }

// ---------- 픽셀 읽기 ----------
function readViewport(view) {
    W.renderScene();
    var gl = W.gl;
    var r = W.viewportRectangle(view);
    var pixels = new Uint8Array(r.width * r.height * 4);
    gl.readPixels(r.x, r.y, r.width, r.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return { pixels: pixels, width: r.width, height: r.height };
}
function pixelAt(image, x, y) {
    var o = 4 * (y * image.width + x);
    return [image.pixels[o], image.pixels[o + 1], image.pixels[o + 2]];
}
function maxDifference(a, b) {
    var max = 0;
    for (var i = 0; i < a.pixels.length; i++) {
        var d = Math.abs(a.pixels[i] - b.pixels[i]);
        if (d > max) { max = d; }
    }
    return max;
}
function colorDistance(a, b) {
    return Math.sqrt(Math.pow(a[0] - b[0], 2) + Math.pow(a[1] - b[1], 2) + Math.pow(a[2] - b[2], 2));
}
var BACKGROUND = [28, 31, 33];   // gl.clearColor(0.11, 0.12, 0.13)

// 원단이 차지한 영역(배경이 아닌 픽셀)의 경계
function fabricBounds(image) {
    var left = image.width, right = -1, bottom = image.height, top = -1;
    for (var y = 0; y < image.height; y++) {
        for (var x = 0; x < image.width; x++) {
            if (colorDistance(pixelAt(image, x, y), BACKGROUND) > 6) {
                if (x < left) { left = x; }
                if (x > right) { right = x; }
                if (y < bottom) { bottom = y; }
                if (y > top) { top = y; }
            }
        }
    }
    return { left: left, right: right, bottom: bottom, top: top };
}

// 한 줄에서 targetColor에 가까운 픽셀이 이어진 구간의 중심 x들
function runCenters(image, y, left, right, targetColor, tolerance) {
    var centers = [];
    var runStart = -1;
    for (var x = left; x <= right + 1; x++) {
        var inside = x <= right && colorDistance(pixelAt(image, x, y), targetColor) < tolerance;
        if (inside && runStart < 0) { runStart = x; }
        if (!inside && runStart >= 0) { centers.push((runStart + x - 1) / 2); runStart = -1; }
    }
    return centers;
}

// 이미지 파일 만들기 (단색)
function makeImageFile(type, width, height, cssColor, name) {
    return new Promise(function (resolve) {
        var c = document.createElement("canvas");
        c.width = width; c.height = height;
        var ctx = c.getContext("2d");
        ctx.fillStyle = cssColor;
        ctx.fillRect(0, 0, width, height);
        c.toBlob(function (blob) { resolve(new W.File([blob], name, { type: type })); }, type, 0.95);
    });
}
function putFileInInput(id, file) {
    var transfer = new W.DataTransfer();
    transfer.items.add(file);
    el(id).files = transfer.files;
    el(id).dispatchEvent(new W.Event("change", { bubbles: true }));
}
async function waitFor(condition, ms) {
    var until = Date.now() + (ms || 5000);
    while (Date.now() < until) {
        if (condition()) { return true; }
        await sleep(20);
    }
    return false;
}

// 원단 버퍼를 다시 만들거나 고치는 호출 감시 (V4 형상 불변)
function watchGeometry() {
    var counter = { meshCreated: 0, fabricBufferWrites: 0 };
    var originalCreate = W.createFabricMesh;
    W.createFabricMesh = function () { counter.meshCreated++; return originalCreate.apply(W, arguments); };
    var gl = W.gl;
    var originalBufferData = gl.bufferData.bind(gl);
    gl.bufferData = function (target) {
        var bound = gl.getParameter(target === gl.ARRAY_BUFFER ? gl.ARRAY_BUFFER_BINDING : gl.ELEMENT_ARRAY_BUFFER_BINDING);
        if (bound !== W.helperBuffer) { counter.fabricBufferWrites++; }
        return originalBufferData.apply(null, arguments);
    };
    return counter;
}

// 브라우저 캐시에 옛 js가 남아 있으면 수정 전 코드로 검사하게 된다. 시작 전에 모두 새로 받는다.
async function refreshAppFiles() {
    var files = ["../index.html", "../css/style.css", "../js/state.js", "../js/mesh.js", "../js/texture.js",
                 "../js/renderer.js", "../js/ui.js", "../js/main.js",
                 "../lib/webgl-utils.js", "../lib/initShaders.js", "../lib/MV.js"];
    for (var i = 0; i < files.length; i++) {
        await fetch(files[i], { cache: "reload" });
    }
}

function finishRun(doneFlagName) {
    var failed = results.filter(function (r) { return r.status === "FAIL"; }).length;
    var passed = results.filter(function (r) { return r.status === "PASS"; }).length;
    document.getElementById("summary").textContent = "PASS " + passed + " · FAIL " + failed;
    window[doneFlagName] = true;
}
