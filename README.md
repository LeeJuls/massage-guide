# 셀프 마사지 안내 (massage-guide)

3D 몸에서 아픈 곳을 클릭하고 통증의 느낌을 고르면, 그 통증과 함께 돌봐야 할 근육과 셀프 마사지 방법을 순서대로 알려주는 무료 웹 프로그램입니다. 한국어, 영어, 일본어를 지원합니다.

**바로 쓰기: https://leejuls.github.io/massage-guide/**

![허리뼈 4번을 고르면 엉덩이와 허벅지까지 이어지는 근육을 보여주는 화면](docs/screenshot.png)

> 교육용 정보이며 의학적 진단이나 치료를 대신하지 않습니다. 의료 전문가의 감수를 받지 않았습니다.

## 쓰는 방법
1. 몸을 돌려 아픈 곳을 클릭합니다. 검색하거나 목록에서 골라도 됩니다.
2. 통증의 느낌을 고릅니다.
3. 바로 병원에 가야 하는 신호가 있는지 확인합니다.
4. 번호 순서대로 따라 합니다. 연결마다 근거가 얼마나 튼튼한지 표시합니다. 마사지는 3D 몸 위에서 손, 팔, 공, 폼롤러가 직접 동작을 보여줍니다.

## 개발
Node.js 24가 필요합니다.
```
npm install
npm run dev          # 개발 서버
npm run validate     # 데이터와 문자열 검사
npm test             # 단위 시험
npx playwright test  # 브라우저 시험 (Chrome 필요)
npm run build:pages  # GitHub Pages용 빌드
```
`main`에 올릴 때마다 자동으로 검사합니다. 공개는 GitHub Actions의 release 작업을 직접 실행할 때만 이루어집니다.

## 구조
- `data/`: 부위, 근육, 안내, 근거 자료, 영상
- `locales/`: 언어별 문자열 (키로 관리)
- `src/`: 화면과 3D 뷰어
- `tools/`: 모델 변환과 데이터 검증
- `tests/`: 단위 시험과 브라우저 시험

## 출처
3D 모델은 Z-Anatomy(CC BY-SA 4.0)를 바탕으로 만들었습니다. 자세한 출처와 라이선스는 [NOTICE.md](NOTICE.md)에 있습니다.
