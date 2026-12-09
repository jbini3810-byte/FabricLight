"use strict";

// FabricLight 공통 상태.
// 화면에 보이는 모든 설정을 state 객체 하나에 둔다.
// 사용자 입력 → state 갱신 → 렌더 루프가 state를 uniform으로 보낸다. [04 p.21-27]

// F2: 예시 설정. 실제 원단을 측정한 값이 아니다.
var MATERIAL_PRESETS = {
    matte:  { ka: 0.25, kd: 0.85, ks: 0.05, shininess: 8 },
    mid:    { ka: 0.20, kd: 0.70, ks: 0.30, shininess: 32 },
    glossy: { ka: 0.15, kd: 0.55, ks: 0.80, shininess: 128 }
};

// 슬라이더와 저장 파일 복원에 같이 쓰는 값 범위 [최소, 최대]
var STATE_LIMITS = {
    lightX: [-3, 3],
    lightY: [-2, 4],
    lightZ: [-3, 3],
    lightColor: [0, 1],
    lightIntensity: [0, 2],
    coefficient: [0, 1],
    shininess: [1, 256],
    textureRepeat: [1, 16],
    textureRotation: [0, 360],
    bumpHeight: [0, 0.02],
    cameraElevation: [5, 89],
    cameraDistance: [1.5, 10]
};

var TEXTURE_KINDS = ["check", "stripe", "grid", "white", "image"];

function createDefaultMaterial() {
    return copyValue(MATERIAL_PRESETS.mid);
}

function createDefaultCamera() {
    // 방위각·고도각(도)과 원점까지의 거리. 카메라는 항상 원단 중심을 본다.
    return { azimuth: 20, elevation: 40, distance: 4.0 };
}

function createDefaultState() {
    return {
        shape: "plane",                 // "plane" | "curved"  (A·B 공통)
        camera: createDefaultCamera(),  // A·B 공통
        compareMode: "light",           // "light" = 조명 비교, "material" = 재질 비교
        activeView: "A",                // 조작 패널이 고치는 화면
        views: {
            A: {
                light: { position: [0.8, 1.2, 0.6], color: [1, 1, 1], intensity: 1.0 },
                material: createDefaultMaterial()
            },
            B: {
                light: { position: [-0.8, 1.2, 0.6], color: [1, 1, 1], intensity: 1.0 },
                material: createDefaultMaterial()
            }
        },
        texture: {                      // A·B 공통
            kind: "check",              // TEXTURE_KINDS 중 하나
            repeat: 2,
            rotation: 0,                // 도
            imageDataURL: null,         // 사용자 이미지 원본 (data URL)
            imageName: null
        },
        terms: { ambient: true, diffuse: true, specular: true },  // F6
        showVectors: true,              // F6: N·L 선
        bumpHeight: 0,                  // 범프 매핑 요철 높이 (A·B 공통, 0 = 끔)
        debugTerm: 0                    // 0=최종색, 1=A, 2=D, 3=S, 4=T (검증용, UI 없음)
    };
}

var state = createDefaultState();

// ---------------------------------------------------------------
// 비교 모드 잠금 (F5)
//   조명 비교: 재질을 A·B가 같은 값으로 유지 (광원만 다를 수 있음)
//   재질 비교: 광원을 A·B가 같은 값으로 유지 (재질만 다를 수 있음)
//   텍스처·카메라·형상은 처음부터 하나만 있으므로 항상 같다.
// ---------------------------------------------------------------

function lockedGroupName() {
    return state.compareMode === "light" ? "material" : "light";
}

function isGroupLocked(groupName) {
    return groupName === lockedGroupName();
}

// 잠긴 항목을 sourceViewName 쪽 값으로 두 화면에 똑같이 맞춘다.
function syncLockedGroup(sourceViewName) {
    var groupName = lockedGroupName();
    var otherViewName = sourceViewName === "A" ? "B" : "A";
    state.views[otherViewName][groupName] = copyValue(state.views[sourceViewName][groupName]);
}

// 모드를 바꾸면 새로 잠기는 항목을 A의 값으로 맞춘다.
function setCompareMode(mode) {
    state.compareMode = mode === "material" ? "material" : "light";
    syncLockedGroup("A");
}

// 광원 값 변경. changes 예: { intensity: 1.5 } 또는 { position: [x, y, z] }
function setLightValues(viewName, changes) {
    var light = state.views[viewName].light;
    for (var key in changes) {
        light[key] = copyValue(changes[key]);
    }
    state.views[viewName].light = sanitizeLight(light, light);
    if (isGroupLocked("light")) {
        syncLockedGroup(viewName);
    }
}

// 재질 값 변경. changes 예: { ks: 0.5 }
function setMaterialValues(viewName, changes) {
    var material = state.views[viewName].material;
    for (var key in changes) {
        material[key] = changes[key];
    }
    state.views[viewName].material = sanitizeMaterial(material, material);
    if (isGroupLocked("material")) {
        syncLockedGroup(viewName);
    }
}

// B를 A와 완전히 같게 만든다. "같은 설정이면 같은 화면"을 확인할 때 쓴다.
function copyViewAToB() {
    state.views.B = copyValue(state.views.A);
}

// ---------------------------------------------------------------
// 값 검사: 저장 파일이나 디버그 훅으로 들어온 값을 범위 안으로 맞춘다.
// ---------------------------------------------------------------

function copyValue(value) {
    return JSON.parse(JSON.stringify(value));
}

function clampNumber(value, limits, fallback) {
    if (value === null || value === undefined || value === "") {
        return fallback;
    }
    var number = Number(value);
    if (!isFinite(number)) {
        return fallback;
    }
    return Math.min(limits[1], Math.max(limits[0], number));
}

function sanitizeLight(input, fallback) {
    input = input || {};
    var position = Array.isArray(input.position) ? input.position : fallback.position;
    var color = Array.isArray(input.color) ? input.color : fallback.color;
    return {
        position: [
            clampNumber(position[0], STATE_LIMITS.lightX, fallback.position[0]),
            clampNumber(position[1], STATE_LIMITS.lightY, fallback.position[1]),
            clampNumber(position[2], STATE_LIMITS.lightZ, fallback.position[2])
        ],
        color: [
            clampNumber(color[0], STATE_LIMITS.lightColor, fallback.color[0]),
            clampNumber(color[1], STATE_LIMITS.lightColor, fallback.color[1]),
            clampNumber(color[2], STATE_LIMITS.lightColor, fallback.color[2])
        ],
        intensity: clampNumber(input.intensity, STATE_LIMITS.lightIntensity, fallback.intensity)
    };
}

function sanitizeMaterial(input, fallback) {
    input = input || {};
    return {
        ka: clampNumber(input.ka, STATE_LIMITS.coefficient, fallback.ka),
        kd: clampNumber(input.kd, STATE_LIMITS.coefficient, fallback.kd),
        ks: clampNumber(input.ks, STATE_LIMITS.coefficient, fallback.ks),
        shininess: clampNumber(input.shininess, STATE_LIMITS.shininess, fallback.shininess)
    };
}

function isImageDataURL(value) {
    return typeof value === "string" &&
        (value.indexOf("data:image/png;base64,") === 0 ||
         value.indexOf("data:image/jpeg;base64,") === 0);
}

function sanitizeTexture(input, fallback) {
    input = input || {};
    var imageDataURL = isImageDataURL(input.imageDataURL) ? input.imageDataURL : null;
    var kind = TEXTURE_KINDS.indexOf(input.kind) >= 0 ? input.kind : fallback.kind;
    if (kind === "image" && imageDataURL === null) {
        kind = "check";   // 이미지가 없으면 기본 무늬로 돌아간다.
    }
    return {
        kind: kind,
        repeat: clampNumber(input.repeat, STATE_LIMITS.textureRepeat, fallback.repeat),
        rotation: clampNumber(input.rotation, STATE_LIMITS.textureRotation, fallback.rotation),
        imageDataURL: imageDataURL,
        imageName: (imageDataURL !== null && typeof input.imageName === "string")
            ? input.imageName.slice(0, 200) : null
    };
}

function pickBoolean(value, fallback) {
    return typeof value === "boolean" ? value : fallback;
}

// input에서 쓸 수 있는 값만 골라 완전한 state 모양으로 만든다. 없는 값은 fallback에서 가져온다.
function sanitizeState(input, fallback) {
    input = input || {};
    var inputCamera = input.camera || {};
    var inputViews = input.views || {};
    var inputViewA = inputViews.A || {};
    var inputViewB = inputViews.B || {};
    var inputTerms = input.terms || {};
    var azimuth = Number(inputCamera.azimuth);

    return {
        shape: (input.shape === "plane" || input.shape === "curved") ? input.shape : fallback.shape,
        camera: {
            azimuth: isFinite(azimuth) && inputCamera.azimuth !== null && inputCamera.azimuth !== undefined
                ? azimuth : fallback.camera.azimuth,
            elevation: clampNumber(inputCamera.elevation, STATE_LIMITS.cameraElevation, fallback.camera.elevation),
            distance: clampNumber(inputCamera.distance, STATE_LIMITS.cameraDistance, fallback.camera.distance)
        },
        compareMode: (input.compareMode === "light" || input.compareMode === "material")
            ? input.compareMode : fallback.compareMode,
        activeView: (input.activeView === "A" || input.activeView === "B")
            ? input.activeView : fallback.activeView,
        views: {
            A: {
                light: sanitizeLight(inputViewA.light, fallback.views.A.light),
                material: sanitizeMaterial(inputViewA.material, fallback.views.A.material)
            },
            B: {
                light: sanitizeLight(inputViewB.light, fallback.views.B.light),
                material: sanitizeMaterial(inputViewB.material, fallback.views.B.material)
            }
        },
        texture: sanitizeTexture(input.texture, fallback.texture),
        terms: {
            ambient: pickBoolean(inputTerms.ambient, fallback.terms.ambient),
            diffuse: pickBoolean(inputTerms.diffuse, fallback.terms.diffuse),
            specular: pickBoolean(inputTerms.specular, fallback.terms.specular)
        },
        showVectors: pickBoolean(input.showVectors, fallback.showVectors),
        bumpHeight: clampNumber(input.bumpHeight, STATE_LIMITS.bumpHeight, fallback.bumpHeight),
        debugTerm: [0, 1, 2, 3, 4].indexOf(input.debugTerm) >= 0 ? input.debugTerm : fallback.debugTerm
    };
}

// target 안에 changes를 겹쳐 쓴다. 객체는 안쪽까지 합치고 배열과 단일 값은 통째로 바꾼다.
function mergeInto(target, changes) {
    for (var key in changes) {
        var value = changes[key];
        var isPlainObject = value !== null && typeof value === "object" && !Array.isArray(value);
        if (isPlainObject && target[key] !== null && typeof target[key] === "object" && !Array.isArray(target[key])) {
            mergeInto(target[key], value);
        } else {
            target[key] = value;
        }
    }
    return target;
}

// state 객체 자체는 그대로 두고 내용만 바꾼다. (window.FL.state가 같은 객체를 계속 가리키도록)
function replaceStateContents(newState) {
    for (var key in newState) {
        state[key] = newState[key];
    }
}

// 일부 값만 담은 changes를 현재 state에 반영한다. 디버그 훅 FL.setState가 쓴다.
function applyStateChanges(changes) {
    changes = changes || {};
    var merged = mergeInto(copyValue(state), copyValue(changes));
    replaceStateContents(sanitizeState(merged, state));

    // 잠긴 항목을 B 쪽만 고쳤다면 B 값을, 그 밖에는 A 값을 기준으로 두 화면을 맞춘다.
    var lockedGroup = lockedGroupName();
    var changedViews = changes.views || {};
    var changedA = changedViews.A && changedViews.A[lockedGroup] !== undefined;
    var changedB = changedViews.B && changedViews.B[lockedGroup] !== undefined;
    syncLockedGroup(changedB && !changedA ? "B" : "A");
}

// ---------------------------------------------------------------
// JSON 저장·복원 (F5). 사용자 이미지는 data URL로 함께 저장한다.
// ---------------------------------------------------------------

function serializeState() {
    var saved = copyValue(state);
    delete saved.debugTerm;   // 검증용 출력 모드는 저장하지 않는다.
    return JSON.stringify({
        app: "FabricLight",
        version: 1,
        savedAt: new Date().toISOString(),
        state: saved
    }, null, 2);
}

// 저장 파일 내용을 읽어 state를 통째로 바꾼다. 형식이 틀리면 Error를 던진다.
function restoreStateFromText(text) {
    var parsed;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        throw new Error("JSON 형식이 아닙니다.");
    }
    if (!parsed || parsed.app !== "FabricLight" || typeof parsed.state !== "object" || parsed.state === null) {
        throw new Error("FabricLight 설정 파일이 아닙니다.");
    }
    var restored = sanitizeState(parsed.state, createDefaultState());
    restored.debugTerm = 0;
    replaceStateContents(restored);
    syncLockedGroup("A");
}
