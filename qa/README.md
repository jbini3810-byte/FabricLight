# qa 폴더 안내

서버를 켠 뒤(`cd output/FabricLight_구현 && python3 -m http.server 8765`) 브라우저에서 연다.

| 파일 | 내용 | 상태 |
|---|---|---|
| `stage2_test.html` | 조명·법선·카메라 수치 검사 (V2·V3·결합식·곡면) | 사용 |
| `stage3_test.html` | 텍스처·A/B 잠금·저장 복원·이미지 처리 검사 | 사용 |
| `test_common.js` | 위 두 페이지의 공통 도구 | 사용 |
| `stage1_node_check.js` | 행렬·좌표계 Node 점검 (`node qa/stage1_node_check.js`) | 사용 |
| `stage1_fable_check.js` | 1단계 시점의 가짜 DOM 점검 도구 | **1단계 시점 기록용. 현재 코드에서는 선 셰이더를 찾지 못해 중단된다** |
| `단계N_검토요청.md`, `단계1-3_검토결과.md`, `단계1-3_조치.md` | 단계별 변경·검증·검토 기록 | 기록 |
| `단계N_*.png` | 화면 캡처 | 기록 |
