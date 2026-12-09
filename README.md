# FabricLight

WebGL 기반 원단의 조명과 표면 특성 시각화 (컴퓨터그래픽스 학기말 프로젝트).
HTML·CSS·JavaScript·WebGL 1·GLSL ES 1.0. 렌더링 라이브러리와 빌드 도구는 쓰지 않고 교수님 예제 `lib/` 3파일(webgl-utils.js, initShaders.js, MV.js)만 쓴다. 출처는 `lib/출처.md`.

## 실행

`index.html`을 Chrome으로 바로 연다(서버 불필요). 업로드 이미지는 브라우저 안에서만 처리하고 외부로 보내지 않는다.

자동 검증 페이지(`qa/*.html`)는 iframe으로 앱을 열기 때문에 로컬 서버가 필요하다.

```
python3 -m http.server 8765
```
그 뒤 `http://localhost:8765/qa/stage2_test.html` 등을 연다.

## 상태 (2026-12-09 최종)

- 제안서의 F1~F6와 수업 10장 범프 매핑(직조 요철)을 구현했다. 수정 Phong 조명을 단편마다 시점 좌표계에서 계산한다.
- 자동 검증(서버를 켠 뒤): `qa/stage2_test.html`(조명·법선·범프 25개), `qa/stage3_test.html`(텍스처·A/B·저장 복원 54개), `qa/stability_test.html?seconds=30|600`(FPS·안정성). 결과 기록은 `qa/`와 `qa/logs/`.
- 시연용 설정: `demo/시연_재질비교_곡면.json` (설정 불러오기로 연다).

## 좌표계

- 모델(js/mesh.js): 원단이 x·y ∈ [−1, 1], z가 높이.
- 월드(화면·UI·저장값): Y가 위, 원단은 X·Z 평면. 모델 행렬 `rotateX(-90)`이 (x, y, z) → (x, z, −y)로 옮긴다.
- 시점: `lookAt(카메라, 원점, +Y)`. 조명 계산은 시점 좌표계에서 한다.

## 직조 요철 (범프 매핑, 교안 10장)

오른쪽 패널 「직조 요철」의 요철 높이(0~0.02)를 올리면 평직 높이 맵으로 법선만 교란해 실이 엮인 듯한 음영이 생긴다. 0이면 꺼진다.

## 조작법

- 드래그: 회전 · 휠: 확대·축소 · "기본 시점으로": 카메라 복귀
- 오른쪽 패널: 광원(F1), 표면 특성(F2), 텍스처(F3), 관측(F4), A/B 비교·저장(F5), 조명 원리 보기(F6)

## 검증용 콘솔 훅

```js
FL.state                          // 현재 상태
FL.setState({ shape: "curved" })  // 일부 값 바꾸고 다시 그림
FL.render()
FL.readTerm("A", 320, 360)        // A 화면 viewport 안 픽셀 (왼쪽 아래 원점) → [r, g, b] (0~1)
```
`state.debugTerm`: 0=최종색, 1=A, 2=D, 3=S, 4=T.

## 파일

`index.html`(UI·셰이더) · `css/style.css` · `js/state.js` · `js/mesh.js` · `js/texture.js` · `js/renderer.js` · `js/ui.js` · `js/main.js` · `lib/` · `qa/`
