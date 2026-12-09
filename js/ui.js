"use strict";

// 조작 패널과 마우스 입력. [04 p.21-27]
// 흐름: 입력 이벤트 → state 갱신(js/state.js의 함수) → requestRender() → 렌더 루프가 다시 그림.
// 화면의 슬라이더 값은 언제나 refreshControls()가 state에서 다시 읽어 맞춘다.
// 그래서 모드 전환·A/B 전환·불러오기 뒤에도 패널과 state가 어긋나지 않는다.

var DRAG_DEGREES_PER_PIXEL = 0.4;   // 드래그 1픽셀당 카메라 회전각(도)
var WHEEL_ZOOM_RATE = 0.001;        // 휠 한 칸(deltaY 100)에 거리 약 10% 변화
var imageFileRequestNumber = 0;     // 이미지 파일 읽기 요청 번호. 늦게 끝난 이전 파일을 걸러낸다.
var settingsFileRequestNumber = 0;  // 설정 파일 읽기 요청 번호. 같은 이유.

function element(id) {
    return document.getElementById(id);
}

// ---------------------------------------------------------------
// state → 화면 조작 패널
// ---------------------------------------------------------------

function setSlider(id, value, digits) {
    element(id).value = value;
    element(id + "-value").textContent = Number(value).toFixed(digits);
}

function updateViewLabels() {
    element("view-label-a").classList.toggle("active", state.activeView === "A");
    element("view-label-b").classList.toggle("active", state.activeView === "B");
}

// 카드 제목 옆 표시: 잠긴 항목은 "A·B 공통(잠김)", 아니면 지금 고치는 화면.
function updateScopeTag(id, groupName) {
    var tag = element(id);
    var locked = isGroupLocked(groupName);
    tag.textContent = locked ? "A·B 공통 (잠김)" : "편집: " + state.activeView;
    tag.classList.toggle("locked", locked);
}

function refreshControls() {
    var view = state.views[state.activeView];
    var light = view.light;
    var material = view.material;

    // F5
    element("mode-light").checked = state.compareMode === "light";
    element("mode-material").checked = state.compareMode === "material";
    element("edit-a").checked = state.activeView === "A";
    element("edit-b").checked = state.activeView === "B";
    element("mode-note").textContent = state.compareMode === "light"
        ? "조명 비교: 표면 특성과 텍스처는 A·B가 같다. 광원만 화면마다 바꾼다."
        : "재질 비교: 광원과 텍스처는 A·B가 같다. 표면 특성만 화면마다 바꾼다.";
    updateScopeTag("light-scope", "light");
    updateScopeTag("material-scope", "material");
    updateViewLabels();

    // F1
    setSlider("light-x", light.position[0], 2);
    setSlider("light-y", light.position[1], 2);
    setSlider("light-z", light.position[2], 2);
    setSlider("light-r", light.color[0], 2);
    setSlider("light-g", light.color[1], 2);
    setSlider("light-b", light.color[2], 2);
    setSlider("light-intensity", light.intensity, 2);

    // F2
    setSlider("mat-ka", material.ka, 2);
    setSlider("mat-kd", material.kd, 2);
    setSlider("mat-ks", material.ks, 2);
    setSlider("mat-shininess", material.shininess, 0);

    // F3
    var hasImage = state.texture.imageDataURL !== null;
    element("texture-kind-image").disabled = !hasImage;
    element("texture-kind").value = state.texture.kind;
    element("texture-image-name").textContent = hasImage
        ? "선택한 이미지: " + (state.texture.imageName || "이름 없음") + ". 이 브라우저 안에서만 처리한다."
        : "선택한 이미지 없음. 이미지는 이 브라우저 안에서만 처리한다.";
    setSlider("texture-repeat", state.texture.repeat, 0);
    setSlider("texture-rotation", state.texture.rotation, 0);
    setSlider("bump-height", state.bumpHeight, 3);

    // F4
    element("shape-plane").checked = state.shape === "plane";
    element("shape-curved").checked = state.shape === "curved";

    // F6
    element("term-ambient").checked = state.terms.ambient;
    element("term-diffuse").checked = state.terms.diffuse;
    element("term-specular").checked = state.terms.specular;
    element("show-vectors").checked = state.showVectors;
}

// state를 바꾼 뒤 부른다: 패널을 맞추고 다시 그리기를 요청한다.
function stateChanged() {
    refreshControls();
    requestRender();
}

// ---------------------------------------------------------------
// 화면 조작 패널 → state
// ---------------------------------------------------------------

function onSlider(id, handler) {
    element(id).addEventListener("input", function () {
        handler(Number(element(id).value));
        stateChanged();
    });
}

function onClick(id, handler) {
    element(id).addEventListener("click", function () {
        handler();
        stateChanged();
    });
}

function onChange(id, handler) {
    element(id).addEventListener("change", function () {
        handler(element(id));
        stateChanged();
    });
}

// F1: 광원. 지금 편집 중인 화면(state.activeView)의 값을 바꾼다.
// 위치·색은 배열이라 한 성분만 바꾼 새 배열을 넘긴다.
function setLightComponent(key, index, value) {
    var array = state.views[state.activeView].light[key].slice();
    array[index] = value;
    var changes = {};
    changes[key] = array;
    setLightValues(state.activeView, changes);
}

function bindLightControls() {
    onSlider("light-x", function (value) { setLightComponent("position", 0, value); });
    onSlider("light-y", function (value) { setLightComponent("position", 1, value); });
    onSlider("light-z", function (value) { setLightComponent("position", 2, value); });
    onSlider("light-r", function (value) { setLightComponent("color", 0, value); });
    onSlider("light-g", function (value) { setLightComponent("color", 1, value); });
    onSlider("light-b", function (value) { setLightComponent("color", 2, value); });
    onSlider("light-intensity", function (value) {
        setLightValues(state.activeView, { intensity: value });
    });
}

// F2: 표면 특성
function bindMaterialControls() {
    onSlider("mat-ka", function (value) { setMaterialValues(state.activeView, { ka: value }); });
    onSlider("mat-kd", function (value) { setMaterialValues(state.activeView, { kd: value }); });
    onSlider("mat-ks", function (value) { setMaterialValues(state.activeView, { ks: value }); });
    onSlider("mat-shininess", function (value) { setMaterialValues(state.activeView, { shininess: value }); });

    onClick("preset-matte", function () { setMaterialValues(state.activeView, MATERIAL_PRESETS.matte); });
    onClick("preset-mid", function () { setMaterialValues(state.activeView, MATERIAL_PRESETS.mid); });
    onClick("preset-glossy", function () { setMaterialValues(state.activeView, MATERIAL_PRESETS.glossy); });
    onClick("reset-material", function () { setMaterialValues(state.activeView, createDefaultMaterial()); });
}

// F3: 텍스처. 형상(정점 버퍼)은 건드리지 않고 텍스처와 UV 변환 uniform만 바뀐다.
function bindTextureControls() {
    onChange("texture-kind", function (select) {
        state.texture.kind = select.value;
    });
    onSlider("texture-repeat", function (value) { state.texture.repeat = value; });
    onSlider("texture-rotation", function (value) { state.texture.rotation = value; });
    onSlider("bump-height", function (value) { state.bumpHeight = value; });

    element("texture-file-button").addEventListener("click", function () {
        element("texture-file").click();
    });
    element("texture-file").addEventListener("change", function () {
        var input = element("texture-file");
        var file = input.files[0];
        input.value = "";   // 같은 파일을 다시 골라도 change가 일어나게 비운다.
        if (file) {
            loadUserImageFile(file);
        }
    });
}

// 고른 이미지 파일을 data URL로 읽어 state에 넣고 GL 텍스처로 올린다.
// 결과 Promise: true(적용됨) / false(읽기 실패) / IMAGE_REQUEST_SUPERSEDED(더 새로운 요청에 밀려 버림).
// 검증 스크립트도 이 Promise를 기다린다.
function loadUserImageFile(file) {
    if (file.type !== "image/png" && file.type !== "image/jpeg") {
        alert("PNG 또는 JPEG 이미지만 쓸 수 있다.");
        return Promise.resolve(false);
    }
    imageFileRequestNumber += 1;
    var requestNumber = imageFileRequestNumber;
    return new Promise(function (resolve) {
        var reader = new FileReader();
        reader.onload = function () {
            // 큰 파일을 읽는 동안 다른 파일을 골랐다면, 먼저 고른 파일은 버린다.
            if (requestNumber !== imageFileRequestNumber) {
                resolve(IMAGE_REQUEST_SUPERSEDED);
                return;
            }
            state.texture.imageDataURL = reader.result;
            state.texture.imageName = file.name;
            state.texture.kind = "image";
            stateChanged();
            syncUserImageWithState().then(function (result) {
                if (result === false) {
                    alert("이미지를 읽을 수 없어 기본 무늬로 돌아간다.");
                }
                stateChanged();
                resolve(result);
            });
        };
        reader.onerror = function () {
            resolve(false);
        };
        reader.readAsDataURL(file);
    });
}

// F4: 형상·시점. 드래그로 회전, 휠로 확대·축소.
function bindViewControls() {
    onChange("shape-plane", function () { state.shape = "plane"; });
    onChange("shape-curved", function () { state.shape = "curved"; });
    onClick("reset-view", function () { state.camera = createDefaultCamera(); });

    var dragging = false;
    var lastX = 0;
    var lastY = 0;

    canvas.addEventListener("mousedown", function (event) {
        dragging = true;
        lastX = event.clientX;
        lastY = event.clientY;
    });
    window.addEventListener("mouseup", function () {
        dragging = false;
    });
    window.addEventListener("mousemove", function (event) {
        if (!dragging) {
            return;
        }
        var deltaX = event.clientX - lastX;
        var deltaY = event.clientY - lastY;
        lastX = event.clientX;
        lastY = event.clientY;

        // 오른쪽으로 끌면 원단이 오른쪽으로 도는 것처럼 보이도록 카메라를 반대로 돌린다.
        state.camera.azimuth = (state.camera.azimuth - deltaX * DRAG_DEGREES_PER_PIXEL) % 360;
        state.camera.elevation = clampNumber(state.camera.elevation + deltaY * DRAG_DEGREES_PER_PIXEL,
                                             STATE_LIMITS.cameraElevation, state.camera.elevation);
        requestRender();
    });

    canvas.addEventListener("wheel", function (event) {
        event.preventDefault();   // 페이지가 같이 스크롤되지 않게 한다.
        var newDistance = state.camera.distance * Math.exp(event.deltaY * WHEEL_ZOOM_RATE);
        state.camera.distance = clampNumber(newDistance, STATE_LIMITS.cameraDistance, state.camera.distance);
        requestRender();
    }, { passive: false });
}

// F5: A/B 비교 모드·편집 대상·복사·저장·불러오기
function bindCompareControls() {
    onChange("mode-light", function () { setCompareMode("light"); });
    onChange("mode-material", function () { setCompareMode("material"); });
    onChange("edit-a", function () { state.activeView = "A"; });
    onChange("edit-b", function () { state.activeView = "B"; });
    onClick("copy-a-to-b", function () { copyViewAToB(); });

    element("save-json").addEventListener("click", function () {
        downloadText("fabriclight-settings.json", serializeState());
    });
    element("load-json").addEventListener("click", function () {
        element("load-json-file").click();
    });
    element("load-json-file").addEventListener("change", function () {
        var input = element("load-json-file");
        var file = input.files[0];
        input.value = "";
        if (file) {
            settingsFileRequestNumber += 1;
            var requestNumber = settingsFileRequestNumber;
            file.text().then(function (text) {
                // 설정 파일을 연달아 골랐다면 마지막 파일만 반영한다.
                if (requestNumber === settingsFileRequestNumber) {
                    restoreSettingsText(text);
                }
            });
        }
    });
}

function downloadText(fileName, text) {
    var blob = new Blob([text], { type: "application/json" });
    var url = URL.createObjectURL(blob);
    var link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
}

// 저장 파일 내용으로 state를 바꾸고, 사용자 이미지까지 다시 올린 뒤 화면을 맞춘다.
// 이미지 읽기가 끝나야 복원이 끝난 것이므로 Promise로 완료를 알린다.
// 결과값: { ok: true } / { ok: false, message: "..." } / { ok: false, superseded: true, message: "..." }
function restoreSettingsText(text) {
    try {
        restoreStateFromText(text);
    } catch (error) {
        alert("불러오기 실패: " + error.message);
        return Promise.resolve({ ok: false, message: error.message });
    }
    // 아직 읽고 있던 이미지 파일이 있으면 무효로 한다. 늦게 끝나도 복원한 텍스처를 덮어쓰지 않는다.
    imageFileRequestNumber += 1;
    applyTemporaryDisplayMode();
    stateChanged();
    return syncUserImageWithState().then(function (result) {
        stateChanged();
        if (result === IMAGE_REQUEST_SUPERSEDED) {
            return { ok: false, superseded: true, message: "더 새로운 요청으로 바뀜" };
        }
        if (result === false) {
            alert("저장된 이미지를 읽을 수 없어 기본 무늬로 바꿨다.");
            return { ok: false, message: "이미지를 읽을 수 없음" };
        }
        return { ok: true };
    });
}

// F6: 조명 항 on/off, N·L 선
function bindTermControls() {
    onChange("term-ambient", function (box) { state.terms.ambient = box.checked; });
    onChange("term-diffuse", function (box) { state.terms.diffuse = box.checked; });
    onChange("term-specular", function (box) { state.terms.specular = box.checked; });
    onChange("show-vectors", function (box) { state.showVectors = box.checked; });
}

function initUI() {
    bindCompareControls();
    bindLightControls();
    bindMaterialControls();
    bindTextureControls();
    bindViewControls();
    bindTermControls();
    refreshControls();
}
