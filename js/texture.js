"use strict";

// 원단 텍스처 (F3).
// 기본 무늬는 코드로 픽셀 배열을 만들어 올린다. 사용자 이미지는 2의 거듭제곱 크기로
// 다시 그린 뒤 올리고, 원래 종횡비는 UV 배율로 되살린다. [09 p.53-55, 59-63]
// 전역 gl은 js/renderer.js의 initRenderer()가 만든다.

var PATTERN_SIZE = 256;              // 기본 무늬 한 변의 픽셀 수 (2의 거듭제곱)
var MAX_IMAGE_TEXTURE_SIZE = 1024;   // 사용자 이미지 작업용 텍스처의 최대 한 변

var fabricTextures = {
    check: null,
    stripe: null,
    grid: null,
    white: null,
    image: null      // 사용자 이미지를 불러온 뒤에만 채워진다.
};
var userImageAspect = 1.0;       // 사용자 이미지의 원래 가로 ÷ 세로
var loadedImageDataURL = null;   // 지금 GL 텍스처로 올라가 있는 이미지의 data URL
var imageRequestNumber = 0;      // 이미지 읽기 요청 번호. 늦게 끝난 이전 요청을 걸러낸다.

// ---------------------------------------------------------------
// 기본 무늬 3종 + 무지(흰색)
// ---------------------------------------------------------------

function setPatternPixel(pixels, x, y, color) {
    var offset = 4 * (y * PATTERN_SIZE + x);
    pixels[offset] = color[0];
    pixels[offset + 1] = color[1];
    pixels[offset + 2] = color[2];
    pixels[offset + 3] = 255;
}

// 체크: 세로 띠와 가로 띠가 겹치는 깅엄 체크. 겹친 곳이 가장 진하다.
function makeCheckPattern() {
    var pixels = new Uint8Array(4 * PATTERN_SIZE * PATTERN_SIZE);
    var bandWidth = PATTERN_SIZE / 8;
    var colors = [[244, 242, 236], [150, 172, 208], [58, 88, 150]];   // 띠 0개, 1개, 2개
    for (var y = 0; y < PATTERN_SIZE; y++) {
        for (var x = 0; x < PATTERN_SIZE; x++) {
            var inVerticalBand = Math.floor(x / bandWidth) % 2 === 0;
            var inHorizontalBand = Math.floor(y / bandWidth) % 2 === 0;
            var bandCount = (inVerticalBand ? 1 : 0) + (inHorizontalBand ? 1 : 0);
            setPatternPixel(pixels, x, y, colors[bandCount]);
        }
    }
    return pixels;
}

// 스트라이프: 두 색 세로 줄무늬.
function makeStripePattern() {
    var pixels = new Uint8Array(4 * PATTERN_SIZE * PATTERN_SIZE);
    var stripeWidth = PATTERN_SIZE / 8;
    var lightColor = [240, 232, 214];
    var darkColor = [150, 46, 56];
    for (var y = 0; y < PATTERN_SIZE; y++) {
        for (var x = 0; x < PATTERN_SIZE; x++) {
            var isDark = Math.floor(x / stripeWidth) % 2 === 0;
            setPatternPixel(pixels, x, y, isDark ? darkColor : lightColor);
        }
    }
    return pixels;
}

// 격자: 타일 한 장에 세로선 1개(남색)와 가로선 1개(붉은색).
// 반복 배율을 n으로 하면 선이 n개씩 보이고, 90° 돌리면 두 색의 방향이 바뀐다.
function makeGridPattern() {
    var pixels = new Uint8Array(4 * PATTERN_SIZE * PATTERN_SIZE);
    var lineWidth = 8;
    var lineStart = PATTERN_SIZE / 2 - lineWidth / 2;
    var lineEnd = lineStart + lineWidth;
    var backgroundColor = [238, 236, 229];
    var verticalLineColor = [40, 60, 122];
    var horizontalLineColor = [172, 50, 50];
    for (var y = 0; y < PATTERN_SIZE; y++) {
        for (var x = 0; x < PATTERN_SIZE; x++) {
            var color = backgroundColor;
            if (y >= lineStart && y < lineEnd) {
                color = horizontalLineColor;
            }
            if (x >= lineStart && x < lineEnd) {
                color = verticalLineColor;   // 겹치는 곳은 세로선 색
            }
            setPatternPixel(pixels, x, y, color);
        }
    }
    return pixels;
}

// 무지(흰색): T = (1, 1, 1). 제안서 4장의 확산광 검증 조건 "흰 텍스처"에 쓴다.
function makeWhitePattern() {
    var pixels = new Uint8Array(4 * PATTERN_SIZE * PATTERN_SIZE);
    for (var i = 0; i < pixels.length; i++) {
        pixels[i] = 255;
    }
    return pixels;
}

// ---------------------------------------------------------------
// GL 텍스처 만들기
// ---------------------------------------------------------------

// 지금 바인딩된 텍스처를 반복 + 밉맵으로 설정한다. 2의 거듭제곱 크기여야 한다. [09 p.59-63]
function configureRepeatingTexture() {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
}

function createTextureFromPixels(pixels) {
    var texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, PATTERN_SIZE, PATTERN_SIZE, 0,
                  gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    configureRepeatingTexture();
    return texture;
}

function createTextureFromCanvas(canvas) {
    var texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);   // 이미지 위쪽이 v = 1이 되도록 뒤집는다.
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, canvas);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    configureRepeatingTexture();
    return texture;
}

// 직조 높이 맵 (범프 매핑용): 타일 한 장에 실 8가닥씩, 가로·세로 실이 번갈아 올라오는 평직 느낌.
// d = 0.5 + 0.5·sin(2π·8x)·sin(2π·8y), x·y는 텍셀 중심(0~1). R·G·B에 같은 값을 넣는다.
var WEAVE_THREADS_PER_TILE = 8;
var weaveHeightTexture = null;   // 범프 매핑 높이 맵 (무늬 선택과 별개)

function makeWeaveHeightPattern() {
    var pixels = new Uint8Array(4 * PATTERN_SIZE * PATTERN_SIZE);
    var frequency = 2 * Math.PI * WEAVE_THREADS_PER_TILE;
    for (var y = 0; y < PATTERN_SIZE; y++) {
        for (var x = 0; x < PATTERN_SIZE; x++) {
            var height = 0.5 + 0.5 * Math.sin(frequency * (x + 0.5) / PATTERN_SIZE) *
                                     Math.sin(frequency * (y + 0.5) / PATTERN_SIZE);
            var level = Math.round(255 * height);
            setPatternPixel(pixels, x, y, [level, level, level]);
        }
    }
    return pixels;
}

function initTextures() {
    weaveHeightTexture = createTextureFromPixels(makeWeaveHeightPattern());
    fabricTextures.check = createTextureFromPixels(makeCheckPattern());
    fabricTextures.stripe = createTextureFromPixels(makeStripePattern());
    fabricTextures.grid = createTextureFromPixels(makeGridPattern());
    fabricTextures.white = createTextureFromPixels(makeWhitePattern());
}

// ---------------------------------------------------------------
// 사용자 이미지 (PNG·JPEG)
// ---------------------------------------------------------------

function nextPowerOfTwo(value) {
    var power = 1;
    while (power < value) {
        power *= 2;
    }
    return power;
}

// 이미지를 정사각형 2의 거듭제곱 캔버스에 늘려 그린다.
// 이때 종횡비가 바뀌므로 원래 비율은 userImageAspect에 따로 기억한다.
function resampleImageToPowerOfTwo(image) {
    var longerSide = Math.max(image.naturalWidth, image.naturalHeight);
    var size = Math.min(MAX_IMAGE_TEXTURE_SIZE, nextPowerOfTwo(longerSide));

    var canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    var context = canvas.getContext("2d");
    context.fillStyle = "#ffffff";          // 투명한 PNG는 흰 바탕 위에 그린다.
    context.fillRect(0, 0, size, size);
    context.drawImage(image, 0, 0, size, size);
    return canvas;
}

function deleteUserImageTexture() {
    if (fabricTextures.image !== null) {
        gl.deleteTexture(fabricTextures.image);
        fabricTextures.image = null;
    }
    loadedImageDataURL = null;
    userImageAspect = 1.0;
}

// 밀려난 요청의 결과값. 이 요청을 처리하는 동안 더 새로운 요청이 와서 결과를 버렸다는 뜻이다.
var IMAGE_REQUEST_SUPERSEDED = "superseded";

// state.texture.imageDataURL에 맞춰 사용자 이미지 텍스처를 준비한다.
// 이미지 읽기는 비동기라서 Promise를 돌려준다. 결과값:
//   true  = 지금 state의 이미지가 올라갔다(또는 이미지가 없다)
//   false = 이미지를 읽을 수 없어 기본 무늬로 돌아갔다
//   IMAGE_REQUEST_SUPERSEDED = 처리 중에 더 새로운 요청이 와서 이 결과는 버렸다
function syncUserImageWithState() {
    return new Promise(function (resolve) {
        var dataURL = state.texture.imageDataURL;
        imageRequestNumber += 1;
        var requestNumber = imageRequestNumber;

        if (dataURL === null) {
            deleteUserImageTexture();
            resolve(true);
            return;
        }
        if (dataURL === loadedImageDataURL && fabricTextures.image !== null) {
            resolve(true);   // 이미 올라가 있는 이미지
            return;
        }

        var image = new Image();
        image.onload = function () {
            // 이 이미지를 읽는 동안 다른 이미지를 골랐거나 설정을 불러왔다면, 이 결과는 버린다.
            // (이미지 읽기는 비동기라 먼저 고른 큰 이미지가 나중에 끝날 수 있다.)
            if (requestNumber !== imageRequestNumber) {
                resolve(IMAGE_REQUEST_SUPERSEDED);
                return;
            }
            deleteUserImageTexture();   // 이전 이미지 텍스처를 지워 메모리를 돌려준다.
            fabricTextures.image = createTextureFromCanvas(resampleImageToPowerOfTwo(image));
            userImageAspect = image.naturalWidth / image.naturalHeight;
            loadedImageDataURL = dataURL;
            resolve(true);
        };
        image.onerror = function () {
            if (requestNumber !== imageRequestNumber) {
                resolve(IMAGE_REQUEST_SUPERSEDED);   // 이미 다른 요청으로 바뀌었으므로 지금 state를 건드리지 않는다.
                return;
            }
            // 읽을 수 없는 이미지는 버리고 기본 무늬로 돌아간다.
            deleteUserImageTexture();
            state.texture.imageDataURL = null;
            state.texture.imageName = null;
            if (state.texture.kind === "image") {
                state.texture.kind = "check";
            }
            resolve(false);
        };
        image.src = dataURL;
    });
}

// ---------------------------------------------------------------
// 렌더러가 쓰는 조회 함수
// ---------------------------------------------------------------

// state가 가리키는 사용자 이미지가 GL 텍스처로 올라가 있는가.
// 새 이미지를 디코딩하는 동안에는 이전 이미지가 아직 남아 있으므로, 주소(data URL)까지 같아야 준비된 것이다.
function userImageReady() {
    return fabricTextures.image !== null && loadedImageDataURL === state.texture.imageDataURL;
}

function currentFabricTexture() {
    if (state.texture.kind === "image") {
        // 새 이미지가 준비되기 전에는 이전 이미지 대신 흰색을 쓴다.
        return userImageReady() ? fabricTextures.image : fabricTextures.white;
    }
    return fabricTextures[state.texture.kind];
}

// 타일 한 장이 원래 이미지와 같은 종횡비로 보이도록 UV에 곱하는 배율.
// 가로로 긴 이미지(비율 ≥ 1)는 v를 더 자주 반복하고, 세로로 긴 이미지는 u를 더 자주 반복한다.
function textureAspectScale() {
    if (state.texture.kind !== "image" || !userImageReady()) {
        return vec2(1.0, 1.0);
    }
    if (userImageAspect >= 1.0) {
        return vec2(1.0, userImageAspect);
    }
    return vec2(1.0 / userImageAspect, 1.0);
}
