"use strict";

// FabricLight 시작점: 초기화와 렌더 루프. [04 p.21-27]

// 임시 표시 스위치: true이면 검증용 출력 4번(T = 텍스처 색만)으로 원단을 보여 준다.
// 1단계에서는 ★1(A·D·S)이 비어 최종색이 검게 나와서 true로 썼다. 2단계(2026-11-18)부터 false: 최종색 C를 보여 준다.
var STAGE1_SHOW_TEXTURE_ONLY = false;

// 시작할 때와 설정 파일을 불러온 뒤(복원은 debugTerm을 0으로 되돌린다) 부른다.
function applyTemporaryDisplayMode() {
    if (STAGE1_SHOW_TEXTURE_ONLY) {
        state.debugTerm = 4;
    }
}

var needsRender = true;   // state가 바뀌었을 때만 다시 그린다.

function requestRender() {
    needsRender = true;
}

function renderLoop() {
    if (needsRender) {
        needsRender = false;
        renderScene();
    }
    requestAnimFrame(renderLoop);
}

// 검증 세션용 디버그 훅. 이 객체만으로 상태를 넣고 값을 읽을 수 있다.
function installDebugHook() {
    window.FL = {
        state: state,   // replaceStateContents()가 같은 객체를 유지하므로 계속 최신 값을 가리킨다.

        // 지금 state로 즉시 한 번 그린다.
        render: function () {
            renderScene();
        },

        // 일부 값만 담은 객체로 state를 바꾸고 바로 그린다. 예: FL.setState({ shape: "curved" })
        setState: function (changes) {
            applyStateChanges(changes);
            renderScene();
            needsRender = true;
            return state;
        },

        // 화면 view("A"/"B")의 viewport 안 픽셀 (x, y)를 0~1 RGB로 읽는다.
        // state.debugTerm(0=최종색, 1=A, 2=D, 3=S, 4=T)에 따라 그 항의 값이 나온다.
        readTerm: function (view, x, y) {
            renderScene();   // 같은 작업 안에서 읽어야 하므로 먼저 그린다.
            return readViewPixel(view === "B" ? "B" : "A", x, y);
        }
    };
}

window.onload = function () {
    var canvasElement = document.getElementById("gl-canvas");
    if (!initRenderer(canvasElement)) {
        console.error("FabricLight: WebGL 또는 셰이더 초기화에 실패했다.");
        return;
    }

    applyTemporaryDisplayMode();

    initUI();
    installDebugHook();
    renderLoop();
};
