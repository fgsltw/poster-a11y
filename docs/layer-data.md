# 레이어 데이터 형식 (A → B 약속) · v0.9

포토샵 연동(기술 A)이 검사 엔진(기술 B)에 넘기는 데이터예요.
**포토샵 플러그인**과 **PSD 변환기**가 똑같은 형식을 내보내요. 그래서 B와 C는 포토샵이 없어도 PSD 변환기 결과로 먼저 개발할 수 있어요.

- 만드는 코드: `plugin/lib/layer-data.js` (`buildDocument`, `buildTextLayer`, `summarizeBackground`, `findContainer`, `summarizePalette`, `normalizeEffects`)
- 실제 예시: `samples/sample-poster.layers.json`
- 바꿀 때는 `schemaVersion`을 올리고 이 문서와 B·C에게 같이 알려 주세요.

### 바뀐 점

| 버전 | 바뀐 것 |
| --- | --- |
| 0.9 | `document.artLayers` 항목에 `bounds` 추가: 그림 레이어 상자 `{ left, top, right, bottom }` (문서 px, 포스터 안으로 자름). 엔진이 글자를 키우거나 줄 간격을 넓힐 때 원래 안 겹치던 그림과 부딪히지 않게 봐요 (14.psd '6/1-8/31' 그림 글자). 같은 버전에 `textLike` `{ lines, lineHeightPx }`(있을 때만)도 더했어요: 그림 속에 글자 같은 모양이 있어요. `bounds`가 없으면(0.8 이하·포토샵 플러그인) 예전처럼 글자끼리만 봐요. 다른 필드는 그대로예요 |
| 0.8 | `background.container` 추가 (있을 때만): 글자를 감싼 버튼·띠·상자의 테두리 `{ left, top, right, bottom, color }` (문서 px). 글자 뒤가 단색이고 그 색이 포스터 가장자리에 닿기 전에 네 방향 모두 끝날 때만 넣어요. 엔진이 글자를 키울 때 이 안에 들어가는 만큼만 키워요 (3.psd '예매하기' 알약 버튼). 다른 필드는 그대로예요 |
| 0.7 | `document.palette`(포스터에서 많이 쓴 색 `[{ color, share }]`, 최대 6개)와 `document.artLayers`(글자가 아닌 보이는 레이어 `[{ id, name, areaShare }]`, 넓은 순서) 추가 — 대체텍스트 분위기 초안용. 다른 필드는 그대로예요 |
| 0.6 | 레이어 `effects` 추가: 켜진 레이어 효과(색 덮기·그레이디언트 덮기·외곽선·바깥 광선·그림자)를 대비 계산용으로 정리. 효과가 있으면 `background`는 효과 띠 바깥의 진짜 배경(`method: psd-composite-minus-text-and-effects`, `effectRingPx`). 효과가 없으면 `null`이고 다른 필드는 그대로예요 |
| 0.5 | `styleRuns` 추가: 글자 구간이 여러 개일 때 구간마다 `{ text, color, sizePx, fontName, bold, italic, underline }` — 색만 다른 강조(색 의존 정보) 검사용 |
| 0.4 | `font.fauxItalic`(기울임), `font.caps`(`"all"` 전부 대문자 · `"small"` 작은 대문자 · `null`) 추가 — 글꼴 가독성 검사용 |
| 0.3 | 레이어 `spacing`(줄 수·줄 간격·자간), `origin`(글자 기준점) 추가. 기존 필드는 그대로예요 |
| 0.2 | CMYK 지원: `document.colorMode`, 레이어 `colorSource` 추가 · 목적 정보: `purposes`, 레이어 `groupIds`·`purposeSource`, 그룹 `purpose` 추가. **기존 필드는 그대로라 0.1 코드도 그대로 동작해요** |
| 0.1 | 처음 버전 |

## 문서 전체

```json
{
  "schemaVersion": "0.7",
  "source": "photoshop",
  "extractedAt": "2026-11-14T12:00:00.000Z",
  "document": {
    "key": "C:/작업/봄의제전.psd",
    "name": "봄의제전.psd",
    "path": "C:/작업/봄의제전.psd",
    "widthPx": 1754, "heightPx": 2480, "ppi": 150, "colorMode": "CMYK",
    "widthMm": 297, "heightMm": 419.9,
    "purpose": "mixed",
    "palette": [{ "color": "#F4EEE2", "share": 0.486 }, { "color": "#614C67", "share": 0.191 }],
    "artLayers": [{ "id": 1, "name": "배경 아트워크", "areaShare": 1, "bounds": { "left": 0, "top": 0, "right": 1754, "bottom": 2480 } }]
  },
  "purposes": { "version": 1, "document": "mixed", "groups": { "7": "info", "3": "art" }, "layers": { "5": "info" }, "updatedAt": "..." },
  "groups": [ { "id": 7, "name": "공연 정보", "groupPath": [], "groupIds": [], "visible": true, "purpose": "info" } ],
  "layers": [ /* 텍스트 레이어, 아래 참고 */ ],
  "warnings": []
}
```

| 필드 | 설명 |
| --- | --- |
| `source` | `"photoshop"`(플러그인) 또는 `"psd-file"`(PSD 변환기) |
| `document.key` | 목적 정보를 저장할 때 쓰는 문서 키. 플러그인은 **파일 경로**를 써요. 포토샵의 문서 ID는 다시 열면 바뀌기 때문이에요. 저장 안 된 문서는 `unsaved:이름` |
| `document.ppi` | 해상도. 인쇄 크기(mm, pt) 계산의 기준 |
| `document.colorMode` | `"RGB"`, `"CMYK"` 등. CMYK면 색은 모두 **RGB로 근사 변환한 값**이에요 (아래 참고) |
| `document.purpose` | 문서 전체 목적 `"art"`(예술적 표현) · `"info"`(정보 전달) · `"mixed"`(복합) · `null`(아직 안 정함). PSD에 저장된 값을 읽어요 |
| `purposes` | PSD에 저장된 목적 정보 원본. 형식은 아래 '목적 정보' 참고 |
| `groups` | 그룹(폴더) 목록. `purpose`는 그 그룹에 직접 지정한 목적 (`"art"`·`"info"`·`null`) |
| `warnings` | 문서 단위 경고 (합성 이미지 없음, RGB 아님 등) |

## 텍스트 레이어

```json
{
  "id": 6,
  "key": "sample-poster.psd#6",
  "name": "일시",
  "groupPath": ["공연 정보"],
  "groupIds": [7],
  "text": "11.8(토) 19:30",
  "sizePt": 13.9,
  "sizePx": 29,
  "sizeMm": 4.91,
  "sizeDetail": { "sourcePx": 29, "transformScale": 1, "note": "..." },
  "font": { "name": "MalgunGothic", "postScriptName": "MalgunGothic", "style": null, "fauxBold": false, "fauxItalic": false, "caps": null, "weightGuess": "regular" },
  "color": "#8A8478",
  "colorSource": { "space": "cmyk", "cmyk": { "c": 14, "m": 16, "y": 25, "k": 46 } },
  "colorRuns": ["#8A8478"],
  "spacing": { "lineCount": 1, "lineHeightRatio": 1.2, "autoLeading": true, "letterSpacingEm": 0 },
  "origin": { "x": 150, "y": 1520 },
  "opacity": 1,
  "opacityDetail": { "layer": 1, "fill": 1 },
  "blendMode": "normal",
  "effects": null,
  "visible": true,
  "bounds": { "left": 153, "top": 1497, "right": 331, "bottom": 1524, "width": 178, "height": 27 },
  "boundsMm": { "left": 25.9, "top": 253.5, "width": 30.1, "height": 4.6 },
  "background": {
    "method": "psd-composite-minus-text-mask",
    "sampleCount": 2373,
    "excludedTextPixels": 2433,
    "samples": ["#F4EEE2", "..."],
    "stats": {
      "meanColor": "#F4EEE2", "darkestColor": "#F4EEE2", "lightestColor": "#F4EEE2",
      "luminanceMin": 0.8587, "luminanceMax": 0.8587, "luminanceMean": 0.8587, "luminanceStdDev": 0
    }
  },
  "purpose": "info",
  "purposeSource": "group",
  "purposeSuggested": null,
  "warnings": []
}
```

| 필드 | 설명 | B가 쓰는 곳 |
| --- | --- | --- |
| `id` | 포토샵 레이어 ID. 파일 안에서는 바뀌지 않아요 | 결과 → 레이어 선택 |
| `key` | `문서키#레이어ID`. 목적 정보 저장 키 | 목적 저장 |
| `groupPath` / `groupIds` | 위 그룹부터 차례대로 이름 / ID. 맨 위 레벨이면 `[]` | 복합 목적 |
| `sizePt` | **실제로 보이는 크기**(변형 반영) = 글꼴 크기 × 변형 비율 × 72 / ppi | 2 글자 크기 |
| `sizeMm` | 글꼴 크기를 mm로 바꾼 값 (em 높이. 실제 글자 높이는 이보다 작아요) | 2 |
| `bounds` | 실제 잉크가 있는 영역, 문서 픽셀 좌표 (여러 줄이면 전체 묶음) | 4 위계, 위치 |
| `font.weightGuess` | 글꼴 이름으로 추정한 굵기 `light/regular/medium/bold`. 추정값이에요 | 2 |
| `spacing` | `lineCount` 줄바꿈 기준 줄 수 · `lineHeightRatio` 줄 간격(글자 크기의 배수, 자동 줄 간격이면 포토샵 기본 1.2) · `letterSpacingEm` 자간(em, 포토샵 자간 ÷ 1000). 글상자 안에서 자동으로 넘어간 줄은 세지 않아요 | ④ 텍스트 간격 |
| `origin` | 글자 기준점(베이스라인 왼쪽, 문서 px). 글자 크기를 바꾸면 이 점을 중심으로 커져요 | ③ 확대 후 잘림·겹침 |
| `color` | 가장 긴 글자 구간의 색 (항상 RGB hex). 여러 색이면 `colorRuns`에 모두 | 3 대비 |
| `styleRuns` | 글자 안에 색·크기·굵기가 다른 구간이 있을 때 구간 목록. 한 가지 스타일이면 `[]` | 색 의존 정보 |
| `colorSource` | 원래 색 공간. CMYK면 디자이너가 보는 **CMYK % 값**도 같이 줘요 (`{ space: "rgb" }` 또는 `{ space: "cmyk", cmyk: {c,m,y,k} }`) | 5 수정 제안 표시 |
| `opacity` | 레이어 불투명도 × 칠 불투명도 (0~1). 1보다 작으면 실제 색은 배경과 섞여요 | 3 |
| `blendMode` | `normal`이 아니면 실제 보이는 색이 `color`와 달라요 | 3 (경고) |
| `effects` | 켜진 레이어 효과. 없으면 `null`. 아래 '레이어 효과' 참고 | 3 대비, 색각이상 대비 |
| `background` | 글자 영역의 배경 픽셀 요약. 아래 참고 | 3 대비 |
| `purpose` | 이 레이어에 **실제로 적용되는 목적** `"art"`·`"info"`·`null`. 문서가 복합이면 레이어 지정 → 가장 가까운 그룹 순서로 정해요 | 1 판정 강도 |
| `purposeSource` | 목적이 어디서 왔는지 `"document"`·`"group"`·`"layer"`·`null` | 결과 설명 |
| `purposeSuggested` | A는 `null`로 넘겨요. B가 추천값을 채워요 | 1 |
| `warnings` | 이 레이어를 믿기 어려운 이유 (효과, 색 공간, 크기 못 읽음 등) | 결과에 표시 |

## 배경 픽셀 (`background`)

`samples`는 배경 픽셀을 고르게 골라 최대 1024개까지 담아요. **"최저 대비"는 `samples`의 모든 색과 글자색의 대비를 구해서 가장 낮은 값**을 쓰면 돼요. `stats.darkestColor`나 `lightestColor`만으로도 대부분 충분해요(글자색과 휘도가 가장 가까운 쪽).

| `method` | 어디서 | 어떻게 |
| --- | --- | --- |
| `photoshop-hide-text-layer` | 플러그인 | 글자 레이어를 잠시 숨기고 그 영역 합성 픽셀을 읽어요. **글자 밑에 가려진 픽셀까지** 포함해요. 글자 모양을 모르니 '글자 가까이만 재기'(0.25em)는 아직 쓰지 않아요 — 글자 상자 전체를 재요 |
| `psd-composite-minus-text-mask` | PSD 변환기 | 저장된 합성 이미지에서 글자 픽셀과 그 주변 1px을 빼고 읽어요. 글자 사이로 보이는 배경만 써요. 글자에서 **글자 크기의 0.25em(최소 4px)** 안에 있는 픽셀만 세요(12/4) — 글자 상자 안이라도 글자에서 멀리 떨어진 선·도형은 빠져요 |
| `psd-composite-minus-text-and-effects` | PSD 변환기 (v0.6) | 레이어 효과가 있을 때: 글자 주변 1px + 효과 띠(`effectRingPx`)를 빼고, 그만큼 넓힌 영역에서 읽어요. 외곽선·광선 픽셀이 '배경'에 섞이지 않아요. 효과 띠 바깥 0.25em 안만 세는 것은 위와 같아요(12/4) |

- `luminanceStdDev`(휘도 편차)가 크면 복잡한 이미지 위 글자예요. 샘플 포스터에서 단색 배경은 0, 그림 위 글자는 0.05 이상이에요.
- **`container` (v0.8, 있을 때만)**: 글자를 감싼 버튼·띠·상자 `{ left, top, right, bottom, color }`. `findContainer`가 글자 뒤 단색(`luminanceStdDev` 0.03 이하, `meanColor`)이 글자 상자 바깥으로 어디까지 이어지는지 글자 높이·폭의 1/4·1/2·3/4 줄에서 재요 (R·G·B 차이 합 48 안이면 같은 색, 다른 색 3px가 이어지면 끝). 이럴 때는 넣지 않아요: 포스터 가장자리에 닿음(바탕), 포스터 면적의 25%보다 넓음, 세 줄의 경계가 `max(4px, 글자 높이 × 0.15)`보다 어긋남(다른 글자·그림에 부딪혀 멈춘 경계). 플러그인은 글자 둘레를 `max(200px, 글자 높이 × 4)`만큼 넓게 읽어요 (확인 필요)
- 배경 복잡도의 다른 지표(윤곽선 밀도 등)가 필요하면 `samples`로 계산하거나 A에게 요청해 주세요.

## 포스터 색과 그림 레이어 (`document.palette`, `document.artLayers`, v0.7)

- `palette`: 합성 이미지를 4만 화소쯤 건너뛰며 읽고, 가까운 색끼리 합친 **많이 쓴 색**이에요. 비율 3% 이상, 많은 순서로 최대 6개. 합성 이미지가 없으면 `null`
- `artLayers`: 글자가 아닌 보이는 레이어의 **이름**과 포스터에서 차지하는 넓이 비율(`areaShare`, 레이어 상자 기준)이에요. 그림 픽셀은 담지 않아요
- `artLayers[].bounds` (v0.9): 그 레이어의 상자(문서 px, 포스터 안으로 자름). PSD 변환기만 넣어요. 포토샵 플러그인은 아직 안 넣어요
- `artLayers[].textLike` (v0.9, 있을 때만): 그림 속에 글자 같은 모양이 있어요 `{ lines(줄 수), lineHeightPx(줄 높이 가운데 값) }`. `detectTextLike`가 알파(투명도)로 잉크 줄을 나누고, 줄마다 폭이 높이의 2배 이상·덩어리 4개 이상·덩어리 속이 꽉 차지 않은(가운데 값 75% 이하) 줄이 잉크 높이의 60% 이상이면 넣어요. 글자 내용은 읽지 않아요(OCR 아님). 포스터의 30% 이상인 그림과 투명한 곳이 30%보다 적은 그림(사진 등)은 보지 않아요. 엔진은 '그림으로 된 글자' 항목(`check: "rasterText"`)으로 알려요
- 쓰는 곳: 대체텍스트 분위기 초안 ("아이보리색·탁한 보라색 배경에 흰색 글자 … 그림 레이어: 벚꽃 일러스트"). 엔진은 그림 내용은 볼 수 없어서 색과 레이어 이름만 써요
- **플러그인에서 채우는 방법은 확인 필요**예요. 없으면 분위기 칸이 빈 칸으로 나와요

## 레이어 효과 (`effects`, v0.6)

포토샵은 외곽선·광선·그림자를 **합성 이미지에만** 그리고, 글자 레이어 픽셀에는 넣지 않아요. 그래서 효과 값을 따로 읽어요.

```json
"effects": {
  "fillColor": "#FFFFFF", "fillOpacity": 1, "fillBlendMode": "normal",
  "gradientColors": null, "gradientOpacity": 1,
  "stroke": { "color": "#111111", "sizePx": 6, "position": "outside", "opacity": 1, "blendMode": "normal" },
  "outerGlow": { "color": "#000000", "sizePx": 14, "opacity": 0.9, "blendMode": "normal" },
  "dropShadow": { "color": "#000000", "distancePx": 5, "sizePx": 6, "opacity": 0.75 },
  "other": ["bevel"],
  "ringPx": 14
}
```

| 필드 | 뜻 |
| --- | --- |
| `fillColor` | 색 덮기(Color Overlay). 실제로 보이는 글자 색이에요 |
| `gradientColors` | 그레이디언트 덮기의 색 정지점들. 글자 색이 이 색들 사이로 바뀌어요 |
| `stroke` | 외곽선. 그레이디언트·패턴 외곽선은 `color: null` |
| `outerGlow` | 바깥 광선 (글자 둘레 후광) |
| `dropShadow` | 그림자 (한쪽에만 생겨요) |
| `other` | 대비에 넣지 않은 효과 (안쪽 그림자·안쪽 광선·경사·새틴·패턴 덮기). `warnings`에도 적어요 |
| `ringPx` | 글자 둘레에 효과가 차지하는 폭 (문서 px). 배경을 잴 때 이만큼 더 빼고, 이만큼 넓혀서 재요 |

- 켜진 효과만 담아요. 레이어 스타일을 통째로 끈 경우(`disabled`)는 `null`이에요.
- 크기는 문서 px이고, '효과 크기 조절'(scale)을 반영해요.
- **플러그인에서 효과를 읽는 방법은 확인 필요**예요 (`docs/feasibility-checklist.md`). 지금은 PSD 변환기만 채워요.

## CMYK 문서

인쇄용 포스터는 CMYK로 만드는 경우가 많아요. 대비 계산은 화면 색(RGB) 기준이라서 이렇게 처리해요.

- 글자색과 배경 픽셀을 **포토샵 기본 CMYK 프로필(U.S. Web Coated SWOP v2)을 근사한 식**으로 RGB로 바꿔요. 글자와 배경이 같은 식으로 바뀌어서 서로 비교할 수 있어요.
- 문서에 다른 CMYK 프로필이 들어 있으면 실제 색과 조금 다를 수 있어요 → `warnings`에 적어요.
- 수정 제안의 색은 RGB hex로 주면 돼요. A가 CMYK 문서에는 **CMYK %로 바꿔서** 넣어요 (`docs/apply-fixes.md`).

## 목적 정보

디자이너가 고른 목적은 **PSD 파일 안(XMP 메타데이터)**에 저장돼요. 파일을 다른 사람에게 보내도 같이 가요.

```json
{ "version": 1, "document": "mixed", "groups": { "3": "art", "7": "info" }, "layers": { "5": "info" }, "updatedAt": "2026-11-15T10:00:00.000Z" }
```

| 문서 목적 | 레이어의 `purpose` |
| --- | --- |
| `art` 또는 `info` | 모든 레이어가 그 목적 (`purposeSource: "document"`) |
| `mixed` | ① 레이어 직접 지정 → ② 가장 가까운 그룹 지정 → ③ 없으면 `null` |
| `null` | 모두 `null` (아직 안 정함) |

- 코드: `plugin/lib/purpose-store.js` (읽기 `readFromPsd`, 저장 `writeToPsd`, 계산 `resolve`)
- 명령줄: `npm run purpose -- 포스터.psd --doc mixed --group 3=art --layer 5=info -o 결과.psd`
- 브라우저: 표 위의 '목적'에서 고르고 "목적 저장된 PSD 내려받기"

## 아직 안 되는 것 (알려진 한계)

- Lab 문서의 글자색 → 경고만 표시하고 `color: null`
- 플러그인에서 목적 정보를 포토샵 문서에 직접 저장 → 아직 PSD 파일 방식만 돼요 (확인 필요 목록에 있어요)
- 레이어 효과 → v0.6부터 색 덮기·그레이디언트 덮기·외곽선·바깥 광선·그림자는 `effects`로 읽어요. 안쪽 그림자·경사·새틴·패턴 덮기는 경고만
- 래스터화된 글자(이미지로 바뀐 글자) → 텍스트 레이어가 아니라서 안 잡혀요 (OCR 필요)
- 플러그인의 `sizePt` 단위 → **11/19 가능성 확인에서 캐릭터 패널 값과 비교해 확정 예정**
