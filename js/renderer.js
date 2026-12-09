"use strict";

// FabricLight 렌더러: 셰이더 준비, 정점 버퍼, uniform 전달, 화면 2분할 그리기.
//
// ================================================================
// 좌표계 계약 (1단계에서 정함)
// ================================================================
//   모델 좌표계 (js/mesh.js)
//     원단은 x, y ∈ [-1, 1] 평면에 놓이고 z가 높이다. 평면의 법선은 +z.
//   월드 좌표계 (화면 UI·state가 쓰는 좌표)
//     Y가 위쪽이다. 원단은 X·Z 평면(−1~1)에 놓인다. 광원 위치 state.views.*.light.position
//     과 카메라(방위각·고도각·거리)는 모두 이 좌표계 값이다.
//   모델 → 월드: 모델 행렬 = rotateX(-90)
//     (x, y, z)_모델 → (x, z, −y)_월드.  모델 +z(원단 법선) → 월드 +Y.
//     모델 +y(UV의 v 증가 방향) → 월드 −Z (기본 카메라에서 볼 때 화면 안쪽).
//   월드 → 시점: 뷰 행렬 = lookAt(eye, 원점, +Y)   [06 p.54-55]
//   시점 좌표계: 카메라가 원점에 있고 −z를 본다. 조명 계산(N·L·V)은 전부 여기서 한다.
//     정점 위치: modelView × aPosition
//     법선:     uNormalMatrix × aNormal   (modelView의 역전치 3×3)
//     광원:     뷰 행렬 × 월드 광원 위치  (광원은 원단과 함께 돌지 않으므로 모델 행렬은 곱하지 않는다)
// ================================================================

var gl;                     // texture.js도 이 전역 gl을 쓴다.
var canvas;
var fabricProgram;          // 원단 셰이더 (index.html의 vertex-shader / fragment-shader)
var lineProgram;            // 단색 셰이더 (line-vertex-shader / line-fragment-shader): 광원 표시·N·L 선

var FABRIC_MODEL_MATRIX;    // 모델 → 월드. initRenderer()에서 rotateX(-90)으로 만든다.
// 세로 시야각(도) [06 p.64-66]. viewport 하나가 640×720(세로로 긴 화면)이라 가로 시야가 좁다.
// 45°이면 기본 카메라에서 원단 앞 왼쪽 모서리가 NDC x ≈ −0.98로 거의 잘려서 50°로 둔다 (손계산, qa/단계1_검토요청.md).
var CAMERA_FIELD_OF_VIEW = 50;
var CAMERA_NEAR = 0.1;
var CAMERA_FAR = 50.0;

// 형상별 정점 버퍼. 형상을 바꿔도 버퍼를 다시 만들지 않고 골라 쓴다.
var fabricBuffers = {
    plane: null,
    curved: null
};

var attributeLocations = {};
var uniformLocations = {};

// 광원 표시와 N·L 선 (F1 광원 위치 표시, F6 원리 보기)
var helperBuffer;                     // 매 프레임 점 몇 개만 다시 올리는 작은 버퍼
var lineLocations = {};
var VECTOR_LINE_LENGTH = 0.6;         // N·L 선의 길이 (월드 단위)
var LIGHT_MARKER_SIZE = 10.0;         // 광원 위치 점의 크기 (픽셀)
// WebGL은 대부분의 환경에서 선 두께가 1픽셀로 고정이라(gl.lineWidth 무시) 화면에서 잘 안 보인다.
// 그래서 선을 따라 점을 촘촘히 찍어 굵은 선처럼 보이게 한다.
var VECTOR_DOT_COUNT = 40;            // 선 하나에 찍는 점 수
var VECTOR_DOT_SIZE = 4.0;            // 점 크기 (픽셀)
var NORMAL_LINE_COLOR = [0.2, 0.9, 1.0, 1.0];    // css .swatch-normal #33e6ff
var LIGHT_LINE_COLOR = [1.0, 0.85, 0.1, 1.0];    // css .swatch-light  #ffd91a
var LIGHT_MARKER_COLOR = [1.0, 1.0, 1.0, 1.0];   // css .swatch-marker 흰색
// N·L 선을 그릴 "정해진 표면 점": 원단 중심 (모델 좌표 x = 0, y = 0)
var VECTOR_POINT_MODEL_XY = [0.0, 0.0];

// ---------------------------------------------------------------
// 초기화
// ---------------------------------------------------------------

// 성공하면 true. 실패 이유는 화면 경고와 콘솔에 남긴다.
function initRenderer(canvasElement) {
    canvas = canvasElement;
    gl = WebGLUtils.setupWebGL(canvas);
    if (!gl) {
        return false;   // setupWebGL이 이미 안내 문구를 띄운다.
    }

    gl.clearColor(0.11, 0.12, 0.13, 1.0);
    gl.enable(gl.DEPTH_TEST);

    fabricProgram = initShaders(gl, "vertex-shader", "fragment-shader");
    if (fabricProgram === -1) {
        return false;   // initShaders가 컴파일 오류를 alert로 보여 준다.
    }
    gl.useProgram(fabricProgram);

    attributeLocations.position = gl.getAttribLocation(fabricProgram, "aPosition");
    attributeLocations.normal = gl.getAttribLocation(fabricProgram, "aNormal");
    attributeLocations.texCoord = gl.getAttribLocation(fabricProgram, "aTexCoord");

    var uniformNames = [
        "uModelViewMatrix", "uProjectionMatrix", "uNormalMatrix",
        "uTexRepeat", "uTexRotation", "uTexAspectScale",
        "uLightPositionEye", "uLightIntensity",
        "uKa", "uKd", "uKs", "uShininess",
        "uShowAmbient", "uShowDiffuse", "uShowSpecular",
        "uDebugTerm", "uTexture",
        "uBumpHeight", "uBumpMap", "uBumpTexel", "uBumpUVMatrix", "uBumpBitangentEye"
    ];
    for (var i = 0; i < uniformNames.length; i++) {
        uniformLocations[uniformNames[i]] = gl.getUniformLocation(fabricProgram, uniformNames[i]);
    }

    lineProgram = initShaders(gl, "line-vertex-shader", "line-fragment-shader");
    if (lineProgram === -1) {
        return false;
    }
    lineLocations.position = gl.getAttribLocation(lineProgram, "aPosition");
    lineLocations.modelView = gl.getUniformLocation(lineProgram, "uModelViewMatrix");
    lineLocations.projection = gl.getUniformLocation(lineProgram, "uProjectionMatrix");
    lineLocations.pointSize = gl.getUniformLocation(lineProgram, "uPointSize");
    lineLocations.color = gl.getUniformLocation(lineProgram, "uColor");
    helperBuffer = gl.createBuffer();
    gl.useProgram(fabricProgram);

    FABRIC_MODEL_MATRIX = rotateX(-90);

    fabricBuffers.plane = createMeshBuffers(createFabricMesh("plane"));
    fabricBuffers.curved = createMeshBuffers(createFabricMesh("curved"));

    initTextures();
    return true;
}

// 메시 하나를 GPU 버퍼 4개(위치·법선·UV·인덱스)로 올린다. [04 p.21-27]
function createMeshBuffers(mesh) {
    var positionBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(mesh.positions), gl.STATIC_DRAW);

    var normalBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, normalBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(mesh.normals), gl.STATIC_DRAW);

    var texCoordBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(mesh.texCoords), gl.STATIC_DRAW);

    // 정점이 65×65 = 4225개라서 16비트 인덱스로 충분하다 (WebGL 1 기본 한도 65535).
    var indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(mesh.indices), gl.STATIC_DRAW);

    return {
        position: positionBuffer,
        normal: normalBuffer,
        texCoord: texCoordBuffer,
        index: indexBuffer,
        indexCount: mesh.indices.length
    };
}

function bindAttribute(buffer, location, componentCount) {
    if (location < 0) {
        return;   // 셰이더에서 쓰지 않아 컴파일러가 지운 attribute
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.vertexAttribPointer(location, componentCount, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(location);
}

// ---------------------------------------------------------------
// 카메라 [06 p.54-55, 64-66]
// ---------------------------------------------------------------

// 방위각·고도각·거리(월드 좌표계, Y 위)로 카메라 위치를 구한다.
// 방위각 0°이면 +Z 쪽에서, 90°이면 +X 쪽에서 원단 중심을 본다.
function cameraEyePosition(camera) {
    var azimuth = radians(camera.azimuth);
    var elevation = radians(camera.elevation);
    return vec3(
        camera.distance * Math.cos(elevation) * Math.sin(azimuth),
        camera.distance * Math.sin(elevation),
        camera.distance * Math.cos(elevation) * Math.cos(azimuth)
    );
}

function createViewMatrix(camera) {
    var eye = cameraEyePosition(camera);
    var at = vec3(0.0, 0.0, 0.0);
    var up = vec3(0.0, 1.0, 0.0);
    return lookAt(eye, at, up);
}

// ---------------------------------------------------------------
// 그리기
// ---------------------------------------------------------------

// 두 화면의 viewport. 캔버스 내부 해상도 1280×720을 좌우로 나눈다.
function viewportRectangle(viewName) {
    var halfWidth = Math.floor(canvas.width / 2);
    return {
        x: viewName === "A" ? 0 : halfWidth,
        y: 0,
        width: halfWidth,
        height: canvas.height
    };
}

// 한 화면(A 또는 B)을 그린다. 카메라·형상·텍스처는 공통, 광원·재질은 화면별 값.
function drawFabricView(viewName, viewMatrix) {
    var rectangle = viewportRectangle(viewName);
    var viewState = state.views[viewName];

    gl.useProgram(fabricProgram);
    gl.viewport(rectangle.x, rectangle.y, rectangle.width, rectangle.height);
    // viewport만으로는 점(광원 표시)이 화면 경계 밖으로 번지는지가 드라이버마다 다르다.
    // scissor로 이 화면 영역 밖에는 아무것도 그려지지 않게 한다.
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(rectangle.x, rectangle.y, rectangle.width, rectangle.height);

    // 투영 행렬: viewport 하나의 종횡비를 쓴다.
    var projectionMatrix = perspective(CAMERA_FIELD_OF_VIEW, rectangle.width / rectangle.height,
                                       CAMERA_NEAR, CAMERA_FAR);

    // 모델뷰 행렬 [05 p.55-57]
    var modelViewMatrix = mult(viewMatrix, FABRIC_MODEL_MATRIX);

    // ───────── ★ 3: 법선 변환 행렬 [08 p.41] ─────────
    // (사용자가 교안과 예제 코드를 참고해 직접 작성)
    // 법선은 모델뷰 행렬을 그대로 곱하면 안 되고, 모델뷰의 왼쪽 위 3×3의 역전치 행렬을 곱한다.
    // MV.js의 normalMatrix(행렬, true)가 역전치 3×3(mat3)을 돌려준다. 인자로 무엇을 넣을지 정해 한 줄로 쓴다.
    var normalTransform = normalMatrix(modelViewMatrix, true);
    // ───────── ★ 3 끝 ─────────

    gl.uniformMatrix4fv(uniformLocations.uModelViewMatrix, false, flatten(modelViewMatrix));
    gl.uniformMatrix4fv(uniformLocations.uProjectionMatrix, false, flatten(projectionMatrix));
    gl.uniformMatrix3fv(uniformLocations.uNormalMatrix, false, flatten(normalTransform));

    // 광원: 월드 위치를 시점 좌표계로 옮긴다. 광원은 원단과 함께 돌지 않으므로 뷰 행렬만 곱한다.
    var light = viewState.light;
    var lightPositionEye = mult(viewMatrix, vec4(light.position[0], light.position[1], light.position[2], 1.0));
    gl.uniform3f(uniformLocations.uLightPositionEye,
                 lightPositionEye[0], lightPositionEye[1], lightPositionEye[2]);
    // 광원 RGB 색 × 세기를 Ia = Id = Is 로 쓴다 (제안서 3장).
    gl.uniform3f(uniformLocations.uLightIntensity,
                 light.color[0] * light.intensity,
                 light.color[1] * light.intensity,
                 light.color[2] * light.intensity);

    // 재질 [08 p.8-9]
    var material = viewState.material;
    gl.uniform1f(uniformLocations.uKa, material.ka);
    gl.uniform1f(uniformLocations.uKd, material.kd);
    gl.uniform1f(uniformLocations.uKs, material.ks);
    gl.uniform1f(uniformLocations.uShininess, material.shininess);

    // F6 항 on/off
    gl.uniform1f(uniformLocations.uShowAmbient, state.terms.ambient ? 1.0 : 0.0);
    gl.uniform1f(uniformLocations.uShowDiffuse, state.terms.diffuse ? 1.0 : 0.0);
    gl.uniform1f(uniformLocations.uShowSpecular, state.terms.specular ? 1.0 : 0.0);
    gl.uniform1i(uniformLocations.uDebugTerm, state.debugTerm);

    // 텍스처 [09 p.59-63, 68-69]
    var aspectScale = textureAspectScale();
    gl.uniform1f(uniformLocations.uTexRepeat, state.texture.repeat);
    gl.uniform1f(uniformLocations.uTexRotation, radians(state.texture.rotation));
    gl.uniform2f(uniformLocations.uTexAspectScale, aspectScale[0], aspectScale[1]);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, currentFabricTexture());
    gl.uniform1i(uniformLocations.uTexture, 0);

    // 범프 매핑 [10 p.24-35]. 정점 셰이더의 UV 변환과 같은 M = diag(반복·종횡비)·R(회전)을 넘긴다.
    var angle = radians(state.texture.rotation);
    var scaleU = state.texture.repeat * aspectScale[0];
    var scaleV = state.texture.repeat * aspectScale[1];
    var bumpUVMatrix = mat2(scaleU * Math.cos(angle), -scaleU * Math.sin(angle),
                            scaleV * Math.sin(angle),  scaleV * Math.cos(angle));
    var bitangentEye = mult(modelViewMatrix, vec4(0.0, 1.0, 0.0, 0.0));   // 방향이라 w = 0
    gl.uniform1f(uniformLocations.uBumpHeight, state.bumpHeight);
    gl.uniform1f(uniformLocations.uBumpTexel, 1.0 / PATTERN_SIZE);
    gl.uniformMatrix2fv(uniformLocations.uBumpUVMatrix, false, flatten(bumpUVMatrix));
    gl.uniform3f(uniformLocations.uBumpBitangentEye, bitangentEye[0], bitangentEye[1], bitangentEye[2]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, weaveHeightTexture);
    gl.uniform1i(uniformLocations.uBumpMap, 1);
    gl.activeTexture(gl.TEXTURE0);

    // 형상
    var buffers = fabricBuffers[state.shape];
    bindAttribute(buffers.position, attributeLocations.position, 4);
    bindAttribute(buffers.normal, attributeLocations.normal, 3);
    bindAttribute(buffers.texCoord, attributeLocations.texCoord, 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, buffers.index);
    gl.drawElements(gl.TRIANGLES, buffers.indexCount, gl.UNSIGNED_SHORT, 0);

    // 조명 항을 그대로 읽는 검증 출력(1=A, 2=D, 3=S)에는 선을 겹치지 않는다.
    var showingTermValue = state.debugTerm >= 1 && state.debugTerm <= 3;
    if (!showingTermValue) {
        drawLightAndVectors(viewState.light, viewMatrix, projectionMatrix);
    }
}

// ---------------------------------------------------------------
// 광원 위치 점(F1)과 N·L 선(F6). 같은 viewport에 단색 셰이더로 덧그린다.
// 선의 점들은 월드 좌표로 만들고, 모델뷰 자리에 뷰 행렬만 넣어 그린다.
// ---------------------------------------------------------------

function drawHelperPoints(points, mode, color) {
    gl.bindBuffer(gl.ARRAY_BUFFER, helperBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, flatten(points), gl.DYNAMIC_DRAW);
    gl.vertexAttribPointer(lineLocations.position, 4, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(lineLocations.position);
    gl.uniform4fv(lineLocations.color, color);
    gl.drawArrays(mode, 0, points.length);
}

// start(vec3)에서 direction(단위 vec3) 방향으로 VECTOR_LINE_LENGTH만큼 굵은 점선을 그린다.
function drawVectorLine(start, direction, color) {
    var points = [];
    for (var i = 0; i <= VECTOR_DOT_COUNT; i++) {
        var point = add(start, scale(VECTOR_LINE_LENGTH * i / VECTOR_DOT_COUNT, direction));
        points.push(vec4(point[0], point[1], point[2], 1.0));
    }
    gl.uniform1f(lineLocations.pointSize, VECTOR_DOT_SIZE);
    drawHelperPoints(points, gl.POINTS, color);
}

function drawLightAndVectors(light, viewMatrix, projectionMatrix) {
    gl.useProgram(lineProgram);
    // 원단 셰이더가 켜 둔 법선·UV attribute는 이 셰이더에 없으므로 잠시 끈다.
    if (attributeLocations.normal >= 0) { gl.disableVertexAttribArray(attributeLocations.normal); }
    if (attributeLocations.texCoord >= 0) { gl.disableVertexAttribArray(attributeLocations.texCoord); }

    gl.uniformMatrix4fv(lineLocations.modelView, false, flatten(viewMatrix));
    gl.uniformMatrix4fv(lineLocations.projection, false, flatten(projectionMatrix));
    gl.uniform1f(lineLocations.pointSize, LIGHT_MARKER_SIZE);

    var lightPosition = vec4(light.position[0], light.position[1], light.position[2], 1.0);
    drawHelperPoints([lightPosition], gl.POINTS, LIGHT_MARKER_COLOR);

    if (!state.showVectors) {
        return;
    }

    // 표면 점과 법선을 모델 좌표에서 구해 모델 행렬로 월드에 옮긴다.
    // 모델 행렬은 회전뿐이라 방향 벡터(w = 0)에도 그대로 곱할 수 있다.
    // (조명 계산용 법선 변환 ★3과는 다른 일이다. 이 선은 월드 좌표에 그리는 표시일 뿐이다.)
    var modelX = VECTOR_POINT_MODEL_XY[0];
    var modelY = VECTOR_POINT_MODEL_XY[1];
    var modelNormal = fabricNormal(state.shape, modelX, modelY);
    var surfacePoint = mult(FABRIC_MODEL_MATRIX,
                            vec4(modelX, modelY, fabricHeight(state.shape, modelX, modelY), 1.0));
    var worldNormal = mult(FABRIC_MODEL_MATRIX, vec4(modelNormal[0], modelNormal[1], modelNormal[2], 0.0));
    var normalDirection = normalize(vec3(worldNormal[0], worldNormal[1], worldNormal[2]));
    var toLight = vec3(light.position[0] - surfacePoint[0],
                       light.position[1] - surfacePoint[1],
                       light.position[2] - surfacePoint[2]);

    var startPoint = vec3(surfacePoint[0], surfacePoint[1], surfacePoint[2]);
    drawVectorLine(startPoint, normalDirection, NORMAL_LINE_COLOR);

    // 광원이 표면 점과 같은 곳에 있으면 방향이 정해지지 않으므로 L 선을 생략한다.
    if (length(toLight) > 1e-6) {
        drawVectorLine(startPoint, normalize(toLight), LIGHT_LINE_COLOR);
    }
}

// 캔버스 전체를 지우고 A·B 두 화면을 그린다.
function renderScene() {
    gl.disable(gl.SCISSOR_TEST);   // 캔버스 전체를 지운다.
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    var viewMatrix = createViewMatrix(state.camera);   // 두 화면이 같은 카메라를 쓴다.
    drawFabricView("A", viewMatrix);
    drawFabricView("B", viewMatrix);
}

// ---------------------------------------------------------------
// 검증용: 화면 하나의 픽셀 값을 읽는다.
//   x, y는 해당 viewport 안의 픽셀 좌표(왼쪽 아래가 0, 0). 결과는 0~1 RGB.
//   렌더 직후 같은 작업 안에서 읽어야 한다(preserveDrawingBuffer를 켜지 않았기 때문).
// ---------------------------------------------------------------
function readViewPixel(viewName, x, y) {
    var rectangle = viewportRectangle(viewName);
    var pixel = new Uint8Array(4);
    gl.readPixels(rectangle.x + Math.floor(x), rectangle.y + Math.floor(y), 1, 1,
                  gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return [pixel[0] / 255, pixel[1] / 255, pixel[2] / 255];
}
