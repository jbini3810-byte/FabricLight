"use strict";

// 원단 형상: 격자 메시로 만든 평면과 사인 곡면.
// 모델 좌표계에서 원단은 x, y ∈ [-1, 1] 에 펼쳐져 있고 z가 높이다.
// 두 형상은 정점 개수와 UV가 같아서 같은 텍스처를 그대로 입힐 수 있다.
// 화면(월드)에서는 Y가 위쪽이다. js/renderer.js의 모델 행렬 rotateX(-90)이 (x, y, z) → (x, z, −y)로 옮긴다.

var FABRIC_GRID_SIZE = 64;                 // 한 변의 칸 수 (제안서: 64×64 이하)
var CURVE_AMPLITUDE = 0.15;                // 사인 곡면의 높이 진폭
var CURVE_FREQUENCY = 1.5 * Math.PI;       // 사인 곡면의 각진동수 (x가 -1~1일 때 1.5주기)

// 형상의 높이 z = h(x, y)
function fabricHeight(shape, x, y) {
    if (shape === "curved") {
        // 주름이 x 방향으로만 생기는 고정 곡면. y로는 변하지 않는다.
        return CURVE_AMPLITUDE * Math.sin(CURVE_FREQUENCY * x);
    }
    return 0.0;
}

// 형상의 단위 법선 (모델 좌표계)
function fabricNormal(shape, x, y) {
    if (shape === "curved") {
        return curvedSurfaceNormal(x, y);
    }
    return vec3(0.0, 0.0, 1.0);   // 평면의 법선은 어디서나 +z
}

function curvedSurfaceNormal(x, y) {
    // ───────── ★ 2: 사인 곡면의 법선 ─────────
    // (사용자가 교안과 예제 코드를 참고해 직접 작성)
    // 곡면: z = h(x, y) = CURVE_AMPLITUDE · sin(CURVE_FREQUENCY · x)
    // 높이 함수 z = h(x, y)로 주어진 곡면의 법선은
    //     ( -∂h/∂x,  -∂h/∂y,  1 )
    // 을 길이 1로 정규화한 벡터다.
    //   1) h를 x로 미분해서 ∂h/∂x 를 구한다. (y로는 변하지 않으므로 ∂h/∂y = 0)
    //   2) vec3(...)로 벡터를 만들고 MV.js의 normalize()로 정규화해 돌려준다.
    var slopeX = CURVE_AMPLITUDE * CURVE_FREQUENCY * Math.cos(CURVE_FREQUENCY * x);   // ∂h/∂x
    var slopeY = 0.0;                                                                  // ∂h/∂y
    return normalize(vec3(-slopeX, -slopeY, 1.0));
    // ───────── ★ 2 끝 ─────────
}

// 격자 메시를 만든다. 반환값의 배열들은 MV.js의 flatten()으로 버퍼에 올린다.
function createFabricMesh(shape) {
    var positions = [];   // vec4
    var normals = [];     // vec3
    var texCoords = [];   // vec2
    var indices = [];     // 삼각형 정점 번호

    // 정점: (FABRIC_GRID_SIZE + 1) × (FABRIC_GRID_SIZE + 1) 개
    for (var row = 0; row <= FABRIC_GRID_SIZE; row++) {
        for (var column = 0; column <= FABRIC_GRID_SIZE; column++) {
            var u = column / FABRIC_GRID_SIZE;   // 0~1
            var v = row / FABRIC_GRID_SIZE;      // 0~1
            var x = -1.0 + 2.0 * u;
            var y = -1.0 + 2.0 * v;

            positions.push(vec4(x, y, fabricHeight(shape, x, y), 1.0));
            normals.push(fabricNormal(shape, x, y));
            texCoords.push(vec2(u, v));          // [09 p.45] 정점마다 UV를 준다.
        }
    }

    // 칸 하나를 삼각형 2개로 나눈다. +z에서 볼 때 반시계 방향.
    var verticesPerRow = FABRIC_GRID_SIZE + 1;
    for (var cellRow = 0; cellRow < FABRIC_GRID_SIZE; cellRow++) {
        for (var cellColumn = 0; cellColumn < FABRIC_GRID_SIZE; cellColumn++) {
            var bottomLeft = cellRow * verticesPerRow + cellColumn;
            var bottomRight = bottomLeft + 1;
            var topLeft = bottomLeft + verticesPerRow;
            var topRight = topLeft + 1;

            indices.push(bottomLeft, bottomRight, topRight);
            indices.push(bottomLeft, topRight, topLeft);
        }
    }

    return {
        positions: positions,
        normals: normals,
        texCoords: texCoords,
        indices: indices
    };
}
